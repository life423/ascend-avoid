import { PLAYER_STATE, ROUND, SURGE } from '../constants/gameConstants.js';
import type { GameState } from '../schema/GameState.js';
import { resetWeaponsForRound } from './weapons.js';
import { dropRelic, enableRelic } from './relic.js';
import { faceSomebody } from './critters.js';
import { applyTwist, twistFor } from './twists.js';

/** One finisher on the results screen. Bots are listed exactly like people, as on the leaderboard. */
export interface RoundStanding { id: string; name: string; gems: number }

/** A moment worth a mention, whoever won: the most catches, hits or escapes this round */
export interface RoundAward { kind: 'catches' | 'hits' | 'escapes'; id: string; name: string; count: number }

const AWARDS = [['catches', 'roundCatches'], ['hits', 'roundHits'], ['escapes', 'roundEscapes']] as const;

/** One award of each kind to whoever did it most; nobody gets one for doing nothing. Ties keep join order. */
export function roundAwards(state: GameState): RoundAward[] {
  const awards: RoundAward[] = [];
  for (const [kind, field] of AWARDS) {
    const best = [...state.players.values()].sort((a, b) => b[field] - a[field] || a.playerIndex - b.playerIndex)[0];
    if (best && best[field] > 0) awards.push({ kind, id: best.sessionId, name: best.name, count: best[field] });
  }
  return awards;
}

export interface RoundOver {
  round: number;
  /** Everyone in the arena when time ran out, most gems first */
  standings: RoundStanding[];
  /** Who stood out besides the winner, bots and people alike */
  awards: RoundAward[];
  /** The twist of the round about to start, "" when rounds have none */
  next: string;
  /** When the next round's play begins (world ms), for the "Next round in" countdown */
  nextAt: number;
}

/** When the round slot that contains `wallNow` ends (wall-clock ms), so rounds line up on :00, :05, :10... */
export function roundSlotEnd(wallNow: number, length: number = ROUND.LENGTH_MS): number {
  return Math.floor(wallNow / length) * length + length;
}

/**
 * Switch rounds on for a world (the public arena does; tests and lessons don't unless they ask).
 * The first round ends at the next clock slot, or the one after if that is too close to be a real round.
 */
export function enableRounds(state: GameState, wallNow: number = Date.now()): void {
  state.roundsOn = true;
  state.roundPhase = 'playing';
  state.roundNumber = 1;
  state.roundStartedAt = state.time;
  let end = roundSlotEnd(wallNow);
  if (end - wallNow < ROUND.MIN_FIRST_MS) end += ROUND.LENGTH_MS;
  state.roundEndsAt = state.time + (end - wallNow);
}

/** Everyone, most gems first. Ties keep join order, so the same arena always ranks the same way. */
export function roundStandings(state: GameState): RoundStanding[] {
  return [...state.players.values()]
    .sort((a, b) => b.gems - a.gems || a.playerIndex - b.playerIndex)
    .map(player => ({ id: player.sessionId, name: player.name, gems: player.gems }));
}

/** Called every tick: ends the round when time is up, and starts the next one after the results pause. */
export function updateRounds(state: GameState, now: number, wallNow: number = now): void {
  if (!state.roundsOn || state.time < state.roundEndsAt) return;
  if (state.roundPhase === 'playing') endRound(state, now, wallNow);
  else startRound(state);
}

/**
 * Time is up. The winner is whoever holds the most gems right now; then the whole arena starts over
 * with exactly the same reset for every creature, bot or person: zero gems, a fresh safe spot, no
 * weapon, relic or captive carried over, and the same protection while the results are shown.
 */
export function endRound(state: GameState, now: number, wallNow: number = now): RoundOver {
  const standings = roundStandings(state);
  // The next round ends on the following clock slot; the results pause comes out of it, the same for everyone
  const nextAt = state.time + ROUND.RESULTS_MS;
  let end = roundSlotEnd(wallNow + ROUND.RESULTS_MS);
  if (end - wallNow < ROUND.RESULTS_MS + ROUND.MIN_FIRST_MS) end += ROUND.LENGTH_MS;
  state.nextRoundEndsAt = state.time + (end - wallNow);
  const next = state.twistsOn ? twistFor(end) : '';
  const result: RoundOver = { round: state.roundNumber, standings, awards: roundAwards(state), next, nextAt };
  // The pause starts first, so every respawn below is protected until play resumes (see GameState.spawn)
  state.roundPhase = 'results';
  state.roundEndsAt = nextAt;
  resetArena(state, now);
  if (next) applyTwist(state, next, ROUND.RESULTS_MS);
  state.onEvent?.('roundOver', result as unknown as Record<string, unknown>);
  return result;
}

export function startRound(state: GameState): void {
  state.roundPhase = 'playing';
  state.roundNumber += 1;
  state.roundStartedAt = state.time;
  state.roundEndsAt = state.nextRoundEndsAt > state.time ? state.nextRoundEndsAt : state.time + ROUND.LENGTH_MS;
  state.nextRoundEndsAt = 0;
  state.onEvent?.('roundStart', { round: state.roundNumber, twist: state.roundTwist, endsAt: state.roundEndsAt });
}

function resetArena(state: GameState, now: number): void {
  const { worldWidth, worldHeight } = state;
  // Loose spills from the last round go; the evenly spread field stays and tops itself up as usual
  state.gems.forEach((gem, id) => { if (gem.sprayed) state.gems.delete(id); });
  state.jackpotOn = false;
  state.jackpotHolder = '';
  state.jackpotProgress = 0;
  // A field gem riding through a turbine is still counted in the field: uncount it, or the field slowly thins
  state.flights.forEach(flight => { if (flight.counted) state.fieldGems = Math.max(0, state.fieldGems - 1); });
  state.flights.clear();
  // A surge in progress ends too (its shower and jackpot would otherwise land during the pause); the next comes on its opening delay
  state.surgePhase = 'waiting';
  state.surgeAt = state.time + ROUND.RESULTS_MS + SURGE.FIRST_MS;
  state.surgeJackpotDropped = false;
  state.gustWaves.clear();
  resetWeaponsForRound(state, ROUND.RESULTS_MS);
  for (const player of state.players.values()) dropRelic(state, player.sessionId);
  if (state.relic.phase !== 'disabled') {
    state.relic.carrierId = '';
    state.relic.towTimeRemaining.clear();
    state.relic.pausedUnclaimedMs = 0;
    enableRelic(state);
    state.relic.availableAt += ROUND.RESULTS_MS;
  }
  // A critter in someone's mouth or mid-flight is a carried weapon: it goes back to the wild after the pause
  for (const critter of state.critters) {
    if (!critter.heldBy && !critter.flying) continue;
    critter.heldBy = ''; critter.flying = false; critter.thrownBy = '';
    critter.place(-500, -500);
    critter.respawnAt = state.time + ROUND.RESULTS_MS;
  }
  for (const player of state.players.values()) if (player.mouth === 'critter') player.mouth = '';
  if (state.relicComet.phase !== 'idle') { state.relicComet.phase = 'idle'; state.relicComet.ownerId = ''; }
  // Let go of every captive in place first: a release launches the captive, which a fresh start mustn't do
  for (const player of state.players.values()) { player.capturedBy = ''; player.gulping = ''; player.captureNeedsRelease = false; }
  for (const player of state.players.values()) {
    player.stopInhale(now);
    player.dropLatch();
    player.steer(0, 0);
    player.aimAt(0, 0);
    player.roundCatches = player.roundHits = player.roundEscapes = 0;
    player.pendingWeaponGems = player.pendingCombatGems = 0;
    player.resetGems(0, worldWidth, worldHeight);
    // Off the board until placed, so old positions don't crowd the new ones; a knocked-out creature comes back now too
    player.state = PLAYER_STATE.SPAWNING;
    player.respawnAt = now;
  }
  for (const player of state.players.values()) state.spawn(player, now);
  // Everyone is placed now, so even the first ones down can face somebody
  if (state.loadedLandings) for (const player of state.players.values()) faceSomebody(state, player);
}

/** During the results pause nobody moves or inhales: every creature waits on the same podium screen. */
export function holdForResults(state: GameState, now: number): boolean {
  if (!state.roundsOn || state.roundPhase !== 'results') return false;
  for (const player of state.players.values()) {
    if (player.inhaling) player.stopInhale(now);
    player.steer(0, 0);
  }
  return true;
}
