import assert from 'node:assert/strict'
import { CRITTER_SPOT_RANGE, critterNear } from '../src/render/critterSpot'

const me = { x: 1000, y: 1000, width: 20, height: 20 }
assert.equal(critterNear(undefined, me, CRITTER_SPOT_RANGE), false)
assert.equal(critterNear([], me, CRITTER_SPOT_RANGE), false)
assert.equal(critterNear([{ x: 1010 + 10 + CRITTER_SPOT_RANGE - 1, y: 1010 }], me, CRITTER_SPOT_RANGE), true, 'a free critter in range is spotted')
assert.equal(critterNear([{ x: 1010 + 10 + CRITTER_SPOT_RANGE + 5, y: 1010 }], me, CRITTER_SPOT_RANGE), false, 'one out of range is not')
assert.equal(critterNear([{ x: 1030, y: 1010, heldBy: 'someone' }], me, CRITTER_SPOT_RANGE), false, 'a held critter is not')
assert.equal(critterNear([{ x: 1030, y: 1010, flying: true }], me, CRITTER_SPOT_RANGE), false, 'a spat critter is not')
assert.equal(critterNear([{ x: -500, y: -500 }], { x: 0, y: 0, width: 20, height: 20 }, 2000), false, 'a parked (respawning) critter is not')
console.log('Critter spot: range, held, flying and parked critters passed.')
