import { initializeApp } from 'firebase/app';
import { getDatabase, ref, onValue, update, serverTimestamp } from 'firebase/database';

export const COURSE = '기초통계와 실험계획법';
export const DB_URL = globalThis.TG_DB_URL || 'https://typing-game-8994e-default-rtdb.asia-southeast1.firebasedatabase.app';
export const COUNTDOWN_MS = 3000;

export const SENTENCES = [
  '아는 것이 힘이다',
  '천 리 길도 한 걸음부터',
  '구슬이 서 말이라도 꿰어야 보배',
  '배우고 때때로 익히면 또한 기쁘지 아니한가',
  '세 사람이 길을 가면 반드시 나의 스승이 있다',
  '아는 것을 안다 하고 모르는 것을 모른다 하는 것이 아는 것이다',
  '교육 중에는 휴대폰을 무음으로 바꿔 주세요',
  '교육 중 업무는 최대한 지양하고 강의에 집중해 주세요',
  '모르는 내용은 강사님께 적극적으로 질문해 주세요',
  '교육 내용이 어려워도 포기하지 말고 끝까지 함께해 주세요',
];

export const app = initializeApp({ databaseURL: DB_URL });
export const db = getDatabase(app);
export { ref, onValue, update, serverTimestamp };

// 서버 시계와 내 폰 시계의 차이 (카운트다운을 모두 같은 순간에 끝내기 위함)
let offset = 0;
onValue(ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
export const serverNow = () => Date.now() + offset;

export const qk = (i) => 'q' + i;
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sec = (ms) => (ms / 1000).toFixed(2);

// ---- 설정(과정명 · 문장) : 스크린 설정 메뉴에서 바꿀 수 있음 ----
export const cfg = { title: COURSE, sentences: SENTENCES };
export function watchConfig(cb) {
  onValue(ref(db, 'config'), (s) => {
    const v = s.val() || {};
    cfg.title = v.title || COURSE;
    cfg.sentences = Array.isArray(v.sentences) && v.sentences.length ? v.sentences : SENTENCES;
    cb && cb();
  });
}

// 등수별 점수: 1등 10점, 2등 9점 … 10등 1점, 그 뒤도 정답이면 1점
export const points = (rank) => Math.max(11 - rank, 1);

// 한 문제의 정답자 목록 (빨리 낸 순서, 같은 시각이면 같은 등수)
export function roundSubs(round, players) {
  if (!round || !round.startAt || !round.sub) return [];
  const base = round.startAt + COUNTDOWN_MS;
  const list = Object.entries(round.sub)
    .map(([pid, v]) => ({ pid, at: v.at, ms: v.at - base, name: (players && players[pid] && players[pid].name) || '(나간 분)' }))
    .sort((a, b) => a.at - b.at || (a.pid < b.pid ? -1 : 1));
  let rank = 0;
  list.forEach((p, i) => {
    if (!i || list[i - 1].at !== p.at) rank = i + 1;
    p.rank = rank;
    p.pts = points(rank);
  });
  return list;
}

// 누적 순위: 점수 합계 높은 순 → 같으면 정답 기록 합계가 빠른 순
export function ranking(rounds, players) {
  const map = {};
  for (const key of Object.keys(rounds || {})) {
    for (const r of roundSubs(rounds[key], players)) {
      const p = (map[r.pid] ||= { pid: r.pid, name: r.name, pts: 0, solved: 0, firsts: 0, total: 0 });
      p.pts += r.pts;
      p.solved += 1;
      p.total += r.ms;
      if (r.rank === 1) p.firsts += 1;
    }
  }
  const list = Object.values(map).sort((a, b) => b.pts - a.pts || a.total - b.total);
  let rank = 0;
  list.forEach((p, i) => {
    const prev = list[i - 1];
    if (!prev || prev.pts !== p.pts || prev.total !== p.total) rank = i + 1;
    p.rank = rank;
  });
  return list;
}

// 내용이 바뀔 때만 다시 그리기 (애니메이션이 반복 재생되지 않도록)
export function setHTML(el, html) {
  if (el._h !== html) { el.innerHTML = html; el._h = html; }
}

// 이름 첫 글자로 만든 동그란 아이콘
const PALETTE = [['#e8f3ff', '#3182f6'], ['#e5f8ee', '#00a661'], ['#fff3e0', '#f08c00'], ['#ffeef0', '#f04452'], ['#f1ecff', '#7c4dff'], ['#e3f8fb', '#0aa5b8'], ['#fdeef7', '#e0428e']];
export function avatar(name, cls = '') {
  const s = String(name || '?');
  let h = 0;
  for (const c of s.replace(/\(\d+\)$/, '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [bg, fg] = PALETTE[h % PALETTE.length];
  return `<span class="av ${cls}" style="background:${bg};color:${fg}">${esc(s.trim()[0] || '?')}</span>`;
}
export const medal = (rank) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[rank] || `<span class="rk">${rank}</span>`);

// ---- 진행(관리자) 공통 ----
export const PW_HASH = '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4';
export async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}
// 비밀번호 확인값(lock)을 같은 순간에 함께 써야 서버가 받아들임
export const adminWrite = (pw, changes) => update(ref(db), { ...changes, ['lock/' + pw]: serverTimestamp() });
export const startQuestion = (pw, i) => adminWrite(pw, {
  state: { phase: 'playing', q: i, startAt: serverTimestamp() },
  [`rounds/${qk(i)}`]: { startAt: serverTimestamp() },
});
