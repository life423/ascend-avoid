import assert from 'node:assert/strict';
import { checkNickname } from '../game/nickname';

for (const name of [
  'life', 'life423', 'Life', 'Player9999', 'Nova42', 'R2-D2', 'Mr. Pickles', 'Dr. Orbit',
  'Call Me Life', 'L@ser', 'Cassie', 'Essex', 'Scunthorpe', 'Dickinson', 'Assassin', 'Snap Dragon',
  'Coco123', 'Niger', 'O’Connor', 'Zoë', '涼太', '星の子 🌙', 'ليلى', 'Matsushita',
  '🚀'.repeat(20),
]) {
  assert.equal(checkNickname(name).name, name);
}
assert.equal(checkNickname('  <Zoë>   Nova\n').name, 'Zoë Nova');
assert.equal(checkNickname('l\u200bif\u202ee').name, 'life');
assert.equal(checkNickname('Zoe\u0308').name, 'Zoë');
for (const value of [
  null, 12, {}, '    ', '<>', '\u200b\u200d', '\u0300', 'a'.repeat(21), 'a'.repeat(10000),
  'pilot@example.org', 'a @ b . net', 'a＠b。org', 'a [at] b [dot] com', 'a(at)b(dot)io',
  'long-but-valid-prefix@example.org', 'longvalidprefix@mail.org', 'example.com', 'www.site',
  'https://host', 'h t t p s : // x', 'a.link', 'example dot net', 'discord.gg/go',
  't.me/user', 'Snap: Life', '@contact', 'dm me @contact', 'discord#1234', 'text me please', 'a . c o m',
  '+1 202 555 0148', '(202) 555-0148', '202.555.0148', 'call5550148', '202*555*0148',
  '２０２５５５０１４８', '٢٠٢٥٥٥٠١٤٨', '202\u200b5550148',
  'F.u.c.k', 'fUUuCk99', 's3x', 's h i t', 'p0rn', 'B!tch', 'n1gg3r', 'f@ggot',
  'hEIl HItler', 'white_power', 'send nudes', 'n.a.z.i', 'seX ChAt',
]) {
  const result = checkNickname(value);
  assert.equal(result.name, null, 'Unexpectedly accepted ' + String(value));
  assert.ok(result.error);
}
console.log('Nickname checks passed for free typing, privacy, abuse and Unicode.');
