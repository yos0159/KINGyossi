// robowar_bot.js
// Paste in browser console on the ROBOWAR page, or load it as a bookmarklet / script.

(async function bootstrapRobowarBot() {
  const GRID_W = 38;
  const GRID_H = 25;
  const STEP_DELAY_MS = 80;
  const OFF_ROUTE_PENALTY = 0.8;
  const MIN_TARGET_SCORE = 0.1;

  let botActive = false;
  let botTimer = null;
  let currentCode = null;
  let myName = null;

  const isFunc = (v) => typeof v === 'function';
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  function parseState() {
    if (window.gameState && window.gameState.robots) {
      return window.gameState;
    }
    return null;
  }

  async function fetchState() {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error('bad state fetch');
      return await res.json();
    } catch (e) {
      return parseState();
    }
  }

  function getMyRobot(state) {
    if (!state || !state.robots) return null;
    if (myName) {
      return state.robots.find((r) => r.name === myName) || null;
    }
    if (state.robots.length === 1) return state.robots[0];
    return state.robots[0];
  }

  function isObstacle(x, y, obstacles) {
    return obstacles.some(([ox, oy]) => ox === x && oy === y);
  }

  function isOccupiedByOther(x, y, state, me) {
    return state.robots.some((r) => {
      if (me && r.name === me.name) return false;
      return r.x === x && r.y === y;
    });
  }

  function manhattan(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  function getNeighbors(cell, obstacles, state, me) {
    const dirs = [
      [0, 1, 'UP'],
      [0, -1, 'DOWN'],
      [-1, 0, 'LEFT'],
      [1, 0, 'RIGHT'],
      [0, 0, 'STAY'],
    ];

    const out = [];
    for (const [dx, dy, move] of dirs) {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
      if (isObstacle(nx, ny, obstacles)) continue;
      if (isOccupiedByOther(nx, ny, state, me)) continue;
      out.push({ x: nx, y: ny, move });
    }
    return out;
  }

  function pathStep(from, to, obstacles, state, me) {
    const queue = [{ ...from, dist: 0, parent: null }];
    const seen = new Set([`${from.x},${from.y}`]);

    while (queue.length) {
      const cur = queue.shift();
      if (cur.x === to.x && cur.y === to.y) {
        let node = cur;
        while (node.parent) {
          const prev = node.parent;
          if (prev.x === from.x && prev.y === from.y) {
            return node;
          }
          node = prev;
        }
        return from;
      }

      for (const next of getNeighbors(cur, obstacles, state, me)) {
        const key = `${next.x},${next.y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ ...next, dist: cur.dist + 1, parent: cur });
      }
    }

    return null;
  }

  function choosePrize(state, me, obstacles) {
    if (!state.prizes.length) return null;

    const mePos = { x: me.x, y: me.y };
    const currentPath = pathStep(mePos, mePos, obstacles, state, me);

    const scored = state.prizes.map((prize) => {
      const dist = manhattan(mePos, prize);
      const path = pathStep(mePos, prize, obstacles, state, me);
      const shortest = path ? path.dist : 999;

      // Prefer high-value prizes, but don't over-penalize slight detours.
      const routePenalty = shortest > 0 ? Math.max(0, shortest - dist) * OFF_ROUTE_PENALTY : 0;
      const freshnessPenalty = prize.value <= 1 ? 0.75 : 0;
      const score = (prize.value * 8) - (shortest * 1.2) - routePenalty - freshnessPenalty;

      return { prize, shortest, score, dist };
    });

    scored.sort((a, b) => b.score - a.score);

    const top = scored[0];
    if (!top || top.score < MIN_TARGET_SCORE) {
      return null;
    }

    // Slightly bias toward the closest prize when the score is close.
    const best = scored.find((item) => item.score >= top.score * 0.9);
    return best ? best.prize : top.prize;
  }

  function chooseMove(state, me, obstacles) {
    const target = choosePrize(state, me, obstacles);
    if (!target) {
      return 'STAY';
    }

    const step = pathStep({ x: me.x, y: me.y }, target, obstacles, state, me);
    if (!step) {
      return 'STAY';
    }

    // Reconstruct first step from current position to target.
    const next = [
      { dx: 0, dy: 1, move: 'UP' },
      { dx: 0, dy: -1, move: 'DOWN' },
      { dx: -1, dy: 0, move: 'LEFT' },
      { dx: 1, dy: 0, move: 'RIGHT' },
    ].find((m) => step.x === me.x + m.dx && step.y === me.y + m.dy);

    return next ? next.move : 'STAY';
  }

  async function tick() {
    if (!botActive) return;

    const state = await fetchState();
    if (!state || !state.running || state.paused) return;

    const me = getMyRobot(state);
    if (!me) return;

    if (myName !== me.name) {
      myName = me.name;
    }

    const move = chooseMove(state, me, state.obstacles);
    if (move && isFunc(window.move)) {
      window.move(move);
    }
  }

  function startBot(code) {
    if (!code) {
      console.warn('[robowar_bot] need a code. call startBot("YOUR_CODE")');
      return;
    }

    currentCode = code;
    botActive = true;

    if (isFunc(window.auth)) {
      window.auth(code);
    }

    if (botTimer) clearInterval(botTimer);
    botTimer = setInterval(tick, STEP_DELAY_MS);

    console.log('[robowar_bot] started');
  }

  function stopBot() {
    botActive = false;
    if (botTimer) clearInterval(botTimer);
    botTimer = null;
    console.log('[robowar_bot] stopped');
  }

  window.robowarBot = {
    start: startBot,
    stop: stopBot,
    tick,
  };

  console.log('[robowar_bot] loaded. Call robowarBot.start("YOUR_CODE")');
})();

// example:
// robowarBot.start('YOUR_CODE');
