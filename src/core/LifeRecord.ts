/**
 * How one arena life went (how long it lasted, the most gems it held) and the best size this
 * device has ever reached, for the knocked-out screen. Device-only; nothing is sent anywhere.
 */
const KEY = 'ascend.bestGems'

export interface LifeSummary { seconds: number; peak: number; best: number; newBest: boolean }

/** The most gems this device has ever held in one life. */
export function loadBest(): number {
    try { return Math.max(0, Math.floor(Number(localStorage.getItem(KEY)) || 0)) } catch { return 0 }
}

export class LifeRecord {
    private startedAt: number | null = null
    private peak = 0
    private best: number
    last: LifeSummary | null = null

    constructor(best = loadBest()) { this.best = best }

    /** Call every frame with the local player's state and gems. */
    observe(alive: boolean, gems: number, now: number): void {
        if (alive) {
            if (this.startedAt === null) { this.startedAt = now; this.peak = 0; this.last = null }
            this.peak = Math.max(this.peak, Math.floor(gems) || 0)
            return
        }
        if (this.startedAt === null) return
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
