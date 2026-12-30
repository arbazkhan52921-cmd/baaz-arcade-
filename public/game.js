'use strict';
const $ = id => document.getElementById(id);
const socket = io();
const COL = ['#e23b3b', '#1f9d55', '#f2b705', '#2670d9'];
const AV = ['🦁', '🐯', '🐼', '🦊', '🐸', '🐵', '🦄', '🐧'];
const CHAT = ['😂', '😎', '😡', '😭', '👏', '🔥', 'Hi!', 'Nice!', 'Oops', 'Hurry'];
const START = [0, 13, 26, 39], SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
const BASE = [[0, 0], [9, 0], [9, 9], [0, 9]];
const HOME = [[1, 7, 1, 0], [7, 1, 0, 1], [13, 7, -1, 0], [7, 13, 0, -1]];
const TRACK = [];
[[1,6,1,0,5],[6,5,0,-1,6],[7,0,1,0,1],[8,0,0,1,6],[9,6,1,0,6],[14,7,0,1,1],[14,8,-1,0,6],
 [8,9,0,1,6],[7,14,-1,0,1],[6,14,0,-1,6],[5,8,-1,0,6],[0,7,0,-1,1],[0,6,1,0,1]]
  .forEach(([x, y, dx, dy, n]) => { for (let i = 0; i < n; i++) TRACK.push([x + dx * i, y + dy * i]); });

let S = null, me = -1, avatar = 0, sound = true, audio, lastRolls = 0, spins = 0, celebrated = false;
const anim = {};    // animated token positions
let endsAt = 0, wasMine = false, resync = false;
const still = p => ({ at: p, prev: p, t: 0 });

const read = () => { try { return JSON.parse(localStorage.getItem('baaz')); } catch { return null; } };
const save = v => { try { v ? localStorage.setItem('baaz', JSON.stringify(v)) : localStorage.removeItem('baaz'); } catch {} };

function beep(f, d = 0.08, at = 0) {
  if (!sound || !audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
  o.type = 'triangle';
  o.frequency.value = f;
  g.gain.setValueAtTime(0.15, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + d);
}
document.addEventListener('pointerdown', () => {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
});

function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($('toast').textContent = ''), 2500);
}
function screen(id) {
  ['home', 'lobby', 'game'].forEach(x => ($(x).hidden = x !== id));
  $('leave').hidden = id === 'home';
}
function goHome() {
  save(null);
  S = null; me = -1; lastRolls = 0; wasMine = false;
  $('over').hidden = true;
  screen('home');
}
function entered(res) {
  if (res.error) return toast(res.error);
  me = res.color;
  save({ code: res.code, token: res.token });
}

AV.forEach((a, i) => {
  const b = document.createElement('button');
  b.textContent = a;
  b.onclick = () => { avatar = i; [...$('avatars').children].forEach((x, k) => x.classList.toggle('sel', k === i)); };
  $('avatars').append(b);
});
$('avatars').firstChild.classList.add('sel');
CHAT.forEach((c, id) => {
  const b = document.createElement('button');
  b.textContent = c;
  b.onclick = () => socket.emit('chat', { id });
  $('chat').append(b);
});

const profile = () => ({ name: $('name').value, avatar });
$('create').onclick = () => socket.emit('create', profile(), entered);
$('join').onclick = () => {
  const code = $('code').value.trim();
  if (!/^\d{6}$/.test(code)) return toast('Enter the 6-digit code');
  socket.emit('join', { ...profile(), code }, entered);
};
$('start').onclick = () => socket.emit('start', {}, r => r.error && toast(r.error));
$('again').onclick = () => socket.emit('again');
$('leave').onclick = $('exit').onclick = () => socket.emit('leave', {}, goHome);
$('snd').onclick = () => { sound = !sound; $('snd').textContent = sound ? '🔊' : '🔇'; };
$('full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  else toast('Use “Add to Home Screen” for full screen');
};
$('share').onclick = async () => {
  if (!S) return;
  const url = `${location.origin}/?room=${S.code}`;
  try {
    if (navigator.share) await navigator.share({ title: 'LUDO BAAZ', text: `Join my room ${S.code}`, url });
    else { await navigator.clipboard.writeText(url); toast('Invite link copied'); }
  } catch { prompt('Copy this invite link', url); }
};
$('roomcode').onclick = async () => {
  try { await navigator.clipboard.writeText(S.code); toast('Code copied'); }
  catch { toast('Long-press the code to copy it'); }
};
$('chatbtn').onclick = () => ($('chat').hidden = !$('chat').hidden);
const invite = new URLSearchParams(location.search).get('room') || '';
$('code').value = invite;
try { $('name').value = localStorage.getItem('baazName') || ''; } catch {}
$('name').onchange = () => { try { localStorage.setItem('baazName', $('name').value); } catch {} };

function resume() {
  const s = read();
  if (!s || (invite && invite !== s.code && !S)) return;
  resync = true;
  socket.emit('resume', s, res => {
    if (!res.error) me = res.color;
    else if (res.error === 'That room has ended') { goHome(); toast(res.error); }
    else setTimeout(resume, 3000);
  });
}
socket.on('connect', () => { $('net').hidden = true; resume(); });
socket.on('disconnect', reason => {
  $('net').hidden = false;
  if (reason === 'io server disconnect') socket.connect();
});
const wake = () => { if (!document.hidden && !socket.connected) socket.connect(); };
addEventListener('online', wake);
addEventListener('offline', () => ($('net').hidden = false));
document.addEventListener('visibilitychange', wake);
socket.on('kicked', () => { S = null; screen('home'); toast('This game was opened in another tab'); });
socket.on('chat', ({ color, id }) => {
  if (!S) return;
  const chip = document.querySelector(`[data-c="${color}"]`);
  if (!chip) return;
  const b = document.createElement('span');
  b.className = 'bubble';
  b.textContent = CHAT[id];
  chip.append(b);
  beep(700);
  setTimeout(() => b.remove(), 2000);
});

socket.on('state', s => {
  S = s;
  s.players.forEach(p => { if (resync || !anim[p.color] || s.state === 'lobby') anim[p.color] = p.tokens.map(still); });
  resync = false;
  endsAt = Date.now() + s.left;
  const turnNow = s.state === 'roll' && s.turn === me;
  if (turnNow && !wasMine) { beep(880, 0.15); beep(1175, 0.2, 0.15); navigator.vibrate?.(80); }
  wasMine = turnNow;
  const mine = s.players.find(p => p.color === me);
  $('over').hidden = s.state !== 'over';
  if (s.state === 'lobby') {
    celebrated = false;
    screen('lobby');
    $('roomcode').textContent = s.code;
    $('list').replaceChildren(...s.players.map(p => {
      const li = document.createElement('li');
      li.style.background = COL[p.color];
      li.textContent = `${AV[p.avatar]} ${p.name}${p.host ? ' 👑' : ''}${p.online ? '' : ' (offline)'}`;
      return li;
    }));
    $('start').hidden = !mine?.host;
    $('start').disabled = s.players.length < 2;
    $('wait').textContent = s.players.length < 2 ? 'Waiting for friends to join…'
      : mine?.host ? `${s.players.length} of 4 joined` : 'Waiting for the host to start';
    return;
  }
  screen('game');
  $('chips').replaceChildren(...s.players.map(p => {
    const d = document.createElement('div');
    d.className = 'chip' + (p.color === s.turn ? ' turn' : '');
    d.dataset.c = p.color;
    d.style.background = COL[p.color];
    d.textContent = `${AV[p.avatar]} ${p.name}${p.color === me ? ' (you)' : ''}${p.online ? '' : ' ⚠️'}`;
    return d;
  }));
  const current = s.players.find(p => p.color === s.turn);
  const myTurn = s.turn === me;
  $('scene').classList.toggle('ready', myTurn && s.state === 'roll');
  $('msg').textContent = s.note || (s.state === 'move'
    ? (myTurn ? `You rolled ${s.die}. Tap a glowing token` : `${current?.name} rolled ${s.die}`)
    : (myTurn ? 'Your turn. Tap the dice' : `${current?.name}’s turn`));
  if (s.rolls !== lastRolls) {
    lastRolls = s.rolls;
    if (s.die) {
      const [x, y] = [[0,0],[0,-90],[-90,0],[90,0],[0,90],[0,180]][s.die - 1];
      spins += 2;
      $('cube').style.transform = `translateZ(-26px) rotateX(${x + spins * 360}deg) rotateY(${y + spins * 360}deg)`;
      for (let i = 0; i < 6; i++) beep(150 + Math.random() * 250, 0.05, i * 0.1);
    }
  }
  if (s.state === 'over') {
    const w = s.players.find(p => p.color === s.winner);
    $('winner').textContent = `🏆 ${w ? w.name : 'Player'} wins!`;
    $('again').hidden = !mine?.host;
    if (!celebrated) celebrate();
  }
});

function celebrate() {
  celebrated = true;
  [523, 659, 784, 1047, 784, 1047].forEach((f, i) => beep(f, 0.25, i * 0.15));
  for (let i = 0; i < 70; i++) {
    const e = document.createElement('span');
    e.className = 'confetti';
    e.textContent = ['🎉', '⭐', '🎊', '🏆'][i % 4];
    e.style.left = Math.random() * 95 + 'vw';
    e.style.animationDelay = Math.random() * 2 + 's';
    document.body.append(e);
    setTimeout(() => e.remove(), 5500);
  }
}

$('scene').onclick = () => {
  if (S && S.state === 'roll' && S.turn === me) socket.emit('roll');
};

DOTS: {
  const dots = [[5],[1,9],[1,5,9],[1,3,7,9],[1,3,5,7,9],[1,3,4,6,7,9]];
  const faces = ['', 'rotateY(90deg)', 'rotateX(90deg)', 'rotateX(-90deg)', 'rotateY(-90deg)', 'rotateY(180deg)'];
  dots.forEach((d, i) => {
    const f = document.createElement('div');
    f.className = 'face';
    f.style.transform = `${faces[i]} translateZ(26px)`;
    d.forEach(n => {
      const dot = document.createElement('i');
      dot.style.gridArea = `${Math.ceil(n / 3)}/${(n - 1) % 3 + 1}`;
      f.append(dot);
    });
    $('cube').append(f);
  });
}

// ----- board drawing -----
const g = $('board').getContext('2d'), U = 60;
let hits = [];
function cell(c, p, i) {
  if (p < 0) return [BASE[c][0] + 2 + (i % 2) * 2, BASE[c][1] + 2 + (i >> 1) * 2];
  if (p < 51) { const t = TRACK[(START[c] + p) % 52]; return [t[0] + 0.5, t[1] + 0.5]; }
  if (p < 56) { const h = HOME[c]; return [h[0] + h[2] * (p - 51) + 0.5, h[1] + h[3] * (p - 51) + 0.5]; }
  const e = [[6.6, 7.5], [7.5, 6.6], [8.4, 7.5], [7.5, 8.4]][c];
  return [e[0] + (i % 2 - 0.5) * 0.3, e[1] + ((i >> 1) - 0.5) * 0.3];
}
function rect(x, y, w, h, fill) {
  g.fillStyle = fill; g.fillRect(x * U, y * U, w * U, h * U);
  g.strokeStyle = '#765'; g.lineWidth = 2; g.strokeRect(x * U, y * U, w * U, h * U);
}
function disc(x, y, r, fill) {
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill();
}
function drawBoard() {
  rect(0, 0, 15, 15, '#fff');
  BASE.forEach(([x, y], c) => {
    rect(x, y, 6, 6, COL[c]);
    rect(x + 0.8, y + 0.8, 4.4, 4.4, '#fff');
    for (let i = 0; i < 4; i++) { const [a, b] = cell(c, -1, i); disc(a * U, b * U, 40, COL[c] + '55'); }
    if (S.turn === c) { g.strokeStyle = '#fff'; g.lineWidth = 12; g.strokeRect(x * U + 10, y * U + 10, 340, 340); }
  });
  g.font = '42px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  TRACK.forEach(([x, y], i) => {
    const s = START.indexOf(i);
    rect(x, y, 1, 1, s >= 0 ? COL[s] : '#fff');
    if (SAFE.includes(i)) { g.fillStyle = '#654'; g.fillText('★', (x + 0.5) * U, (y + 0.53) * U); }
  });
  HOME.forEach(([x, y, dx, dy], c) => { for (let k = 0; k < 5; k++) rect(x + dx * k, y + dy * k, 1, 1, COL[c]); });
  [[6,6,6,9],[6,6,9,6],[9,6,9,9],[6,9,9,9]].forEach(([a, b, c, d], i) => {
    g.beginPath(); g.moveTo(a * U, b * U); g.lineTo(c * U, d * U); g.lineTo(450, 450); g.closePath();
    g.fillStyle = COL[i]; g.fill(); g.stroke();
  });
}
function pawn(x, y, s, color, glow) {
  const r = 23 * s;
  disc(x + 4, y + 10, r, '#0004');
  if (glow) {
    g.strokeStyle = '#111'; g.lineWidth = 6; g.setLineDash([10, 7]);
    g.lineDashOffset = -performance.now() / 30;
    g.beginPath(); g.arc(x, y, r + 10, 0, 7); g.stroke(); g.setLineDash([]);
  }
  const grad = g.createRadialGradient(x - r * 0.4, y - r, 2, x, y - r * 0.4, r * 1.7);
  grad.addColorStop(0, '#fff'); grad.addColorStop(0.3, color); grad.addColorStop(1, '#210');
  g.strokeStyle = '#fff'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(x - r, y + 8); g.quadraticCurveTo(x, y + 22, x + r, y + 8);
  g.lineTo(x + r * 0.35, y - r); g.lineTo(x - r * 0.35, y - r); g.closePath();
  g.fillStyle = grad; g.fill(); g.stroke();
  disc(x, y - r * 1.2, r * 0.62, grad); g.stroke();
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!S || S.state === 'lobby') return;
  const active = S.state === 'roll' || S.state === 'move';
  const left = Math.max(0, endsAt - Date.now());
  $('timer').style.setProperty('--p', active ? Math.min(100, left / 300) : 0);
  $('timer').style.setProperty('--c', COL[S.turn]);
  $('secs').textContent = active ? `${Math.ceil(left / 1000)}s` : '';
  S.players.forEach(p => p.tokens.forEach((to, i) => {
    const a = anim[p.color][i];
    const ms = to < 0 ? 45 : 170;
    if (now - a.t < ms || a.at === to) return;
    let next = a.at + 1;
    if (to < 0) next = a.at - 1;                  // captured: run back
    else if (a.at < 0) next = 0;
    else if (to < a.at) next = to;
    Object.assign(a, { prev: a.at, at: next, t: now });
    beep(to < 0 ? 200 : 450, 0.05);
  }));
  drawBoard();
  const groups = {}, list = [];
  S.players.forEach(p => p.tokens.forEach((to, i) => {
    const a = anim[p.color][i];
    const k = Math.min(1, (now - a.t) / (to < 0 ? 45 : 170));
    const xy = cell(p.color, a.at, i), from = cell(p.color, a.prev, i);
    const t = { c: p.color, i, x: from[0] + (xy[0] - from[0]) * k, y: from[1] + (xy[1] - from[1]) * k,
      lift: Math.sin(k * Math.PI) * 28 };
    (groups[xy.join()] ||= []).push(t);
    list.push(t);
  }));
  Object.values(groups).forEach(a => a.forEach((t, j) => {
    const n = a.length;
    t.s = n > 1 ? 0.72 : 1;
    if (n > 1) { t.x += (j % 3 - (Math.min(n, 3) - 1) / 2) * 0.3; t.y += Math.floor(j / 3) * 0.25; }
  }));
  hits = list.filter(t => S.state === 'move' && S.turn === me && t.c === me && S.movable.includes(t.i));
  list.sort((a, b) => a.y - b.y).forEach(t => pawn(t.x * U, t.y * U - t.lift, t.s, COL[t.c], hits.includes(t)));
}
requestAnimationFrame(frame);

$('board').addEventListener('pointerdown', e => {
  const r = $('board').getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * 15, y = (e.clientY - r.top) / r.height * 15;
  const d = t => Math.hypot(t.x - x, t.y - 0.3 - y);
  const t = [...hits].sort((a, b) => d(a) - d(b))[0];
  if (t && d(t) < 1.1) socket.emit('move', { token: t.i });
});
