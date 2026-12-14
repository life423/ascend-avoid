import { NicknameField } from './NicknameField';
import { openSafety } from './SafetyDialog';
import { safeNames, VISIBILITY_CHANGED } from '../core/NameSafety';
import { GAME_RULES } from './GameRules';
import { sound, SOUND_EVENT } from '../core/Sound';
import { music, MUSIC_EVENT } from '../core/Music';
import { GAME_AUDIO_AVAILABLE } from '../core/AudioPolicy';
import { mouseControlEnabled, setMouseControl } from '../core/MouseControl';
import './drawer.css';

const PLAY_URL = 'https://ascendavoid.com/';
// Static QR: qrcode@1.5.4, error correction M, four-module quiet zone; encodes PLAY_URL.
const PLAY_QR = new URL('../assets/play-qr.svg', import.meta.url).href;

const icon = (paths: string) => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const play = icon('<path fill="currentColor" d="M7 4l12 8-12 8z"/>');
const shield = icon('<path d="M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z"/><path d="M9 12l2 2 4-5"/>');
const keyboard = icon('<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M9 15.5h6"/>');
const speaker = icon('<path d="M3 9h4l5-5v16l-5-5H3zM16 9a5 5 0 010 6M19 5a10 10 0 010 14"/>');
const note = icon('<path d="M9 17V5l11-2v12M9 9l11-2"/><ellipse cx="6" cy="17" rx="3" ry="2.5"/><ellipse cx="17" cy="15" rx="3" ry="2.5"/>');

function updateAudioLabel(button: HTMLButtonElement, label: string, enabled: boolean): void {
    const state = enabled ? 'on' : 'off';
    const value = button.querySelector('span');
    if (value) value.textContent = state;
    else button.textContent = `${label} ${state}`;
}

export class DrawerUI {
    private container: HTMLElement;
    private hamburgerBtn!: HTMLButtonElement;
    private drawer!: HTMLDivElement;
    private overlay!: HTMLDivElement;
    private isOpen: boolean = false;
    private returnFocus: HTMLElement | null = null;
    private nickname?: NicknameField;
    private clearActivity = () => this.drawer.querySelector('.activity-history')?.replaceChildren();
    private syncSound = (): void => {
        document.querySelectorAll<HTMLButtonElement>('[data-action="sound"]').forEach(button => {
            updateAudioLabel(button, 'Effects', !sound.muted);
            button.setAttribute('aria-pressed', String(sound.muted));
        });
    };
    private syncMusic = (): void => {
        document.querySelectorAll<HTMLButtonElement>('[data-action="music"]').forEach(button => {
            updateAudioLabel(button, 'Music', music.enabled);
            button.setAttribute('aria-pressed', String(music.enabled));
        });
    };
    private activity = (event: Event): void => {
        const text = (event as CustomEvent<string>).detail;
        const list = this.drawer.querySelector('.activity-history');
        if (!list || typeof text !== 'string') return;
        const item = document.createElement('li'); item.textContent = text;
        list.prepend(item);
        while (list.children.length > 20) list.lastElementChild?.remove();
    };
    private weaponRecord = (event: Event): void => {
        const data = (event as CustomEvent<{ damage: number; knockouts: number }>).detail;
        if (!data) return;
        const damage = data.damage.toLocaleString();
        const values = [damage, data.knockouts.toLocaleString(), '+' + damage];
        this.drawer.querySelectorAll('.weapon-record strong').forEach((item, i) => { item.textContent = values[i]; });
    };

    constructor() {
        this.container = document.body;
        this.createElements();
        this.attachEventListeners();
        window.addEventListener('ascend:weapon-record', this.weaponRecord);
        window.addEventListener('ascend:activity', this.activity);
        window.addEventListener(VISIBILITY_CHANGED, this.clearActivity);
        window.addEventListener(SOUND_EVENT, this.syncSound);
        window.addEventListener(MUSIC_EVENT, this.syncMusic);
    }

    private createElements(): void {
        // Create hamburger button
        this.hamburgerBtn = document.createElement('button');
        this.hamburgerBtn.className = 'hamburger-button';
        this.hamburgerBtn.setAttribute('aria-label', 'Toggle menu');
        this.hamburgerBtn.innerHTML = `
            <span class="hamburger-glyph" aria-hidden="true">
            <span class="hamburger-line"></span>
            <span class="hamburger-line"></span>
            <span class="hamburger-line"></span>
            </span><span class="hamburger-label">Menu</span>
        `;

        // Create overlay
        this.overlay = document.createElement('div');
        this.overlay.className = 'drawer-overlay';

        // Create drawer
        this.drawer = document.createElement('div');
        this.drawer.className = 'drawer';
        this.drawer.setAttribute('role', 'dialog');
        this.drawer.setAttribute('aria-modal', 'true');
        this.drawer.setAttribute('aria-hidden', 'true');
        this.drawer.setAttribute('aria-labelledby', 'game-menu-title');
        this.drawer.inert = true;
        this.drawer.innerHTML = `
            <div class="drawer-header">
                <h2 id="game-menu-title">Game Menu</h2>
                <button type="button" class="drawer-close" aria-label="Close">&times;</button>
            </div>
            <div class="drawer-content">
                <div class="menu-quick-actions">
                    <button type="button" class="practice-open">${play}Practice / Tutorials</button>
                    <div class="settings-row${GAME_AUDIO_AVAILABLE ? '' : ' settings-steering-only'}">
                        <h3>Settings</h3>
                        <div class="settings-controls">
                            <button type="button" role="switch" class="mouse-preference" data-action="mouse" aria-label="Mouse steering" aria-checked="${mouseControlEnabled()}">${keyboard}Steering <span>${mouseControlEnabled() ? 'Mouse' : 'Keyboard'}</span></button>
                            ${GAME_AUDIO_AVAILABLE ? `<button type="button" class="sound-toggle" data-action="sound" aria-label="Mute sound effects" aria-pressed="${sound.muted}">${speaker}Effects <span>${sound.muted ? 'off' : 'on'}</span></button>
                            <button type="button" class="music-toggle" data-action="music" aria-label="Background music" aria-pressed="${music.enabled}">${note}Music <span>${music.enabled ? 'on' : 'off'}</span></button>` : ''}
                        </div>
                    </div>
                    <div class="safety-links">
                        <button type="button" class="open-safety">${shield}Players &amp; safety</button>
                        <a class="privacy-link" href="/privacy-policy.html">Privacy Policy</a>
                    </div>
                    <div class="name-section">
                        <h3><label for="menu-nickname">Public nickname</label></h3>
                        <form class="name-form" autocomplete="off">
                            <input class="name-input" id="menu-nickname" type="text" placeholder="Pick a nickname" aria-describedby="menu-name-note" autocapitalize="sentences" autocorrect="off" spellcheck="false" enterkeyhint="done">
                            <button class="name-save" type="submit">Save</button>
                        </form>
                        <p class="name-note" id="menu-name-note" role="status"></p>
                    </div>
                    <section class="invite-section" aria-labelledby="invite-title">
                        <div>
                            <h3 id="invite-title">Play with friends</h3>
                            <p>Scan to open the game on a phone.</p>
                            <a class="invite-link" href="${PLAY_URL}" target="_blank" rel="noopener noreferrer" aria-label="Open Ascend Avoid in a new tab">ascendavoid.com <span aria-hidden="true">↗</span></a>
                        </div>
                        <img class="invite-qr" src="${PLAY_QR}" width="132" height="132" alt="QR code to play Ascend Avoid at ascendavoid.com" draggable="false">
                    </section>
                </div>
                <section class="menu-guide">
                    <h3>How to play</h3>
                    <div class="instructions">${GAME_RULES}</div>
                </section>
                <div class="menu-match">
                    <section>
                        <h3>Weapon record</h3>
                        <p class="weapon-record">
                            <span><strong>0</strong> damage</span>
                            <span><strong>0</strong> knockouts</span>
                            <span><strong>+0</strong> gems earned</span>
                        </p>
                    </section>
                    <section class="menu-events">
                        <h3 id="recent-title">Recent activity</h3>
                        <ol class="activity-history" aria-labelledby="recent-title" tabindex="0"></ol>
                        <p class="no-activity">Match events will appear here.</p>
                    </section>
                </div>
            </div>
        `;

        // Append to DOM
        this.container.appendChild(this.hamburgerBtn);
        this.container.appendChild(this.overlay);
        this.container.appendChild(this.drawer);
    }

    private attachEventListeners(): void {
        this.drawer.querySelector('.open-safety')?.addEventListener('click', () => openSafety(true));
        this.drawer.querySelector('.mouse-preference')?.addEventListener('click', () => setMouseControl(!mouseControlEnabled()));
        const soundButton = this.drawer.querySelector<HTMLButtonElement>('.sound-toggle');
        soundButton?.addEventListener('click', () => sound.toggle());
        this.drawer.querySelector<HTMLButtonElement>('.music-toggle')?.addEventListener('click', () => music.toggle());
        this.drawer.querySelector('.practice-open')?.addEventListener('click', () => {
            this.close();
            window.dispatchEvent(new Event('ascend:practice-open'));
        });
        // Toggle drawer on hamburger click
        this.hamburgerBtn.addEventListener('click', () => this.toggle());
        
        // Close drawer on overlay click
        this.overlay.addEventListener('click', () => this.close());

        // Close drawer on ESC key
        document.addEventListener('keydown', (e: KeyboardEvent) => {
            if (!this.isOpen) return;
            if (e.key === 'Tab') {
                const targets = [...this.drawer.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex="0"]')]
                    .filter(target => target.getClientRects().length && !target.matches(':disabled'));
                const first = targets[0], last = targets[targets.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
            }
            if (e.key === 'Escape' && this.isOpen) {
                this.close();
            }
        });

        // Prevent drawer from closing when clicking inside it
        this.drawer.addEventListener('click', (e: Event) => {
            e.stopPropagation();
        });

        this.drawer.querySelector('.drawer-close')?.addEventListener('click', () => this.close());

        // Your name: saved on this device, and everyone sees the change right away
        const form = this.drawer.querySelector<HTMLFormElement>('.name-form');
        const input = this.drawer.querySelector<HTMLInputElement>('.name-input');
        const note = this.drawer.querySelector<HTMLElement>('.name-note');
        if (!input || !note) return;
        this.nickname = new NicknameField(input, note);
        const section = input.closest('.name-section');
        const revealName = () => section?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        input.addEventListener('focus', revealName);
        form?.addEventListener('submit', (e: Event) => {
            e.preventDefault();
            const name = this.nickname?.save();
            revealName();
            if (!name) return;
            input.blur();
            note.textContent = safeNames() ? 'Saved on this device only.' : `Saved! You're ${name} now.`;
        });
    }

    public toggle(): void {
        if (this.isOpen) this.close();
        else this.open();
    }

    public open(): void {
        this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        this.isOpen = true;
        this.drawer.inert = false;
        this.drawer.setAttribute('aria-hidden', 'false');
        this.hamburgerBtn.classList.add('active');
        this.drawer.classList.add('active');
        this.drawer.scrollTop = 0;
        this.overlay.classList.add('active');
        this.nickname?.reset();
        document.body.style.overflow = 'hidden';
        this.drawer.querySelector<HTMLButtonElement>('.drawer-close')?.focus();
    }

    public close(): void {
        this.isOpen = false;
        this.hamburgerBtn.classList.remove('active');
        this.drawer.classList.remove('active');
        this.overlay.classList.remove('active');
        document.body.style.overflow = '';
        const canvas = document.querySelector<HTMLCanvasElement>('body.online-mode .game-canvas');
        if (canvas) { canvas.tabIndex = 0; canvas.focus({ preventScroll: true }); }
        else this.returnFocus?.focus();
        this.drawer.inert = true;
        this.drawer.setAttribute('aria-hidden', 'true');
    }

    public destroy(): void {
        window.removeEventListener('ascend:weapon-record', this.weaponRecord);
        window.removeEventListener('ascend:activity', this.activity);
        window.removeEventListener(VISIBILITY_CHANGED, this.clearActivity);
        window.removeEventListener(SOUND_EVENT, this.syncSound);
        window.removeEventListener(MUSIC_EVENT, this.syncMusic);
        this.hamburgerBtn.remove();
        this.drawer.remove();
        this.overlay.remove();
    }
}
