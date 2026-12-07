import { ref } from 'firebase/database';
import { SITE_URL, QR_SVG } from './qr.gen.js';
import { db, onValue, serverNow, cfg, watchConfig, COUNTDOWN_MS, qk, $, esc, sec, roundSubs, ranking, setHTML, avatar, medal, PW_HASH, sha256, adminWrite, startQuestion } from './common.js';
import * as sound from './sound.js';

let state = null, rounds = {}, players = {};
const joinUrl = SITE_URL;

for (const el of document.querySelectorAll('.joinUrl')) el.textContent = joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');

for (const el of document.querySelectorAll('.qr')) el.innerHTML = QR_SVG;

function show(id) {
  for (const el of document.querySelectorAll('.view')) el.hidden = el.id !== id;
}

function rankRows(list, limit) {
  if (!list.length) return '<div class="empty">아직 정답자가 없어요</div>';
  return list.slice(0, limit).map((p) =>
    `<div class="row${p.rank === 1 ? ' top' : ''}"><span class="md">${medal(p.rank)}</span>${avatar(p.name)}<span class="nm">${esc(p.name)}</span><span class="w">${p.pts}점</span><span class="t">${p.solved}문제</span></div>`).join('');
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

// 정답자 카드를 하나씩 추가 (새로 들어온 사람만 튀어나오고 효과음)
let subsKey = null, subsShown = new Map();
function renderSubs(key, subs, counting) {
  const box = $('subs');
  if (subsKey !== key) { subsKey = key; subsShown = new Map(); box.innerHTML = ''; box.classList.remove('tight', 'tighter'); }
  if (!subs.length) {
    if (!box.firstChild || !box.firstChild.classList.contains('wait')) box.innerHTML = `<div class="wait">${counting ? '잠시 후 문장이 나와요' : '<span class="dot"></span> 모두 입력 중… 첫 정답자는 누구일까요?'}</div>`;
    else box.firstChild.innerHTML = counting ? '잠시 후 문장이 나와요' : '<span class="dot"></span> 모두 입력 중… 첫 정답자는 누구일까요?';
    return;
  }
  if (box.firstChild && box.firstChild.classList.contains('wait')) box.innerHTML = '';
  let fresh = 0;
  for (const p of subs) {
    let el = subsShown.get(p.pid);
    if (!el) {
      el = document.createElement('div');
      box.appendChild(el);
      subsShown.set(p.pid, el);
      fresh = Math.max(fresh, p.rank);
      el.className = 'sub pop' + (p.rank <= 3 ? ' big r' + p.rank : '');
    }
    const html = p.rank <= 3
      ? `<span class="md">${medal(p.rank)}</span>${avatar(p.name)}<span class="nm">${esc(p.name)}</span><span class="t">${sec(p.ms)}초</span><span class="pt">+${p.pts}</span>`
      : `<span class="md">${p.rank}</span><span class="nm">${esc(p.name)}</span><span class="pt">+${p.pts}</span>`;
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }
  if (box.scrollHeight > box.clientHeight + 2) box.classList.add(box.classList.contains('tight') ? 'tighter' : 'tight');
  if (fresh && subsInit) fresh === 1 ? sound.first() : sound.blip(subs.length);
}
let subsInit = false;

let lastCount = null;
function render() {
  const n = Object.keys(players).length;
  for (const el of document.querySelectorAll('.count')) el.textContent = n;
  for (const el of document.querySelectorAll('.course')) el.textContent = cfg.title;
  const phase = state ? state.phase : 'lobby';
  const list = ranking(rounds, players);
  const N = cfg.sentences.length;

  if (phase === 'done') {
    sound.mode('lobby');
    if ($('vDone').hidden) sound.fanfare();
    show('vDone');
    setHTML($('finalRank'), rankRows(list, 12));
    const by = (r) => list.find((p) => p.rank === r);
    setHTML($('podium'), [2, 1, 3].map((r) => {
      const p = by(r);
      return p
        ? `<div class="pd p${r}"><span class="md">${medal(r)}</span>${avatar(p.name)}<span class="nm">${esc(p.name)}</span><span class="sc">${p.pts}점 · 1등 ${p.firsts}회</span><div class="bar">${r}</div></div>`
        : `<div class="pd p${r}"><div class="bar">${r}</div></div>`;
    }).join(''));
    return;
  }
  if (phase !== 'playing') {
    sound.mode('lobby');
    show('vLobby');
    renderNames();
    return;
  }

  show('vPlay');
  const q = state.q;
  const round = rounds[qk(q)] || {};
  $('qNo').textContent = `문제 ${q + 1} / ${N}`;
  const left = (round.startAt || 0) + COUNTDOWN_MS - serverNow();
  const counting = !round.startAt || left > 0;
  const c = round.startAt ? Math.ceil(left / 1000) : 0;
  if (counting) { sound.mode('count'); if (c !== lastCount && c > 0) sound.tick(c); }
  else { if (lastCount === 1) sound.go(); sound.mode('play'); }
  lastCount = counting ? c : 0;
  const sentenceHtml = counting ? `<span class="pop">${round.startAt ? c : '…'}</span>` : `<span class="up">${esc(cfg.sentences[q] || '')}</span>`;
  $('sentence').className = counting ? 'sentence countdown' : 'sentence';
  setHTML($('sentence'), sentenceHtml);

  const subs = roundSubs(round, players);
  const all = n > 0 && subs.length >= n;
  setHTML($('progress'), `<div class="pTxt">${all ? '🎉 모두 정답!' : '정답'} <b>${subs.length}</b> / ${n}명</div><div class="pBar"><i style="width:${n ? Math.min(100, subs.length / n * 100) : 0}%"></i></div>`);
  renderSubs(qk(q) + ':' + round.startAt, subs, counting);
  subsInit = true;
  setHTML($('rank'), rankRows(list, 10));
}

onValue(ref(db, 'state'), (s) => { state = s.val(); render(); });
onValue(ref(db, 'rounds'), (s) => { rounds = s.val() || {}; render(); });
onValue(ref(db, 'players'), (s) => { players = s.val() || {}; render(); renderSet(); });
watchConfig(() => { render(); renderSet(); });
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
  if (q + 1 >= cfg.sentences.length) { toast('마지막 문제예요. 최종 결과는 F 또는 🏆 버튼'); return; }
  if (phase === 'playing' && !roundSubs(rounds[qk(q)], players).length && Date.now() - armedNext > 3000) {
    armedNext = Date.now();
    toast('아직 정답자가 없어요. 한 번 더 누르면 다음 문제로 넘어가요');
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
  $('ctlStatus').textContent = q < 0 ? '시작 전' : phase === 'done' ? '최종 결과' : phase === 'lobby' ? `대기 (${q + 1}번까지 진행)` : `문제 ${q + 1} / ${cfg.sentences.length}`;
  $('cNext').textContent = q < 0 ? '▶ 시작' : '다음 문제 →';
  $('cMusic').textContent = sound.isOn() ? '🎵 음악 끄기' : '🔇 음악 켜기';
}

function enterCtl() {
  document.body.classList.add('ctl');
  $('ctlLogin').hidden = true;
  $('ctlBar').hidden = false;
  renderCtl();
  wake();
}
$('gear').onclick = () => {
  if (pw) { document.body.classList.add('ctl'); openSet(); return; }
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
$('cSet').onclick = () => openSet();
$('cMusic').onclick = () => toggleMusic();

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
  if (e.key === 'Escape') { $('setPanel').hidden = true; return; }
  if (!pw || !document.body.classList.contains('ctl') || !$('setPanel').hidden || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key;
  if (k === ' ' || k === 'ArrowRight' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); doNext(); }
  else if (k === 'r' || k === 'R' || k === 'ㄱ') doRetry();
  else if (k === 'f' || k === 'F' || k === 'ㄹ') doDone();
  else if (k === 'l' || k === 'L' || k === 'ㅣ') doLobby();
  else if (k === 'm' || k === 'M' || k === 'ㅡ') toggleMusic();
});

setInterval(renderCtl, 300);
if (pw) sha256(pw).then((h) => (h === PW_HASH ? enterCtl() : (pw = '')));

// ================= 음악 =================
function toggleMusic() {
  sound.setOn(!sound.isOn());
  toast(sound.isOn() ? '🎵 음악을 켰어요' : '🔇 음악을 껐어요');
  renderCtl(); renderSet();
}
// 브라우저는 화면을 한 번 누른 뒤에만 소리를 낼 수 있음
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => sound.unlock(), true);

// ================= 설정 메뉴 =================
let tab = 'play';
function openSet(t) {
  if (t) tab = t;
  $('setPanel').hidden = false;
  renderSet(true);
}
$('setClose').onclick = () => { $('setPanel').hidden = true; };
$('setPanel').addEventListener('click', (e) => { if (e.target === $('setPanel')) $('setPanel').hidden = true; });
for (const b of document.querySelectorAll('#setTabs button')) b.onclick = () => { tab = b.dataset.t; renderSet(true); };

function renderSet(fill) {
  if ($('setPanel').hidden) return;
  for (const b of document.querySelectorAll('#setTabs button')) b.classList.toggle('on', b.dataset.t === tab);
  for (const p of document.querySelectorAll('.setPage')) p.hidden = p.id !== 'set_' + tab;
  const q = cur(), phase = state ? state.phase : 'lobby';
  const n = Object.keys(players).length;
  if (tab === 'play') {
    setHTML($('qList'), cfg.sentences.map((t, i) => {
      const cnt = roundSubs(rounds[qk(i)], players).length;
      const now = phase === 'playing' && q === i;
      return `<div class="qi${now ? ' now' : ''}"><span class="no">${i + 1}</span><span class="tx">${esc(t)}</span><span class="st">${now ? '진행 중 · ' : ''}${rounds[qk(i)] ? `정답 ${cnt}명` : ''}</span><button data-q="${i}" class="${now ? 'ghost' : ''}">${rounds[qk(i)] ? '다시 출제' : '출제'}</button></div>`;
    }).join(''));
  }
  if (tab === 'people') {
    $('pplN').textContent = n;
    const list = Object.entries(players).sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0));
    setHTML($('pplList'), list.length ? list.map(([id, p]) => `<div class="pp">${avatar(p.name)}<span>${esc(p.name)}</span><button class="x" data-del="${id}" title="내보내기">✕</button></div>`).join('') : '<div class="empty">아직 입장한 사람이 없어요</div>');
  }
  if (tab === 'text' && fill) {
    $('cfgTitle').value = cfg.title;
    $('cfgSent').value = cfg.sentences.join('\n');
    $('cfgMsg').textContent = '';
  }
  if (tab === 'sound') {
    $('sOn').checked = sound.isOn();
    $('sFx').checked = sound.fxOn();
    $('sVol').value = Math.round(sound.vol() * 100);
  }
}
$('qList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-q]');
  if (!b) return;
  const i = +b.dataset.q;
  act('출제', () => startQuestion(pw, i));
  $('setPanel').hidden = true;
  toast(`${i + 1}번 문제를 출제했어요`);
});
$('sLobby').onclick = () => { doLobby(); $('setPanel').hidden = true; };
$('sDone').onclick = () => { doDone(); $('setPanel').hidden = true; };
$('pplList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-del]');
  if (!b) return;
  const p = players[b.dataset.del];
  if (!p || !confirm(`${p.name}님을 내보낼까요?`)) return;
  act('내보내기', () => adminWrite(pw, { ['players/' + b.dataset.del]: null }));
});
$('resetScore').onclick = () => {
  if (!confirm('참석자는 그대로 두고 점수(모든 문제 기록)만 지울까요?')) return;
  act('점수 초기화', () => adminWrite(pw, { rounds: null, state: { phase: 'lobby' } }));
  toast('점수를 초기화했어요');
};
$('resetAll').onclick = () => {
  if (!confirm('참석자와 점수를 모두 지울까요?\n교육생들은 다시 QR로 입장해야 해요.')) return;
  act('전체 초기화', () => adminWrite(pw, { players: null, names: null, rounds: null, state: { phase: 'lobby' } }));
  toast('전체 초기화했어요');
};
$('set_text').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('cfgTitle').value.trim();
  const sentences = $('cfgSent').value.split('\n').map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!sentences.length) { $('cfgMsg').textContent = '문장을 한 줄에 하나씩 1개 이상 입력해 주세요'; return; }
  if (sentences.some((t) => t.length > 80)) { $('cfgMsg').textContent = '문장은 80자 이내로 입력해 주세요'; return; }
  act('저장', async () => { await adminWrite(pw, { config: { title: title || null, sentences } }); $('cfgMsg').textContent = `저장했어요 (문장 ${sentences.length}개)`; });
});
$('cfgDefault').onclick = () => {
  if (!confirm('과정명과 문장을 처음 기본값으로 되돌릴까요?')) return;
  act('되돌리기', async () => { await adminWrite(pw, { config: null }); renderSet(true); });
};
$('sOn').onchange = () => { sound.setOn($('sOn').checked); renderCtl(); };
$('sFx').onchange = () => sound.setFx($('sFx').checked);
$('sVol').oninput = () => sound.setVol($('sVol').value / 100);
$('sTest').onclick = () => { sound.unlock(); sound.first(); };
