// Production rules on loopback only. Usage after build:server: node scripts/arena-load.mjs 30:30 30:31 30:60
import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from 'colyseus.js';

const serverVcpu = Number(process.env.SERVER_VCPU || 0);
const loopback = '127.0.0.1';
const now = () => performance.now();
const round = (n) => Math.round(n * 100) / 100;
function p95(values) {
  values.sort((a, b) => a - b);
  return values.length ? round(values[Math.ceil(values.length * 0.95) - 1]) : null;
}

// Optional Linux rehearsal. Fail closed if the OS didn't actually apply the requested quota.
function verifyQuota() {
  const group = readFileSync('/proc/self/cgroup', 'utf8').trim().split('::')[1];
  const read = (name) => readFileSync('/sys/fs/cgroup' + group + '/' + name, 'utf8').trim();
  const [quota, period] = read('cpu.max').split(' ').map(Number);
  if (quota / period !== serverVcpu || Number(read('memory.max')) !== serverVcpu * 2 ** 31)
    throw Error('Server limits not applied');
}

async function serve(limit) {
  if (serverVcpu) verifyQuota();
  const require = createRequire(new URL('../server/package.json', import.meta.url));
  const { Server } = require('colyseus');
  const { WebSocketTransport } = require('@colyseus/ws-transport');
  const { GameRoom } = require('./dist/rooms/GameRoom.js');
  const { registerPublicArena } = require('./dist/rooms/publicArena.js');
  const transport = new WebSocketTransport({ pingInterval: 5000, pingMaxRetries: 3 });
  const server = new Server({ transport, greet: false });
  const rooms = new Set(),
    ticks = [];
  let measuring = false;
  class MeasuredRoom extends GameRoom {
    maxClients = limit;
    async onCreate(options) {
      await super.onCreate(options);
      rooms.add(this);
    }
    stepArena(dt) {
      if (measuring) ticks.push(dt);
      super.stepArena(dt);
    }
    onDispose() {
      rooms.delete(this);
      super.onDispose();
    }
  }
  registerPublicArena(server, MeasuredRoom);
  await server.listen(0, loopback);
  // Count the WS connection bytes at the transport, excluding HTTP, TLS and internet routing.
  const bytes = () =>
    [...rooms].flatMap((r) => [...r.clients]).reduce((n, c) => n + c.ref._socket.bytesWritten, 0);
  let start, cpu, sent;
  process.on('message', (action) => {
    if (action === 'start') {
      sent = bytes();
      start = now();
      cpu = process.cpuUsage();
      measuring = true;
      process.send('ready');
    } else if (action === 'stop') {
      measuring = false;
      const seconds = (now() - start) / 1000,
        usage = process.cpuUsage(cpu);
      const counts = [...rooms].map((r) => r.clients.length);
      process.send({
        counts,
        bots: [...rooms].reduce((n, r) => n + r.state.brains.size, 0),
        cpuCores: round((usage.user + usage.system) / 1e6 / seconds),
        rssMiB: round(process.memoryUsage().rss / 2 ** 20),
        ticksPerSecond: round(ticks.length / rooms.size / seconds),
        tickP95: p95(ticks),
        outgoingKBps: round((bytes() - sent) / 1000 / seconds),
      });
    }
  });
  process.send(transport.server.address().port);
}

async function players(port, first, count, wave) {
  const rooms = [],
    joins = [],
    pings = [],
    gaps = [];
  let measuring = false,
    sent = 0,
    dropped = 0,
    step = 0;
  const connect = async (i) => {
    const start = now();
    const room = await new Client('ws://' + loopback + ':' + port).joinOrCreate('game_room', {
      name: 'Pilot ' + i,
    });
    room.onLeave(() => dropped++);
    room.onMessage('*', () => {});
    room.onMessage('pong', (data) => pings.push(now() - data.t));
    let last;
    room.onStateChange(() => {
      if (!measuring) return;
      const at = now();
      if (last) gaps.push(at - last);
      last = at;
    });
    while (!room.state?.players?.has(room.sessionId)) {
      if (now() - start > 10000) throw Error('Join timed out');
      await wait(10);
    }
    rooms.push({ room, i });
    joins.push(now() - start);
  };
  // Stagger steering, aiming, captures and releases. Clients still decode every actual server patch.
  const interval = setInterval(() => {
    for (const { room, i } of rooms) {
      if (!room.connection.isOpen) continue;
      const angle = i * 7.1 + step / 26,
        phase = (step + i) % 70;
      const vector = { x: Math.cos(angle), y: Math.sin(angle) };
      room.send('steer', vector);
      room.send('aim', vector);
      if (phase === 0) room.send('inhale');
      if (phase === 24) room.send('exhale');
      if (phase === 32) room.send('tap');
      if (phase === 49) room.send('placeWeapon');
      if (measuring && (step + i) % 20 === 0) {
        room.send('ping', { t: now() });
        sent++;
      }
    }
    step++;
  }, 50);
  for (let i = first; i < first + count; i += wave) {
    await Promise.all(Array.from({ length: Math.min(wave, first + count - i) }, (_, j) => connect(i + j)));
  }
  process.on('message', async (action) => {
    if (action === 'start') {
      measuring = true;
      step = 0;
      process.send('ready');
    }
    if (action === 'stop') {
      measuring = false;
      clearInterval(interval);
      await wait(750);
      process.send({ joins, pings, gaps, sent, dropped, step });
    }
  });
  process.send('joined');
}

async function trial(limit, total, seconds) {
  // Avoid spending the entire trial on the join ramp when deliberately probing overload.
  const wave = total > 250 ? 16 : 5;
  const children = [];
  let admitted = 0, timedOut = false;
  function launch(...args) {
    const capped = args[0] === 'server' && serverVcpu > 0;
    const runtime = capped ? '/run/user/' + process.getuid() : '';
    const child = fork(new URL(import.meta.url), args.map(String), {
      windowsHide: true,
      ...(capped && {
        execPath: '/usr/bin/systemd-run',
        execArgv: [
          '--user',
          '--scope',
          '--quiet',
          '-p',
          'CPUQuota=' + serverVcpu * 100 + '%',
          '-p',
          'MemoryMax=' + serverVcpu * 2 + 'G',
          process.execPath,
        ],
      }),
      // Exclude any real owner credentials, storage and notification configuration.
      env: {
        NODE_ENV: 'production',
        LOG_LEVEL: 'error',
        SystemRoot: process.env.SystemRoot,
        ...(capped && {
          SERVER_VCPU: String(serverVcpu),
          XDG_RUNTIME_DIR: runtime,
          DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + runtime + '/bus',
        }),
      },
    });
    children.push(child);
    return child;
  }
  function reply(child, command) {
    return new Promise((resolve, reject) => {
      const failed = () => reject(Error((timedOut ? 'Time limit reached' : 'Benchmark process stopped') +
        ' after ' + admitted + ' confirmed joins out of ' + total));
      child.once('exit', failed);
      child.once('message', (data) => {
        child.off('exit', failed);
        resolve(data);
      });
      if (!child.connected) return failed();
      if (command) child.send(command);
    });
  }
  const timeout = setTimeout(() => {
    timedOut = true;
    for (const child of children) child.kill();
  }, 240000);
  try {
    if (![0, 0.5, 1].includes(serverVcpu))
      throw Error('Set SERVER_VCPU to 0.5 or 1, or omit for unrestricted measurements');
    if (serverVcpu && process.platform !== 'linux') throw Error('SERVER_VCPU requires Linux and systemd');
    const server = launch('server', limit);
    const port = await reply(server);
    for (let first = 1; first <= total; first += 32) {
      const count = Math.min(32, total - first + 1);
      await reply(launch('clients', port, first, count, wave));
      admitted += count;
    }
    await wait(2000);
    await Promise.all(children.map((child) => reply(child, 'start')));
    await wait(seconds * 1000);
    const [stats, ...clients] = await Promise.all(children.map((child) => reply(child, 'stop')));
    const flat = (key) => clients.flatMap((c) => c[key]);
    const sum = (key) => flat(key).reduce((a, b) => a + b, 0);
    const result = {
      limit,
      total,
      seconds,
      wave,
      serverVcpu: serverVcpu || null,
      ...stats,
      joinP95: p95(flat('joins')),
      gapP95: p95(flat('gaps')),
      pingP95: p95(flat('pings')),
      sent: sum('sent'),
      missing: sum('sent') - flat('pings').length,
      dropped: sum('dropped'),
      minInputHz: round(Math.min(...flat('step')) / seconds),
    };
    console.log(JSON.stringify(result));
    if (
      result.dropped ||
      result.missing ||
      !result.sent ||
      result.gapP95 === null ||
      stats.counts.some((n) => n > limit) ||
      stats.counts.reduce((a, b) => a + b, 0) !== total
    )
      process.exitCode = 1;
  } finally {
    clearTimeout(timeout);
    for (const child of children.reverse()) child.kill();
  }
}

const [, , role, ...args] = process.argv;
if (process.send) {
  process.on('disconnect', () => process.exit());
  if (role === 'server') await serve(Number(args[0]));
  else await players(...args.map(Number));
} else {
  const seconds = Number(process.env.SAMPLE_SECONDS || 15);
  if (!(seconds >= 5 && seconds <= 60)) throw Error('Sample for 5–60 seconds');
  for (const pair of role ? [role, ...args] : ['30:30']) {
    const [limit, total] = pair.split(':').map(Number);
    if (![24, 30, 32, 48].includes(limit) || !Number.isInteger(total) || total < 1 || total > 500)
      throw Error('Use limit:clients, e.g. 30:90');
    await trial(limit, total, seconds);
  }
}
