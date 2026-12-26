import { arenaHourMessage } from './arenaHour';
import { requestedArenaRoom } from '../network/arenaLink';
import { mouseControlEnabled, setMouseControl } from '../core/MouseControl';
import { isGeneratedPlayerName } from '../core/PlayerName';
import { NicknameField } from './NicknameField';
import { openSafety } from './SafetyDialog';
import { openStickerBook } from './StickerBookDialog';
import { stickerBook } from '../core/StickerBook';
import { sound } from '../core/Sound';
import { recoverAndroidFullscreen } from './androidFullscreen';
import { appBanner, playBadge, promoAudience } from './AppPromo';
import '@fontsource/fredoka/latin-700.css';
import './join.css';

export type JoinDestination = 'play' | 'tutorial';

export class JoinUI {
    private readonly invited = Boolean(requestedArenaRoom());
    private readonly dialog = document.createElement('dialog');
    private readonly form: HTMLFormElement;
    private readonly name: HTMLInputElement;
    private readonly nickname: NicknameField;
    private readonly steering: HTMLFieldSetElement;
    private readonly touchHint: HTMLParagraphElement;
    private readonly mouse: HTMLInputElement;
    private readonly keyboard: HTMLInputElement;
    private readonly play: HTMLButtonElement;
    private readonly tutorial: HTMLButtonElement;
    private readonly status: HTMLParagraphElement;
    private readonly stickers: HTMLButtonElement;
    private readonly arenaHour: HTMLDivElement;
    private readonly arenaHourWhen: HTMLParagraphElement;
    private readonly arenaHourDetail: HTMLParagraphElement;
    private arenaHourTimer = 0;
    private readonly finePointer = window.matchMedia('(pointer: fine)');
    private readonly coarsePointer = window.matchMedia('(pointer: coarse)');
    private selectGeneratedName = false;
    private busy = false;

    constructor(private readonly choose: (destination: JoinDestination) => Promise<boolean>) {
        this.dialog.className = 'join-dialog';
        // The logo is drawn letters, so the dialog carries its plain name for screen readers.
        this.dialog.setAttribute('aria-label', 'Ascend Avoid');
        this.dialog.innerHTML = `
            <div class="join-arena-hour" hidden>
                <p class="join-arena-hour-when"></p>
                <p class="join-arena-hour-detail"></p>
            </div>
            <header class="join-brand">
                <h2 id="join-title" class="join-logo" aria-hidden="true"><span>Ascend</span> <span>Avoid</span></h2>
                <p class="join-tagline">Inhale. Launch. Grow huge.</p>
            </header>
            <img class="join-hero" src="/title/critters-800.webp" srcset="/title/critters-800.webp 800w, /title/critters.webp 1600w"
                sizes="(min-aspect-ratio: 5/4) 50vw, 100vw" width="800" height="700" alt="" decoding="async">
            <div class="join-panel">
                ${this.invited ? '<p class="join-invite">You’re invited to a public arena.</p>' : ''}
                <form class="join-form">
                    <div class="join-name">
                        <div class="join-name-chip">
                            <span class="join-name-prefix" aria-hidden="true">Playing as</span>
                            <label for="join-name" class="join-sr">Public nickname</label>
                            <input id="join-name" type="text" spellcheck="false" autocomplete="off" autocorrect="off"
                                autocapitalize="sentences" enterkeyhint="go" aria-required="true" aria-describedby="join-name-note">
                            <svg class="join-name-pencil" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>
                        </div>
                        <p id="join-name-note" role="status"></p>
                    </div>
                    <fieldset class="join-steering" aria-describedby="join-space-help">
                        <legend class="join-sr">Steering</legend>
                        <div class="join-steering-options">
                            <label>
                                <input type="radio" name="join-steering" value="keyboard" aria-label="Keyboard"
                                    aria-describedby="join-keyboard-help">
                                <span><strong>Keyboard</strong><small id="join-keyboard-help">WASD or arrows</small></span>
                            </label>
                            <label>
                                <input type="radio" name="join-steering" value="mouse" aria-label="Mouse"
                                    aria-describedby="join-mouse-help">
                                <span><strong>Mouse</strong><small id="join-mouse-help">Follow your cursor</small></span>
                            </label>
                        </div>
                        <p id="join-space-help" class="join-space-help">
                            <kbd>Space</kbd><span>Hold to inhale · Tap to shoot when loaded</span>
                        </p>
                    </fieldset>
                    <p class="join-touch" hidden>Left stick to move and aim · Hold INHALE</p>
                    <div class="join-actions">
                        <button type="submit" class="join-play" autofocus>Play now</button>
                        <button type="submit" class="join-tutorial">How to play</button>
                    </div>
                </form>
                <p class="join-status" role="status"></p>
                <p class="join-terms">By playing, you agree to the <button type="button">nickname rules</button>.</p>
                <div class="join-links">
                    <button type="button" class="join-stickers">Stickers</button>
                    <button type="button" class="join-safety">Safe names</button>
                    <a class="join-privacy" href="/privacy-policy.html">Privacy Policy</a>
                </div>
            </div>
        `;
        const element = <T extends HTMLElement>(selector: string): T => {
            const found = this.dialog.querySelector<T>(selector);
            if (!found) throw new Error(`Join dialog is missing ${selector}`);
            return found;
        };
        this.form = element('form');
        this.name = element('#join-name');
        this.nickname = new NicknameField(this.name, element('#join-name-note'));
        this.steering = element('fieldset');
        this.touchHint = element('.join-touch');
        this.mouse = element('[value="mouse"]');
        this.keyboard = element('[value="keyboard"]');
        this.play = element('.join-play');
        this.tutorial = element('.join-tutorial');
        this.status = element('.join-status');
        this.arenaHour = element('.join-arena-hour');
        this.arenaHourWhen = element('.join-arena-hour-when');
        this.arenaHourDetail = element('.join-arena-hour-detail');
        element('.join-safety').addEventListener('click', () => openSafety(false));
        this.stickers = element('.join-stickers');
        this.stickers.addEventListener('click', () => openStickerBook());
        // Android browsers get the one-line banner once per visit; otherwise the website shows the small store
        // badge. The Android app itself shows neither. Both sit below Play, so the main button never moves
        // because of a promotion.
        const banner = promoAudience() === 'android-web' ? appBanner() : null;
        const badge = banner ? null : playBadge();
        if (banner) element('.join-links').after(banner);
        if (badge) {
            const store = document.createElement('p');
            store.className = 'join-store';
            store.append(badge);
            element('.join-links').after(store);
        }
        element('.join-terms button').addEventListener('click', () => openSafety(false, true));

        this.form.addEventListener('submit', event => {
            event.preventDefault();
            void this.start(event.submitter === this.tutorial ? 'tutorial' : 'play');
        });
        this.name.addEventListener('click', () => {
            if (!this.selectGeneratedName || !this.previewEditing) return;
            this.selectGeneratedName = false;
            this.name.select();
        });
        this.name.addEventListener('input', () => {
            this.selectGeneratedName = false;
        });
        // Entry requires choosing an action. Keep arena shortcuts outside the dialog.
        this.dialog.addEventListener('cancel', event => event.preventDefault());
        this.dialog.addEventListener('keydown', event => event.stopPropagation());
        this.dialog.addEventListener('keyup', event => event.stopPropagation());
        document.body.append(this.dialog);
    }

    get isOpen(): boolean { return this.dialog.open; }
    private get touchLayout(): boolean {
        return !this.finePointer.matches && (this.coarsePointer.matches || navigator.maxTouchPoints > 0);
    }
    get previewEditing(): boolean {
        return this.isOpen && this.touchLayout && document.activeElement === this.name;
    }
    previewBounds(): DOMRect | undefined { return this.isOpen ? this.dialog.getBoundingClientRect() : undefined; }

    open(returning: boolean): void {
        if (this.isOpen) return;
        this.nickname.reset();
        this.selectGeneratedName = isGeneratedPlayerName(this.name.value);
        this.touchHint.hidden = !this.touchLayout;
        this.mouse.checked = mouseControlEnabled();
        this.keyboard.checked = !this.mouse.checked;
        this.play.textContent = this.invited ? 'Join arena' : returning ? 'Play' : 'Play now';
        // Everyone can reach the tutorial from here, without entering a live arena to find it.
        this.tutorial.hidden = false;
        this.status.textContent = '';
        const book = stickerBook();
        this.stickers.textContent = `Stickers ${book.count}/${book.total}`;
        this.showArenaHour();
        // A quiet refresh so "on now" and "next" stay true while the screen is left open. Not a countdown.
        this.arenaHourTimer = window.setInterval(this.showArenaHour, 60_000);
        this.fitViewport();
        this.dialog.showModal();
        (window.visualViewport ?? window).addEventListener('resize', this.fitViewport);
        window.visualViewport?.addEventListener('scroll', this.fitViewport);
    }

    close(): void {
        if (!this.isOpen) return;
        window.clearInterval(this.arenaHourTimer);
        this.dialog.close();
        (window.visualViewport ?? window).removeEventListener('resize', this.fitViewport);
        window.visualViewport?.removeEventListener('scroll', this.fitViewport);
    }

    private showArenaHour = (): void => {
        let message: ReturnType<typeof arenaHourMessage> = null;
        try {
            message = arenaHourMessage(new Date());
        } catch {
            // Without time-zone support, say nothing rather than show a wrong time.
        }
        this.arenaHour.hidden = !message;
        if (!message) return;
        this.arenaHourWhen.textContent = message.headline;
        this.arenaHourDetail.textContent = message.detail;
    };

    private fitViewport = (): void => {
        const viewport = window.visualViewport;
        this.dialog.classList.toggle('join-compact', (viewport?.height ?? window.innerHeight) <= 480);
        if (!viewport) return;
        this.dialog.style.setProperty('--join-viewport-top', `${viewport.offsetTop}px`);
        this.dialog.style.setProperty('--join-viewport-left', `${viewport.offsetLeft}px`);
        this.dialog.style.setProperty('--join-viewport-width', `${viewport.width}px`);
        this.dialog.style.setProperty('--join-viewport-height', `${viewport.height}px`);
    };

    private async start(destination: JoinDestination): Promise<void> {
        if (this.busy) return;
        if (!this.nickname.save()) return;
        if (this.finePointer.matches) setMouseControl(this.mouse.checked);
        sound.unlock();
        const action = destination === 'play' ? this.play : this.tutorial;
        const idleLabel = action.textContent;
        action.focus({ preventScroll: true });
        recoverAndroidFullscreen();
        this.setBusy(true);
        this.status.textContent = '';
        action.textContent = destination === 'play' ? 'Joining…' : 'Opening…';
        try {
            if (await this.choose(destination)) {
                this.close();
                return;
            }
        } catch {
            // A failed connection and a rejected launch share the same retry prompt.
        } finally {
            action.textContent = idleLabel;
            this.setBusy(false);
        }
        this.status.textContent = destination === 'play'
            ? 'Couldn’t join. Try again.'
            : 'Couldn’t open Tutorial. Try again.';
    }

    private setBusy(busy: boolean): void {
        this.busy = busy;
        this.form.setAttribute('aria-busy', String(busy));
        this.name.readOnly = busy;
        this.steering.disabled = busy;
        this.play.setAttribute('aria-disabled', String(busy));
        this.tutorial.setAttribute('aria-disabled', String(busy));
    }
}
