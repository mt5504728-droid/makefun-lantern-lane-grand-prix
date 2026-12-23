'use strict';
/* 灯笼巷大奖赛 — 原创俯视角卡丁车竞速
   6 台卡丁车、3 圈、道具箱、漂移、AI 对手。纯静态文件，离线可玩。 */
const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const W = 1280, H = 800;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
let seed = 20261223;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

/* ---------- 赛道：闭合中心线 ---------- */
const CTRL = [
  [0, -640], [430, -620], [770, -430], [840, -70], [630, 150], [710, 450],
  [430, 660], [40, 570], [-270, 720], [-650, 570], [-840, 250], [-650, -30],
  [-770, -390], [-430, -620]
].map(p => [p[0] * 1.85, p[1] * 1.85]); // 放大赛道：一圈约 23 秒，整场约 70 秒
const ROAD_HALF = 96;
const track = []; // {x,y,tx,ty,nx,ny,s,curve}
(function buildTrack() {
  const n = CTRL.length, per = 46;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i + n - 1) % n], p1 = CTRL[i], p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      raw.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
      ]);
    }
  }
  let s = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = raw[(i + 1) % raw.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    track.push({ x: a[0], y: a[1], tx: dx / len, ty: dy / len, nx: -dy / len, ny: dx / len, s, seg: len, curve: 0 });
    s += len;
  }
  for (let i = 0; i < track.length; i++) {
    const a = track[(i + track.length - 14) % track.length], b = track[(i + 14) % track.length];
    track[i].curve = Math.abs(angDiff(Math.atan2(b.ty, b.tx), Math.atan2(a.ty, a.tx)));
  }
})();
const TRACK_LEN = track[track.length - 1].s + track[track.length - 1].seg;
const NPT = track.length;
function pointAt(sDist, lateral) {
  let s = ((sDist % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
  let lo = 0, hi = NPT - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (track[mid].s <= s) lo = mid; else hi = mid - 1; }
  const p = track[lo];
  return { x: p.x + p.nx * lateral, y: p.y + p.ny * lateral, tx: p.tx, ty: p.ty, nx: p.nx, ny: p.ny, idx: lo, curve: p.curve };
}
/* 路边装饰（确定性随机） */
const decor = [];
for (let i = 0; i < 260; i++) {
  const p = track[Math.floor(rnd() * NPT)];
  const side = rnd() < 0.5 ? -1 : 1, off = ROAD_HALF + 34 + rnd() * 300;
  const x = p.x + p.nx * side * off + (rnd() - 0.5) * 60, y = p.y + p.ny * side * off + (rnd() - 0.5) * 60;
  let ok = true;
  for (let j = 0; j < NPT; j += 6) { const q = track[j]; if ((q.x - x) ** 2 + (q.y - y) ** 2 < (ROAD_HALF + 26) ** 2) { ok = false; break; } }
  if (ok) decor.push({ x, y, kind: rnd(), r: 12 + rnd() * 22, hue: rnd() });
}
const lanterns = [];
for (let i = 0; i < NPT; i += 26) {
  const p = track[i], side = (i / 26) % 2 ? 1 : -1;
  lanterns.push({ x: p.x + p.nx * side * (ROAD_HALF + 20), y: p.y + p.ny * side * (ROAD_HALF + 20), c: ['#ff5a4e', '#ffb340', '#ff7ab8'][(i / 26) % 3] });
}
/* 道具箱与加速带 */
const ITEM_ROWS = [0.018, 0.16, 0.34, 0.54, 0.74, 0.92];
let itemBoxes = [], boostPads = [], hazards = [], particles = [], skids = [];
function resetTrackObjects() {
  itemBoxes = [];
  for (const f of ITEM_ROWS) for (const lat of [-52, 0, 52]) {
    const p = pointAt(f * TRACK_LEN, lat);
    itemBoxes.push({ x: p.x, y: p.y, s: f * TRACK_LEN, lat, active: true, timer: 0, spin: rnd() * 6 });
  }
  boostPads = [0.20, 0.44, 0.64, 0.84].map(f => { const p = pointAt(f * TRACK_LEN, 0); return { x: p.x, y: p.y, ang: Math.atan2(p.ty, p.tx) }; });
  hazards = []; particles = []; skids = [];
}

/* ---------- 车手 ---------- */
const RACERS = [
  { name: '你', color: '#e63b2e', dark: '#9c1f16', helmet: '#ffd94d', ai: false },
  { name: '阿橘', color: '#f28c28', dark: '#a85a10', helmet: '#fff3e0', ai: true, skill: 0.985 },
  { name: '小蓝', color: '#2e7fe6', dark: '#17559c', helmet: '#e3f2ff', ai: true, skill: 0.972 },
  { name: '青禾', color: '#37b24d', dark: '#1f7a33', helmet: '#eaffea', ai: true, skill: 0.958 },
  { name: '紫苏', color: '#8e4ec6', dark: '#5d2d8a', helmet: '#f3e8ff', ai: true, skill: 0.945 },
  { name: '阿金', color: '#e6b800', dark: '#9c7a00', helmet: '#3a2c00', ai: true, skill: 0.93 }
];
const ITEMS = {
  chili: { icon: '🌶', name: '辣椒加速（空格）' },
  bubble: { icon: '🫧', name: '泡泡护盾（空格）' },
  ink: { icon: '🖋', name: '墨汁陷阱（空格）' }
};
let karts = [];
function makeKart(def, gridPos) {
  const row = Math.floor(gridPos / 2), col = gridPos % 2;
  const sDist = -46 - row * 58, lat = col === 0 ? -42 : 42;
  const p = pointAt(sDist, lat);
  return {
    def, x: p.x, y: p.y, ang: Math.atan2(p.ty, p.tx), vx: 0, vy: 0,
    idx: p.idx, progress: sDist, lap: 1, lapStart: 0, bestLap: 0, lastLapAt: 0,
    item: null, boost: 0, shield: 0, spin: 0, drift: 0, finished: 0, finishTime: 0,
    aiLat: (rnd() - 0.5) * 70, aiPhase: rnd() * 9, itemTimer: 0, offroad: false, rank: gridPos + 1
  };
}
function resetRace() {
  seed = 20261223;
  resetTrackObjects();
  const order = [1, 2, 3, 4, 5, 0]; // 玩家从第 6 格起步，往前追
  karts = order.map((ri, gp) => makeKart(RACERS[ri], gp));
}
const player = () => karts.find(k => !k.def.ai);

/* ---------- 状态 ---------- */
let state = 'title'; // title | count | race | paused | finish
let raceTime = 0, countT = 0, msgT = 0, camX = 0, camY = 0, camZoom = 1, shake = 0;
const keys = {};
let mouseDown = false, mouseX = 0, mouseY = 0;
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.key === ' ' && state === 'race') useItem(player());
  if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape')) togglePause();
  if ((e.key === 'r' || e.key === 'R') && state === 'race') respawn(player());
  if (e.key === 'Enter' && state === 'title') startRace();
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
cv.addEventListener('mousedown', e => { mouseDown = true; setMouse(e); });
addEventListener('mouseup', () => mouseDown = false);
cv.addEventListener('mousemove', setMouse);
function setMouse(e) { const r = cv.getBoundingClientRect(); mouseX = (e.clientX - r.left) / r.width * W; mouseY = (e.clientY - r.top) / r.height * H; }
$('start-btn').onclick = startRace;
$('again-btn').onclick = startRace;
$('resume-btn').onclick = togglePause;
function togglePause() {
  if (state === 'race') { state = 'paused'; $('paused').classList.remove('hidden'); }
  else if (state === 'paused') { state = 'race'; $('paused').classList.add('hidden'); }
}
function startRace() {
  resetRace();
  raceTime = 0; countT = 3.999; state = 'count';
  $('title').classList.add('hidden'); $('finish').classList.add('hidden');
  $('hud').classList.remove('hidden');
  const p = player(); camX = p.x; camY = p.y;
  showMsg('准备出发！'); updateItemSlot(); beep(440, 0.12, 'square', 0.05);
}
function showMsg(t, dur) { $('msg').textContent = t; $('msg').style.opacity = 1; msgT = dur || 2.2; }
function respawn(k) {
  const p = pointAt(k.progress, 0);
  k.x = p.x; k.y = p.y; k.ang = Math.atan2(p.ty, p.tx); k.vx = 0; k.vy = 0; k.spin = 0;
}
function fmtTime(t) { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); }

/* ---------- 声音（合成，无外部文件） ---------- */
let AC = null, muted = false;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } } if (AC && AC.state === 'suspended') AC.resume(); return AC; }
function beep(freq, dur, type, vol, slideTo) {
  if (muted) return; const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
  g.gain.setValueAtTime(vol || 0.06, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
}
$('mute-btn').onclick = () => { muted = !muted; $('mute-btn').textContent = muted ? '🔇' : '🔊'; };

/* ---------- 道具 ---------- */
function giveItem(k) {
  const pool = k.rank >= 5 ? ['chili', 'chili', 'bubble', 'ink'] : k.rank <= 2 ? ['bubble', 'ink', 'ink', 'chili'] : ['chili', 'bubble', 'ink'];
  k.item = pool[Math.floor(Math.random() * pool.length)];
  k.itemTimer = 1.2 + Math.random() * 2.2;
  if (!k.def.ai) { updateItemSlot(); beep(880, 0.12, 'triangle', 0.07, 1320); }
}
function updateItemSlot() {
  const it = player().item;
  $('item-icon').textContent = it ? ITEMS[it].icon : '？';
  $('item-name').textContent = it ? ITEMS[it].name : '撞发光道具箱拿道具';
}
function useItem(k) {
  if (!k.item || k.finished) return;
  const it = k.item; k.item = null;
  if (it === 'chili') { k.boost = Math.max(k.boost, 2.3); if (!k.def.ai) { showMsg('🌶 辣椒加速！'); beep(300, 0.45, 'sawtooth', 0.05, 900); } }
  if (it === 'bubble') { k.shield = 9; if (!k.def.ai) { showMsg('🫧 泡泡护盾！'); beep(620, 0.25, 'sine', 0.07, 980); } }
  if (it === 'ink') {
    hazards.push({ x: k.x - Math.cos(k.ang) * 46, y: k.y - Math.sin(k.ang) * 46, t: 16, owner: k });
    if (!k.def.ai) { showMsg('🖋 墨汁已放下'); beep(240, 0.2, 'triangle', 0.06, 140); }
  }
  if (!k.def.ai) updateItemSlot();
}
function burst(x, y, color, n, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.3 + Math.random() * 0.7) * spd;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0.5 + Math.random() * 0.5, color, r: 2 + Math.random() * 4 });
  }
}

/* ---------- 物理与 AI ---------- */
function nearestIdx(k) {
  let best = k.idx, bd = 1e18;
  for (let d = -14; d <= 14; d++) {
    const i = (k.idx + d + NPT) % NPT, p = track[i];
    const dd = (p.x - k.x) ** 2 + (p.y - k.y) ** 2;
    if (dd < bd) { bd = dd; best = i; }
  }
  const prev = track[k.idx].s, now = track[best].s;
  let delta = now - prev;
  if (delta > TRACK_LEN / 2) delta -= TRACK_LEN;
  if (delta < -TRACK_LEN / 2) delta += TRACK_LEN;
  k.progress += clamp(delta, -34, 34);
  k.idx = best;
  return Math.sqrt(bd);
}
function stepKart(k, dt, input) {
  const fx = Math.cos(k.ang), fy = Math.sin(k.ang);
  let fSpeed = k.vx * fx + k.vy * fy;
  let latX = k.vx - fx * fSpeed, latY = k.vy - fy * fSpeed;
  const distC = nearestIdx(k);
  k.offroad = distC > ROAD_HALF - 6;
  if (k.spin > 0) {
    k.spin -= dt; k.ang += dt * 9;
    input = { throttle: 0, steer: 0, drift: false };
  }
  const boosting = k.boost > 0;
  if (k.boost > 0) k.boost -= dt;
  if (k.shield > 0) k.shield -= dt;
  const maxF = (k.def.ai ? 468 * k.def.skill : 472) * (boosting ? 1.42 : 1) * (k.offroad ? 0.52 : 1);
  const accel = boosting ? 560 : 380;
  if (input.throttle > 0) fSpeed += accel * input.throttle * dt * (fSpeed < maxF ? 1 : 0.15);
  else if (input.throttle < 0) fSpeed += (fSpeed > 30 ? -620 : -260) * dt;
  fSpeed -= fSpeed * (k.offroad ? 0.9 : 0.32) * dt;
  if (!input.throttle) fSpeed -= fSpeed * 0.55 * dt;
  fSpeed = clamp(fSpeed, -150, maxF + 60);
  const grip = input.drift && Math.abs(fSpeed) > 180 ? 2.1 : 8.5;
  latX -= latX * Math.min(1, grip * dt); latY -= latY * Math.min(1, grip * dt);
  const steerAuthority = clamp(Math.abs(fSpeed) / 150, input.throttle ? 0.38 : 0, 1) * (input.drift ? 1.55 : 1);
  k.ang += input.steer * 2.35 * steerAuthority * dt * (fSpeed < 0 ? -1 : 1);
  k.drift = input.drift && Math.abs(fSpeed) > 180 && input.steer !== 0 ? 1 : Math.max(0, k.drift - dt * 3);
  const nfx = Math.cos(k.ang), nfy = Math.sin(k.ang);
  k.vx = nfx * fSpeed + latX; k.vy = nfy * fSpeed + latY;
  k.x += k.vx * dt; k.y += k.vy * dt;
  k.speed = fSpeed;
  if (k.drift > 0.4 && Math.random() < 0.75) {
    skids.push({ x: k.x - nfx * 16, y: k.y - nfy * 16, t: 2.6 });
    if (skids.length > 700) skids.shift();
    particles.push({ x: k.x - nfx * 18, y: k.y - nfy * 18, vx: -k.vx * 0.12, vy: -k.vy * 0.12 - 22, t: 0.55, color: 'rgba(255,255,255,.75)', r: 4 + Math.random() * 5 });
  }
  if (boosting && Math.random() < 0.9)
    particles.push({ x: k.x - nfx * 24, y: k.y - nfy * 24, vx: -nfx * 190, vy: -nfy * 190, t: 0.32, color: Math.random() < 0.5 ? '#ffb340' : '#ff5a4e', r: 5 + Math.random() * 6 });
  /* 道具箱 */
  for (const b of itemBoxes) {
    if (b.active && !k.item && !k.finished && (b.x - k.x) ** 2 + (b.y - k.y) ** 2 < 38 ** 2) {
      b.active = false; b.timer = 6; giveItem(k); burst(b.x, b.y, '#ffd94d', 12, 130);
    }
  }
  /* 加速带 */
  for (const p of boostPads) {
    if ((p.x - k.x) ** 2 + (p.y - k.y) ** 2 < 52 ** 2 && Math.abs(angDiff(k.ang, p.ang)) < 1.1) {
      if (k.boost < 0.85) { k.boost = 0.85; if (!k.def.ai) beep(500, 0.3, 'sawtooth', 0.045, 1100); }
    }
  }
  /* 墨汁 */
  for (const hz of hazards) {
    if (hz.owner !== k && k.spin <= 0 && (hz.x - k.x) ** 2 + (hz.y - k.y) ** 2 < 30 ** 2) {
      hz.t = 0;
      if (k.shield > 0) { k.shield = 0; burst(k.x, k.y, '#bfe9ff', 16, 160); if (!k.def.ai) showMsg('🫧 护盾挡住了墨汁！'); }
      else { k.spin = 1.15; k.vx *= 0.25; k.vy *= 0.25; burst(k.x, k.y, '#22242e', 18, 170); if (!k.def.ai) { showMsg('🖋 踩到墨汁了！'); shake = 7; beep(180, 0.4, 'square', 0.06, 70); } }
    }
  }
  /* AI 卡住自动回赛道，避免堵死整场比赛 */
  if (k.def.ai && !k.finished && state === 'race') {
    if (Math.abs(fSpeed) < 28 && k.spin <= 0) { k.stuck = (k.stuck || 0) + dt; if (k.stuck > 2.2) { respawn(k); k.stuck = 0; } }
    else k.stuck = 0;
  }
  /* 圈数与完赛 */
  const lapNow = clamp(Math.floor(k.progress / TRACK_LEN) + 1, 1, 3);
  if (lapNow > k.lap) {
    const lapTime = raceTime - k.lastLapAt; k.lastLapAt = raceTime;
    if (k.lap >= 1 && lapTime > 8 && (!k.bestLap || lapTime < k.bestLap)) k.bestLap = lapTime;
    k.lap = lapNow;
    if (!k.def.ai) { showMsg(lapNow === 3 ? '🏁 最后一圈！' : '第 ' + lapNow + ' 圈'); beep(760, 0.18, 'triangle', 0.07, 1140); }
  }
  if (!k.finished && k.progress >= 3 * TRACK_LEN) {
    k.finished = karts.filter(o => o.finished).length + 1;
    k.finishTime = raceTime;
    if (!k.def.ai) finishRace();
    else if (player().finished) { /* 已结束 */ }
  }
}
function aiInput(k, dt) {
  const look = 130 + Math.abs(k.speed || 0) * 0.55;
  const wobble = Math.sin(raceTime * 0.35 + k.aiPhase) * 26;
  const target = pointAt(k.progress + look, clamp(k.aiLat + wobble, -58, 58));
  const want = Math.atan2(target.y - k.y, target.x - k.x);
  const diff = angDiff(want, k.ang);
  const ahead = pointAt(k.progress + 300, 0);
  let throttle = 1;
  const cornerSpeed = 470 - clamp(ahead.curve, 0, 1.15) * 265;
  if ((k.speed || 0) > cornerSpeed && Math.abs(diff) > 0.12) throttle = 0.25;
  if (Math.abs(diff) > 0.85) throttle = Math.min(throttle, 0.35); // AI 永不倒车：慢下来打方向转回来
  /* 橡皮筋：落后稍快、领先稍慢，保持比赛胶着 */
  const gap = player().progress - k.progress;
  k.rubber = clamp(1 + gap / 9000, 0.94, 1.07);
  if (k.item) { k.itemTimer -= dt; if (k.itemTimer <= 0) useItem(k); }
  return { throttle: throttle * (k.rubber || 1), steer: clamp(diff * 2.4, -1, 1), drift: Math.abs(diff) > 0.62 && (k.speed || 0) > 300 };
}
function playerInput() {
  let throttle = 0, steer = 0;
  if (keys['w'] || keys['arrowup']) throttle = 1;
  if (keys['s'] || keys['arrowdown']) throttle = -1;
  if (keys['a'] || keys['arrowleft']) steer -= 1;
  if (keys['d'] || keys['arrowright']) steer += 1;
  if (mouseDown) {
    const p = player();
    const sx = W / 2 + (p.x - camX) * camZoom, sy = H / 2 + (p.y - camY) * camZoom;
    const want = Math.atan2(mouseY - sy, mouseX - sx);
    steer = clamp(angDiff(want, p.ang) * 2.2, -1, 1);
    if (!throttle) throttle = 1;
  }
  return { throttle, steer, drift: !!(keys['shift']) };
}
function collideKarts() {
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j];
    if (a.finished || b.finished) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    if (d2 > 0.01 && d2 < 44 ** 2) {
      const d = Math.sqrt(d2), push = (44 - d) / 2, ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy, rel = rvx * ux + rvy * uy;
      if (rel < 0) { a.vx += ux * rel * 0.55; a.vy += uy * rel * 0.55; b.vx -= ux * rel * 0.55; b.vy -= uy * rel * 0.55; }
    }
  }
}
function updateRanks() {
  const sorted = [...karts].sort((a, b) => (a.finished && b.finished) ? a.finished - b.finished : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
  sorted.forEach((k, i) => k.rank = i + 1);
  return sorted;
}
function finishRace() {
  state = 'finish';
  const p = player(), sorted = updateRanks();
  const titles = ['🏆 冠军！', '🥈 亚军！', '🥉 季军！', '第 4 名', '第 5 名', '第 6 名'];
  $('finish-title').textContent = titles[p.rank - 1] || ('第 ' + p.rank + ' 名');
  $('finish-sub').textContent = '总用时 ' + fmtTime(p.finishTime) + (p.bestLap ? ' · 最佳单圈 ' + fmtTime(p.bestLap) : '');
  $('results').innerHTML = sorted.map(k =>
    '<div class="' + (k.def.ai ? '' : 'me') + '">' + k.rank + '. ' + k.def.name +
    (k.finished ? ' — ' + fmtTime(k.finishTime) : ' — 还在路上') + '</div>').join('');
  $('finish').classList.remove('hidden');
  burst(p.x, p.y, '#ffd94d', 46, 280); burst(p.x, p.y, '#ff7ab8', 34, 230);
  [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.32, 'triangle', 0.08), i * 150));
}

/* ---------- 绘制 ---------- */
function drawGround() {
  ctx.fillStyle = '#3f7d46'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(camZoom, camZoom); ctx.translate(-camX, -camY);
  /* 草地棋盘纹 */
  const gs = 150;
  const x0 = Math.floor((camX - W / camZoom / 2) / gs) * gs, x1 = camX + W / camZoom / 2;
  const y0 = Math.floor((camY - H / camZoom / 2) / gs) * gs, y1 = camY + H / camZoom / 2;
  ctx.fillStyle = 'rgba(255,255,255,.045)';
  for (let x = x0; x < x1; x += gs) for (let y = y0; y < y1; y += gs)
    if (((x / gs) + (y / gs)) % 2 === 0) ctx.fillRect(x, y, gs, gs);
  /* 装饰：树与花丛 */
  for (const d of decor) {
    if (Math.abs(d.x - camX) > W / camZoom / 2 + 80 || Math.abs(d.y - camY) > H / camZoom / 2 + 80) continue;
    if (d.kind < 0.72) {
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(d.x + 6, d.y + 8, d.r, d.r * 0.72, 0, 0, 7); ctx.fill();
      ctx.fillStyle = d.hue < 0.5 ? '#2c6335' : '#357a3e';
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.fill();
      ctx.fillStyle = d.hue < 0.5 ? '#3a7d46' : '#43914f';
      ctx.beginPath(); ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.3, d.r * 0.62, 0, 7); ctx.fill();
      ctx.fillStyle = '#6b4a2b'; ctx.beginPath(); ctx.arc(d.x, d.y, 4.5, 0, 7); ctx.fill();
    } else {
      const cols = ['#ff8fab', '#ffd94d', '#ffffff', '#c39bff'];
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = cols[(i + Math.floor(d.hue * 4)) % 4];
        ctx.beginPath(); ctx.arc(d.x + Math.cos(i * 2.4 + d.hue * 9) * d.r * 0.55, d.y + Math.sin(i * 2.4 + d.hue * 9) * d.r * 0.55, 4.6, 0, 7); ctx.fill();
      }
    }
  }
  drawTrack();
  /* 灯笼 */
  for (const L of lanterns) {
    if (Math.abs(L.x - camX) > W / camZoom / 2 + 60 || Math.abs(L.y - camY) > H / camZoom / 2 + 60) continue;
    ctx.strokeStyle = '#5a4028'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(L.x, L.y + 16); ctx.lineTo(L.x, L.y - 8); ctx.stroke();
    const glow = ctx.createRadialGradient(L.x, L.y - 16, 2, L.x, L.y - 16, 30);
    glow.addColorStop(0, 'rgba(255,210,110,.55)'); glow.addColorStop(1, 'rgba(255,210,110,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(L.x, L.y - 16, 30, 0, 7); ctx.fill();
    ctx.fillStyle = L.c; ctx.beginPath(); ctx.ellipse(L.x, L.y - 16, 11, 13, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.ellipse(L.x - 3, L.y - 20, 4, 6, 0, 0, 7); ctx.fill();
  }
  /* 墨汁 */
  for (const hz of hazards) {
    ctx.fillStyle = 'rgba(24,26,38,.88)';
    ctx.beginPath(); ctx.ellipse(hz.x, hz.y, 27, 21, 0.6, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(hz.x + 20, hz.y + 9, 9, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(hz.x - 18, hz.y - 11, 7, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.beginPath(); ctx.ellipse(hz.x - 7, hz.y - 6, 9, 5, 0.6, 0, 7); ctx.fill();
  }
  /* 胎痕 */
  ctx.fillStyle = 'rgba(20,20,24,.4)';
  for (const s of skids) { ctx.globalAlpha = clamp(s.t / 2.6, 0, 1) * 0.55; ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1;
  drawBoostPads(); drawItemBoxes();
  const sorted = [...karts].sort((a, b) => a.y - b.y);
  for (const k of sorted) drawKart(k);
  for (const pt of particles) {
    ctx.globalAlpha = clamp(pt.t * 1.6, 0, 1); ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}
function traceTrack(width, style) {
  ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(track[0].x, track[0].y);
  for (let i = 1; i < NPT; i++) ctx.lineTo(track[i].x, track[i].y);
  ctx.closePath(); ctx.stroke();
}
function drawTrack() {
  traceTrack(ROAD_HALF * 2 + 34, '#8a6b46');           // 土路肩
  traceTrack(ROAD_HALF * 2 + 18, '#e8e3d8');           // 白边
  /* 红白路缘 */
  for (let i = 0; i < NPT; i += 4) {
    const p = track[i];
    ctx.strokeStyle = (i / 4) % 2 ? '#d64541' : '#f4f1ea'; ctx.lineWidth = 13;
    for (const side of [-1, 1]) {
      const q = track[(i + 4) % NPT];
      ctx.beginPath();
      ctx.moveTo(p.x + p.nx * side * (ROAD_HALF + 3), p.y + p.ny * side * (ROAD_HALF + 3));
      ctx.lineTo(q.x + q.nx * side * (ROAD_HALF + 3), q.y + q.ny * side * (ROAD_HALF + 3));
      ctx.stroke();
    }
  }
  traceTrack(ROAD_HALF * 2, '#454a54');                // 沥青
  traceTrack(ROAD_HALF * 2 - 26, '#4d535e');
  /* 中线虚线 */
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 5; ctx.setLineDash([26, 34]);
  ctx.beginPath(); ctx.moveTo(track[0].x, track[0].y);
  for (let i = 1; i < NPT; i++) ctx.lineTo(track[i].x, track[i].y);
  ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  /* 起跑格 */
  for (let r = 0; r < 3; r++) for (const lat of [-42, 42]) {
    const p = pointAt(-46 - r * 58, lat), a = Math.atan2(p.ty, p.tx);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 4;
    ctx.strokeRect(-26, -21, 52, 42);
    ctx.restore();
  }
  /* 终点棋盘线 + 横幅柱 */
  const s0 = pointAt(0, 0), sa = Math.atan2(s0.ty, s0.tx);
  ctx.save(); ctx.translate(s0.x, s0.y); ctx.rotate(sa);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 12; c++) {
    ctx.fillStyle = (r + c) % 2 ? '#16181d' : '#ffffff';
    ctx.fillRect(-9 + r * 9, -ROAD_HALF + c * (ROAD_HALF * 2 / 12), 9, ROAD_HALF * 2 / 12);
  }
  ctx.restore();
  for (const side of [-1, 1]) {
    const px = s0.x + s0.nx * side * (ROAD_HALF + 26), py = s0.y + s0.ny * side * (ROAD_HALF + 26);
    ctx.fillStyle = '#7a4a21'; ctx.fillRect(px - 6, py - 6, 12, 12);
    ctx.fillStyle = '#ff5a4e'; ctx.beginPath(); ctx.ellipse(px, py - 20, 13, 16, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd94d'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('福', px, py - 15);
  }
}
function drawBoostPads() {
  for (const p of boostPads) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
    ctx.fillStyle = 'rgba(255,140,40,.32)'; ctx.fillRect(-34, -46, 68, 92);
    ctx.fillStyle = '#ffb340';
    for (let i = 0; i < 3; i++) {
      const x = -22 + i * 22;
      ctx.beginPath(); ctx.moveTo(x, -34); ctx.lineTo(x + 17, 0); ctx.lineTo(x, 34); ctx.lineTo(x + 9, 0); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
}
function drawItemBoxes() {
  const t = performance.now() / 1000;
  for (const b of itemBoxes) {
    if (!b.active) continue;
    const bob = Math.sin(t * 3 + b.spin) * 4;
    ctx.save(); ctx.translate(b.x, b.y + bob); ctx.rotate(Math.sin(t * 2 + b.spin) * 0.18);
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 44);
    glow.addColorStop(0, 'rgba(120,220,255,.65)'); glow.addColorStop(1, 'rgba(120,220,255,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 44, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(70,190,240,.88)';
    ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(-19, -19, 38, 38, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 27px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 2);
    ctx.restore();
  }
}
function drawKart(k) {
  ctx.save(); ctx.translate(k.x, k.y);
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath(); ctx.ellipse(4, 7, 27, 17, k.ang, 0, 7); ctx.fill();
  ctx.rotate(k.ang);
  /* 车轮 */
  ctx.fillStyle = '#191b20';
  for (const [wx, wy] of [[15, -17], [15, 17], [-15, -18], [-15, 18]]) {
    ctx.beginPath(); ctx.roundRect(wx - 8, wy - 5.5, 16, 11, 4); ctx.fill();
    ctx.fillStyle = '#c8ccd4'; ctx.beginPath(); ctx.arc(wx, wy, 3.4, 0, 7); ctx.fill(); ctx.fillStyle = '#191b20';
  }
  /* 车身 */
  const body = ctx.createLinearGradient(0, -18, 0, 18);
  body.addColorStop(0, k.def.color); body.addColorStop(1, k.def.dark);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(26, 0); ctx.quadraticCurveTo(24, -15, 8, -16); ctx.lineTo(-16, -15);
  ctx.quadraticCurveTo(-26, -13, -26, 0); ctx.quadraticCurveTo(-26, 13, -16, 15);
  ctx.lineTo(8, 16); ctx.quadraticCurveTo(24, 15, 26, 0); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(-4, -16, 7, 32);       // 赛车条纹
  ctx.fillStyle = k.def.dark; ctx.fillRect(-27, -19, 7, 38);                   // 尾翼
  ctx.fillStyle = '#23262e'; ctx.beginPath(); ctx.roundRect(-13, -11, 17, 22, 6); ctx.fill(); // 座舱
  /* 车手头盔 */
  ctx.fillStyle = k.def.helmet; ctx.beginPath(); ctx.arc(-4, 0, 10.5, 0, 7); ctx.fill();
  ctx.fillStyle = k.def.color; ctx.fillRect(-13, -3.4, 18, 6.8);
  ctx.fillStyle = 'rgba(30,40,60,.9)'; ctx.beginPath(); ctx.ellipse(3.5, 0, 4.6, 7.6, 0, 0, 7); ctx.fill(); // 面罩
  ctx.restore();
  if (k.shield > 0) {
    ctx.strokeStyle = 'rgba(150,225,255,.9)'; ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(150,225,255,.16)';
    ctx.beginPath(); ctx.arc(k.x, k.y, 36 + Math.sin(performance.now() / 160) * 2.5, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.ellipse(k.x - 13, k.y - 15, 9, 5, -0.7, 0, 7); ctx.fill();
  }
  /* 名字牌 */
  ctx.font = '700 13px sans-serif'; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  const label = (k.def.ai ? '' : '▼ ') + k.def.name;
  const w = ctx.measureText(label).width + 14;
  ctx.beginPath(); ctx.roundRect(k.x - w / 2, k.y - 52, w, 19, 9); ctx.fill();
  ctx.fillStyle = k.def.ai ? '#fff' : '#ffd94d';
  ctx.fillText(label, k.x, k.y - 38);
}
function drawMinimap() {
  const mm = $('minimap'), m = mm.getContext('2d');
  m.clearRect(0, 0, 190, 150);
  const sx = x => 95 + x * 0.048, sy = y => 75 + y * 0.048;
  m.strokeStyle = 'rgba(255,255,255,.85)'; m.lineWidth = 7; m.lineJoin = 'round';
  m.beginPath(); m.moveTo(sx(track[0].x), sy(track[0].y));
  for (let i = 8; i < NPT; i += 8) m.lineTo(sx(track[i].x), sy(track[i].y));
  m.closePath(); m.stroke();
  m.strokeStyle = '#454a54'; m.lineWidth = 4; m.stroke();
  for (const k of karts) {
    m.fillStyle = k.def.color; m.strokeStyle = k.def.ai ? '#fff' : '#ffd94d'; m.lineWidth = k.def.ai ? 1.4 : 2.6;
    m.beginPath(); m.arc(sx(k.x), sy(k.y), k.def.ai ? 4.4 : 5.6, 0, 7); m.fill(); m.stroke();
  }
}
function updateHUD(sorted) {
  const p = player();
  $('lap').textContent = '第 ' + p.lap + ' / 3 圈';
  $('clock').textContent = fmtTime(raceTime);
  $('best').textContent = '最佳单圈 ' + (p.bestLap ? fmtTime(p.bestLap) : '—');
  $('pos').textContent = '第 ' + p.rank + ' 名';
  $('speed').textContent = Math.round(Math.abs(p.speed || 0) * 0.36) + ' km/h';
  $('standings').innerHTML = sorted.map(k =>
    '<div class="' + (k.def.ai ? '' : 'me') + '">' + k.rank + '<span class="dot" style="background:' + k.def.color + '"></span>' + k.def.name +
    (k.finished ? ' 🏁' : '') + '</div>').join('');
  drawMinimap();
}

/* ---------- 主循环 ---------- */
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (state === 'count') {
    countT -= dt;
    const c = Math.ceil(countT);
    $('count').textContent = countT > 0.15 ? c : 'GO!';
    if (countT <= 0) { state = 'race'; $('count').textContent = ''; showMsg('出发！🏁'); beep(880, 0.35, 'square', 0.07); }
    else if (Math.abs(countT - Math.round(countT)) < dt) beep(440, 0.12, 'square', 0.05);
  } else if (state === 'race') {
    raceTime += dt;
    const steps = 2, sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (const k of karts) {
        if (k.finished) { /* 完赛后巡航 */ stepKart(k, sdt, aiInput(k, sdt)); continue; }
        stepKart(k, sdt, k.def.ai ? aiInput(k, sdt) : playerInput());
        if (state !== 'race') break;
      }
      collideKarts();
      if (state !== 'race') break;
    }
    for (const b of itemBoxes) if (!b.active) { b.timer -= dt; if (b.timer <= 0) b.active = true; }
    hazards = hazards.filter(h => (h.t -= dt) > 0);
  }
  if (state === 'race' || state === 'count' || state === 'finish' || state === 'paused') {
    for (const pt of particles) { pt.t -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; }
    particles = particles.filter(p => p.t > 0);
    for (const s of skids) s.t -= dt;
    skids = skids.filter(s => s.t > 0);
    const p = player();
    const lookX = p.x + Math.cos(p.ang) * clamp(Math.abs(p.speed || 0) * 0.32, 0, 150);
    const lookY = p.y + Math.sin(p.ang) * clamp(Math.abs(p.speed || 0) * 0.32, 0, 150);
    camX = lerp(camX, lookX, Math.min(1, dt * 4.2));
    camY = lerp(camY, lookY, Math.min(1, dt * 4.2));
    camZoom = lerp(camZoom, 1.06 - clamp(Math.abs(p.speed || 0) / 2400, 0, 0.24), Math.min(1, dt * 2));
    if (shake > 0) { camX += (Math.random() - 0.5) * shake; camY += (Math.random() - 0.5) * shake; shake *= 0.82; if (shake < 0.4) shake = 0; }
    updateHUD(updateRanks());
  }
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) $('msg').style.opacity = 0; }
  drawGround();
}
resetRace();
{ const p = player(); camX = p.x; camY = p.y; }
requestAnimationFrame(frame);

/* ---------- 截图场景（?shot=grid|race|item|finish，真实游戏画面定格） ---------- */
(function shotMode() {
  const shot = new URLSearchParams(location.search).get('shot');
  if (!shot) return;
  if (shot === 'sim') { // 自测：6 台车全 AI 跑，验证能完赛
    state = 'race';
    const trace = [];
    for (let t = 0; t < 240 && karts.some(k => !k.finished); t += 1 / 30) {
      if (Math.abs(t % 10) < 1 / 30) trace.push(Math.round(t) + 's:' + karts.map(k => k.def.name + Math.round(k.progress / TRACK_LEN * 100) + '%/' + Math.round(k.speed || 0) + (k.offroad ? '草' : '')).join(','));
      raceTime = t;
      for (const k of karts) stepKart(k, 1 / 30, aiInput(k, 1 / 30));
      collideKarts();
      for (const b of itemBoxes) if (!b.active) { b.timer -= 1 / 30; if (b.timer <= 0) b.active = true; }
      hazards = hazards.filter(h => (h.t -= 1 / 30) > 0);
      if (state === 'finish') state = 'race';
    }
    document.body.textContent = 'SIM len=' + Math.round(TRACK_LEN) + ' ' + karts.map(k => k.def.name + ':' + (k.finished ? fmtTime(k.finishTime) : 'DNF@' + Math.round(k.progress / TRACK_LEN * 100) + '%')).join(' ') + ' TRACE ' + trace.join(' | ');
    return;
  }
  $('title').classList.add('hidden');
  $('hud').classList.remove('hidden');
  const place = (k, sDist, lat, speed) => {
    const p = pointAt(sDist, lat);
    k.x = p.x; k.y = p.y; k.ang = Math.atan2(p.ty, p.tx);
    k.vx = p.tx * speed; k.vy = p.ty * speed; k.speed = speed;
    k.idx = p.idx; k.progress = sDist;
    k.lap = clamp(Math.floor(sDist / TRACK_LEN) + 1, 1, 3);
  };
  if (shot === 'grid') {
    state = 'count'; countT = 2.4; raceTime = 0;
    $('count').textContent = '3';
    showMsg('灯笼巷大奖赛 · 3 圈', 99);
  } else if (shot === 'race') {
    state = 'race'; raceTime = 31.2;
    const base = 0.285 * TRACK_LEN;
    place(karts[0], base + 130, -34, 430); place(karts[1], base + 62, 38, 438);
    place(karts[2], base - 8, -12, 425); place(karts[3], base - 86, 44, 412);
    place(karts[4], base - 150, -46, 405);
    const p = player(); place(p, base + 196, 8, 452);
    p.item = 'chili'; p.bestLap = 23.8; updateItemSlot();
    showMsg('🌶 拿到辣椒加速！', 99);
  } else if (shot === 'item') {
    state = 'race'; raceTime = 67.5;
    const base = 2 * TRACK_LEN + 0.905 * TRACK_LEN;
    place(karts[0], base - 190, 40, 455); place(karts[1], base - 96, -40, 448);
    place(karts[2], base - 280, -8, 430); place(karts[3], base - 360, 48, 418);
    place(karts[4], base - 440, -50, 410);
    const p = player(); place(p, base, -6, 610);
    p.boost = 1.8; p.shield = 6; p.bestLap = 22.9; p.item = 'ink'; updateItemSlot();
    for (let i = 0; i < 26; i++)
      particles.push({ x: p.x - Math.cos(p.ang) * (26 + i * 7), y: p.y - Math.sin(p.ang) * (26 + i * 7) + (Math.random() - 0.5) * 16, vx: 0, vy: 0, t: 0.9, color: i % 2 ? '#ffb340' : '#ff5a4e', r: 5 + Math.random() * 7 });
    hazards.push({ x: p.x - Math.cos(p.ang) * 210, y: p.y - Math.sin(p.ang) * 210, t: 9, owner: karts[1] });
    showMsg('🏁 最后一圈 · 冲向终点！', 99);
  } else if (shot === 'finish') {
    state = 'race'; raceTime = 71.4;
    const base = 3 * TRACK_LEN;
    place(karts[0], base - 240, 42, 440); place(karts[1], base - 150, -44, 446);
    place(karts[2], base - 330, -10, 428); place(karts[3], base - 420, 50, 415);
    place(karts[4], base - 510, -52, 406);
    const p = player(); place(p, base + 26, 0, 520);
    p.bestLap = 22.4; p.item = null; updateItemSlot();
    p.progress = base + 26; p.finished = 1; p.finishTime = raceTime;
    finishRace();
    showMsg('🏆 率先冲过终点！', 99);
  }
  const p = player();
  camX = p.x + Math.cos(p.ang) * 60; camY = p.y + Math.sin(p.ang) * 60; camZoom = 0.98;
  updateHUD(updateRanks());
  drawGround();
})();
