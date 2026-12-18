import { activeArena } from '../network/activeArena';
import { arenaInviteUrl } from '../network/arenaLink';

const icon = (paths: string) => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const share = icon('<circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-3m-6 7 6 3"/>');
const qr = icon('<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v3m-7 4h3m4-2v2h-1"/><path d="M6.5 6.5h.1m10.4 0h.1M6.5 17.5h.1"/>');

export class ArenaInvite {
    readonly element = document.createElement('section');
    private readonly link: HTMLInputElement;
    private readonly panel: HTMLDivElement;
    private readonly toggle: HTMLButtonElement;
    private readonly status: HTMLParagraphElement;
    private readonly image: HTMLImageElement;

    constructor() {
        this.element.className = 'invite-section';
        this.element.hidden = true;
        this.element.innerHTML = `
            <div class="invite-actions">
                <button type="button" class="invite-share">${share}Challenge a Friend</button>
                <button type="button" class="invite-toggle" aria-label="Arena link and QR code"
                    title="Arena link and QR code" aria-controls="invite-panel" aria-expanded="false">${qr}</button>
            </div>
            <p role="status"></p>
            <div id="invite-panel" hidden>
                <img alt="Scan to join this public arena" width="148" height="148" hidden>
                <div>
                    <p>Scan to join this arena on another device.</p>
                    <button type="button" class="invite-copy">Copy link</button>
                </div>
                <input hidden readonly aria-label="Arena link" spellcheck="false">
            </div>`;
        const find = <T extends HTMLElement>(selector: string): T => {
            const element = this.element.querySelector<T>(selector);
            if (!element) throw new Error(`Missing invite control ${selector}`);
            return element;
        };
        this.link = find('input');
        this.panel = find('#invite-panel');
        this.image = find('img');
        this.status = find('p');
        this.toggle = find('.invite-toggle');
        this.toggle.onclick = () => this.showPanel(this.panel.hidden);
        find<HTMLButtonElement>('.invite-share').onclick = () => this.challenge();
        find<HTMLButtonElement>('.invite-copy').onclick = () => this.copy();
        this.link.onclick = () => this.link.select();
    }

    open(): void {
        activeArena.addEventListener('change', this.refresh);
        this.refresh();
    }

    close(): void {
        activeArena.removeEventListener('change', this.refresh);
        this.showPanel(false);
        this.link.value = '';
        this.element.hidden = true;
    }

    private refresh = (): void => {
        this.showPanel(false);
        this.link.value = arenaInviteUrl(activeArena.room?.id) ?? '';
        this.element.hidden = !this.link.value;
    };

    private showPanel(open: boolean): void {
        this.status.textContent = '';
        this.panel.hidden = !open;
        this.toggle.setAttribute('aria-expanded', String(open));
        this.link.hidden = true;
        if (!open) {
            this.image.hidden = true;
            this.image.removeAttribute('src');
            return;
        }
        const url = this.link.value;
        // Keep the encoder off the game's startup path and the invite off third-party services.
        void import('qrcode-generator').then(({ default: qrcode }) => {
            if (this.panel.hidden || url !== this.link.value) return;
            const code = qrcode(0, 'M');
            code.addData(url);
            code.make();
            this.image.src = code.createDataURL(6);
            this.image.hidden = false;
            this.panel.scrollIntoView({ block: 'nearest' });
        }).catch(() => {
            if (!this.panel.hidden && url === this.link.value) {
                this.link.hidden = false;
                this.status.textContent = 'QR unavailable. Send the link instead.';
            }
        });
    }

    private async challenge(): Promise<void> {
        const url = this.link.value;
        if (!url) return;
        this.status.textContent = '';
        if (navigator.share) {
            try {
                await navigator.share({ title: 'Ascend Avoid', text: 'Can you beat me? Join my arena in Ascend Avoid!', url });
                return;
            } catch (error) {
                if ((error instanceof Error && error.name === 'AbortError') || url !== this.link.value) return;
            }
        }
        await this.copy();
    }

    private async copy(): Promise<void> {
        const url = this.link.value;
        if (!url) return;
        try {
            await navigator.clipboard.writeText(url);
        } catch {
            if (url !== this.link.value) return;
            if (this.panel.hidden) this.showPanel(true);
            this.link.hidden = false;
            this.link.focus();
            this.link.select();
            // Older embedded browsers may only support copying a visible selection.
            let copied = false;
            try { copied = document.execCommand('copy'); } catch { /* Leave the URL selected. */ }
            if (!copied) {
                this.status.textContent = 'Select and copy the link, or scan the code.';
                return;
            }
            this.link.hidden = true;
        }
        if (url === this.link.value) this.status.textContent = 'Link copied! Paste it into a message.';
    }
}
