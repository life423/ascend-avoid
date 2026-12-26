import { LIFE_GOAL as GOAL } from '../constants/gameConstants.js';
import { canCatch } from '../game/cannon.js';
import type { GameState } from '../schema/GameState.js';
import type { PlayerSchema } from '../schema/PlayerSchema.js';

type Kind = 'gems' | 'catch' | 'bigger' | 'hits' | 'escape';
export interface GoalNotice { kind: Kind; round: number; at: number; done: boolean }
export interface LifeGoal {
  notice: GoalNotice;
  progress: number;
  hadCritter: boolean;
}

export function startLifeGoals(state: GameState): void {
  if (!state.roundsOn || state.practice.enabled || state.roundPhase !== 'playing') return;
  for (const player of state.players.values()) {
    startLifeGoal(state, player);
    if (player.lifeGoal?.notice.kind === 'catch') player.lifeGoal.hadCritter = player.mouth === 'critter';
  }
}

export function startLifeGoal(state: GameState, player: PlayerSchema): void {
  if (player.goalDrawn || player.state !== 'alive' || !state.roundsOn || state.practice.enabled || state.roundPhase !== 'playing') return;
  player.goalDrawn = true;
  if (state.roundEndsAt - state.time <= GOAL.CUTOFF_MS) return;

  const choices: Kind[] = [];
  const wild = state.critters.some(c => !c.heldBy && !c.flying && !c.respawnAt);
  const rivals = [...state.players.values()].filter(p => p !== player && p.state === 'alive');
  if (state.fieldGems >= GOAL.COLLECT) choices.push('gems');
  if (wild) choices.push('catch');
  if (wild || player.mouth === 'critter') {
    if (rivals.some(p => p.width > player.width)) choices.push('bigger');
    if (rivals.length) choices.push('hits');
  }
  // Give newcomers something they can start without waiting to be swallowed.
  if (player.lastGoal && rivals.some(p => canCatch(p.width, player.width))) choices.push('escape');
  const pool = choices.filter(kind => kind !== player.lastGoal);
  if (!pool.length) return;
  const kind = pool[Math.floor(Math.random() * pool.length)];
  player.lastGoal = kind;
  player.lifeGoal = {
    notice: { kind, round: state.roundNumber, at: state.time, done: false },
    progress: kind === 'escape' ? player.roundEscapes : 0,
    hadCritter: player.mouth === 'critter',
  };
}

function finish(state: GameState, player: PlayerSchema, goal: LifeGoal): void {
  goal.notice = { ...goal.notice, at: state.time, done: true };
  player.setGems(player.gems + GOAL.REWARD, state.worldWidth, state.worldHeight);
}

/** Compare widths before the hit spills any gems. */
export function countCritterHit(state: GameState, by: string, targetId: string): void {
  if (!targetId || by === targetId) return;
  const shooter = state.players.get(by), target = state.players.get(targetId);
  const goal = shooter?.lifeGoal;
  if (!shooter || !goal || goal.notice.done || target?.state !== 'alive') return;
  if (goal.notice.kind === 'hits' || (goal.notice.kind === 'bigger' && target.width > shooter.width)) goal.progress++;
}

/** After inhales, before a bot can spit its catch in the same tick. */
export function checkCatchGoals(state: GameState): void {
  if (!state.roundsOn || state.practice.enabled || state.roundPhase !== 'playing') return;
  for (const player of state.players.values()) {
    const goal = player.lifeGoal;
    if (goal?.notice.kind === 'catch' && !goal.notice.done && !goal.hadCritter && player.mouth === 'critter') finish(state, player, goal);
  }
}

/** Count pickups before decay. Only a successful wriggle advances roundEscapes. */
export function checkLifeGoal(state: GameState, player: PlayerSchema, collected: number): void {
  const goal = player.lifeGoal;
  if (!goal || goal.notice.done || !state.roundsOn || state.practice.enabled) return;
  switch (goal.notice.kind) {
    case 'gems':
      goal.progress += collected;
      if (goal.progress < GOAL.COLLECT) return;
      break;
    case 'hits': if (goal.progress < GOAL.HITS) return; break;
    case 'bigger': if (!goal.progress) return; break;
    case 'escape': if (player.roundEscapes <= goal.progress) return; break;
    case 'catch': return;
  }
  finish(state, player, goal);
}
