/** Shared by the entry screen, rename controls and authoritative room handlers. */
type NicknameResult = { name: string; error: null } | { name: null; error: string };

const contactError = 'Leave out contact details, links and invites.';
const lengthError = 'Use 20 characters or fewer.';

function hasContactDetails(text: string): boolean {
  // Treat alternate dots, full-width punctuation and written-out separators alike.
  const address = text
    .replace(/[。｡]/gu, '.')
    .replace(/(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\s+dot\s+)/gu, '.')
    .replace(/(?:\[\s*at\s*\]|\(\s*at\s*\)|\s+at\s+)/gu, '@');
  const compact = address.replace(/\s/gu, '');
  if (/^@|@[^@.]+\.[\p{L}\d]|(?:https?|ftp):|www\.|mailto:|tel:/u.test(compact)) return true;
  // Match common bare links without treating every period in a nickname as a URL.
  const domain = /[\p{L}\d]\s*\.\s*(?:com|org|net|edu|gov|info|biz|io|co|me|gg|ly|app|dev|xyz|tv|to|cc|uk|us|de|fr|ru|in|ca|au|es|it|br|jp|cn|link|site|online|live|club|chat|social|pro|fun)(?![\p{L}\d])/u;
  if (domain.test(address) || domain.test(compact)) return true;
  if (/[\p{L}\d]\.[a-z]{2,}\//u.test(compact)) return true;
  if (/(?:discord|snapchat|telegram|whatsapp|instagram|tiktok|add\s*me|dm\s*me|text\s*me)[\s:./@#_-]+\S/u.test(text)) return true;
  if (/(?:snap|insta|ig|dm)[:@#=]\S/u.test(compact)) return true;
  // Count digit runs with phone separators, including non-Latin decimal digits.
  return /(?:\p{Nd}[\s\p{P}+]*){6}\p{Nd}/u.test(text);
}

function hasAbuse(text: string): boolean {
  // Only use the folded form for comparison. Keep the player's original spelling.
  const folded = text.replace(/0/g, 'o').replace(/[1!|]/g, 'i').replace(/3/g, 'e')
    .replace(/[4@]/g, 'a').replace(/[5$]/g, 's').replace(/7/g, 't');
  const letters = folded.replace(/[^a-z]/g, '');
  const collapsed = letters.replace(/([a-z])\1+/g, '$1');
  // High-confidence stems can be embedded or spaced out. Short ambiguous words
  // need boundaries so names such as Essex, Cassie and Dickinson remain usable.
  if (/fuck|bitch|porn|sexchat|sendnudes|onlyfans|whitepower|heilhitler|neonazi/.test(collapsed)) return true;
  if (/n+i+g{2,}(?:e+r+|a+)|f+a+g{2,}o+t+/.test(letters)) return true;
  const wholeWord = /(?:^|[^a-z])(?:sex|sexy|nudes?|dick|cock|pussy|slut|whore|nazi|kys|rape|rapist|blowjob|shit|cunt)(?:$|[^a-z])/;
  return wholeWord.test(text) || wholeWord.test(folded) || wholeWord.test(letters);
}

export function checkNickname(raw: unknown): NicknameResult {
  if (typeof raw !== 'string') return { name: null, error: 'Enter a nickname.' };
  // Bound the work for direct clients. Never truncate a paste into an accepted
  // prefix, which could expose part of an address or split a Unicode character.
  if (raw.length > 128) return { name: null, error: lengthError };
  const name = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}<>]/gu, '').replace(/\s+/gu, ' ').trim();
  if (!name || !/[\p{L}\p{N}\p{S}\p{P}]/u.test(name)) return { name: null, error: 'Enter a nickname.' };
  const text = name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '');
  if (hasContactDetails(text)) return { name: null, error: contactError };
  if (Array.from(name).length > 20) return { name: null, error: lengthError };
  if (hasAbuse(text)) return { name: null, error: 'Choose a friendly nickname.' };
  return { name, error: null };
}
