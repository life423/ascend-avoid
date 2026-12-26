import assert from 'node:assert/strict';
import { GameState } from '../schema/GameState.js';
import { CRITTERS, RUSH } from '../constants/gameConstants.js';
import { moveSpeed } from '../game/movement.js';
import { enableCritters, updateCritters } from '../systems/critters.js';
import { finishWithReward } from '../systems/inhale.js';

const NOW = 100000;
function arena(gems: number, bots = false) {
  const state = new GameState(0); state.botFill = 0; state.fieldGemTarget = 0; state.surgesOn = false; state.weaponsOn = false; state.setTurbines('off'); state.blackHoles.clear(); state.update(0, NOW);
  const me = state.addPlayer('me', 'Me', NOW), other = state.addPlayer('other', 'Other', NOW);
  me.isBot = other.isBot = bots;
  other.setGems(gems, 4200, 4200); me.placeAt(1000, 1000); other.placeAt(2000, 2000);
  me.spawnProtected = other.spawnProtected = false;
  return { state, me, other };
}
const topSpeed = (player: ReturnType<typeof arena>['me'], from: number) => {
  player.steer(0, 1);
  for (let i = 1; i <= 60; i++) player.updateMovement(4200, 4200, from + i * 10, .01);
  return Math.hypot(player.velocity().x, player.velocity().y);
};

for (const bots of [false, true]) for (const gems of [0, 2000]) {
  const { state, me, other } = arena(20, bots);
  me.setGems(gems, 4200, 4200);
  finishWithReward(state, other, 'me', NOW, 'cannon');
  assert(me.rushing, 'finishing a rival starts a rush');
  assert(Math.abs(topSpeed(me, NOW) - moveSpeed(me.width) * RUSH.SPEED) < 1, 'the same boost at every size, for people and bots');
  me.updateMovement(4200, 4200, NOW + RUSH.HIT_MS, .01);
  assert.equal(me.rushing, false);
  assert(Math.abs(topSpeed(me, NOW + RUSH.HIT_MS) - moveSpeed(me.width)) < 1, 'and it ends on time');
  me.rush(NOW, 9999); me.knockOut(NOW); assert.equal(me.rushing, false);
}
// A well aimed critter: always a rush for the thrower; only a much bigger target is dazed
for (const gems of [0, 400]) {
  const { state, me, other } = arena(gems);
  enableCritters(state);
  const critter = state.critters[0];
  assert(critter);
  critter.launch(other.x - 30, other.y + other.height / 2, 1, 0, 'me', state.time);
  for (let i = 1; i <= 20 && critter.flying; i++) { state.time += 16; updateCritters(state, NOW + i * 16, .016); }
  assert(me.rushing); assert.equal(other.stunned, other.width >= me.width * CRITTERS.DAZE_RATIO);
  assert.equal(other.state, 'alive', 'a critter never knocks anyone out');
}
console.log('Rush: same boost at every size, timing, knockout reset and critter daze passed.');
