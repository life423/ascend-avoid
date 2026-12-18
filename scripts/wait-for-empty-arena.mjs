#!/usr/bin/env node
// Deploy gate: wait until no human is playing before production is replaced, because a new
// revision closes every arena and players lose their run. Reads the public counts at /api/stats.
//
//   node scripts/wait-for-empty-arena.mjs [--url https://ascendavoid.com/api/stats] [--max-minutes 120]
//
// Exit 0 when the arena is empty (two checks in a row), when the stats endpoint does not exist
// yet (a server older than this gate), or when no server accepts a connection at all (nobody can
// be playing). Exit 1 if people are still playing, or the count is still unknown, after --max-minutes.

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const url = option('url', process.env.STATS_URL || 'https://ascendavoid.com/api/stats');
const maxMinutes = Number(option('max-minutes', process.env.MAX_WAIT_MINUTES || '120'));
const intervalMs = Number(option('interval-seconds', '30')) * 1000;
const deadline = Date.now() + (Number.isFinite(maxMinutes) && maxMinutes >= 0 ? maxMinutes : 120) * 60_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const clock = () => new Date().toISOString().slice(11, 19) + 'Z';

// Only a failed connection (no server answering at all) means nobody can be playing. An HTTP error,
// a timeout or a malformed answer leaves the player count unknown, so the gate keeps waiting.
async function read() {
  let unknown = 'no answer';
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response;
    try {
      response = await fetch(url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(10_000) });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      unknown = timedOut ? 'timed out' : `connection failed (${error?.cause?.code || error.message})`;
      console.log(`${clock()} Could not reach ${url} (attempt ${attempt}/3): ${unknown}`);
      if (attempt < 3) { await sleep(5_000); continue; }
      return timedOut ? { unknown } : { unreachable: true };
    }
    if (response.status === 404) return { missing: true };
    try {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      const humans = Number(body?.online?.humans);
      if (!Number.isInteger(humans) || humans < 0) throw new Error('unexpected response');
      return { humans, arena: Number(body.online.arena) || 0, practice: Number(body.online.practice) || 0 };
    } catch (error) {
      unknown = error.message;
      console.log(`${clock()} ${url} answered without a usable count (attempt ${attempt}/3): ${unknown}`);
      if (attempt < 3) await sleep(5_000);
    }
  }
  return { unknown };
}

let emptyChecks = 0;
for (;;) {
  const stats = await read();
  if (stats.missing) {
    console.log(`${clock()} ${url} does not exist on the running server yet; deploying without the gate this once.`);
    process.exit(0);
  }
  if (stats.unreachable) {
    console.log(`${clock()} The game server is unreachable, so nobody can be playing; deploying.`);
    process.exit(0);
  }
  if (stats.unknown) {
    emptyChecks = 0;
    console.log(`${clock()} The player count is unknown (${stats.unknown}). Waiting rather than risk disconnecting anyone.`);
  } else if (stats.humans === 0) {
    emptyChecks++;
    // Two empty readings in a row, so a player who is mid-reconnect is not caught by the switch.
    if (emptyChecks >= 2) { console.log(`${clock()} No one is playing. Deploying now.`); process.exit(0); }
    console.log(`${clock()} No one is playing. Confirming once more in ${intervalMs / 1000}s.`);
  } else {
    emptyChecks = 0;
    console.log(`${clock()} ${stats.humans} playing (${stats.arena} in arenas, ${stats.practice} in practice). Waiting so they are not disconnected.`);
  }
  if (stats.humans !== 0 && Date.now() + intervalMs > deadline) {
    console.log(`::error::${stats.unknown ? 'The player count was still unknown' : 'People were still playing'} after ${maxMinutes} minutes, so this deploy stopped without replacing the server. `
      + 'Re-run it later, or run "Deploy to Azure - Production" manually with "force" checked to deploy anyway.');
    process.exit(1);
  }
  await sleep(intervalMs);
}
