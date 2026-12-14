/** Fixed reasons prevent reports becoming another free-text channel. */
export const reportReasons = ['Contact details or links', 'Bullying or hate', 'Sexual or offensive name'] as const;
export type ReportReason = typeof reportReasons[number];

export function nameKey(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export type ReportResult = 'sent' | 'changed' | 'unavailable' | 'limit';
