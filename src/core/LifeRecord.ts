/**
 * How one arena life went (how long it lasted, the most gems it held) and the best size this
 * device has ever reached, for the knocked-out screen. Device-only; nothing is sent anywhere.
 */
const KEY = 'ascend.bestGems'
const LIVES_KEY = 'ascend.arenaLives'

/**
 * A newcomer sees a quieter screen (fewer map symbols, plain button labels)
 * until either is reached on this device. Display only: the arena's rules are the same for everyone.
 */
export const NEWCOMER = { LIVES: 5, GEMS: 40 } as const

export interface LifeSummary { seconds: number; peak: number; best: number; newBest: boolean }

function loadCount(key: string): number {
    try { const count = Math.floor(Number(localStorage.getItem(key))); return Number.isFinite(count) ? Math.max(0, count) : 0 } catch { return 0 }
}
/** The most gems this device has ever held in one life. */
export const loadBest = (): number => loadCount(KEY)
const loadLives = (): number => loadCount(LIVES_KEY)

export class LifeRecord {
    private startedAt: number | null = null
    private peak = 0
    private best: number
    private lives: number
    last: LifeSummary | null = null

    constructor(best = loadBest(), lives = loadLives()) { this.best = best; this.lives = lives }

    /** Still learning: fewer than NEWCOMER.LIVES finished arena lives and never NEWCOMER.GEMS at once (this life counts). */
    get newcomer(): boolean {
        const biggest = Math.max(this.best, this.startedAt === null ? 0 : this.peak)
        return this.lives < NEWCOMER.LIVES && biggest < NEWCOMER.GEMS
    }

    /** Call every frame with the local player's state and gems. */
    observe(alive: boolean, gems: number, now: number): void {
        if (alive) {
            if (this.startedAt === null) { this.startedAt = now; this.peak = 0; this.last = null }
            this.peak = Math.max(this.peak, Math.floor(gems) || 0)
            return
        }
        if (this.startedAt === null) return
        this.lives++
        try { localStorage.setItem(LIVES_KEY, String(this.lives)) } catch { /* optional persistence */ }
        const newBest = this.peak > this.best
        if (newBest) {
            this.best = this.peak
            try { localStorage.setItem(KEY, String(this.best)) } catch { /* optional persistence */ }
        }
        this.last = { seconds: Math.max(0, Math.round((now - this.startedAt) / 1000)), peak: this.peak, best: this.best, newBest }
        this.startedAt = null
    }
}

/** "Lasted 1:12 · biggest 18 gems" and either "New best!" or "Your best: 64 gems". */
export function describeLife(life: LifeSummary): { line: string; best: string } {
    const m = Math.floor(life.seconds / 60), s = life.seconds % 60
    const lasted = m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`
    const gems = (n: number) => `${n} ${n === 1 ? 'gem' : 'gems'}`
    return { line: `Lasted ${lasted} · biggest ${gems(life.peak)}`, best: life.newBest ? 'New best!' : `Your best: ${gems(life.best)}` }
}
