const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2048 });

const START = [0, 13, 26, 39];              // red, green, yellow, blue
const SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
const SEATS = [0, 2, 1, 3];                 // two players sit diagonally
const AVATARS = 8, CHATS = 10;
const rooms = new Map();
const buckets = new Map();

function limited(key, max, ms) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.reset) buckets.set(key, (b = { n: 0, reset: now + ms }));
  return ++b.n > max;
}

const find = (r, color) => r.players.find(p => p.color === color);
const square = (color, pos) => (pos >= 0 && pos < 51 ? (START[color] + pos) % 52 : -1);
const canMove = (pos, die) => (pos < 0 ? die === 6 : pos + die <= 56);

function view(r) {
  return {
    code: r.code, state: r.state, turn: r.turn, die: r.die, rolls: r.rolls,
    movable: r.movable, winner: r.winner, note: r.note,
    left: Math.max(0, (r.deadline || 0) - Date.now()),
    players: r.players.map(p => ({
      name: p.name, avatar: p.avatar, color: p.color, online: p.online,
      tokens: p.tokens, host: p.token === r.host
    }))
  };
}

// Arms the turn timer, then sends state. A reconnect never refills the clock.
function update(r) {
  r.touched = Date.now();
  clearTimeout(r.timer);
  const active = (r.state === 'roll' || r.state === 'move') && r.players.some(p => p.online);
  if (active) {
    const now = Date.now();
    const key = `${r.turn}:${r.state}:${r.rolls}`;
    if (r.key !== key) { r.key = key; r.deadline = now + 30000; }
    let ms = Math.max(3000, r.deadline - now);
    if (!find(r, r.turn).online) ms = Math.min(ms, 12000);
    r.deadline = now + ms;
    r.timer = setTimeout(() => {
      if (r.state === 'roll') roll(r);
      else if (r.state === 'move') move(r, r.movable[0]);
    }, ms);
  } else r.deadline = 0;
  io.to(r.code).emit('state', view(r));
}

function nextTurn(r) {
  const order = r.players.map(p => p.color).sort();
  r.turn = order.find(c => c > r.turn) ?? order[0];
  r.sixes = 0;
  r.movable = [];
  r.state = 'roll';
}

function roll(r) {
  if (r.state !== 'roll') return;
  r.die = crypto.randomInt(1, 7);
  r.rolls++;
  r.sixes = r.die === 6 ? r.sixes + 1 : 0;
  const p = find(r, r.turn);
  r.movable = [0, 1, 2, 3].filter(i => canMove(p.tokens[i], r.die));
  if (r.sixes === 3 || !r.movable.length) {
    r.note = r.sixes === 3 ? `${p.name} rolled three sixes and loses the turn` : `${p.name} has no move`;
    r.state = 'wait';
    r.movable = [];
    update(r);
    r.pause = setTimeout(() => { nextTurn(r); update(r); }, 1600);
    return;
  }
  r.note = '';
  r.state = 'move';
  update(r);
}

function move(r, i) {
  if (r.state !== 'move' || !r.movable.includes(i)) return;
  const p = find(r, r.turn);
  const to = p.tokens[i] < 0 ? 0 : p.tokens[i] + r.die;
  p.tokens[i] = to;
  let captured = false;
  const s = square(p.color, to);
  if (s >= 0 && !SAFE.includes(s)) {
    for (const o of r.players) {
      if (o === p) continue;
      o.tokens.forEach((pos, k) => {
        if (square(o.color, pos) === s) {
          o.tokens[k] = -1;
          captured = true;
          r.note = `${p.name} captured ${o.name}!`;
        }
      });
    }
  }
  r.movable = [];
  if (p.tokens.every(t => t === 56)) {
    r.state = 'over';
    r.winner = p.color;
  } else if (r.die === 6 || captured || to === 56) {
    if (r.die !== 6) r.sixes = 0;
    r.state = 'roll';
  } else nextTurn(r);
  update(r);
}

function destroy(r) {
  clearTimeout(r.timer);
  clearTimeout(r.pause);
  rooms.delete(r.code);
}

function leave(r, p) {
  r.players = r.players.filter(x => x !== p);
  if (!r.players.length) return destroy(r);
  if (r.host === p.token) r.host = r.players[0].token;
  r.note = `${p.name} left`;
  if (r.state !== 'lobby' && r.state !== 'over') {
    if (r.players.length === 1) {
      clearTimeout(r.pause);
      r.state = 'over';
      r.winner = r.players[0].color;
    } else if (r.turn === p.color) {
      clearTimeout(r.pause);
      nextTurn(r);
    }
  }
  update(r);
}

const cleanName = n => String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Player';

function addPlayer(r, socket, data) {
  const color = SEATS.find(c => !find(r, c));
  const avatar = Number.isInteger(data.avatar) && data.avatar >= 0 && data.avatar < AVATARS ? data.avatar : 0;
  const p = { token: crypto.randomUUID(), name: cleanName(data.name), avatar, color, tokens: [-1, -1, -1, -1] };
  r.players.push(p);
  attach(r, p, socket);
  return p;
}

function attach(r, p, socket) {
  if (p.sid && p.sid !== socket.id) {
    const old = io.sockets.sockets.get(p.sid);
    if (old) { old.emit('kicked'); old.leave(r.code); old.data = {}; }
  }
  p.sid = socket.id;
  p.online = true;
  socket.data = { code: r.code, token: p.token };
  socket.join(r.code);
}

io.on('connection', socket => {
  const forwarded = socket.handshake.headers['x-forwarded-for'];
  const ip = forwarded ? forwarded.split(',').pop().trim() : socket.handshake.address;

  const context = () => {
    const r = rooms.get(socket.data.code);
    const p = r && r.players.find(x => x.token === socket.data.token && x.sid === socket.id);
    return p ? { r, p } : null;
  };

  function on(event, max, ms, fn) {
    socket.on(event, (data, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (limited(`${socket.id}:${event}`, max, ms)) return reply({ error: 'Slow down a little' });
      fn(data && typeof data === 'object' ? data : {}, reply);
    });
  }

  on('create', 3, 60000, (d, reply) => {
    if (context()) return reply({ error: 'Already in a room' });
    if (limited(`create:${ip}`, 20, 600000) || rooms.size >= 2000) return reply({ error: 'Try again later' });
    let code;
    do code = String(crypto.randomInt(100000, 1000000)); while (rooms.has(code));
    const r = { code, players: [], state: 'lobby', turn: 0, die: 0, rolls: 0, sixes: 0, movable: [], winner: null, note: '' };
    rooms.set(code, r);
    const p = addPlayer(r, socket, d);
    r.host = p.token;
    reply({ code, token: p.token, color: p.color });
    update(r);
  });

  on('join', 8, 60000, (d, reply) => {
    if (context()) return reply({ error: 'Already in a room' });
    if (limited(`join:${ip}`, 30, 600000)) return reply({ error: 'Too many attempts. Wait a few minutes' });
    const r = rooms.get(String(d.code));
    if (!r) return reply({ error: 'Room not found' });
    if (r.state !== 'lobby') return reply({ error: 'Match already started' });
    if (r.players.length >= 4) return reply({ error: 'Room is full' });
    const p = addPlayer(r, socket, d);
    reply({ code: r.code, token: p.token, color: p.color });
    update(r);
  });

  on('resume', 10, 60000, (d, reply) => {
    const r = rooms.get(String(d.code));
    const p = r && r.players.find(x => x.token === d.token);
    if (!p) return reply({ error: 'That room has ended' });
    attach(r, p, socket);
    reply({ code: r.code, token: p.token, color: p.color });
    update(r);
  });

  on('start', 3, 5000, (d, reply) => {
    const c = context();
    if (!c || c.p.token !== c.r.host) return reply({ error: 'Only the host can start' });
    if (c.r.state !== 'lobby') return reply({ error: 'Already started' });
    if (c.r.players.filter(p => p.online).length < 2) return reply({ error: 'Need at least 2 players' });
    c.r.turn = Math.min(...c.r.players.map(p => p.color));
    c.r.state = 'roll';
    c.r.note = '';
    update(c.r);
  });

  on('roll', 5, 2000, () => {
    const c = context();
    if (c && c.p.color === c.r.turn) roll(c.r);
  });

  on('move', 5, 2000, d => {
    const c = context();
    if (c && c.p.color === c.r.turn && Number.isInteger(d.token)) move(c.r, d.token);
  });

  on('chat', 4, 5000, d => {
    const c = context();
    if (c && Number.isInteger(d.id) && d.id >= 0 && d.id < CHATS) {
      io.to(c.r.code).emit('chat', { color: c.p.color, id: d.id });
    }
  });

  on('again', 3, 5000, () => {
    const c = context();
    if (!c || c.p.token !== c.r.host || c.r.state !== 'over') return;
    Object.assign(c.r, { state: 'lobby', winner: null, die: 0, sixes: 0, movable: [], note: '' });
    c.r.players.forEach(p => (p.tokens = [-1, -1, -1, -1]));
    c.r.key = '';
    update(c.r);
  });

  on('leave', 3, 5000, (d, reply) => {
    const c = context();
    if (c) {
      socket.leave(c.r.code);
      socket.data = {};
      leave(c.r, c.p);
    }
    reply({});
  });

  socket.on('disconnect', () => {
    const c = context();
    if (!c) return;
    c.p.online = false;
    update(c.r);
    // In the lobby, pass the host role on if the host stays away.
    setTimeout(() => {
      const next = c.r.players.find(p => p.online);
      if (rooms.get(c.r.code) === c.r && c.r.state === 'lobby' && c.r.host === c.p.token && !c.p.online && next) {
        c.r.host = next.token;
        update(c.r);
      }
    }, 30000);
  });
});

// Remove abandoned rooms and expired rate-limit entries.
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    const idle = now - r.touched;
    if (idle > 3600000 || (idle > 600000 && !r.players.some(p => p.online))) destroy(r);
  }
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 60000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`LUDO BAAZ running on port ${PORT}`));
