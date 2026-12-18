import assert from 'node:assert/strict'
import { LifeRecord, describeLife } from '../src/core/LifeRecord'

// The knocked-out screen shows how that life went and the best on this device (no storage in Node: in memory only).
const record = new LifeRecord(40)
record.observe(true, 0, 1000)
record.observe(true, 18, 30_000)
record.observe(true, 12, 60_000)
record.observe(false, 0, 73_000)
assert.deepEqual(record.last, { seconds: 72, peak: 18, best: 40, newBest: false })
assert.deepEqual(describeLife(record.last!), { line: 'Lasted 1:12 · biggest 18 gems', best: 'Your best: 40 gems' })
record.observe(false, 0, 75_000)
assert.equal(record.last?.seconds, 72, 'staying knocked out does not start another life')

record.observe(true, 0, 80_000)
assert.equal(record.last, null, 'a new life clears the old summary')
record.observe(true, 64, 90_000)
record.observe(false, 0, 92_500)
assert.deepEqual(record.last, { seconds: 13, peak: 64, best: 64, newBest: true })
assert.deepEqual(describeLife(record.last!), { line: 'Lasted 13s · biggest 64 gems', best: 'New best!' })
assert.equal(describeLife({ seconds: 5, peak: 1, best: 1, newBest: false }).line, 'Lasted 5s · biggest 1 gem')
console.log('Life record passed: lasted time, biggest size, device best and new-best callout.')
