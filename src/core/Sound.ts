import { music } from './Music';
import { GAME_AUDIO_AVAILABLE } from './AudioPolicy';

type Cue = 'gem' | 'capture' | 'ready' | 'launch' | 'impact' | 'cannon' | 'shatter' | 'parry' | 'surge' | 'hurt' | 'knockout' | 'gust' | 'streak';
export const SOUND_EVENT = 'ascend:sound';
const NOTES: Record<Cue, [number, number, number]> = {
    gem: [720, 1050, 0.07], capture: [180, 390, 0.18], ready: [600, 1000, 0.16],
    cannon: [110, 38, .22], shatter: [135, 32, .28],
    launch: [700, 90, 0.22], impact: [150, 45, 0.2], parry: [350, 850, 0.12], surge: [440, 880, 0.25],
    hurt: [420, 160, 0.2], knockout: [520, 70, 0.55], gust: [900, 300, 0.24], streak: [1320, 1760, 0.16],
};
/** Cue loudness. Kept well under clipping when several overlap; the old flat 0.035 was hard to hear on phones. */
const VOLUME: Partial<Record<Cue, number>> = { gem: .07, hurt: .1, knockout: .11, launch: .09, capture: .09, ready: .08 };
/** Gems collected within this long of each other climb a scale, so a streak of pickups sounds like progress. */
const GEM_CHAIN_S = .6;
const GEM_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

/** Small synthesized cues, only after a gesture; no network assets or autoplay. */
class Sound {
    private context: AudioContext | null = null;
    private last = new Map<Cue, number>();
    private toggleGeneration = 0;
    private gemChain = 0;
    private gemChainAt = -10;
    muted = false;
    constructor() {
        if (!GAME_AUDIO_AVAILABLE) { this.muted = true; return; }
        try { this.muted = localStorage.getItem('ascend.muted') === 'true'; } catch { /* optional storage */ }
    }
    unlock(): Promise<void> {
        if (!GAME_AUDIO_AVAILABLE) return Promise.resolve();
        music.unlock();
        if (this.muted) return Promise.resolve();
        try {
            this.context ??= new AudioContext();
            // Enqueue resume even while a previous mute's suspend is settling.
            return this.context.resume().catch(() => {});
        } catch { /* Audio is optional on unsupported browsers. */ }
        return Promise.resolve();
    }
    toggle(): void {
        if (!GAME_AUDIO_AVAILABLE) return;
        const generation = ++this.toggleGeneration;
        this.muted = !this.muted;
        try { localStorage.setItem('ascend.muted', String(this.muted)); } catch { /* optional storage */ }
        if (this.muted) void this.context?.suspend().catch(() => {});
        if (!this.muted) void this.unlock().then(() => {
            if (this.muted || generation !== this.toggleGeneration) return;
            this.last.delete('gem');
            this.play('gem');
        });
        window.dispatchEvent(new Event(SOUND_EVENT));
    }
    private noise: AudioBuffer | null = null;
    private noiseBuffer(ctx: AudioContext): AudioBuffer {
        if (!this.noise) {
            this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .28), ctx.sampleRate);
            const samples = this.noise.getChannelData(0);
            for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        }
        return this.noise;
    }
    private cannonContact(ctx: AudioContext, shatter: boolean): void {
        const now = ctx.currentTime, duration = shatter ? .28 : .2;
        const body = ctx.createOscillator(), gain = ctx.createGain();
        body.type = 'sine'; body.frequency.setValueAtTime(shatter ? 125 : 105, now);
        body.frequency.exponentialRampToValueAtTime(34, now + duration);
        gain.gain.setValueAtTime(shatter ? .2 : .16, now); gain.gain.exponentialRampToValueAtTime(.001, now + duration);
        body.connect(gain); gain.connect(ctx.destination); body.start(now); body.stop(now + duration);
        body.onended = () => { body.disconnect(); gain.disconnect(); };
        const crack = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), envelope = ctx.createGain();
        crack.buffer = this.noiseBuffer(ctx); filter.type = 'lowpass'; filter.frequency.value = shatter ? 2200 : 1100;
        envelope.gain.setValueAtTime(shatter ? .15 : .11, now); envelope.gain.exponentialRampToValueAtTime(.001, now + duration * .8);
        crack.connect(filter); filter.connect(envelope); envelope.connect(ctx.destination); crack.start(now); crack.stop(now + duration);
        // A springy top note so the hit also carries on small phone speakers
        this.tone(ctx, 'triangle', shatter ? 980 : 640, shatter ? 240 : 190, shatter ? .3 : .18, .09, now + .01);
        if (shatter) this.tone(ctx, 'sine', 523, 1047, .22, .07, now + .12);
        crack.onended = () => { crack.disconnect(); filter.disconnect(); envelope.disconnect(); };
    }
    play(cue: Cue): void {
        const ctx = this.context;
        if (!GAME_AUDIO_AVAILABLE || this.muted || !ctx || ctx.state !== 'running') return;
        const now = ctx.currentTime;
        if (now - (this.last.get(cue) ?? -10) < (cue === 'gem' ? 0.09 : 0.15)) return;
        this.last.set(cue, now);
        if (cue === 'cannon' || cue === 'shatter') { this.cannonContact(ctx, cue === 'shatter'); return; }
        if (cue === 'gust') { this.whoosh(ctx); return; }
        if (cue === 'streak') { this.chime(ctx, now); return; }
        const length = NOTES[cue][2];
        let [from, to] = NOTES[cue];
        if (cue === 'gem') {
            this.gemChain = now - this.gemChainAt < GEM_CHAIN_S ? Math.min(GEM_SCALE.length - 1, this.gemChain + 1) : 0;
            this.gemChainAt = now;
            const step = 2 ** (GEM_SCALE[this.gemChain] / 12);
            from *= step; to *= step;
        }
        const volume = VOLUME[cue] ?? .06;
        // A sine body plus a quieter octave gives each cue more presence on small speakers.
        this.tone(ctx, cue === 'impact' || cue === 'hurt' ? 'triangle' : 'sine', from, to, length, volume, now);
        this.tone(ctx, 'triangle', from * 2, to * 2, length * .7, volume * .3, now);
        if (cue === 'knockout') this.tone(ctx, 'sine', from * .75, to * .75, length, volume * .6, now + .12);
    }
    private tone(ctx: AudioContext, type: OscillatorType, from: number, to: number, length: number, level: number, at: number): void {
        const oscillator = ctx.createOscillator();
        const volume = ctx.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(from, at);
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
        volume.gain.setValueAtTime(.0001, at);
        volume.gain.exponentialRampToValueAtTime(level, at + .008);
        volume.gain.exponentialRampToValueAtTime(.001, at + length);
        oscillator.connect(volume);
        volume.connect(ctx.destination);
        oscillator.onended = () => { oscillator.disconnect(); volume.disconnect(); };
        oscillator.start(at);
        oscillator.stop(at + length);
    }
    /** A bright three-note sparkle for a long pickup streak (sits above the gem scale). */
    private chime(ctx: AudioContext, now: number): void {
        [1047, 1319, 1568].forEach((frequency, i) => {
            this.tone(ctx, 'sine', frequency, frequency * 1.01, .14, .06, now + i * .055);
            this.tone(ctx, 'triangle', frequency * 2, frequency * 2, .09, .015, now + i * .055);
        });
    }
    /** A short filtered-noise sweep for your own gust. */
    private whoosh(ctx: AudioContext): void {
        const now = ctx.currentTime, duration = .26;
        const noise = this.noiseBuffer(ctx);
        const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), envelope = ctx.createGain();
        source.buffer = noise; filter.type = 'bandpass'; filter.Q.value = 1.4;
        filter.frequency.setValueAtTime(1800, now); filter.frequency.exponentialRampToValueAtTime(400, now + duration);
        envelope.gain.setValueAtTime(.0001, now); envelope.gain.exponentialRampToValueAtTime(.12, now + .03);
        envelope.gain.exponentialRampToValueAtTime(.001, now + duration);
        source.connect(filter); filter.connect(envelope); envelope.connect(ctx.destination); source.start(now); source.stop(now + duration);
        source.onended = () => { source.disconnect(); filter.disconnect(); envelope.disconnect(); };
    }
}
export const sound = new Sound();
