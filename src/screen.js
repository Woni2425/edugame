import { ref } from 'firebase/database';
import qrcode from 'qrcode-generator';
import { db, onValue, serverNow, SENTENCES, COUNTDOWN_MS, COURSE, qk, $, esc, sec, roundRecord, ranking, setHTML, avatar, medal } from './common.js';

let state = null, rounds = {}, players = {};
const joinUrl = location.origin + '/';

for (const el of document.querySelectorAll('.course')) el.textContent = COURSE;
for (const el of document.querySelectorAll('.joinUrl')) el.textContent = joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');

const qr = qrcode(0, 'M');
qr.addData(joinUrl);
qr.make();
for (const el of document.querySelectorAll('.qr')) el.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 1, scalable: true });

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
