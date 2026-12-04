import { ref } from 'firebase/database';
import qrcode from 'qrcode-generator';
import { db, onValue, serverNow, SENTENCES, COUNTDOWN_MS, COURSE, qk, $, esc, sec, roundRecord, ranking } from './common.js';

let state = null, rounds = {}, players = {};
const joinUrl = location.origin + '/';

for (const el of document.querySelectorAll('.course')) el.textContent = COURSE;
for (const el of document.querySelectorAll('.joinUrl')) el.textContent = joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');

const qr = qrcode(0, 'M');
qr.addData(joinUrl);
qr.make();
for (const el of document.querySelectorAll('.qr')) el.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });

function show(id) {
  for (const el of document.querySelectorAll('.view')) el.hidden = el.id !== id;
}

function rankRows(list, limit) {
  if (!list.length) return '<tr><td colspan="4" class="empty">아직 1등이 없습니다</td></tr>';
  return list.slice(0, limit).map((p) =>
    `<tr class="r${p.rank}"><td>${p.rank}</td><td>${esc(p.name)}</td><td>${p.wins}승</td><td>${sec(p.total)}초</td></tr>`).join('');
}

function render() {
  const n = Object.keys(players).length;
  for (const el of document.querySelectorAll('.count')) el.textContent = n;
  const phase = state ? state.phase : 'lobby';
  const list = ranking(rounds, players);

  if (phase === 'done') {
    show('vDone');
    $('finalRank').innerHTML = rankRows(list, 15);
    return;
  }
  if (phase !== 'playing') {
    show('vLobby');
    const names = Object.values(players).sort((a, b) => (b.joinedAt || 0) - (a.joinedAt || 0)).map((p) => p.name);
    $('names').innerHTML = names.map((x) => `<span>${esc(x)}</span>`).join('');
    return;
  }

  show('vPlay');
  const q = state.q;
  const round = rounds[qk(q)] || {};
  $('qNo').textContent = `문제 ${q + 1} / ${SENTENCES.length}`;
  const left = (round.startAt || 0) + COUNTDOWN_MS - serverNow();
  const rec = roundRecord(round);
  if (!round.startAt || left > 0) {
    $('sentence').className = 'sentence countdown';
    $('sentence').textContent = round.startAt ? Math.ceil(left / 1000) : '…';
  } else {
    $('sentence').className = 'sentence';
    $('sentence').textContent = SENTENCES[q];
  }
  $('winner').innerHTML = rec
    ? `<span class="label">1등</span><b>${esc(rec.name)}</b><span class="time">${sec(rec.ms)}초</span>`
    : (!round.startAt || left > 0 ? '<span class="label">준비</span>' : '<span class="label">입력 중…</span>');
  $('winner').className = rec ? 'winner done' : 'winner';
  $('history').innerHTML = SENTENCES.map((s, i) => {
    const r = roundRecord(rounds[qk(i)]);
    return `<li class="${i === q ? 'now' : ''}"><span>${i + 1}</span><span>${r ? esc(r.name) : '-'}</span><span>${r ? sec(r.ms) + '초' : ''}</span></li>`;
  }).join('');
  $('rank').innerHTML = rankRows(list, 10);
}

onValue(ref(db, 'state'), (s) => { state = s.val(); render(); });
onValue(ref(db, 'rounds'), (s) => { rounds = s.val() || {}; render(); });
onValue(ref(db, 'players'), (s) => { players = s.val() || {}; render(); });
setInterval(() => { if (state && state.phase === 'playing') render(); }, 100);
