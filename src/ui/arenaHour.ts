/**
 * Arena Hour: a daily time when people agree to play together, so the arena has real players and not
 * only bots. The schedule is set in Central time and shown in the visitor's own time zone.
 *
 * Kept deliberately calm for a young audience: it says when the next one is, never counts down, and
 * never suggests anything is lost by missing one. After the last scheduled day it says nothing.
 */

export const ARENA_HOUR_TIME_ZONE = 'America/Chicago';

export interface ArenaHourSchedule {
    /** First and last Central calendar day, inclusive, as YYYY-MM-DD. */
    firstDay: string;
    lastDay: string;
    /** Central wall-clock start hour (24 h) and length in minutes. */
    startHour: number;
    minutes: number;
}

/** Daily at 2 PM Central over the 2026–27 winter break. */
export const ARENA_HOUR: ArenaHourSchedule = {
    firstDay: '2026-12-19',
    lastDay: '2027-01-03',
    startHour: 14,
    minutes: 60,
};

export type ArenaHourStatus =
    | { kind: 'live'; start: Date; end: Date }
    | { kind: 'next'; start: Date; end: Date }
    | { kind: 'over' };

const centralParts = new Intl.DateTimeFormat('en-US', {
    timeZone: ARENA_HOUR_TIME_ZONE, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

function centralWallClock(time: number): number {
    const part = Object.fromEntries(centralParts.formatToParts(time).map(p => [p.type, Number(p.value)]));
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute);
}

/** The instant when Central wall-clock time reads `day` (YYYY-MM-DD) at `hour`:00. */
export function centralInstant(day: string, hour: number): Date {
    const [year, month, date] = day.split('-').map(Number);
    const wall = Date.UTC(year, month - 1, date, hour);
    let guess = wall + 6 * 3_600_000;
    // Two corrections settle any offset, daylight saving included.
    for (let i = 0; i < 2; i++) guess += wall - centralWallClock(guess);
    return new Date(guess);
}

function nextDay(day: string): string {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
}

export function arenaHourStatus(now: Date, schedule: ArenaHourSchedule = ARENA_HOUR): ArenaHourStatus {
    for (let day = schedule.firstDay; day <= schedule.lastDay; day = nextDay(day)) {
        const start = centralInstant(day, schedule.startHour);
        const end = new Date(start.getTime() + schedule.minutes * 60_000);
        if (now < start) return { kind: 'next', start, end };
        if (now < end) return { kind: 'live', start, end };
    }
    return { kind: 'over' };
}

function clock(date: Date, timeZone?: string): string {
    const options: Intl.DateTimeFormatOptions = { hour: 'numeric', timeZone };
    const minute = new Intl.DateTimeFormat('en-US', { minute: 'numeric', timeZone }).format(date);
    if (Number(minute) !== 0) options.minute = '2-digit';
    return date.toLocaleTimeString(undefined, options);
}

function localDayKey(date: Date, timeZone?: string): string {
    return date.toLocaleDateString('en-CA', { timeZone });
}

function dayLabel(start: Date, now: Date, timeZone?: string): string {
    const day = localDayKey(start, timeZone);
    if (day === localDayKey(now, timeZone)) return 'today';
    if (day === localDayKey(new Date(now.getTime() + 86_400_000), timeZone)) return 'tomorrow';
    return start.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone });
}

function lastDayLabel(schedule: ArenaHourSchedule): string {
    return centralInstant(schedule.lastDay, 12).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', timeZone: ARENA_HOUR_TIME_ZONE,
    });
}

export interface ArenaHourMessage { headline: string; detail: string }

/**
 * Plain text for the join screen, or null once the schedule has ended. `timeZone` is the visitor's
 * zone; it is a parameter only so tests can pin it.
 */
export function arenaHourMessage(now: Date, timeZone?: string, schedule: ArenaHourSchedule = ARENA_HOUR): ArenaHourMessage | null {
    const status = arenaHourStatus(now, schedule);
    if (status.kind === 'over') return null;
    const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const detail = `A set time each day for people to play together, through ${lastDayLabel(schedule)}. `
        + 'At other times you’ll mostly meet bots.';
    if (status.kind === 'live') return { headline: `Arena Hour is on now, until ${clock(status.end, zone)}.`, detail };
    const local = clock(status.start, zone);
    const central = clock(status.start, ARENA_HOUR_TIME_ZONE);
    const when = `${dayLabel(status.start, now, zone)} at ${local}`;
    return {
        headline: local === central ? `Next Arena Hour: ${when} Central.` : `Next Arena Hour: ${when} (${central} Central).`,
        detail,
    };
}
