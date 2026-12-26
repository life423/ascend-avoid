import type { SyncedPractice } from '../types/synced';
import { CORE_LESSONS, nextCoreLesson, type PracticeLesson } from '../../server/practice/definitions';

/** Everything the guide says. One short headline to act on, then one plain sentence. */
export interface Coaching { title: string; text: string }

export const LESSON_NAMES: Record<PracticeLesson, string> = {
  basics: 'First bites', combat: 'Critter cannon', defense: 'Great escape',
  blackhole: 'Black hole trick', weapon: 'Build a weapon', asteroid: 'Launch an asteroid',
};
export const LESSON_BLURBS: Record<PracticeLesson, string> = {
  basics: 'Bonk a giant, grab its gems and gulp a rival.',
  combat: 'Fire what you swallowed, then finish a cracked rival.',
  defense: 'Puff a chaser away and run until you heal.',
  blackhole: 'Fire a rival into a black hole for its gems.',
  weapon: 'Collect three parts that fight for you.',
  asteroid: 'Tow the relic as a giant, then drop an asteroid.',
};
const key = (label: string) => `<kbd>${label}</kbd>`;
const WASD = `${key('W')}${key('A')}${key('S')}${key('D')}`;

/** What finishing the whole guided run, or one lesson, says. */
export function farewell(v: SyncedPractice): Coaching {
  const next = nextCoreLesson(v.lesson);
  if (v.phase === 'complete' && v.sequence && next) return { title: 'Lesson complete!', text: `Next up: ${LESSON_NAMES[next]}.` };
  if (v.phase === 'finished' || v.sequence) return CORE_LESSONS.every(id => v.completed.split(',').includes(id))
    ? { title: 'You’re ready!', text: 'Tutorial complete. Go play! More lessons are in the menu.' }
    : { title: 'That’s the tour!', text: 'Come back any time for the lessons you skipped.' };
  return { title: 'Lesson complete!', text: 'Now try it in the arena.' };
}

export function coaching(v: SyncedPractice, touch: boolean, mouse: boolean): Coaching {
  const ready = v.phase === 'ready';
  const hold = `Hold ${key(touch ? 'INHALE' : 'Space')}`;
  const tap = (label: string) => `tap ${key(touch ? label : 'Space')}`;
  const turn = touch ? 'Nudge the stick' : mouse ? 'Point the mouse' : `Turn with ${key('A')}${key('D')}`;
  switch (`${v.lesson}/${v.stage}`) {
    case 'basics/bonk': return { title: 'Bonk the giant!', text: `There’s a critter in your cheeks. ${touch ? 'Tap' : 'Press'} ${key(touch ? 'SPIT' : 'Space')}!` };
    case 'basics/grow': return { title: 'Grab the gems', text: `${touch ? 'Drag on the left side to move.' : mouse ? 'Move the mouse to steer.' : `Move with ${WASD} or the arrows.`} Every gem makes you bigger.` };
    case 'basics/snatch': return v.cue === 'loaded' ? { title: 'Bonk Big Gus again!', text: `Face Big Gus, then ${tap('SPIT')}.` } : { title: 'Catch more ammo', text: `Face the critter. ${hold} to suck it in.` };
    case 'basics/capture': return { title: 'Gulp a rival', text: `Nibble is smaller than you. ${hold} to swallow it.` };
    case 'combat/shatter': return ready
      ? { title: 'You’re loaded!', text: 'Nibble waits in your cheeks. Next, fire it at Dizzy.' }
      : { title: 'Fire at Dizzy', text: `${turn} until the arrow points at Dizzy, then ${tap('FIRE')}.` };
    case 'combat/lead': return { title: 'Hit a moving target', text: v.failures ? `${v.failures >= 2 ? 'Zoomy is slower now. ' : ''}Aim for the gold ring just ahead, then ${tap('FIRE')}.` : `Aim a little ahead of Zoomy, then ${tap('FIRE')}.` };
    case 'combat/wound': return { title: 'Crack a bigger rival', text: `Tumble is bigger than you, so a hit cracks its shell. Aim, then ${tap('FIRE')}.` };
    case 'combat/finish': return v.cue === 'recovering' ? { title: 'Its shell is cracked!', text: 'Move in while the mint ring fades.' }
      : v.cue === 'far' ? { title: 'Chase it down', text: 'Get close before its shell heals.' }
      : { title: 'Gulp it down', text: `${hold} and move in until you swallow it.` };
    case 'defense/rear-cover': return ready ? { title: 'Chomper is behind you!', text: `Run right and ${tap('INHALE')} once to puff it back.` }
      : v.cue === 'move-clear' || v.cue === 'wrapping' ? { title: 'Keep running!', text: 'A puff only buys you a moment.' }
      : { title: 'Puff and run', text: `Run right, then ${tap('INHALE')} quickly. The puff goes behind you.` };
    case 'defense/injured-escape': return ready ? { title: 'Your shell cracked!', text: `You can’t inhale for seven seconds. ${touch ? 'Hold the stick right' : 'Steer right'} and outrun Chomper.` }
      : { title: 'Run while you heal', text: 'Keep moving right until the cracks close.' };
    case 'blackhole/capture': return { title: 'Load up', text: `${hold} to swallow Nibble.` };
    case 'blackhole/shoot': return { title: 'Feed the black hole', text: `Aim at its dark mouth, then ${tap('FIRE')}.` };
    case 'weapon/collect': return { title: 'Find three parts', text: 'Walk over all three to build a weapon.' };
    case 'weapon/place': return { title: 'Set it down', text: touch ? `Tap ${key('Place weapon')}.` : `Press ${key('E')} to place it.` };
    case 'weapon/effect': return { title: 'Watch it go!', text: 'It fires by itself and never hurts you. Dizzy is the target.' };
    case 'asteroid/hook': return { title: 'Hook the relic', text: 'You’re a giant now. Walk into the gold relic to grab it.' };
    case 'asteroid/tow': return { title: 'Tow it to the relay', text: 'Follow the arrow and drag the relic through the ring.' };
    case 'asteroid/strike': return v.cue === 'inbound' ? { title: 'Asteroid incoming!', text: 'Watch the warning ring.' }
      : { title: 'Drop the asteroid', text: ready ? 'You earned one! Next, aim it at TARGET on the map.' : `Open ${key('Aim asteroid')} and pick TARGET on the map.` };
    default: return { title: '', text: '' };
  }
}

/** One clearer hint after two misses. */
export function hintFor(v: SyncedPractice, touch: boolean): string {
  switch (`${v.lesson}/${v.stage}`) {
    case 'basics/snatch': return v.cue === 'loaded' ? 'The dotted line shows where it will fly.' : 'Face the critter and keep holding until it pops into your cheeks.';
    case 'basics/bonk': return touch ? 'Push the stick toward Big Gus, let go, then tap.' : 'Step toward Big Gus so you face it, then tap.';
    case 'combat/finish': return 'Stay close and keep holding. Eating its gems makes you bigger than Tumble.';
    case 'combat/shatter': case 'combat/wound': case 'blackhole/shoot':
      return touch ? 'Lift your left thumb to lock your aim, then tap.' : 'Let go of the turn key to lock your aim, then tap.';
    case 'defense/rear-cover': return 'Use a quick tap, not a hold, and keep moving right.';
    case 'defense/injured-escape': return 'Just run. You’re smaller, so you’re faster than Chomper.';
    case 'asteroid/hook': return 'Just walk into the relic. No button needed.';
    case 'asteroid/tow': return 'Walk past the ring so the relic behind you goes through it.';
    case 'asteroid/strike': return 'Use the Aim asteroid button, not inhale.';
    default: return 'Follow the bouncing arrow. Only this step needs another try.';
  }
}
