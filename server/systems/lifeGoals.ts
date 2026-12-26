import { LIFE_GOAL as GOAL, INHALE } from '../constants/gameConstants.js';
import type { GameState } from '../schema/GameState.js';
import type { PlayerSchema } from '../schema/PlayerSchema.js';

type Kind = 'move' | 'puff' | 'spit' | 'catch' | 'gems';
export interface GoalNotice { kind: Kind; round: number; at: number; done: boolean; quick?: boolean }
export interface LifeGoal {
  notice: GoalNotice;
  progress: number;
  spit: number;
  puff: number;
  loaded: boolean;
}

export function startLifeGoals(state: GameState): void {
  if (!state.roundsOn || state.practice.enabled || state.roundPhase !== 'playing') return;
  for (const player of state.players.values()) startLifeGoal(state, player);
}

export function startLifeGoal(state: GameState, player: PlayerSchema): void {
  if (player.lifeGoal || player.state !== 'alive' || !state.roundsOn || state.practice.enabled || state.roundPhase !== 'playing') return;
  const left = state.roundEndsAt - state.time;
  const loaded = player.mouth === 'critter';
  // At the buzzer there's still time for a step or a single button press.
  const quick = left <= GOAL.MOVE_MS + INHALE.REFILL_MS;
  const choices: Kind[] = [];
  if (!quick || !loaded) choices.push('puff');
  if (loaded) choices.push('spit');
  choices.push('move');
  if (left >= GOAL.FORAGE_MS) {
    if (state.fieldGems >= GOAL.COLLECT) choices.push('gems');
    if (state.critters.some(c => !c.heldBy && !c.flying && !c.respawnAt)) choices.push('catch');
  }
  const pool = choices.filter(kind => kind !== player.lastGoal);
  const kind = pool[Math.floor(Math.random() * pool.length)];
  player.lastGoal = kind;
  player.lifeGoal = {
    notice: { kind, round: state.roundNumber, at: state.time, done: false, quick },
    progress: 0, spit: player.spitReadyAt, puff: player.exhaleReadyAt, loaded,
  };
}

function finish(state: GameState, player: PlayerSchema, goal: LifeGoal): void {
  goal.notice = { ...goal.notice, at: state.time, done: true };
  player.setGems(player.gems + GOAL.REWARD, state.worldWidth, state.worldHeight);
}

/** After inhales, before a bot can spit its catch in the same tick. */
export function checkCatchGoals(state: GameState): void {
  if (!state.roundsOn || state.practice.enabled || state.roundPhase !== 'playing') return;
  for (const player of state.players.values()) {
    const goal = player.lifeGoal;
    if (!goal || goal.notice.done || goal.notice.kind !== 'catch') continue;
    if (player.mouth !== 'critter') goal.loaded = false;
    else if (!goal.loaded || player.spitReadyAt !== goal.spit) finish(state, player, goal);
  }
}

/** Count pickups before decay. */
export function checkLifeGoal(state: GameState, player: PlayerSchema, collected: number, dt: number, x: number, y: number): void {
  const goal = player.lifeGoal;
  if (!goal || goal.notice.done || !state.roundsOn || state.practice.enabled) return;
  switch (goal.notice.kind) {
    case 'gems':
      goal.progress += collected;
      if (goal.progress < GOAL.COLLECT) return;
      break;
    case 'move': {
      const steer = player.steering();
      if (!player.flying && !player.capturedBy && (steer.x || steer.y) && (x !== player.x || y !== player.y)) goal.progress += dt * 1000;
      if (!goal.progress || (!goal.notice.quick && goal.progress < GOAL.MOVE_MS)) return;
      break;
    }
    case 'puff': if (player.exhaleReadyAt === goal.puff) return; break;
    case 'spit': if (player.spitReadyAt === goal.spit) return; break;
    case 'catch': return;
  }
  finish(state, player, goal);
}
