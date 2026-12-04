import { ref } from 'firebase/database';
import { db, onValue, update, serverTimestamp, SENTENCES, COURSE, qk, $, esc, sec, roundRecord, ranking, avatar, medal } from './common.js';

const PW_HASH = '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4';
let pw = sessionStorage.getItem('tg_admin') || '';
let state = null, rounds = {}, players = {};

$('course').textContent = COURSE;

async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

// 관리자 명령: 비밀번호 확인용 값(lock)을 같은 순간에 함께 써야 서버가 받아들임
function adminWrite(changes) {
  return update(ref(db), { ...changes, ['lock/' + pw]: serverTimestamp() });
}

$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = $('pw').value;
  if ((await sha256(t)) !== PW_HASH) { $('loginMsg').textContent = '비밀번호가 틀렸습니다.'; return; }
  pw = t;
  try {
    await adminWrite({});
    sessionStorage.setItem('tg_admin', pw);
    enter();
  } catch (err) {
    console.error(err);
    $('loginMsg').textContent = '서버 확인에 실패했습니다. 인터넷 연결을 확인해 주세요.';
  }
});

function enter() {
  $('login').hidden = true;
  $('panel').hidden = false;
  onValue(ref(db, 'state'), (s) => { state = s.val(); render(); });
  onValue(ref(db, 'rounds'), (s) => { rounds = s.val() || {}; render(); });
  onValue(ref(db, 'players'), (s) => { players = s.val() || {}; render(); });
}

async function run(label, fn) {
  $('msg').textContent = label + ' 처리 중...';
  try { await fn(); $('msg').textContent = label + ' 완료'; }
  catch (err) { console.error(err); $('msg').textContent = label + ' 실패: ' + (err.message || err); }
}

function startQuestion(i) {
  return adminWrite({
    state: { phase: 'playing', q: i, startAt: serverTimestamp() },
    [`rounds/${qk(i)}`]: { startAt: serverTimestamp() },
  });
}

$('btnStart').onclick = () => {
  if (state && state.phase === 'playing' && !confirm('이미 진행 중입니다. 1번 문제부터 다시 시작할까요? (1번 문제의 1등 기록은 지워지고 다시 출제됩니다)')) return;
  run('시작', () => startQuestion(0));
};
$('btnNext').onclick = () => {
  const cur = state && typeof state.q === 'number' ? state.q : -1;
  if (cur + 1 >= SENTENCES.length) { alert('마지막 문제입니다. "최종 결과"를 눌러 주세요.'); return; }
  if (state && state.phase === 'playing' && !roundRecord(rounds[qk(cur)]) && !confirm('아직 1등이 없습니다. 그래도 다음 문제로 넘어갈까요?')) return;
  run('다음 문제', () => startQuestion(cur + 1));
};
$('btnRetry').onclick = () => {
  if (!state || typeof state.q !== 'number') return;
  if (!confirm(`${state.q + 1}번 문제를 처음부터 다시 출제할까요? (이 문제의 1등 기록은 지워집니다)`)) return;
  run('문제 다시', () => startQuestion(state.q));
};
$('btnDone').onclick = () => {
  if (!confirm('최종 결과 화면으로 넘어갈까요?')) return;
  run('최종 결과', () => adminWrite({ state: { ...(state || {}), phase: 'done' } }));
};
$('btnLobby').onclick = () => run('대기 화면', () => adminWrite({ state: { ...(state || {}), phase: 'lobby' } }));
$('btnReset').onclick = () => {
  if (!confirm('모든 참가자와 기록을 지웁니다. 정말 초기화할까요?')) return;
  if (prompt('초기화하려면 "초기화"라고 입력해 주세요.') !== '초기화') return;
  run('초기화', () => adminWrite({ state: { phase: 'lobby' }, players: null, names: null, rounds: null }));
};

function render() {
  const n = Object.keys(players).length;
  const phase = state ? state.phase : 'lobby';
  const label = { lobby: '대기 중', playing: '문제 진행 중', done: '최종 결과 표시 중' }[phase] || phase;
  const q = state && typeof state.q === 'number' ? state.q : null;
  $('status').innerHTML = `<div>상태<b class="live">${label}</b></div><div>접속 인원<b>${n}명</b></div><div>현재 문제<b>${q !== null ? q + 1 + ' / ' + SENTENCES.length : '-'}</b></div>`;

  $('qList').innerHTML = SENTENCES.map((s, i) => {
    const r = roundRecord(rounds[qk(i)]);
    const cls = q === i && phase === 'playing' ? ' class="now"' : '';
    return `<tr${cls}><td>${i + 1}</td><td>${esc(s)}</td><td>${r ? `<span class="who">${avatar(r.name)}${esc(r.name)}</span>` : ''}</td><td>${r ? sec(r.ms) + '초' : ''}</td></tr>`;
  }).join('');

  const list = ranking(rounds, players);
  $('rank').innerHTML = list.length
    ? list.map((p) => `<tr><td>${medal(p.rank)}</td><td><span class="who">${avatar(p.name)}${esc(p.name)}</span></td><td>${p.wins}회</td><td>${sec(p.total)}초</td></tr>`).join('')
    : '<tr><td colspan="4">아직 기록이 없습니다</td></tr>';

  $('players').innerHTML = Object.values(players).map((p) => `<span>${esc(p.name)}</span>`).join('') || '<span>아직 없음</span>';
}

if (pw) { sha256(pw).then((h) => (h === PW_HASH ? enter() : null)); }
