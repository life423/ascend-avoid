import assert from 'node:assert/strict';
import { awardLines, clockText, ordinal, rematchLine, resultLines, twistText } from '../src/ui/roundText';

assert.equal(clockText(245_000), '4:05');
assert.equal(clockText(9_200), '0:10', 'whole seconds round up, so 0:00 shows only at the buzzer');
assert.equal(clockText(-50), '0:00');
assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal),
  ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);

const standings = [
  { id: 'a', name: 'Nova', gems: 1234 },
  { id: 'b', name: 'Pip', gems: 400 },
  { id: 'c', name: 'Zed', gems: 0 },
  { id: 'me', name: 'Andy', gems: 0 },
];
{
  const lines = resultLines({ round: 3, nextAt: 1, standings }, 'me');
  assert.equal(lines.heading, 'Round 3 over');
  assert.equal(lines.winner, 'Nova wins!');
  assert.match(lines.winnerGems, /gems$/);
  assert.equal(lines.places.length, 1, 'nobody with zero gems is put on the podium');
  assert.equal(lines.places[0].place, '2nd');
  assert.equal(lines.you, 'You finished 4th of 4 with 0 gems');
}
{
  const lines = resultLines({ round: 3, nextAt: 1, standings }, 'a');
  assert.equal(lines.winner, 'You win!');
  assert.equal(lines.you, '', 'the winner needs no extra line');
}
assert.equal(resultLines({ round: 3, nextAt: 1, standings }, 'b').places[0].name, 'You');
assert.equal(resultLines({ round: 2, nextAt: 1, standings: [{ id: 'x', name: 'X', gems: 0 }] }, 'x').winner, 'No winner this time');
assert.equal(resultLines(null, 'x').heading, 'New round', 'joining during the pause still explains what is happening');
assert.deepEqual(awardLines([{ kind: 'hits', id: 'b', name: 'Pip', count: 6 }, { kind: 'escapes', id: 'me', name: 'Andy', count: 1 }, { kind: 'later', id: 'b', name: 'Pip', count: 2 }], 'me'),
  [{ title: 'Sharpshooter', text: 'Pip · 6 hits', you: false }, { title: 'Escape Artist', text: 'You · 1 escape', you: true }], 'an award this version does not know is left out');
assert.equal(twistText('zoom')?.name, 'Zoomies'); assert.equal(twistText(''), null); assert.equal(twistText('later'), null);
// A reason to go again, always a true one
const board = [{ id: 'a', name: 'Nova', gems: 300 }, { id: 'me', name: 'Andy', gems: 100 }, { id: 'b', name: 'Pip', gems: 90 }];
assert.equal(rematchLine(board, 'b', new Map()), "10 more gems and you'd have passed Andy");
assert.equal(rematchLine(board, 'me', new Map([['b', 1], ['a', 3]])), 'Nova knocked you out 3 times. Get even!');
assert.equal(rematchLine(board, 'me', new Map([['gone', 5], ['b', 1]])), 'Pip knocked you out. Get even!', 'only someone still here');
assert.equal(rematchLine(board, 'me', new Map()), ''); assert.equal(rematchLine(board, 'a', new Map()), 'Can you hold on to first?'); assert.equal(rematchLine(board, null, new Map()), '');
console.log('round results: ok');
