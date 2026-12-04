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

// 문제별 1등 기록(초)
export function roundRecord(round, state) {
  const w = round && round.winner;
  if (!w || !round.startAt) return null;
  return { ...w, ms: w.at - (round.startAt + COUNTDOWN_MS) };
}

// 누적 순위: 1등 횟수 많은 순 → 같으면 1등 기록 합계가 빠른 순
export function ranking(rounds, players) {
  const map = {};
  for (const key of Object.keys(rounds || {})) {
    const r = roundRecord(rounds[key]);
    if (!r) continue;
    const p = (map[r.pid] ||= { pid: r.pid, name: (players && players[r.pid] && players[r.pid].name) || r.name, wins: 0, total: 0 });
    p.wins += 1;
    p.total += r.ms;
  }
  const list = Object.values(map).sort((a, b) => b.wins - a.wins || a.total - b.total);
  let rank = 0;
  list.forEach((p, i) => {
    const prev = list[i - 1];
    if (!prev || prev.wins !== p.wins || prev.total !== p.total) rank = i + 1;
    p.rank = rank;
  });
  return list;
}
