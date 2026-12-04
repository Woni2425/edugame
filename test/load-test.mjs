// 40명 동시 접속 시뮬레이션 + 보안 규칙 시험
// 사용: node test/load-test.mjs <databaseURL>
import { initializeApp, deleteApp } from 'firebase/app';
import { getDatabase, ref, set, get, update, runTransaction, serverTimestamp, onValue } from 'firebase/database';

const URL = process.argv[2];
const ADMIN_PW = process.argv[3] || '1234';
const N = 40;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (ok, msg) => { ok ? pass++ : fail++; console.log((ok ? '  OK  ' : '  FAIL') + ' ' + msg); };
const denied = async (p) => { try { await p; return false; } catch (e) { return /permission|denied/i.test(e.message); } };

const apps = [];
const mk = (name) => { const a = initializeApp({ databaseURL: URL }, name); apps.push(a); return getDatabase(a); };
const admin = mk('admin');
const adminWrite = (c, pw = ADMIN_PW) => update(ref(admin), { ...c, ['lock/' + pw]: serverTimestamp() });

console.log('[1] 초기화');
await adminWrite({ state: { phase: 'lobby' }, players: null, names: null, rounds: null });
check(true, '관리자 초기화 성공');

console.log('[2] 보안: 관리자 비밀번호 없이 / 틀린 비밀번호로 조작');
const hacker = mk('hacker');
check(await denied(set(ref(hacker, 'state'), { phase: 'done' })), '비밀번호 없이 상태 변경 → 거부');
check(await denied(update(ref(hacker), { state: { phase: 'done' }, 'lock/0000': serverTimestamp() })), '틀린 비밀번호(0000)로 변경 → 거부');
check(await denied(set(ref(hacker, 'players'), null)), '참가자 전체 삭제 → 거부');
check(await denied(get(ref(hacker, 'lock'))), '비밀번호 저장 위치 읽기 → 거부');

console.log(`[3] ${N}명 동시 입장 (그중 5명은 같은 이름 "김철수")`);
const players = [];
for (let i = 0; i < N; i++) players.push({ i, db: mk('p' + i), pid: 'pid' + i, raw: i < 5 ? '김철수' : '교육생' + i });
const t0 = Date.now();
await Promise.all(players.map(async (p) => {
  const r = await runTransaction(ref(p.db, 'names/' + p.raw), (n) => (n || 0) + 1);
  const c = r.snapshot.val();
  p.name = c > 1 ? `${p.raw}(${c})` : p.raw;
  await set(ref(p.db, 'players/' + p.pid), { name: p.name, joinedAt: serverTimestamp() });
}));
console.log(`     입장 소요: ${Date.now() - t0}ms`);
const all = (await get(ref(admin, 'players'))).val();
check(Object.keys(all).length === N, `접속 인원 ${Object.keys(all).length}명`);
const kim = players.filter((p) => p.raw === '김철수').map((p) => p.name).sort();
check(new Set(kim).size === 5, '동명이인 구분: ' + kim.join(', '));
check(await denied(set(ref(hacker, 'players/pid3'), { name: '사칭', joinedAt: serverTimestamp() })), '다른 사람 이름 덮어쓰기 → 거부');

// 모두가 상태를 실시간으로 받고 있는지
const seen = new Array(N).fill(null);
players.forEach((p, k) => onValue(ref(p.db, 'state'), (s) => { seen[k] = s.val(); }));

const wins = {};
for (let q = 0; q < 10; q++) {
  console.log(`[4-${q + 1}] 문제 ${q + 1}: ${N}명이 거의 동시에 정답 제출`);
  await adminWrite({ state: { phase: 'playing', q, startAt: serverTimestamp() }, [`rounds/q${q}`]: { startAt: serverTimestamp() } });
  await sleep(300);
  check(seen.every((s) => s && s.phase === 'playing' && s.q === q), `${N}명 모두 문제 ${q + 1} 수신`);
  if (q === 0) check(await denied(set(ref(players[0].db, 'rounds/q0/winner'), { pid: 'pid0', name: 'x', at: serverTimestamp() })), '카운트다운(3초) 전 제출 → 거부');
  await sleep(3000);
  const results = await Promise.all(players.map(async (p) => {
    await sleep(Math.random() * 30); // 0~30ms 사이에 몰려서 제출
    try {
      const r = await runTransaction(ref(p.db, `rounds/q${q}/winner`), (cur) => (cur ? undefined : { pid: p.pid, name: p.name, at: serverTimestamp() }));
      return r.committed ? p.pid : null;
    } catch { return null; }
  }));
  const winners = results.filter(Boolean);
  const w = (await get(ref(admin, `rounds/q${q}`))).val();
  check(winners.length === 1 && w.winner.pid === winners[0], `1등은 딱 1명: ${w.winner.name} (${((w.winner.at - w.startAt - 3000) / 1000).toFixed(2)}초)`);
  wins[w.winner.pid] = (wins[w.winner.pid] || 0) + 1;
  check(await denied(set(ref(players[5].db, `rounds/q${q}/winner`), { pid: 'pid5', name: '교육생5', at: serverTimestamp() })), '1등 기록 덮어쓰기 → 거부');
}

console.log('[5] 최종 결과 / 초기화');
await adminWrite({ state: { phase: 'done', q: 9 } });
await sleep(300);
check(seen.every((s) => s && s.phase === 'done'), '모든 폰에 최종 결과 전환');
console.log('     1등 횟수:', Object.entries(wins).map(([k, v]) => `${k}=${v}`).join(' '));
await adminWrite({ state: { phase: 'lobby' }, players: null, names: null, rounds: null });
check(!(await get(ref(admin, 'players'))).exists(), '초기화 후 참가자 0명');

console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
await Promise.all(apps.map((a) => deleteApp(a)));
process.exit(fail ? 1 : 0);
