import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MovementPrediction } from '../src/modes/MovementPrediction'
import { moveSpeed } from '../server/game/movement'
import { followRemote } from '../src/render/remoteMotion'

// A straight run in empty space. Each patch contains the last completed simulation tick.
function spread(steps: number[]) {
    const mean = steps.reduce((a, b) => a + b) / steps.length
    return Math.sqrt(steps.reduce((a, b) => a + (b - mean) ** 2, 0) / steps.length) / mean
}

for (const hz of [60, 120]) test(`remote walk at ${hz} Hz`, () => {
    const drawn = { x: 0, y: 0 }
    let old = 0
    const steps: number[] = [], baseline: number[] = []
    for (let i = 0; i <= hz * 3; i++) {
        const patch = Math.floor(i * 20 / hz)
        const x = 320 * Math.floor(patch * 1.5) / 30
        const before = drawn.x
        const step = (x - old) * 0.35
        old += step
        followRemote(drawn, { x, y: 0 }, i * 1000 / hz)
        if (i > hz) {
            steps.push(drawn.x - before)
            baseline.push(step)
            assert.ok(drawn.x >= before && drawn.x <= x && x - drawn.x < 36)
        }
    }
    console.log({ hz, baseline: spread(baseline), variation: spread(steps) })
    assert.ok(spread(steps) < spread(baseline) * 0.75)
    followRemote(drawn, { x: 960, y: 0 }, 3250)
    assert.ok(Math.abs(drawn.x - 960) < 0.01)
})

for (const hz of [60, 120]) test(`steady input at ${hz} Hz`, () => {
    const prediction = new MovementPrediction()
    const multiplayerManager = { roundTripMs: 60, snapshotAt: 0, localSessionId: 'me' }
    const mode = { multiplayerManager, drawnPositions: new Map() }
    const state = { players: new Map(), turbines: [], worldWidth: 6000, worldHeight: 6000 }
    const me = { x: 1000, y: 1000, width: 22, height: 22, puffVx: 0, puffVy: 0, gustVx: 0, gustVy: 0 }
    const box = { ...me }
    const advance = (now: number, x: number) => prediction.advance(
        mode as unknown as Parameters<MovementPrediction['advance']>[0],
        state as unknown as Parameters<MovementPrediction['advance']>[1],
        me as Parameters<MovementPrediction['advance']>[2], box, { x, y: 0 }, now, 1 / hz)
    const steps: number[] = []
    for (let i = 0; i <= hz * 3; i++) {
        const now = 1000 + i * 1000 / hz
        const patch = Math.floor(i * 20 / hz)
        multiplayerManager.snapshotAt = 1000 + patch * 50
        me.x = 1000 + moveSpeed(me.width) * Math.max(0, Math.floor(patch * 1.5) / 30 - 0.1)
        const before = box.x
        advance(now, 1)
        if (i > hz) steps.push(box.x - before)
    }
    const variation = spread(steps)
    console.log({ hz, variation })
    assert.ok(variation < 0.06)

    // Lose patches for a second, then receive a large authoritative relocation.
    for (let i = 1; i <= hz; i++) {
        advance(4000 + i * 1000 / hz, 1)
        assert.ok(Math.abs(box.x - me.x) < 150)
    }
    multiplayerManager.snapshotAt = 5050
    me.x = 3500
    assert.deepEqual(advance(5050, 0), { x: me.x, y: me.y })
    prediction.reset()
    assert.deepEqual(advance(5100, 0), { x: me.x, y: me.y })
})

test('late and bunched patches, reversal and stop', () => {
    const drawn = { x: 0, y: 0 }
    for (const now of [0, 16, 32, 48, 64, 80, 96, 112, 128, 144, 160, 176, 192, 208, 400]) {
        const x = now < 16 ? 0 : now < 112 ? 20 : now < 128 ? 30 : -10
        followRemote(drawn, { x, y: -x }, now)
        assert.ok(drawn.x >= -10 && drawn.x <= 30)
        assert.equal(drawn.x + drawn.y, 0)
    }
    assert.ok(Math.abs(drawn.x + 10) < 0.01)
})
