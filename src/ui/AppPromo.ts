import { promoAudience } from './appAudience';
import './app-promo.css';

export { promoAudience };

/** The Android app's Play listing */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=io.drewclark.ascendavoid';

/** Remembered for this tab only: each promotion appears at most once per visit */
const SHOWN_KEY = 'ascend.appPromo.shown';
/** Remembered on the device: someone who closed the banner or opened the listing is not asked again for a month */
const DONE_KEY = 'ascend.appPromo.done';
const DONE_FOR_MS = 30 * 24 * 60 * 60 * 1000;

export type PromoSurface = 'banner' | 'card';

function read(storage: () => Storage, key: string): string | null {
    try { return storage().getItem(key); } catch { return null; }
}
function write(storage: () => Storage, key: string, value: string): void {
    try { storage().setItem(key, value); } catch { /* private mode: the promotion simply may repeat */ }
}

/** Whether this surface may appear now; true marks it as shown for this visit */
export function claimPromo(surface: PromoSurface, now = Date.now()): boolean {
    if (promoAudience() !== 'android-web') return false;
    const done = Number(read(() => localStorage, DONE_KEY));
    if (done && now - done < DONE_FOR_MS) return false;
    const shown = (read(() => sessionStorage, SHOWN_KEY) ?? '').split(',').filter(Boolean);
    // Each surface appears at most once per visit, and closing either one (or opening the listing) ends both.
    if (shown.includes(surface)) return false;
    write(() => sessionStorage, SHOWN_KEY, [...shown, surface].join(','));
    return true;
}

function finishPromo(): void { write(() => localStorage, DONE_KEY, String(Date.now())); }

const playGlyph = '<svg class="play-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3.8v16.4c0 .6.7 1 1.2.7l13.4-8.2c.5-.3.5-1.1 0-1.4L7.2 3.1c-.5-.3-1.2.1-1.2.7z"/></svg>';

function storeLink(className: string, label: string): HTMLAnchorElement {
    const link = document.createElement('a');
    link.className = className;
    link.href = PLAY_STORE_URL;
    link.target = '_blank';
    link.rel = 'noopener';
    link.innerHTML = label;
    link.addEventListener('click', finishPromo);
    return link;
}

/** Google's official "Get it on Google Play" badge artwork, unmodified (its transparent margin is part of the badge) */
export const PLAY_BADGE_SRC = '/badges/google-play-badge.png';

/** The small "Get it on Google Play" badge for the website (nothing inside the app, nothing on iPhone or iPad) */
export function playBadge(): HTMLAnchorElement | null {
    const audience = promoAudience();
    if (audience === 'app' || audience === 'ios-web') return null;
    const badge = storeLink('play-badge', `<img src="${PLAY_BADGE_SRC}" alt="" width="646" height="250" decoding="async">`);
    badge.setAttribute('aria-label', 'Get Ascend Avoid on Google Play');
    return badge;
}

/** A one-line, dismissible "Get the app" strip for Android browsers, once per visit */
export function appBanner(): HTMLElement | null {
    if (!claimPromo('banner')) return null;
    const banner = document.createElement('aside');
    banner.className = 'app-banner';
    banner.setAttribute('aria-label', 'Android app');
    banner.innerHTML = `${playGlyph}<p>Ascend Avoid is on <strong>Google Play</strong></p>`;
    const get = storeLink('app-banner-get', 'Get the app');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'app-banner-close';
    close.setAttribute('aria-label', 'No thanks');
    close.textContent = '×';
    close.addEventListener('click', () => { finishPromo(); banner.remove(); });
    get.addEventListener('click', () => banner.remove());
    banner.append(get, close);
    return banner;
}

/**
 * After a knockout, a light card for Android browsers: the app is the same game, full screen.
 * It never blocks play: it sits out of the way, closes itself after a few seconds, and appears once per visit.
 */
export class KnockoutAppCard {
    private card: HTMLElement | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;

    knockedOut(): void {
        if (this.card || !claimPromo('card')) return;
        const card = document.createElement('aside');
        card.className = 'app-card';
        card.setAttribute('aria-label', 'Android app');
        card.innerHTML = '<p><strong>Get the Android app</strong><span>Same arena, full screen, one tap away.</span></p>';
        const get = storeLink('app-card-get', `${playGlyph}Google Play`);
        const later = document.createElement('button');
        later.type = 'button';
        later.className = 'app-card-later';
        later.textContent = 'Not now';
        later.addEventListener('click', () => this.dispose());
        get.addEventListener('click', () => this.dispose());
        card.append(get, later);
        document.body.append(card);
        this.card = card;
        this.timer = setTimeout(() => this.dispose(), 9000);
    }

    dispose(): void {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.card?.remove();
        this.card = null;
    }
}
