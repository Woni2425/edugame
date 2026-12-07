import { ref, set, get, runTransaction } from 'firebase/database';
import { db, onValue, serverTimestamp, serverNow, cfg, watchConfig, COUNTDOWN_MS, qk, $, esc, sec, roundSubs, ranking, setHTML, avatar, medal } from './common.js';

let pid = localStorage.getItem('tg_pid');
let me = null;          // { name }
let state = null;
let rounds = {};
let players = {};
let currentQ = null;
let busy = false;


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
  const target = cfg.sentences[q];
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
    // 정답 시각은 서버 시계로 기록 (한 문제에 한 번만 기록됨)
    await set(ref(db, `rounds/${qk(q)}/sub/${pid}`), { at: serverTimestamp() });
  } catch (err) {
    console.warn(err); // 이미 제출했거나 문제가 바뀐 경우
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
      ? `<div class="result${mine.rank === 1 ? ' win' : ''} pop"><span class="emoji">${mine.rank <= 3 ? medal(mine.rank) : '👏'}</span><div class="big">${mine.rank}위 · ${mine.pts}점</div>
         <div class="stats"><div>정답<b>${mine.solved}문제</b></div><div>1등<b>${mine.firsts}회</b></div></div></div>`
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
  const N = cfg.sentences.length;
  $('qNo').textContent = `${q + 1} / ${N}`;
  $('qNo2').textContent = `${q + 1} / ${N}`;

  const subs = roundSubs(round, players);
  const total = Object.keys(players).length;
  const mine = subs.find((p) => p.pid === pid);
  if (mine) {
    show('vResult');
    const first = subs[0];
    setHTML($('resultBox'), `<div class="result${mine.rank === 1 ? ' win' : ''} pop"><span class="emoji">${mine.rank <= 3 ? medal(mine.rank) : '✅'}</span>
      <div class="big">${mine.rank}등이에요!</div><span class="time">${sec(mine.ms)}초 · +${mine.pts}점</span></div>`);
    setHTML($('resultInfo'), `<div class="liveBar"><b>정답 ${subs.length}</b> / ${total}명</div>`
      + (mine.rank === 1 ? '' : `<div class="firstLine">이번 문제 1등 ${avatar(first.name)}<b>${esc(first.name)}</b>님 · ${sec(first.ms)}초</div>`));
    return;
  }
  setHTML($('liveCount'), subs.length ? `벌써 <b>${subs.length}명</b>이 정답을 냈어요!` : '아직 정답자가 없어요. 1등을 노려 보세요!');

  const left = (round.startAt || state.startAt || 0) + COUNTDOWN_MS - serverNow();
  if (!round.startAt || left > 0) {
    show('vCount');
    const c = String(round.startAt ? Math.ceil(left / 1000) : '…');
    if ($('count').textContent !== c) { $('count').textContent = c; $('count').classList.remove('pop'); void $('count').offsetWidth; $('count').classList.add('pop'); }
    return;
  }
  if ($('vPlay').hidden) {
    show('vPlay');
    input.focus();
  }
  $('sentence').textContent = cfg.sentences[q] || '';
}

onValue(ref(db, 'state'), (s) => { state = s.val(); render(); });
onValue(ref(db, 'rounds'), (s) => { rounds = s.val() || {}; render(); });
onValue(ref(db, 'players'), (s) => { players = s.val() || {}; render(); });
watchConfig(() => { $('course').textContent = cfg.title; render(); });
setInterval(() => { if (state && state.phase === 'playing' && !$('vCount').hidden) render(); }, 100);

listenMe();
