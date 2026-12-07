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

check(await denied(update(ref(hacker), { config: { title: 'x' } })), '설정(문장) 변경 → 거부');
check(await denied(set(ref(hacker, 'players/pid3'), null)), '다른 사람 내보내기 → 거부');

const firsts = {};
for (let q = 0; q < 10; q++) {
  console.log(`[4-${q + 1}] 문제 ${q + 1}: ${N}명이 거의 동시에 정답 제출`);
  await adminWrite({ state: { phase: 'playing', q, startAt: serverTimestamp() }, [`rounds/q${q}`]: { startAt: serverTimestamp() } });
  await sleep(300);
  check(seen.every((s) => s && s.phase === 'playing' && s.q === q), `${N}명 모두 문제 ${q + 1} 수신`);
  if (q === 0) check(await denied(set(ref(players[0].db, 'rounds/q0/sub/pid0'), { at: serverTimestamp() })), '카운트다운(3초) 전 제출 → 거부');
  await sleep(3000);
  const ok = await Promise.all(players.map(async (p) => {
    await sleep(Math.random() * 30); // 0~30ms 사이에 몰려서 제출
    try { await set(ref(p.db, `rounds/q${q}/sub/${p.pid}`), { at: serverTimestamp() }); return true; } catch { return false; }
  }));
  const r = (await get(ref(admin, `rounds/q${q}`))).val();
  const subs = Object.entries(r.sub || {}).sort((a, b) => a[1].at - b[1].at);
  check(ok.every(Boolean) && subs.length === N, `정답 ${subs.length}명 모두 기록 · 1등 ${subs[0][0]} (${((subs[0][1].at - r.startAt - 3000) / 1000).toFixed(2)}초) · 꼴찌 ${((subs[N - 1][1].at - r.startAt - 3000) / 1000).toFixed(2)}초`);
  firsts[subs[0][0]] = (firsts[subs[0][0]] || 0) + 1;
  check(await denied(set(ref(players[5].db, `rounds/q${q}/sub/pid5`), { at: serverTimestamp() })), '이미 낸 기록 다시 쓰기(시간 줄이기) → 거부');
  check(await denied(set(ref(hacker, `rounds/q${q}/sub/ghost`), { at: serverTimestamp() })), '입장 안 한 사람 기록 → 거부');
  if (q > 0) check(await denied(set(ref(players[1].db, `rounds/q${q - 1}/sub/pid1x`), { at: serverTimestamp() })), '지난 문제에 기록 → 거부');
}

console.log('[5] 최종 결과 / 초기화');
await adminWrite({ state: { phase: 'done', q: 9 } });
await sleep(300);
check(seen.every((s) => s && s.phase === 'done'), '모든 폰에 최종 결과 전환');
console.log('     1등 횟수:', Object.entries(firsts).map(([k, v]) => `${k}=${v}`).join(' '));
await adminWrite({ state: { phase: 'lobby' }, players: null, names: null, rounds: null });
check(!(await get(ref(admin, 'players'))).exists(), '초기화 후 참가자 0명');

console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
await Promise.all(apps.map((a) => deleteApp(a)));
process.exit(fail ? 1 : 0);
