/**
 * Stickers and personal records: small goals a player can reach in any match, kept on this device only.
 * Nothing here is sent anywhere and nothing here changes how the game plays. There are no streaks, timers
 * or anything that can be lost: once a sticker is earned it stays earned.
 */
const KEY = 'ascend.stickers.v1'

export type StickerId =
    | 'gems50' | 'gems150' | 'gems300' | 'gems600' | 'gems1000'
    | 'life1' | 'life3' | 'life6'
    | 'gulp' | 'knockout' | 'cannon' | 'giant' | 'five'
    | 'comet' | 'blackhole' | 'turbine' | 'edge'
    | 'pickpocket' | 'smith' | 'partThief' | 'jackpot'

export interface Sticker { id: StickerId; icon: string; name: string; goal: string }

/** Ordered roughly easiest first, so "next sticker" suggests something within reach. */
export const STICKERS: readonly Sticker[] = [
    { id: 'gems50', icon: '💎', name: 'Snack time', goal: 'Hold 50 gems at once' },
    { id: 'gulp', icon: '😮', name: 'Big gulp', goal: 'Inhale a rival' },
    { id: 'life1', icon: '⏱️', name: 'Hang in there', goal: 'Last 1 minute in one life' },
    { id: 'knockout', icon: '💥', name: 'First knockout', goal: 'Knock out a rival' },
    { id: 'cannon', icon: '🎯', name: 'Cannoneer', goal: 'Knock out a rival with a cannonball' },
    { id: 'gems150', icon: '🍬', name: 'Chunky', goal: 'Hold 150 gems at once' },
    { id: 'pickpocket', icon: '💰', name: 'Pickpocket', goal: 'Steal gems with your inhale' },
    { id: 'smith', icon: '🛠️', name: 'Weapon smith', goal: 'Collect all 3 parts of a weapon' },
    { id: 'comet', icon: '☄️', name: 'Comet caller', goal: 'Hit a rival with your comet' },
    { id: 'life3', icon: '🛡️', name: 'Survivor', goal: 'Last 3 minutes in one life' },
    { id: 'edge', icon: '🌬️', name: 'Edge pusher', goal: 'Shove a rival off the edge' },
    { id: 'gems300', icon: '🪐', name: 'Big deal', goal: 'Hold 300 gems at once' },
    { id: 'blackhole', icon: '🕳️', name: 'Into the void', goal: 'Fire a rival into a black hole' },
    { id: 'turbine', icon: '🌀', name: 'Spin cycle', goal: 'Feed a rival to a turbine' },
    { id: 'giant', icon: '🐭', name: 'Giant slayer', goal: 'Knock out a rival bigger than you' },
    { id: 'partThief', icon: '🧲', name: 'Part thief', goal: 'Steal a weapon part' },
    { id: 'jackpot', icon: '🏆', name: 'Jackpot!', goal: 'Take a gem surge jackpot' },
    { id: 'gems600', icon: '🌟', name: 'Giant', goal: 'Hold 600 gems at once' },
    { id: 'five', icon: '🔥', name: 'On a roll', goal: 'Knock out 5 rivals in one life' },
    { id: 'life6', icon: '🏔️', name: 'Unstoppable', goal: 'Last 6 minutes in one life' },
    { id: 'gems1000', icon: '👑', name: 'Colossal', goal: 'Hold 1,000 gems at once' },
]

/** Weapons and the comet sit out of the rounds for now (see ROUND_TWISTS), so nobody is sent after these. Anyone who has one keeps it. */
const RESTING = new Set<StickerId>(['smith', 'comet', 'partThief'])

const SIZE: [StickerId, number][] = [['gems50', 50], ['gems150', 150], ['gems300', 300], ['gems600', 600], ['gems1000', 1000]]
const LIFE: [StickerId, number][] = [['life1', 60], ['life3', 180], ['life6', 360]]
const ids = new Set<string>(STICKERS.map(s => s.id))

export interface Records { longestLife: number; mostKnockouts: number; totalKnockouts: number }
interface Saved { version: 1; earned: Partial<Record<StickerId, number>>; records: Records }

/** What the client hears when someone gets credit for hurting someone. Mirrors the server's credit event. */
export interface CreditLike { how?: string; byId?: string; targetId?: string; out?: boolean; projectileId?: string; glancing?: boolean }

type Store = Pick<Storage, 'getItem' | 'setItem'> | null
const whole = (value: unknown): number => Math.max(0, Math.floor(Number(value)) || 0)

export class StickerBook {
    private earned: Partial<Record<StickerId, number>> = {}
    readonly records: Records = { longestLife: 0, mostKnockouts: 0, totalKnockouts: 0 }
    private startedAt: number | null = null
    private lifeKnockouts = 0
    /** Stickers earned in the current or most recent life, for the knocked-out screen. */
    lifeEarned: StickerId[] = []
    /** Called once each time a sticker is earned for the first time. */
    onEarn: ((sticker: Sticker) => void) | null = null

    constructor(private readonly storage: Store) {
        try {
            const saved: unknown = JSON.parse(storage?.getItem(KEY) ?? 'null')
            if (!saved || typeof saved !== 'object' || (saved as Saved).version !== 1) return
            const { earned, records } = saved as Saved
            for (const [id, at] of Object.entries(earned ?? {})) if (ids.has(id)) this.earned[id as StickerId] = whole(at) || 1
            this.records.longestLife = whole(records?.longestLife)
            this.records.mostKnockouts = whole(records?.mostKnockouts)
            this.records.totalKnockouts = whole(records?.totalKnockouts)
        } catch { /* Corrupt or blocked storage starts an empty book. */ }
    }

    has(id: StickerId): boolean { return id in this.earned }
    get count(): number { return Object.keys(this.earned).length }
    /** The stickers to show: everything on offer, plus any earned earlier. */
    get offered(): readonly Sticker[] { return STICKERS.filter(s => this.has(s.id) || !RESTING.has(s.id)) }
    get total(): number { return this.offered.length }
    /** The first sticker not yet earned, easiest first. */
    get next(): Sticker | null { return this.offered.find(s => !this.has(s.id)) ?? null }

    /** Call every frame with the local player's state and gems. */
    observe(alive: boolean, gems: number, now: number): void {
        if (!alive) {
            if (this.startedAt !== null) this.endLife(now)
            return
        }
        if (this.startedAt === null) { this.startedAt = now; this.lifeKnockouts = 0; this.lifeEarned = [] }
        const held = whole(gems)
        for (const [id, need] of SIZE) if (held >= need) this.earn(id)
        const seconds = (now - this.startedAt) / 1000
        for (const [id, need] of LIFE) if (seconds >= need) this.earn(id)
    }

    /** A credit event from the server. `sizes` gives each player's gems just before it, for "bigger than you". */
    noteCredit(data: CreditLike, localId: string | null | undefined, sizes?: ReadonlyMap<string, number>): void {
        if (!localId || data?.byId !== localId || data.targetId === localId) return
        const how = String(data.how ?? '')
        if (how === 'relicComet') this.earn('comet')
        if (how === 'stole') this.earn('pickpocket')
        if (how === 'turbine') this.earn('turbine')
        if (how === 'edge') this.earn('edge')
        // A launched creature that shatters or burns up is the ammunition, not someone you knocked out.
        const spentAmmo = how === 'burnup' || (how === 'cannon' && !data.projectileId)
        if (data.out !== true || spentAmmo || how === 'stole' || how === 'relicComet') return
        this.earn('knockout')
        if (how === 'cannon') this.earn('cannon')
        if (how === 'blackhole') this.earn('blackhole')
        const theirs = sizes?.get(String(data.targetId)), mine = sizes?.get(localId)
        if (theirs !== undefined && mine !== undefined && theirs > mine) this.earn('giant')
        this.records.totalKnockouts++
        if (this.startedAt !== null) {
            this.lifeKnockouts++
            this.records.mostKnockouts = Math.max(this.records.mostKnockouts, this.lifeKnockouts)
            if (this.lifeKnockouts >= 5) this.earn('five')
        }
        this.save()
    }

    /** Leaving the arena ends the current life (kept in records), so the next arena starts a new one. */
    leave(now: number): void {
        if (this.startedAt !== null) this.endLife(now)
        this.lifeKnockouts = 0
        this.lifeEarned = []
    }

    noteGulp(): void { this.earn('gulp') }
    noteWeaponBuilt(): void { this.earn('smith') }
    noteWeaponTheft(): void { this.earn('partThief') }
    noteJackpot(): void { this.earn('jackpot') }

    private endLife(now: number): void {
        const seconds = Math.round((now - (this.startedAt ?? now)) / 1000)
        this.startedAt = null
        if (seconds > this.records.longestLife) { this.records.longestLife = seconds; this.save() }
    }

    private earn(id: StickerId): void {
        if (this.has(id)) return
        this.earned[id] = Date.now()
        this.lifeEarned.push(id)
        this.save()
        const sticker = STICKERS.find(s => s.id === id)
        if (sticker) this.onEarn?.(sticker)
    }

    private save(): void {
        const value: Saved = { version: 1, earned: this.earned, records: this.records }
        try { this.storage?.setItem(KEY, JSON.stringify(value)) } catch { /* Kept in memory for this visit. */ }
    }
}

export function stickerById(id: StickerId): Sticker {
    return STICKERS.find(s => s.id === id) ?? STICKERS[0]
}

/** One line for the knocked-out screen: what this life earned, or the next goal to aim for. */
export function stickerLine(book: StickerBook): string | null {
    const earned = book.lifeEarned.map(stickerById)
    if (earned.length === 1) return `Sticker earned: ${earned[0].icon} ${earned[0].name} (${book.count}/${book.total})`
    if (earned.length > 1) return `${earned.length} stickers earned! (${book.count}/${book.total})`
    const next = book.next
    return next ? `Next sticker: ${next.goal}` : null
}

let shared: StickerBook | null = null
/** The one sticker book for this page, backed by localStorage when it's available. */
export function stickerBook(): StickerBook {
    if (shared) return shared
    let storage: Store = null
    try { storage = localStorage } catch { /* memory only */ }
    shared = new StickerBook(storage)
    return shared
}

export function formatDuration(seconds: number): string {
    const m = Math.floor(seconds / 60), s = seconds % 60
    return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`
}
