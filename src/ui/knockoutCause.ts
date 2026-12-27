/** What the knockout card says: who got you, what you hit, and one short tip. Pure, so it can be tested. */
export interface KnockoutCause { how: string; by: string; at: number; title?: string; surface?: string; struck?: string }
export interface KnockoutText { title: string; detail?: string; tip?: string }

const RING_TIP = 'Red-ringed creatures can swallow you. Keep away, or swim sideways when pulled.'
const ARROW_TIP = 'A red arrow beside you means a shot is coming. Dodge sideways.'
const AIRFLOW_TIP = 'Swim sideways out of an inhaling creature’s airflow.'

/** When nobody is to blame, say what it was. */
const ALONE: Record<string, string> = {
  traffic: 'Hit by traffic', bomb: 'Caught in a bomb blast', edge: 'You went over the edge',
  cannon: 'Hit by a flying creature', cannonImpact: 'You shattered on impact', burnup: 'You burned up in flight', blackhole: 'Lost in a black hole',
}

export function knockoutText(cause: KnockoutCause | null, credited: boolean): KnockoutText {
  if (!credited || !cause) return { title: 'Knocked out' }
  const by = cause.by
  if (!by) return { title: ALONE[cause.how] ?? 'Knocked out' }
  switch (cause.how) {
    case 'cannonImpact': {
      // You were the cannonball: name the captor who fired you, then what you hit.
      const detail = cause.surface === 'wall' ? 'You hit the arena wall'
        : cause.surface === 'player' && cause.struck ? `You crashed into ${cause.struck}` : 'You shattered on impact'
      return { title: `Caught and fired by ${by}`, detail, tip: RING_TIP }
    }
    case 'blackhole': return { title: `Fired into a black hole by ${by}`, tip: RING_TIP }
    case 'cannon': return { title: `Blasted by ${by}`, tip: ARROW_TIP }
    case 'pulsar': return { title: `Blasted by ${by}`, tip: ARROW_TIP }
    case 'mouth': return { title: `Finished by ${by}`, tip: AIRFLOW_TIP }
    case 'drain': return { title: `Drained by ${by}`, tip: AIRFLOW_TIP }
    case 'burnup': return { title: `Caught and fired by ${by}`, detail: 'You burned up in flight', tip: RING_TIP }
    case 'turbine': return { title: `Fed to a turbine by ${by}` }
    case 'bomb': return { title: `Blown up by ${by}` }
    case 'edge': return { title: `Shoved off by ${by}` }
    case 'traffic': return { title: `Wrecked by ${by}` }
  }
  if (cause.title) return { title: cause.title, tip: ARROW_TIP }
  return { title: `Knocked out by ${by}` }
}

/** Greedy word wrap for canvas text; a single word wider than the line keeps its own line. */
export function wrapText(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean), lines: string[] = []
  let current = ''
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (current && measure(next) > maxWidth) { lines.push(current); current = word } else current = next
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}
