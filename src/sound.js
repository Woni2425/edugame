// 배경음악 · 효과음 (브라우저에서 직접 만들어 재생 · 음원 파일 없음 · 저작권 걱정 없음)
const LS = localStorage;
let on = LS.getItem('tg_music') !== '0';
let fx = LS.getItem('tg_fx') !== '0';
let volume = LS.getItem('tg_vol') === null ? 0.6 : +LS.getItem('tg_vol');
let ctx = null, master, music, fxBus, noise;
let mode_ = 'lobby', step = 0, nextT = 0;

export const isOn = () => on;
export const fxOn = () => fx;
export const vol = () => volume;
export function setOn(v) { on = v; LS.setItem('tg_music', v ? '1' : '0'); unlock(); applyMusic(); }
export function setFx(v) { fx = v; LS.setItem('tg_fx', v ? '1' : '0'); }
export function setVol(v) { volume = v; LS.setItem('tg_vol', String(v)); if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); }

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = volume;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    music = ctx.createGain(); music.gain.value = 0; music.connect(master);
    fxBus = ctx.createGain(); fxBus.gain.value = 0.9; fxBus.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    nextT = ctx.currentTime + 0.1;
    setInterval(pump, 25);
  }
  if (ctx.state === 'suspended') ctx.resume();
  applyMusic();
}

export function mode(m) {
  if (m === mode_) return;
  const was = mode_;
  mode_ = m;
  if (!(was === 'count' && m === 'play')) step = 0; // 카운트다운 → 문제는 박자를 이어감
  applyMusic();
}
function applyMusic() {
  if (!ctx) return;
  const g = on ? (mode_ === 'count' ? 0.55 : mode_ === 'play' ? 0.75 : 0.65) : 0;
  music.gain.setTargetAtTime(g, ctx.currentTime, 0.25);
}

// ---------- 소리 재료 ----------
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
function tone(out, t, midi, dur, { type = 'sine', gain = 0.1, attack = 0.005, cut = 0, q = 1 } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = hz(midi);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (cut) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = q; o.connect(f); node = f; }
  node.connect(g); g.connect(out);
  o.start(t); o.stop(t + dur + 0.05);
}
function kick(t, gain = 0.8, out = music) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3);
}
function hiss(out, t, dur, gain, freq, type = 'highpass') {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}

// ---------- 배경음악 ----------
// 대기: 잔잔하고 밝은 분위기 (C - Am - F - G)
const LOBBY = { bpm: 100, roots: [48, 45, 41, 43], ch: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]] };
// 문제 진행: 빠르고 긴장감 있는 분위기 (Am - F - C - G)
const PLAY = { bpm: 132, roots: [45, 41, 48, 43], ch: [[69, 72, 76], [65, 69, 72], [67, 72, 76], [67, 71, 74]] };
const MEL = [0, 2, 1, 3, 2, 1, 0, 2]; // 대기 멜로디 순서

function schedule(t, s) {
  const st = s % 16, bar = Math.floor(s / 16) % 4, sp = 60 / (mode_ === 'lobby' ? LOBBY.bpm : PLAY.bpm) / 4;
  if (mode_ === 'lobby') {
    const ch = LOBBY.ch[bar], root = LOBBY.roots[bar];
    if (st === 0) for (const n of ch) tone(music, t, n, sp * 16, { type: 'triangle', gain: 0.035, attack: 0.25, cut: 1800 });
    if (st === 0 || st === 10) tone(music, t, root - 12, sp * 5, { type: 'triangle', gain: 0.22, cut: 500 });
    if (st % 4 === 2) hiss(music, t, 0.04, 0.035, 8000);
    if (st === 0 || st === 8) kick(t, 0.35);
    if ([0, 3, 6, 8, 11, 14].includes(st)) {
      const k = MEL[(Math.floor(s / 2) + bar) % MEL.length];
      tone(music, t, ch[k] + 12, sp * 5, { type: 'sine', gain: 0.07 });
      tone(music, t, ch[k] + 24, sp * 2, { type: 'sine', gain: 0.012 });
    }
    return;
  }
  const ch = PLAY.ch[bar], root = PLAY.roots[bar];
  if (mode_ === 'count') { // 카운트다운: 심장 박동 같은 북소리만
    if (st % 4 === 0) kick(t, 0.6);
    if (st % 2 === 1) hiss(music, t, 0.03, 0.04, 9000);
    if (st === 0) tone(music, t, root - 12, sp * 14, { type: 'sawtooth', gain: 0.08, attack: 0.3, cut: 300 });
    return;
  }
  if (st % 4 === 0) kick(t, 0.85);
  if (st === 4 || st === 12) { hiss(music, t, 0.16, 0.22, 1800, 'bandpass'); tone(music, t, 50, 0.08, { type: 'triangle', gain: 0.2 }); }
  if (st % 2 === 1) hiss(music, t, st === 15 ? 0.14 : 0.035, 0.06, 9000);
  if (st % 2 === 0) tone(music, t, root - 12 + (st % 4 === 2 ? 12 : 0), sp * 1.8, { type: 'sawtooth', gain: 0.13, cut: 700, q: 4 });
  tone(music, t, ch[st % ch.length] + (st >= 8 ? 12 : 0), sp * 1.2, { type: 'square', gain: 0.035, cut: 2600 });
  if (st === 0) for (const n of ch) tone(music, t, n - 12, sp * 3, { type: 'sawtooth', gain: 0.03, cut: 1500 });
}

function pump() {
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (nextT < now - 0.2) nextT = now + 0.05; // 화면이 잠깐 멈췄다 돌아온 경우
  while (nextT < now + 0.15) {
    if (on) schedule(nextT, step);
    nextT += 60 / (mode_ === 'lobby' ? LOBBY.bpm : PLAY.bpm) / 4;
    step++;
  }
}

// ---------- 효과음 ----------
const ok = () => ctx && fx && ctx.state === 'running';
export function tick(n) { // 3, 2, 1
  if (!ok()) return;
  const t = ctx.currentTime;
  tone(fxBus, t, 81, 0.25, { type: 'square', gain: 0.12, cut: 3000 });
  tone(fxBus, t, 69, 0.25, { type: 'sine', gain: 0.2 });
}
export function go() { // 시작!
  if (!ok()) return;
  const t = ctx.currentTime;
  for (const n of [72, 76, 79, 84]) tone(fxBus, t, n, 0.6, { type: 'square', gain: 0.07, cut: 4000 });
  hiss(fxBus, t, 0.5, 0.12, 4000);
}
const PENTA = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93];
export function blip(k) { // 정답자 한 명씩 (점점 높아지는 소리)
  if (!ok()) return;
  const t = ctx.currentTime, n = PENTA[(k - 1) % PENTA.length];
  tone(fxBus, t, n, 0.35, { type: 'triangle', gain: 0.22 });
  tone(fxBus, t + 0.06, n + 12, 0.3, { type: 'sine', gain: 0.1 });
}
export function first() { // 1등!
  if (!ok()) return;
  const t = ctx.currentTime;
  [72, 76, 79, 84].forEach((n, i) => tone(fxBus, t + i * 0.09, n, 0.5, { type: 'square', gain: 0.09, cut: 5000 }));
  for (const n of [84, 88, 91]) tone(fxBus, t + 0.36, n, 1.2, { type: 'triangle', gain: 0.12, attack: 0.02 });
  hiss(fxBus, t + 0.36, 0.9, 0.1, 6000);
}
export function fanfare() { // 최종 결과
  if (!ok()) return;
  const t = ctx.currentTime;
  for (let i = 0; i < 12; i++) hiss(fxBus, t + i * 0.06, 0.08, 0.05 + i * 0.012, 1500, 'bandpass');
  [67, 72, 76, 79].forEach((n, i) => tone(fxBus, t + 0.75 + i * 0.13, n, 0.45, { type: 'square', gain: 0.09, cut: 4000 }));
  for (const n of [72, 76, 79, 84]) tone(fxBus, t + 1.3, n, 2.4, { type: 'sawtooth', gain: 0.05, attack: 0.03, cut: 3000 });
  kick(t + 1.3, 0.9, fxBus); hiss(fxBus, t + 1.3, 1.6, 0.14, 5000);
}
