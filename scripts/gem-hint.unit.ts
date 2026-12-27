import assert from 'node:assert/strict'
import { CritterHint, PreyHint, GEM_HINT_GOAL, GemHint } from '../src/render/gemHint'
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
// The critter hint: catch one near you, then spit it at someone bigger, then never again on this device.
const body = (x: number, width: number, extra = {}) => ({ x: x - width / 2, y: -width / 2, width, height: width, state: 'alive', mouth: '', ...extra } as unknown as SyncedPlayer)
const world = (critters: { x: number; y: number; flying?: boolean }[], others: SyncedPlayer[] = []) => ({ critters, players: new Map(others.map((p, i) => [`p${i}`, p])) } as unknown as SyncedGameState)
const critterHint = new CritterHint(storage), small = body(0, 20), full = body(0, 20, { mouth: 'critter' })
assert.equal(critterHint.pick(world([{ x: 900, y: 0 }]), small, 0, 0, 500, true), null, 'too far off to mention')
assert.equal(critterHint.pick(world([{ x: -500, y: -500 }, { x: 50, y: 0, flying: true }]), small, 0, 0, 900, true), null, 'held, parked and flying critters are not on offer')
assert.deepEqual(critterHint.pick(world([{ x: 300, y: 0 }, { x: 100, y: 0 }]), small, 0, 0, 500, true)?.target, { x: 100, y: 0 })
assert.deepEqual(critterHint.pick(world([], [body(100, 15), body(300, 30), body(150, 90), body(200, 30, { spawnProtected: true })]), full, 0, 0, 500, true)?.target, { x: 300, y: 0 }, 'points at someone a bit bigger who can be hit, not at a giant')
assert.equal(critterHint.pick(world([], [body(900, 90)]), full, 0, 0, 500, true)?.target, null)
critterHint.finish(storage)
assert.equal(critterHint.pick(world([{ x: 100, y: 0 }]), small, 0, 0, 500, true), null, 'done after the first hit')
assert.equal(new CritterHint(storage).pick(world([{ x: 100, y: 0 }]), small, 0, 0, 500, true), null, 'and on the next visit')
// The prey hint: only someone the server would let you swallow, and only for your first few catches or after a quiet spell
const pot = body(0, 100), prey = new PreyHint(storage)
assert.equal(prey.pick(world([], [body(200, 90), body(300, 60, { spawnProtected: true })]), pot, 0, 0, true, 5000), null, 'too big or just landed')
assert.deepEqual(prey.pick(world([], [body(400, 50), body(-250, 60, { name: 'Pip' })]), pot, 0, 0, true, 5000), { text: 'You can swallow Pip! Hold INHALE', target: { x: -250, y: 0 } })
assert.equal(prey.pick(world([], [body(200, 50)]), { ...pot, mouth: 'critter' } as SyncedPlayer, 0, 0, true, 5000), null, 'not with a full mouth')
for (let i = 0; i < PreyHint.CATCHES; i++) prey.noteCatch(storage)
assert.equal(prey.pick(world([], [body(200, 50)]), pot, 0, 0, true, 5000), null, 'learned')
assert.equal(new PreyHint(storage).pick(world([], [body(200, 50)]), pot, 0, 0, true, 5000), null, 'and remembered')
prey.noteAction(5000)
assert.equal(prey.pick(world([], [body(600, 50)]), pot, 0, 0, true, 12_000), null, 'still busy')
assert.deepEqual(prey.pick(world([], [body(600, 50)]), pot, 0, 0, true, 14_000)?.target, { x: 600, y: 0 }, 'back after a quiet spell, and looking further')
console.log('Gem hint: goal, knockout, device memory, blocked storage and screen-reach pointer passed.')
