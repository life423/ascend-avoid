import { STICKERS, formatDuration, stickerBook } from '../core/StickerBook';
import { loadBest } from '../core/LifeRecord';
import './sticker-book.css';

/** The sticker book: every sticker, what's earned, what each goal is, and personal records. Device-only. */
export function openStickerBook(): void {
    const book = stickerBook();
    const dialog = document.createElement('dialog');
    dialog.className = 'sticker-dialog';
    dialog.setAttribute('aria-labelledby', 'sticker-title');

    const header = document.createElement('header');
    const heading = document.createElement('h2');
    heading.id = 'sticker-title';
    heading.textContent = `Sticker book · ${book.count}/${book.total}`;
    const done = document.createElement('button');
    done.type = 'button';
    done.textContent = 'Done';
    done.addEventListener('click', () => dialog.close());
    header.append(heading, done);

    const records = document.createElement('dl');
    records.className = 'sticker-records';
    const best = loadBest();
    const rows: [string, string][] = [
        ['Biggest', `${best} ${best === 1 ? 'gem' : 'gems'}`],
        ['Longest life', formatDuration(book.records.longestLife)],
        ['Most knockouts in one life', String(book.records.mostKnockouts)],
        ['Knockouts in all', String(book.records.totalKnockouts)],
    ];
    for (const [label, value] of rows) {
        const term = document.createElement('dt');
        term.textContent = label;
        const detail = document.createElement('dd');
        detail.textContent = value;
        records.append(term, detail);
    }

    const grid = document.createElement('ul');
    grid.className = 'sticker-grid';
    for (const sticker of STICKERS) {
        const earned = book.has(sticker.id);
        const item = document.createElement('li');
        item.className = earned ? 'sticker earned' : 'sticker';
        const icon = document.createElement('span');
        icon.className = 'sticker-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = sticker.icon;
        const name = document.createElement('strong');
        name.textContent = sticker.name;
        const goal = document.createElement('small');
        goal.textContent = earned ? `${sticker.goal} ✓` : sticker.goal;
        item.setAttribute('aria-label', `${sticker.name}: ${sticker.goal}. ${earned ? 'Earned' : 'Not yet'}`);
        item.append(icon, name, goal);
        grid.append(item);
    }

    const note = document.createElement('p');
    note.className = 'sticker-note';
    note.textContent = 'Stickers are just for fun: they don’t change how you play. They’re saved on this device only, and you keep them forever.';

    dialog.append(header, records, grid, note);
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('keyup', event => event.stopPropagation());
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    done.focus();
}

