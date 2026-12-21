import assert from 'node:assert/strict'
import { GEM_HINT_GOAL, GemHint } from '../src/render/gemHint'
import type { SyncedGameState, SyncedPlayer } from '../src/types/synced'

// The hint shows until the player holds the goal once, then retires for good on this device.
const store = new Map<string, string>()
const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
const player = (gems: number, state = 'alive') => ({ gems, state } as unknown as SyncedPlayer)

const hint = new GemHint(storage)
assert.equal(hint.active, true, 'a first visit shows the hint')
hint.observe(player(GEM_HINT_GOAL - 1), storage)
assert.equal(hint.active, true, 'still learning below the goal')
hint.observe(player(GEM_HINT_GOAL + 5, 'dead'), storage)
assert.equal(hint.active, true, 'a knocked-out frame never retires it')
hint.observe(player(GEM_HINT_GOAL), storage)
assert.equal(hint.active, false, 'holding the goal once retires it')
assert.equal(new GemHint(storage).active, false, 'remembered on this device')
assert.equal(new GemHint(null).active, true, 'no storage: shown for this visit only')
const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
const blocked = new GemHint(broken)
blocked.observe(player(GEM_HINT_GOAL), broken)
assert.equal(blocked.active, false, 'blocked storage still retires it for the visit')

// The pointer favours bigger and closer gems within a screen's reach, like a player scanning.
const gems = (list: { x: number; y: number; value: number }[]) => ({ gems: new Map(list.map((g, i) => [`g${i}`, g])) } as unknown as SyncedGameState)
assert.deepEqual(GemHint.pick(gems([{ x: 100, y: 0, value: 1 }, { x: 300, y: 0, value: 1 }]), 0, 0), { x: 100, y: 0 })
assert.deepEqual(GemHint.pick(gems([{ x: 100, y: 0, value: 1 }, { x: 200, y: 0, value: 6 }]), 0, 0), { x: 200, y: 0 })
assert.equal(GemHint.pick(gems([{ x: 2000, y: 0, value: 50 }]), 0, 0), null, 'nothing out of sight')
assert.equal(GemHint.pick(gems([]), 0, 0), null)
console.log('Gem hint: goal, knockout, device memory, blocked storage and screen-reach pointer passed.')
