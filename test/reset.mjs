import { initializeApp, deleteApp } from 'firebase/app';
import { getDatabase, ref, update, serverTimestamp } from 'firebase/database';
const a = initializeApp({ databaseURL: 'https://typing-game-8994e-default-rtdb.asia-southeast1.firebasedatabase.app' });
await update(ref(getDatabase(a)), { state: { phase: 'lobby' }, players: null, names: null, rounds: null, 'lock/1234': serverTimestamp() });
console.log('reset ok'); await deleteApp(a); process.exit(0);
