import assert from 'node:assert/strict'
import { STICKERS, StickerBook, stickerLine } from '../src/core/StickerBook'

// An in-memory stand-in for localStorage, so the book can be saved and loaded again.
const memory = new Map<string, string>()
const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) }
const me = 'me', rival = 'rival'

const book = new StickerBook(storage)
const earned: string[] = []
book.onEarn = sticker => earned.push(sticker.id)
assert.equal(book.count, 0)
assert.equal(book.next?.id, STICKERS[0].id, 'the first goal is the easiest one')
assert.equal(new Set(STICKERS.map(s => s.id)).size, STICKERS.length, 'sticker ids are unique')

// Size and survival milestones come from one life's play.
book.observe(true, 0, 0)
book.observe(true, 60, 30_000)
assert.deepEqual(earned, ['gems50'])
book.observe(true, 60, 61_000)
assert.ok(book.has('life1'))
book.observe(true, 60, 62_000)
assert.equal(earned.filter(id => id === 'life1').length, 1, 'a sticker is earned only once')

// Knockouts: credit must be yours, a real knockout, and not the creature you fired.
book.noteCredit({ how: 'cannon', byId: me, targetId: rival, out: true }, me)
assert.ok(!book.has('knockout'), 'a fired creature shattering is spent ammunition, not a knockout')
book.noteCredit({ how: 'burnup', byId: me, targetId: rival, out: true }, me)
book.noteCredit({ how: 'mouth', byId: 'someone', targetId: rival, out: true }, me)
assert.ok(!book.has('knockout'), "someone else's knockout earns nothing")
book.noteCredit({ how: 'edge', byId: me, targetId: rival, out: false }, me)
assert.ok(book.has('edge') && !book.has('knockout'), 'a shove off the edge counts even when they keep some gems')
const sizes = new Map([[me, 20], [rival, 90]])
book.noteCredit({ how: 'cannon', byId: me, targetId: rival, out: true, projectileId: 'flier' }, me, sizes)
assert.ok(book.has('knockout') && book.has('cannon') && book.has('giant'))
book.noteCredit({ how: 'relicComet', byId: me, targetId: rival, out: false }, me)
book.noteCredit({ how: 'stole', byId: me, targetId: rival, out: false }, me)
assert.ok(book.has('comet') && book.has('pickpocket'))
for (let i = 0; i < 4; i++) book.noteCredit({ how: 'mouth', byId: me, targetId: `r${i}`, out: true }, me)
assert.ok(book.has('five'))
assert.deepEqual(book.records, { longestLife: 0, mostKnockouts: 5, totalKnockouts: 5 })

// Ending the life records it; the knocked-out line names what that life earned.
book.observe(false, 0, 95_000)
assert.equal(book.records.longestLife, 95)
assert.match(stickerLine(book) ?? '', /stickers earned! \(\d+\/19\)/)

// A new life starts a fresh knockout count and suggests the next goal.
book.observe(true, 0, 100_000)
book.noteCredit({ how: 'mouth', byId: me, targetId: rival, out: true }, me)
assert.equal(book.records.mostKnockouts, 5)
assert.equal(book.records.totalKnockouts, 6)
book.observe(false, 0, 110_000)
assert.equal(book.records.longestLife, 95, 'a shorter life does not lower the record')
assert.equal(stickerLine(book), `Next sticker: ${book.next?.goal}`)

// Leaving for a lesson mid-life ends that life; time away never counts toward survival or knockouts.
const fresh = new StickerBook(null)
fresh.observe(true, 0, 0)
for (let i = 0; i < 3; i++) fresh.noteCredit({ how: 'mouth', byId: me, targetId: `a${i}`, out: true }, me)
fresh.leave(30_000)
assert.equal(fresh.records.longestLife, 30)
fresh.observe(true, 0, 900_000)
fresh.observe(true, 0, 910_000)
assert.ok(!fresh.has('life6') && !fresh.has('life1'), 'a new arena starts a new life')
for (let i = 0; i < 2; i++) fresh.noteCredit({ how: 'mouth', byId: me, targetId: `b${i}`, out: true }, me)
assert.ok(!fresh.has('five'), 'knockouts from separate lives are not combined')
assert.deepEqual(fresh.records, { longestLife: 30, mostKnockouts: 3, totalKnockouts: 5 })

// Weapons and the comet are out of the rounds, so their stickers aren't offered, but an earned one stays in the book
assert.ok(!fresh.offered.some(s => s.id === 'smith' || s.id === 'comet' || s.id === 'partThief'))
assert.ok(book.offered.some(s => s.id === 'comet') && !book.offered.some(s => s.id === 'smith'))

// Everything survives a reload; corrupt storage starts empty instead of breaking the game.
const again = new StickerBook(storage)
assert.equal(again.count, book.count)
assert.deepEqual(again.records, book.records)
memory.set('ascend.stickers.v1', '{not json')
assert.equal(new StickerBook(storage).count, 0)
memory.set('ascend.stickers.v1', JSON.stringify({ version: 1, earned: { bogus: 1, gems50: 5 }, records: { longestLife: -3 } }))
const odd = new StickerBook(storage)
assert.ok(odd.has('gems50') && odd.count === 1 && odd.records.longestLife === 0)
assert.equal(new StickerBook(null).count, 0, 'no storage at all still works')
console.log('Sticker book passed: milestones, knockout rules, records, next goal and safe storage.')
