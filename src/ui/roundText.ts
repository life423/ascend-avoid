/** What the round clock and results screen say, kept apart from drawing (and the DOM) so it can be tested. */
import { formatGems } from '../utils/score'

/** One finisher, with the name already made safe to show on this device */
export interface RoundFinisher { id: string; name: string; gems: number }

/** The last round's result as this device shows it */
export interface RoundResultView {
    round: number
    standings: RoundFinisher[]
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
