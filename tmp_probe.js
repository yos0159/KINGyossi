const { WebSocket } = require('ws');
const SERVER = 'http://192.168.60.104:5064';
const ws = new WebSocket(SERVER.replace(/^http/, 'ws') + '/');
let myName = null;
let sent = 0;
let lastMove = null;

const MOVES = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
const DELTAS = { UP: [0, 1], DOWN: [0, -1], LEFT: [-1, 0], RIGHT: [1, 0] };

const isLegalMove = (robot, move, obstSet, W, H) => {
  const [dx, dy] = DELTAS[move];
  const nx = robot.x + dx;
  const ny = robot.y + dy;
  return nx >= 0 && nx < W && ny >= 0 && ny < H;
};

const fallbackMove = (robot, obstSet, W, H, lastMove) => {
  const preferred = MOVES.filter(move => move !== lastMove && isLegalMove(robot, move, obstSet, W, H));
  if (preferred.length) return preferred[0];

  const legal = MOVES.filter(move => isLegalMove(robot, move, obstSet, W, H));
  if (legal.length) return legal[0];

  return MOVES[0];
};

const bfsMove = (sx, sy, tx, ty, obstSet, W, H) => {
  if (sx === tx && sy === ty) return 'STAY';
  const key = (x, y) => `${x},${y}`;
  const queue = [[sx, sy, null]];
  const seen = new Set([key(sx, sy)]);

  while (queue.length) {
    const [x, y, first] = queue.shift();
    for (const move of MOVES) {
      const [dx, dy] = DELTAS[move];
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      const fm = first || move;
      if (nx === tx && ny === ty) return fm;
      seen.add(k);
      queue.push([nx, ny, fm]);
    }
  }
  return null;
};

const chooseMove = (robot, prizes, obstSet, W, H, lastMove) => {
  if (!prizes.length) return fallbackMove(robot, obstSet, W, H, lastMove);

  const ranked = prizes
    .map(p => ({ p, score: p.value / (Math.abs(p.x - robot.x) + Math.abs(p.y - robot.y) + 1) }))
    .sort((a, b) => b.score - a.score);

  for (const { p } of ranked) {
    const candidate = bfsMove(robot.x, robot.y, p.x, p.y, obstSet, W, H);
    if (candidate && candidate !== 'STAY') return candidate;
  }

  return fallbackMove(robot, obstSet, W, H, lastMove);
};

ws.on('open', () => {
  console.log('open');
  ws.send(JSON.stringify({ type: 'auth', code: '6543278901' }));
});

ws.on('message', raw => {
  const msg = JSON.parse(raw.toString());

  if (msg.type === 'auth_result') {
    console.log('auth_result', JSON.stringify(msg));
    myName = msg.name;
    return;
  }

  if (msg.type === 'state') {
    const robot = msg.robots.find(r => r.name === myName);
    console.log('state', msg.step, JSON.stringify(robot && { x: robot.x, y: robot.y, score: robot.score }));
    if (!robot) return;

    const prizes = msg.prizes || [];
    const obstSet = new Set((msg.obstacles || []).map(([x, y]) => `${x},${y}`));
    const move = chooseMove(robot, prizes, obstSet, msg.grid.width, msg.grid.height, lastMove);
    lastMove = move;

    ws.send(JSON.stringify({ type: 'cmd', move }));
    sent++;
    console.log('sent', sent, move);
  }
});

ws.on('error', e => console.log('error', e.message));
ws.on('close', () => console.log('close'));
setTimeout(() => { ws.close(); console.log('closing after 5s'); }, 5000);
