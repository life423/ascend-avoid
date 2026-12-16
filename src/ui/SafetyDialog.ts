import { reportReasons, type ReportReason, type ReportResult } from '../../server/game/nameReports';
import { activeArena } from '../network/activeArena';
import type { SyncedPlayer } from '../types/synced';
import {
    blockedCount, clearBlocks, disableSafeNames, enableSafeNames, isBlocked,
    parentLocked, safeNames, toggleBlock, visibleName, FAMILY_CHANGED,
} from '../core/NameSafety';
import './safety.css';

let request = 0;
function sendReport(id: string, name: string, reason: ReportReason): Promise<ReportResult> {
    const room = activeArena.room;
    if (!room) return Promise.resolve('unavailable');
    const token = ++request;
    return new Promise(resolve => {
        const finish = (result: ReportResult) => {
            clearTimeout(timer);
            unsubscribe();
            resolve(result);
        };
        const timer = window.setTimeout(() => finish('unavailable'), 12_000);
        const unsubscribe = room.onMessage('nameReportResult', (data: { result: ReportResult; request: number }) => {
            if (data.request === token) finish(data.result);
        });
        try { room.send('reportName', { id, name, reason, request: token }); }
        catch { finish('unavailable'); }
    });
}

function button(text: string, action: () => void): HTMLButtonElement {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = text;
    control.onclick = action;
    return control;
}

const results: Record<ReportResult, string> = {
    sent: 'Report sent for review. You can also block this player.',
    changed: 'That player left or changed names. No report sent.',
    limit: 'Please wait a minute before reporting again.',
    unavailable: 'Could not confirm the report. Please try again.',
};

/** Native modal keeps menu and arena input out of the name and PIN controls. */
export function openSafety(inGame: boolean, rulesOnly = false): void {
    const dialog = document.createElement('dialog');
    dialog.className = 'safety-dialog';
    dialog.setAttribute('aria-labelledby', 'safety-title');
    const header = document.createElement('header');
    const heading = document.createElement('h2');
    heading.id = 'safety-title';
    heading.tabIndex = -1;
    const done = button('Done', () => dialog.close());
    header.append(heading, done);
    const body = document.createElement('div');
    body.className = 'safety-body';
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const view = document.createElement('div');
    view.className = 'safety-view';
    body.append(status, view);
    dialog.append(header, body);
    dialog.onkeydown = dialog.onkeyup = event => event.stopPropagation();
    let busy = false;
    dialog.oncancel = event => { if (busy) event.preventDefault(); };
    const page = (title: string, feedback = '') => {
        heading.textContent = title;
        view.replaceChildren();
        status.textContent = feedback;
        dialog.scrollTop = 0;
        if (dialog.open) heading.focus();
    };
    const act = async (operation: () => Promise<string>) => {
        if (busy) return;
        busy = true;
        done.disabled = view.inert = true;
        status.textContent = 'Saving…';
        try { overview(await operation()); }
        catch (error) {
            status.textContent = error instanceof Error ? error.message : 'Please try again.';
            dialog.scrollTop = 0;
        } finally {
            busy = false;
            done.disabled = view.inert = false;
        }
    };
    const back = () => button('Back', () => overview());

    function rules(): void {
        page('Nickname rules');
        view.innerHTML = `<p>Other players can read public nicknames. Use a made-up name. Never share your real name, phone number, email, social handles or links. Strangers could use them to contact you outside the game.</p>
            <p>No threats, bullying, hateful or sexual language, impersonation or attempts to get around these rules.</p>
            <p>Use Players &amp; safety in the menu to block a player or report a nickname. The game owner can review reports and replace names that break these rules.</p>`;
        if (!rulesOnly) view.append(back());
    }

    function family(unlock: boolean): void {
        page(unlock ? 'Turn off safe names?' : 'Set a parent PIN');
        const pinRequired = !unlock || parentLocked();
        const form = document.createElement('form');
        form.autocomplete = 'off';
        form.innerHTML = unlock
            ? '<p>Your nickname will be public. You’ll see other players’ names. Any parent PIN will be removed.</p>'
            : '<p>Adults can lock safe names on this device. Choose six digits and keep them private. The PIN cannot be recovered.</p>';
        const pinField = (label: string) => {
            const wrap = document.createElement('label');
            wrap.textContent = label;
            const field = document.createElement('input');
            field.type = 'password';
            field.inputMode = 'numeric';
            field.autocomplete = 'off';
            field.pattern = '[0-9]{6}';
            field.maxLength = 6;
            field.required = true;
            wrap.append(field);
            form.append(wrap);
            return field;
        };
        const pin = pinRequired ? pinField('Parent PIN') : null;
        const repeat = unlock ? null : pinField('Repeat PIN');
        const save = document.createElement('button');
        save.className = 'safety-primary';
        save.textContent = unlock ? 'Turn off & share nickname' : 'Lock safe names';
        form.append(save, back());
        form.onsubmit = event => {
            event.preventDefault();
            if (repeat && repeat.value !== pin?.value) {
                status.textContent = 'PINs don’t match. Try again.';
                repeat.select();
                return;
            }
            const value = pin?.value ?? '';
            form.reset();
            void act(async () => {
                if (unlock) await disableSafeNames(value);
                else await enableSafeNames(value);
                return unlock ? 'Safe names off. Your nickname is public.' : 'Safe names locked on this device.';
            });
        };
        view.append(form);
    }

    function report(id: string, name: string): void {
        page('Report nickname');
        const intro = document.createElement('p');
        intro.textContent = 'Choose a reason to send “' + name + '” and its session details to the game owner. Your nickname stays out of the report.';
        view.append(intro);
        for (const reason of reportReasons) {
            view.append(button(reason, () => {
                void act(async () => results[await sendReport(id, name, reason)]);
            }));
        }
        view.append(back());
    }

    function players(): void {
        const section = document.createElement('section');
        section.innerHTML = '<h3>Other players</h3><p>Blocking hides the player’s name for this session and matching names on this device. You still play together.</p>';
        const room = activeArena.room;
        let count = 0;
        room?.state?.players?.forEach((p: SyncedPlayer, id: string) => {
            if (p.isBot || id === room.sessionId) return;
            count++;
            const name = p.name;
            const masked = isBlocked(id, name);
            const row = document.createElement('div');
            row.className = 'safety-row';
            row.setAttribute('role', 'group');
            const label = document.createElement('strong');
            label.textContent = visibleName(id, name);
            row.setAttribute('aria-label', label.textContent);
            const score = document.createElement('small');
            score.textContent = p.gems + ' gems';
            label.append(score);
            row.append(label);
            if (!masked) row.append(button('Report', () => report(id, name)));
            row.append(button(masked ? 'Unblock' : 'Block', () => {
                const stored = toggleBlock(id, name);
                overview(!stored ? 'Changed for this visit only. Storage is unavailable.' : masked ? 'Name unblocked.' : 'Name blocked on this device.');
            }));
            section.append(row);
        });
        if (!count) {
            const empty = document.createElement('p');
            empty.textContent = 'No other players to report right now.';
            section.append(empty);
        }
        section.append(button('Refresh players', () => overview()));
        if (blockedCount()) section.append(button('Clear blocked names (' + blockedCount() + ')', () => {
            page('Clear blocked names?');
            view.append(button('Unblock all names', () => overview(clearBlocks() ? 'Names unblocked.' : 'Changed for this visit only.')), back());
        }));
        view.append(section);
    }

    function overview(feedback = ''): void {
        page(inGame ? 'Players & safety' : 'Safe names', feedback);
        const section = document.createElement('section');
        const state = parentLocked() ? 'Locked on' : safeNames() ? 'On' : 'Off';
        section.innerHTML = `<h3>Safe names <span>${state}</span></h3>
            <p>${safeNames() ? 'Only you see your nickname. Other players see a number, and you see numbers in place of their names.' : 'Turn this on to keep your nickname private and replace other players’ names with numbers.'}</p>`;
        if (safeNames()) section.append(button('Turn off safe names', () => family(true)));
        else section.append(button('Turn on safe names', () => {
            void act(async () => { await enableSafeNames(); return 'Safe names on. Your nickname is private.'; });
        }));
        if (!parentLocked()) section.append(button('Set parent PIN', () => family(false)));
        view.append(section);
        if (inGame && !safeNames()) players();
        view.append(button('Nickname rules', rules));
    }
    const sync = () => { if (!busy) overview(); };
    window.addEventListener(FAMILY_CHANGED, sync);
    dialog.onclose = () => {
        window.removeEventListener(FAMILY_CHANGED, sync);
        dialog.remove();
    };
    if (rulesOnly) rules(); else overview();
    document.body.append(dialog);
    dialog.showModal();
}
