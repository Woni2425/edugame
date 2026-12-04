import { ref } from 'firebase/database';
import { SITE_URL, QR_SVG } from './qr.gen.js';
import { db, onValue, serverNow, SENTENCES, COUNTDOWN_MS, COURSE, qk, $, esc, sec, roundRecord, ranking, setHTML, avatar, medal, PW_HASH, sha256, adminWrite, startQuestion } from './common.js';

let state = null, rounds = {}, players = {};
const joinUrl = SITE_URL;

for (const el of document.querySelectorAll('.course')) el.textContent = COURSE;
for (const el of document.querySelectorAll('.joinUrl')) el.textContent = joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');

for (const el of document.querySelectorAll('.qr')) el.innerHTML = QR_SVG;

function show(id) {
  for (const el of document.querySelectorAll('.view')) el.hidden = el.id !== id;
}

function rankRows(list, limit) {
  if (!list.length) return '<div class="empty">아직 1등이 없어요</div>';
  return list.slice(0, limit).map((p) =>
    `<div class="row${p.rank === 1 ? ' top' : ''}"><span class="md">${medal(p.rank)}</span>${avatar(p.name)}<span class="nm">${esc(p.name)}</span><span class="w">${p.wins}승</span><span class="t">${sec(p.total)}초</span></div>`).join('');
}

// 입장한 이름을 하나씩 추가 (새로 들어온 사람만 튀어나오는 효과)
const shown = new Map();
function renderNames() {
  const box = $('names');
  for (const [pid, el] of shown) if (!players[pid]) { el.remove(); shown.delete(pid); }
  const list = Object.entries(players).sort((a, b) => (b[1].joinedAt || 0) - (a[1].joinedAt || 0));
  for (const [pid, p] of list.slice().reverse()) {
    if (shown.has(pid)) continue;
    const el = document.createElement('span');
    el.className = 'n';
    el.innerHTML = avatar(p.name) + esc(p.name);
    box.prepend(el);
    shown.set(pid, el);
  }
}

function render() {
  const n = Object.keys(players).length;
  for (const el of document.querySelectorAll('.count')) el.textContent = n;
  const phase = state ? state.phase : 'lobby';
  const list = ranking(rounds, players);

  if (phase === 'done') {
    show('vDone');
    setHTML($('finalRank'), rankRows(list, 12));
    const by = (r) => list.find((p) => p.rank === r);
    setHTML($('podium'), [2, 1, 3].map((r) => {
      const p = by(r);
      return p
        ? `<div class="pd p${r}"><span class="md">${medal(r)}</span>${avatar(p.name)}<span class="nm">${esc(p.name)}</span><span class="sc">${p.wins}승 · ${sec(p.total)}초</span><div class="bar">${r}</div></div>`
        : `<div class="pd p${r}"><div class="bar">${r}</div></div>`;
    }).join(''));
    return;
  }
  if (phase !== 'playing') {
    show('vLobby');
    renderNames();
    return;
  }

  show('vPlay');
  const q = state.q;
  const round = rounds[qk(q)] || {};
  $('qNo').textContent = `문제 ${q + 1} / ${SENTENCES.length}`;
  const left = (round.startAt || 0) + COUNTDOWN_MS - serverNow();
  const rec = roundRecord(round);
  const counting = !round.startAt || left > 0;
  const sentenceHtml = counting ? `<span class="pop">${round.startAt ? Math.ceil(left / 1000) : '…'}</span>` : `<span class="up">${esc(SENTENCES[q])}</span>`;
  $('sentence').className = counting ? 'sentence countdown' : 'sentence';
  setHTML($('sentence'), sentenceHtml);
  $('winner').className = rec ? 'winner done' : 'winner';
  setHTML($('winner'), rec
    ? `<span class="tro">🏆</span>${avatar(rec.name)}<span>${esc(rec.name)}</span><span class="time">${sec(rec.ms)}초</span>`
    : (counting ? '<span>잠시 후 문장이 나와요</span>' : '<span class="dot"></span><span>모두 입력 중…</span>'));
  setHTML($('history'), SENTENCES.map((s, i) => {
    const r = roundRecord(rounds[qk(i)]);
    return `<li class="${i === q ? 'now' : ''}${r || i === q ? '' : ' empty'}"><span>문제 ${i + 1}</span><span>${r ? esc(r.name) : ''}</span><span>${r ? sec(r.ms) + '초' : ''}</span></li>`;
  }).join(''));
  setHTML($('rank'), rankRows(list, 8));
}

onValue(ref(db, 'state'), (s) => { state = s.val(); render(); });
onValue(ref(db, 'rounds'), (s) => { rounds = s.val() || {}; render(); });
onValue(ref(db, 'players'), (s) => { players = s.val() || {}; render(); });
setInterval(() => { if (state && state.phase === 'playing') render(); }, 100);

// ================= 스크린에서 바로 진행 (진행 모드) =================
let pw = sessionStorage.getItem('tg_admin') || '';
let armedNext = 0;
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
async function act(label, fn) {
  try { await fn(); } catch (err) { console.error(err); toast(label + ' 실패: 인터넷 연결을 확인해 주세요'); }
}
function cur() { return state && typeof state.q === 'number' ? state.q : -1; }

function doNext() {
  const phase = state ? state.phase : 'lobby';
  const q = cur();
  if (phase === 'done') { toast('최종 결과 화면입니다. 대기 화면으로 가려면 L'); return; }
  if (q < 0) return act('시작', () => startQuestion(pw, 0));
  if (q + 1 >= SENTENCES.length) { toast('마지막 문제예요. 최종 결과는 F 또는 🏆 버튼'); return; }
  if (phase === 'playing' && !roundRecord(rounds[qk(q)]) && Date.now() - armedNext > 3000) {
    armedNext = Date.now();
    toast('아직 1등이 없어요. 한 번 더 누르면 다음 문제로 넘어가요');
    return;
  }
  armedNext = 0;
  act('다음 문제', () => startQuestion(pw, q + 1));
}
function doRetry() {
  const q = cur();
  if (q < 0) return;
  act('다시 출제', () => startQuestion(pw, q));
  toast(`${q + 1}번 문제를 다시 출제했어요`);
}
function doDone() { act('최종 결과', () => adminWrite(pw, { state: { ...(state || {}), phase: 'done' } })); }
function doLobby() { act('대기 화면', () => adminWrite(pw, { state: { ...(state || {}), phase: 'lobby' } })); }

function renderCtl() {
  if (!pw) return;
  const phase = state ? state.phase : 'lobby';
  const q = cur();
  $('ctlStatus').textContent = q < 0 ? '시작 전' : phase === 'done' ? '최종 결과' : phase === 'lobby' ? `대기 (${q + 1}번까지 진행)` : `문제 ${q + 1} / ${SENTENCES.length}`;
  $('cNext').textContent = q < 0 ? '▶ 시작' : '다음 문제 →';
}

function enterCtl() {
  document.body.classList.add('ctl');
  $('ctlLogin').hidden = true;
  $('ctlBar').hidden = false;
  renderCtl();
  wake();
}
$('gear').onclick = () => {
  if (pw) { document.body.classList.toggle('ctl'); wake(); return; }
  $('ctlLogin').hidden = false;
  $('ctlPw').value = '';
  $('ctlPw').focus();
};
$('ctlCancel').onclick = () => { $('ctlLogin').hidden = true; };
$('ctlForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = $('ctlPw').value;
  if ((await sha256(t)) !== PW_HASH) { $('ctlMsg').textContent = '비밀번호가 틀렸어요'; return; }
  pw = t;
  try { await adminWrite(pw, {}); } catch { $('ctlMsg').textContent = '서버 확인 실패. 인터넷 연결을 확인해 주세요'; pw = ''; return; }
  sessionStorage.setItem('tg_admin', pw);
  enterCtl();
});
$('cNext').onclick = doNext;
$('cRetry').onclick = doRetry;
$('cDone').onclick = doDone;
$('cLobby').onclick = doLobby;
$('cHide').onclick = () => { document.body.classList.remove('ctl'); };

// 마우스를 움직일 때만 진행 막대 보이기
let idle = null;
function wake() {
  document.body.classList.add('awake');
  clearTimeout(idle);
  idle = setTimeout(() => document.body.classList.remove('awake'), 2500);
}
document.addEventListener('mousemove', wake);

// 키보드 / 발표용 리모컨
document.addEventListener('keydown', (e) => {
  if (!pw || !document.body.classList.contains('ctl') || e.target.tagName === 'INPUT') return;
  const k = e.key;
  if (k === ' ' || k === 'ArrowRight' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); doNext(); }
  else if (k === 'r' || k === 'R' || k === 'ㄱ') doRetry();
  else if (k === 'f' || k === 'F' || k === 'ㄹ') doDone();
  else if (k === 'l' || k === 'L' || k === 'ㅣ') doLobby();
});

setInterval(renderCtl, 300);
if (pw) sha256(pw).then((h) => (h === PW_HASH ? enterCtl() : (pw = '')));
