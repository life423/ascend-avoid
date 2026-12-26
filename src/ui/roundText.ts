/** What the round clock and results screen say, kept apart from drawing (and the DOM) so it can be tested. */
import { formatGems } from '../utils/score'
import { ROUND_TWISTS, type RoundTwist } from '../../server/constants/world'

/** One finisher, with the name already made safe to show on this device */
export interface RoundFinisher { id: string; name: string; gems: number }

/** A mention for something other than winning */
export interface RoundAwardView { kind: string; id: string; name: string; count: number }

/** The name and one-line hint of a round's twist, or null when the round has none */
export function twistText(twist: string | undefined): { name: string; hint: string } | null {
    return twist && twist in ROUND_TWISTS.TEXT ? ROUND_TWISTS.TEXT[twist as RoundTwist] : null
}

const AWARD_TEXT: Record<string, [string, string, string]> = {
    catches: ['Big Mouth', 'catch', 'catches'],
    hits: ['Sharpshooter', 'hit', 'hits'],
    escapes: ['Escape Artist', 'escape', 'escapes'],
}

/** "Sharpshooter" / "Nova · 6 hits" for each award this device knows how to show */
export function awardLines(awards: RoundAwardView[] | undefined, localId: string | null): { title: string; text: string; you: boolean }[] {
    return (awards ?? []).flatMap(award => {
        const text = AWARD_TEXT[award.kind]
        if (!text || award.count <= 0) return []
        const you = award.id === localId
        return [{ title: text[0], text: `${you ? 'You' : award.name} · ${award.count} ${award.count === 1 ? text[1] : text[2]}`, you }]
    })
}

/** Creatures that got you this round, and how often (this device only) */
export type RoundRivals = ReadonlyMap<string, number>

/** One true reason to go again: how close the next place was, or who has it coming. Empty when there's nothing honest to say. */
export function rematchLine(standings: RoundFinisher[], localId: string | null, rivals: RoundRivals): string {
    const mine = standings.findIndex(entry => entry.id === localId), me = standings[mine]
    if (!me) return ''
    const ahead = standings[mine - 1]
    const gap = ahead ? ahead.gems - me.gems : 0
    if (ahead && me.gems > 0 && gap <= Math.max(15, me.gems * .25)) return gap === 0 ? `Level with ${ahead.name} for ${ordinal(mine)}!` : `${formatGems(gap)} more ${gap === 1 ? 'gem' : 'gems'} and you'd have passed ${ahead.name}`
    let rival: RoundFinisher | null = null, times = 0
    for (const entry of standings) {
        const count = rivals.get(entry.id) ?? 0
        if (entry.id !== localId && count > times) { times = count; rival = entry }
    }
    if (rival) return times === 1 ? `${rival.name} knocked you out. Get even!` : `${rival.name} knocked you out ${times} times. Get even!`
    return mine === 0 ? 'Can you hold on to first?' : ''
}

/** The last round's result as this device shows it */
export interface RoundResultView {
    round: number
    standings: RoundFinisher[]
    awards?: RoundAwardView[]
    /** The twist of the round about to start */
    next?: string
    /** World time (ms) when the next round's play begins */
    nextAt: number
}

/** "4:05", or "0:09" in the last seconds */
export function clockText(ms: number): string {
    const total = Math.max(0, Math.ceil(ms / 1000))
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** "1st", "2nd", "3rd", "11th", "22nd" */
export function ordinal(n: number): string {
    const tens = n % 100
    if (tens >= 11 && tens <= 13) return `${n}th`
    return `${n}${n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`
}

/** What the results screen says, worked out apart from drawing so it can be tested */
export function resultLines(result: RoundResultView | null, localId: string | null, podium = 3): {
    heading: string; winner: string; winnerGems: string; places: { place: string; name: string; gems: string; you: boolean }[]; you: string
} {
    const standings = result?.standings ?? []
    const top = standings[0]
    const heading = result ? `Round ${result.round} over` : 'New round'
    if (!top || top.gems <= 0) {
        return { heading, winner: result ? 'No winner this time' : 'Starting soon', winnerGems: '', places: [], you: '' }
    }
    const mine = standings.findIndex(entry => entry.id === localId)
    const places = standings.slice(1, podium).filter(entry => entry.gems > 0).map((entry, index) => ({
        place: ordinal(index + 2), name: entry.id === localId ? 'You' : entry.name, gems: formatGems(entry.gems), you: entry.id === localId,
    }))
    const you = mine >= podium ? `You finished ${ordinal(mine + 1)} of ${standings.length} with ${formatGems(standings[mine].gems)} gems` : ''
    return {
        heading,
        winner: top.id === localId ? 'You win!' : `${top.name} wins!`,
        winnerGems: `${formatGems(top.gems)} gems`,
        places,
        you,
    }
}
