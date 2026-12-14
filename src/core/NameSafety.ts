import { nameKey } from '../../server/game/nameReports';
import { playerName } from './PlayerName';

const FAMILY = 'ascend.safeNames';
const BLOCKS = 'ascend.hiddenNames';
export const VISIBILITY_CHANGED = 'ascend:name-visibility';
export const FAMILY_CHANGED = 'ascend:family';
type Protection = { salt: string; verifier: string };
type FamilySetting = { alias: string; lock?: Protection; attempts?: number; retryAt?: number };

function readFamily(): FamilySetting | null {
    try {
        const stored = localStorage.getItem(FAMILY);
        if (!stored) return null;
        const value = JSON.parse(stored);
        if (/^Player [0-9]{4}$/.test(value?.alias)) return value;
    } catch { /* No storage access or a damaged setting. */ }
    return { alias: 'Player 0000' };
}

function readBlocks(): Set<string> {
    try {
        const values: unknown = JSON.parse(localStorage.getItem(BLOCKS) || '[]');
        if (Array.isArray(values)) return new Set(values.filter(item => typeof item === 'string'));
    } catch { /* A session block can still work. */ }
    return new Set();
}

let family = typeof window === 'undefined' ? null : readFamily();
let hiddenNames = readBlocks();
const hiddenSessions = new Map<string, string>();
let myLabel = '';
export const safeNames = () => !!family;
export const parentLocked = () => !!family?.lock;
export const blockedCount = () => hiddenNames.size;

/** The private label never goes into a join, rename or reconnect request. */
export function publicName(local: string): string {
    myLabel = local;
    return family?.alias ?? local;
}

function alias(id: string): string {
    let n = 0;
    for (const c of id) n = (31 * n + c.charCodeAt(0)) % 9000;
    return 'Player ' + (1000 + n);
}

export function isBlocked(id: string, name: string): boolean {
    if (hiddenSessions.has(id)) return true;
    if (!hiddenNames.size) return false;
    const key = nameKey(name);
    if (!hiddenNames.has(key)) return false;
    hiddenSessions.set(id, key);
    return true;
}

export function visibleName(id: string | undefined, name: string, mine = false): string {
    if (mine) return family && myLabel ? myLabel : name;
    if (family || isBlocked(id ?? '', name)) return id ? alias(id) : 'Player';
    return name;
}

function visibilityChanged(): void {
    window.dispatchEvent(new Event(VISIBILITY_CHANGED));
}

function saveBlocks(): boolean {
    visibilityChanged();
    try { localStorage.setItem(BLOCKS, JSON.stringify([...hiddenNames])); return true; }
    catch { return false; }
}

export function toggleBlock(id: string, name: string): boolean {
    if (isBlocked(id, name)) {
        const key = hiddenSessions.get(id);
        for (const [session, value] of hiddenSessions) if (value === key) hiddenSessions.delete(session);
        if (key) hiddenNames.delete(key);
        hiddenNames.delete(nameKey(name));
    } else {
        const key = nameKey(name);
        hiddenSessions.set(id, key);
        hiddenNames.add(key);
    }
    return saveBlocks();
}

export function clearBlocks(): boolean {
    hiddenSessions.clear();
    hiddenNames.clear();
    return saveBlocks();
}

function changed(): void {
    myLabel = playerName();
    visibilityChanged();
    window.dispatchEvent(new Event(FAMILY_CHANGED));
}
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
    if (event.key === BLOCKS || !event.key) {
        hiddenNames = readBlocks();
        for (const [id, key] of hiddenSessions) if (!hiddenNames.has(key)) hiddenSessions.delete(id);
        visibilityChanged();
    }
    if (event.key === FAMILY || !event.key) { family = readFamily(); changed(); }
});

function saveFamily(value: FamilySetting | null): void {
    try {
        if (value) localStorage.setItem(FAMILY, JSON.stringify(value));
        else localStorage.removeItem(FAMILY);
    } catch { throw new Error('Enable device storage to save these settings.'); }
    family = value;
    changed();
}

async function verifier(pin: string, salt: string): Promise<string> {
    if (!crypto.subtle) throw new Error('A secure connection is required to use a PIN.');
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
        name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 600_000,
    }, key, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

export async function enableSafeNames(pin?: string): Promise<void> {
    const initial = family;
    if (initial?.lock) throw new Error('Safe names is already locked.');
    const alias = initial?.alias ?? 'Player ' + (1000 + Math.floor(Math.random() * 9000));
    if (pin === undefined) { saveFamily({ alias }); return; }
    if (!/^\d{6}$/.test(pin)) throw new Error('Use six digits for the parent PIN.');
    const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
    const lock = { salt, verifier: await verifier(pin, salt) };
    if (family !== initial) throw new Error('Settings changed. Please try again.');
    saveFamily({ alias, lock });
}

export async function disableSafeNames(pin: string): Promise<void> {
    const initial = family;
    if (initial?.lock) {
        if ((initial.retryAt ?? 0) > Date.now()) throw new Error('Too many attempts. Wait a minute and try again.');
        const result = await verifier(pin, initial.lock.salt);
        if (family !== initial) throw new Error('Settings changed. Please try again.');
        if (result !== initial.lock.verifier) {
            const attempts = (initial.attempts ?? 0) + 1;
            saveFamily({ ...initial, attempts, retryAt: attempts >= 5 ? Date.now() + 60_000 : 0 });
            throw new Error(attempts >= 5 ? 'Too many attempts. Wait a minute and try again.' : 'Incorrect PIN. Safe names is still on.');
        }
    }
    saveFamily(null);
}
