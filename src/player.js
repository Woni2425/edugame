import { ref, set, get, runTransaction } from 'firebase/database';
import { db, onValue, serverTimestamp, serverNow, SENTENCES, COUNTDOWN_MS, COURSE, qk, $, esc, sec, roundRecord, ranking, setHTML, avatar, medal } from './common.js';

let pid = localStorage.getItem('tg_pid');
let me = null;          // { name }
let state = null;
let rounds = {};
let players = {};
let currentQ = null;
let busy = false;

$('course').textContent = COURSE;

function show(id) {
  for (const el of document.querySelectorAll('.view')) el.hidden = el.id !== id;
}

// ---------- 입장 ----------
const keyOf = (name) => name.replace(/[.#$\[\]\/]/g, '_');

$('joinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  const raw = $('nameInput').value.replace(/\s+/g, ' ').trim();
  if (!raw) { $('joinMsg').textContent = '이름을 입력해 주세요.'; return; }
  if (raw.length > 10) { $('joinMsg').textContent = '이름은 10자 이내로 입력해 주세요.'; return; }
  busy = true;
  $('joinBtn').disabled = true;
  $('joinMsg').textContent = '입장 중...';
  try {
    // 같은 이름이 몇 번째인지 한 번에 한 명씩 세기 (동시에 입장해도 번호가 겹치지 않음)
    const res = await runTransaction(ref(db, 'names/' + keyOf(raw)), (n) => (n || 0) + 1);
    const count = res.snapshot.val();
    const name = count > 1 ? `${raw}(${count})` : raw;
    pid = pid && !(await get(ref(db, 'players/' + pid))).exists() ? pid : newId();
    await set(ref(db, 'players/' + pid), { name, joinedAt: serverTimestamp() });
    localStorage.setItem('tg_pid', pid);
    $('joinMsg').textContent = '';
    listenMe();
  } catch (err) {
    console.error(err);
    $('joinMsg').textContent = '입장에 실패했어요. 잠시 후 다시 눌러 주세요.';
  } finally {
    busy = false;
    $('joinBtn').disabled = false;
  }
});

function newId() {
  const a = crypto.getRandomValues(new Uint8Array(9));
  return 'p' + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
}

let unMe = null;
function listenMe() {
  if (unMe) unMe();
  if (!pid) return render();
  unMe = onValue(ref(db, 'players/' + pid), (s) => {
    me = s.val();
    if (!me) { // 초기화되었거나 처음 접속
      localStorage.removeItem('tg_pid');
    }
    render();
  });
}

// ---------- 문제 풀이 ----------
const input = $('answer');
// 붙여넣기 · 끌어다 놓기 차단
for (const ev of ['paste', 'drop', 'dragover']) input.addEventListener(ev, (e) => { e.preventDefault(); flash('붙여넣기는 사용할 수 없어요. 직접 입력해 주세요.'); });
input.addEventListener('beforeinput', (e) => {
  if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop' || e.inputType === 'insertReplacementText') {
    e.preventDefault();
    flash('붙여넣기는 사용할 수 없어요. 직접 입력해 주세요.');
  }
});
input.addEventListener('contextmenu', (e) => e.preventDefault());
input.addEventListener('input', () => { $('playMsg').textContent = ''; $('playMsg').className = 'msg'; });

function flash(text, cls = 'msg bad') {
  $('playMsg').textContent = text;
  $('playMsg').className = cls;
}

$('playForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy || !state || state.phase !== 'playing' || !me) return;
  const q = state.q;
  const target = SENTENCES[q];
  const typed = input.value.trim();
  if (!typed) return;
  if (typed !== target) {
    let i = 0;
    while (i < typed.length && i < target.length && typed[i] === target[i]) i++;
    flash(`틀렸어요. ${i + 1}번째 글자부터 다시 확인해 주세요. (띄어쓰기 포함)`);
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
    return;
  }
  busy = true;
  $('submitBtn').disabled = true;
  flash('정답! 기록 확인 중...', 'msg good');
  try {
    // 가장 먼저 도착한 1명만 1등으로 기록됨 (서버가 한 번에 하나씩 처리)
    await runTransaction(ref(db, `rounds/${qk(q)}/winner`), (cur) => {
      if (cur) return; // 이미 1등이 있음 → 기록하지 않음
      return { pid, name: me.name, at: serverTimestamp() };
    }, { applyLocally: false }); // 서버가 확정한 1등만 화면에 표시
  } catch (err) {
    console.warn(err); // 다른 사람이 먼저 1등을 한 경우 등
  } finally {
    busy = false;
    $('submitBtn').disabled = false;
    render();
  }
});

// ---------- 화면 그리기 ----------
function render() {
  if (!me) {
    show('vJoin');
    return;
  }
  for (const el of document.querySelectorAll('.myname')) el.textContent = me.name;
  setHTML($('myAv'), avatar(me.name));
  const phase = state ? state.phase : 'lobby';

  if (phase === 'done') {
    show('vDone');
    const list = ranking(rounds, players);
    const mine = list.find((p) => p.pid === pid);
    setHTML($('doneMine'), mine
      ? `<div class="result${mine.rank === 1 ? ' win' : ''} pop"><span class="emoji">${mine.rank <= 3 ? medal(mine.rank) : '👏'}</span><div class="big">${mine.rank}위</div>
         <div class="stats"><div>1등 횟수<b>${mine.wins}회</b></div><div>기록 합계<b>${sec(mine.total)}초</b></div></div></div>`
      : '<div class="result pop"><span class="emoji">👏</span><div class="big">수고하셨어요!</div><div>함께해 주셔서 감사합니다</div></div>');
    return;
  }
  if (phase !== 'playing') {
    show('vWait');
    return;
  }

  const q = state.q;
  const round = rounds[qk(q)] || {};
  if (currentQ !== q) { // 새 문제 → 입력칸 비우기
    currentQ = q;
    input.value = '';
    flash('', 'msg');
  }
  $('qNo').textContent = `${q + 1} / ${SENTENCES.length}`;
  $('qNo2').textContent = `${q + 1} / ${SENTENCES.length}`;

  const rec = roundRecord(round);
  if (rec) {
    show('vResult');
    setHTML($('resultBox'), rec.pid === pid
      ? `<div class="result win pop"><span class="emoji">🏆</span><div class="big">1등이에요!</div><span class="time">${sec(rec.ms)}초</span></div>`
      : `<div class="result pop"><span class="emoji">⚡</span><div>이번 문제 1등은</div><div class="big who">${avatar(rec.name)}${esc(rec.name)}님</div><span class="time">${sec(rec.ms)}초</span></div>`);
    return;
  }

  const left = (round.startAt || state.startAt || 0) + COUNTDOWN_MS - serverNow();
  if (!round.startAt || left > 0) {
    show('vCount');
    const c = String(round.startAt ? Math.ceil(left / 1000) : '…');
    if ($('count').textContent !== c) { $('count').textContent = c; $('count').classList.remove('pop'); void $('count').offsetWidth; $('count').classList.add('pop'); }
    return;
  }
  if ($('vPlay').hidden) {
    show('vPlay');
    $('sentence').textContent = SENTENCES[q];
    input.focus();
  }
  $('sentence').textContent = SENTENCES[q];
}

onValue(ref(db, 'state'), (s) => { state = s.val(); render(); });
onValue(ref(db, 'rounds'), (s) => { rounds = s.val() || {}; render(); });
onValue(ref(db, 'players'), (s) => { players = s.val() || {}; });
setInterval(() => { if (state && state.phase === 'playing' && !$('vCount').hidden) render(); }, 100);

listenMe();
