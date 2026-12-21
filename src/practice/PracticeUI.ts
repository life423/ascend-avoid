import type { SyncedPractice } from '../types/synced';
import { CORE_LESSONS, PRACTICE_LESSONS, type PracticeLesson, isPracticeLesson, nextCoreLesson } from '../../server/practice/definitions';
import { browserPracticeStore } from './progress';
import { sound } from '../core/Sound';
import { music } from '../core/Music';
import { GAME_AUDIO_AVAILABLE } from '../core/AudioPolicy';
import { mouseControlEnabled, setMouseControl } from '../core/MouseControl';
import './practice.css';
import { freeAreas, type Bounds } from './layout';

const LESSON_NAMES: Record<PracticeLesson, string> = { basics: 'Move, grow & capture', combat: 'Aim, hit & finish', defense: 'Escape & recover', blackhole: 'Black-hole shot', weapon: 'Build a weapon', asteroid: 'Launch an asteroid' };
const descriptions: Record<PracticeLesson, string> = { basics: 'Gather gems and capture a smaller healthy rival.', combat: 'Hit a still rival, try a moving shot and finish an injured rival.', defense: 'Two exercises: Puff & flee, then Escape while injured.', blackhole: 'Capture a rival, then aim a long shot into the core.', weapon: 'Three matching parts. One automatic weapon.', asteroid: 'Start large. Hook the relic, drag it across the map to the relay, then launch an asteroid.' };
const defenseStages: Record<string, string> = { 'rear-cover': 'Puff & flee', 'injured-escape': 'Escape while injured' };
const DESKTOP_LOADED_AIM = 'Hold A/D or Left/Right to turn, or use the cursor in Mouse mode.';
export class PracticeUI {
  private store = browserPracticeStore();
  private root = document.createElement('div');
  private panel = document.createElement('section');
  private chooser = document.createElement('div');
  private view: SyncedPractice | null = null;
  private active = false;
  private pendingLesson: PracticeLesson | null = null;
  private signature = '';
  private currentLesson = '';
  private returnFocus: HTMLElement | null = null;
  private readyTouchAt = -Infinity;
  private layoutKey = '';
  private touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  constructor(private choose: (lesson: PracticeLesson, sequence?: boolean) => void, private exit: () => void, private command: (type: string, data: unknown) => void, private cancel: (preserveMovement?: boolean) => void) {
    this.root.className = 'practice-ui';
    this.root.dataset.touch = String(this.touch);
    this.panel.className = 'practice-panel'; this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Current tutorial lesson');
    this.chooser.className = 'practice-chooser'; this.chooser.hidden = true;
    this.chooser.setAttribute('role', 'dialog'); this.chooser.setAttribute('aria-modal', 'true'); this.chooser.setAttribute('aria-labelledby', 'practice-title');
    this.root.append(this.panel, this.chooser); document.body.append(this.root);
    this.root.addEventListener('click', this.click);
    this.root.addEventListener('pointerdown', this.pointerDown);
    this.chooser.addEventListener('keydown', this.key);
    window.addEventListener('ascend:practice-open', this.open);
  }
  get modalOpen(): boolean { return !this.chooser.hidden; }
  get occupiedBottom(): number { return this.panel.hidden ? 0 : this.panel.getBoundingClientRect().bottom; }
  get actionsTop(): number {
    const actions = this.panel.querySelector<HTMLElement>('.practice-actions');
    return !this.panel.hidden && actions && getComputedStyle(actions).position === 'fixed' ? actions.getBoundingClientRect().top : Infinity;
  }
  layout(canvas: DOMRect, safe: { top: number; right: number; bottom: number; left: number }, controls: Bounds[], subjects: Bounds[] = []): void {
    if (this.panel.hidden) return;
    const actions = this.panel.querySelector<HTMLElement>('.practice-actions');
    if (!actions) return;
    const view = { left: canvas.left + safe.left + 12, top: canvas.top + safe.top + 8, right: canvas.right - safe.right - 12, bottom: canvas.bottom - safe.bottom - 12 };
    const hauling = subjects.length > 0;
    actions.style.padding = hauling && this.touch ? '2px' : '';
    const clear = (box: Bounds, obstacles: Bounds[], gap = 8) => box.left >= view.left - 1 && box.right <= view.right + 1 && box.top >= view.top - 1 && box.bottom <= view.bottom + 1 && obstacles.every(b => box.right + gap <= b.left || box.left - gap >= b.right || box.bottom + gap <= b.top || box.top - gap >= b.bottom);
    if (hauling) {
      this.panel.style.transform = 'none'; this.panel.style.overflow = 'auto';
      const obstacles = [...controls, ...subjects], current = this.panel.getBoundingClientRect();
      // Keep a readable spot until the moving body/cargo or viewport actually obstructs it.
      if (!clear(current, obstacles) || this.panel.scrollHeight > this.panel.clientHeight + 1) {
        const areas = freeAreas(view, obstacles, 8).filter(a => a.right - a.left >= 170 && a.bottom - a.top >= 72);
        areas.sort((a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top));
        let selected = areas[0];
        for (const area of areas) {
          this.panel.style.width = `${Math.min(480, area.right - area.left)}px`;
          this.panel.style.maxHeight = `${area.bottom - area.top}px`;
          const box = this.panel.getBoundingClientRect();
          if (this.panel.scrollHeight <= this.panel.clientHeight + 1) { selected = area; break; }
          if (box.height < 44) continue;
        }
        if (selected) {
          this.panel.style.width = `${Math.min(480, selected.right - selected.left)}px`;
          this.panel.style.maxHeight = `${selected.bottom - selected.top}px`;
          const box = this.panel.getBoundingClientRect();
          this.panel.style.left = `${selected.left + (selected.right - selected.left - box.width) / 2}px`;
          this.panel.style.top = `${selected.top}px`;
        }
      }
    } else {
      this.panel.style.transform = ''; this.panel.style.overflow = '';
      if (!this.touch) { this.panel.style.left = this.panel.style.top = this.panel.style.width = this.panel.style.maxHeight = ''; return; }
      this.panel.style.left = `${view.left + Math.max(0, (view.right - view.left - 480) / 2)}px`;
      this.panel.style.top = `${view.top}px`;
      this.panel.style.width = `${Math.min(480, view.right - view.left)}px`;
      this.panel.style.maxHeight = `${Math.max(44, (view.bottom - view.top) * .4)}px`;
    }
    if (!this.touch) return;
    const showPrimary = () => {
      const primary = actions.querySelector<HTMLElement>('.practice-primary');
      if (hauling && actions.dataset.scroll === 'true' && primary) actions.scrollLeft = Math.max(0, primary.offsetLeft + primary.offsetWidth - actions.clientWidth + 2);
    };
    const header = this.panel.getBoundingClientRect();
    const place = document.querySelector<HTMLElement>('.weapon-place-button:not([hidden])')?.getBoundingClientRect();
    const obstacles: Bounds[] = [...controls, ...subjects, header, ...(place ? [place] : [])];
    const key = JSON.stringify([this.signature, view, obstacles.map(r => [r.left, r.top, r.right, r.bottom]), actions.textContent, getComputedStyle(actions).font, actions.firstElementChild && getComputedStyle(actions.firstElementChild).font, document.fonts.status]);
    if (key === this.layoutKey) { return; }
    this.layoutKey = key;
    const currentActions = actions.getBoundingClientRect();
    if (hauling && currentActions.width >= 100 && currentActions.height >= 50 && clear(currentActions, obstacles, 2) && (actions.dataset.scroll === 'true' || actions.scrollWidth <= actions.clientWidth + 1)) { showPrimary(); return; }
    // Haul subjects already include an eight-pixel buffer; a shallow strip can use the remaining gap.
    const areas = freeAreas(view, obstacles, hauling ? 2 : 12);
    actions.dataset.scroll = 'false'; actions.style.maxHeight = ''; actions.style.height = '';
    const fits: { area: Bounds; width: number; height: number }[] = [];
    for (const area of areas) {
      if (area.right - area.left < 100 || area.bottom - area.top < (hauling ? 50 : 60)) continue;
      actions.style.maxWidth = `${Math.floor(area.right - area.left)}px`;
      actions.scrollLeft = 0;
      const box = actions.getBoundingClientRect();
      if (box.height > area.bottom - area.top || actions.scrollWidth > actions.clientWidth + 1) continue;
      fits.push({ area, width: box.width, height: box.height });
    }
    // Prefer a shallow toolbar over a tall stack squeezed beside a thumb control.
    fits.sort((a, b) => a.height - b.height || b.area.bottom - a.area.bottom);
    const fit = fits[0];
    if (fit) {
      const { area, width, height } = fit;
      actions.style.maxWidth = `${Math.floor(area.right - area.left)}px`;
      actions.style.left = `${Math.max(area.left, Math.min(area.right - width, (view.left + view.right - width) / 2))}px`;
      actions.style.top = `${area.bottom - height}px`;
      return;
    }
    // A very constrained viewport keeps all actions in a native scroll strip, clear of play controls.
    const viable = hauling ? areas.filter(a => a.right - a.left >= 100 && a.bottom - a.top >= 50) : areas;
    const area = viable.sort((a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top))[0];
    if (!area) return;
    actions.dataset.scroll = 'true';
    actions.style.maxWidth = `${Math.floor(area.right - area.left)}px`;
    actions.style.maxHeight = `${Math.floor(area.bottom - area.top)}px`;
    const box = actions.getBoundingClientRect();
    actions.style.left = `${area.left}px`; actions.style.top = `${area.bottom - box.height}px`;
    showPrimary();
    }
  begin(lesson: PracticeLesson): void {
    this.pendingLesson = lesson;
    this.active = true; this.view = null; this.signature = ''; this.currentLesson = '';
    this.store.mark(lesson, 'in-progress'); this.close(); document.body.classList.add('practice-mode');
    this.panel.hidden = false;
    this.panel.innerHTML = `<div class="practice-heading">${LESSON_NAMES[lesson]}</div><p role="status">Preparing your private arena…</p>${this.actions()}`;
  }
  stop(): void {
    this.cancel(); this.active = false; this.view = null; this.close(); this.panel.hidden = true;
    document.body.classList.remove('practice-mode');
  }
  connectionClosed(): void {
    if (!this.active) return;
    this.cancel(); this.close(); this.view = null;
    this.panel.innerHTML = '<div class="practice-heading">Practice paused</div><p class="practice-instruction" role="status">Your private session ended. Choose any lesson to start again.</p><div class="practice-actions"><button type="button" data-do="open">Choose lesson</button><button type="button" data-do="exit">Exit tutorial</button></div>';
  }
  offerAtJoin(): boolean {
    if (!this.store.shouldOffer) return false;
    this.store.offered();
    return true;
  }
  skipJoinTutorial(): void { this.store.skipOffer(); }
  update(view: SyncedPractice | undefined): void {
    if (!this.active || !view?.enabled) return;
    if (this.pendingLesson && (view.lesson !== this.pendingLesson || !['ready', 'waiting', 'resolving'].includes(view.phase))) return;
    this.pendingLesson = null;
    this.view = view;
    if (isPracticeLesson(view.lesson) && this.currentLesson !== view.lesson && ['ready', 'waiting'].includes(view.phase)) {
      this.store.mark(view.lesson, 'in-progress'); this.currentLesson = view.lesson;
    }
    for (const id of PRACTICE_LESSONS) if (view.completed.split(',').includes(id)) this.store.mark(id, 'completed');
    if (view.phase === 'choosing') { if (!this.modalOpen) this.open(); return; }
    const key = [view.lesson, view.stage, view.phase, view.failures, view.cue, view.passed, view.feedback].join('/');
    if (key === this.signature) return; this.signature = key;
    const lesson = view.lesson as PracticeLesson;
    if (!isPracticeLesson(lesson)) return;
    let instruction = this.instruction(view);
    if (lesson === 'defense' && defenseStages[view.stage]) instruction = `${defenseStages[view.stage]}: ${instruction}`;
    if (view.phase === 'success') instruction = view.feedback || 'That worked.';
    if (view.phase === 'reset') instruction = view.feedback || 'This attempt is being restored.';
    const next = nextCoreLesson(lesson);
    if (view.phase === 'complete') instruction = view.sequence && next ? `Lesson complete. Next: ${LESSON_NAMES[next]}.` : 'Lesson complete. Take it into the arena.';
    if ((view.phase === 'complete' && view.sequence && !next) || view.phase === 'finished') instruction = CORE_LESSONS.every(id => view.completed.split(',').includes(id)) ? 'Tutorial complete. You’re ready for the arena. The advanced lessons are in the menu whenever you want them.' : 'Practice run finished. Revisit any unfinished lesson whenever you like.';
    const completed = (view.phase === 'complete' && !(view.sequence && next)) || view.phase === 'finished';
    const detailOpen = this.panel.querySelector('details')?.open ?? false;
    const active = ['waiting', 'resolving'].includes(view.phase);
    const injury = (lesson === 'combat' && ['wound', 'approach', 'steal', 'finish'].includes(view.stage)) || (lesson === 'defense' && view.stage === 'injured-escape' && ['ready'].includes(view.phase));
    const injuryText = lesson === 'defense'
      ? 'Movement still works while injured. Inhale and puff are blocked until your shell heals. A shot already held can still be fired.'
      : 'A split shell exposes gems. Inhale steals them: you grow and the rival shrinks. Move close for a mouth finish once you are 1.3× wider.';
    this.panel.dataset.phase = view.phase;
    this.panel.innerHTML = `<div class="practice-heading"><button type="button" data-do="open" aria-label="Choose any lesson">${LESSON_NAMES[lesson]} <span aria-hidden="true">⌄</span></button><span>${completed ? 'Finished' : `${Math.min(view.passed + 1, view.total)} / ${view.total}`}</span></div><p class="practice-instruction" role="status">${instruction}</p>${active && view.feedback ? `<p class="practice-feedback">${view.feedback}</p>` : ''}${view.failures >= 2 && active && view.stage !== 'lead' ? `<p class="practice-hint">${this.hint(view)}</p>` : ''}${injury ? `<details${detailOpen ? ' open' : ''}><summary>About injury</summary><p>${injuryText}</p></details>` : ''}${this.lessonActions(view, completed)}`;
  }
  private soundButton(): string { return GAME_AUDIO_AVAILABLE ? `<button type="button" data-do="sound" data-action="sound" aria-label="Mute sound effects" aria-pressed="${sound.muted}">Effects ${sound.muted ? 'off' : 'on'}</button>` : ''; }
  private musicButton(): string { return GAME_AUDIO_AVAILABLE ? `<button type="button" data-do="music" data-action="music" aria-label="Background music" aria-pressed="${music.enabled}">Music ${music.enabled ? 'on' : 'off'}</button>` : ''; }
  private lessonActions(view: SyncedPractice, completed: boolean): string {
    const primary = view.phase === 'ready' ? '<button type="button" data-do="ready" class="practice-primary">Ready</button>' : view.lesson === 'asteroid' && view.stage === 'strike' && view.phase === 'waiting' && view.cue !== 'inbound' ? '<button type="button" data-do="aim-asteroid" class="practice-primary">Aim asteroid</button>' : '';
    const skip = view.stage === 'lead'
      ? `<button type="button" data-do="skip-shot"${view.phase === 'waiting' ? '' : ' disabled'}${view.failures >= 3 ? ' class="practice-primary"' : ''}>Skip shot</button>`
      : '<button type="button" data-do="skip">Skip lesson</button>';
    const rest = (completed ? '<button type="button" data-do="exit" class="practice-primary">Play now</button><button type="button" data-do="open">Other lessons</button>' : skip) + `<button type="button" data-do="exit">Exit tutorial</button>${this.soundButton()}${this.musicButton()}${this.mouseButton()}`;
    return `<div class="practice-actions" role="group" aria-label="Tutorial actions">${this.touch ? rest + primary : primary + rest}</div>`;
  }
  private mouseButton(): string { return `<button type="button" data-do="mouse" data-action="mouse" role="switch" aria-label="Mouse steering" aria-checked="${mouseControlEnabled()}">Steering <span>${mouseControlEnabled() ? 'Mouse' : 'Keyboard'}</span></button>`; }
  private actions(): string { return `<div class="practice-actions"><button type="button" data-do="skip">Skip lesson</button><button type="button" data-do="exit">Exit tutorial</button>${this.soundButton()}${this.musicButton()}${this.mouseButton()}</div>`; }
  private instruction(v: SyncedPractice): string {
    const hold = this.touch ? 'Hold INHALE' : 'Hold Space';
    const fire = this.touch ? 'tap FIRE' : 'tap Space';
    if (v.lesson === 'asteroid') {
      if (v.stage === 'hook') return v.phase === 'ready'
        ? 'You are already large enough. Press Ready, then walk into the gold RELIC to hook it. No button needed.'
        : 'Walk into the gold RELIC to hook it. Then drag it across the map to the cyan RELAY.';
      if (v.stage === 'tow') return `${v.phase === 'ready' ? 'Press Ready. ' : ''}Follow the cyan arrow. Tow past RELAY.`;
      if (v.phase === 'ready') return 'Relic delivered. Press Ready, then open Aim asteroid and target the marked rival.';
      return v.cue === 'inbound' ? 'Asteroid launched. Watch the warning ring, then the impact on your practice rival.'
        : this.touch ? 'Tap Aim asteroid. Use the joystick or touch the map to aim at TARGET, then tap Launch asteroid.'
        : 'Relic delivered. Open Aim asteroid. Use WASD/arrows to aim at TARGET, then press Space or Enter. You can also click the target.';
    }
    if (v.lesson === 'basics') return v.stage === 'grow' ? (this.touch ? 'Drag anywhere on the left half to move. Collect all four gems.' : 'Use WASD or arrows in Keyboard mode. In Mouse mode, follow the cursor. Gather gems and slide past the soft body.')
      : `${hold} toward the smaller healthy rival to capture it.`;
    if (v.lesson === 'combat') {
      if (v.stage === 'aim' && ['ready'].includes(v.phase)) return (this.touch
        ? 'Use the left stick to move and aim. Your captive waits here.'
        : `${DESKTOP_LOADED_AIM} Release the turn key to keep the angle, then tap Space to fire. Your captive waits here.`) + ' Press Ready to begin.';
      if (v.stage === 'aim') return this.touch ? 'Nudge the left stick toward the outlined rival. Line up the gold arrow before firing.' : `${DESKTOP_LOADED_AIM} Aim through the outlined rival. Do not fire yet.`;
      if (v.stage === 'shatter') return `Aim set. ${this.touch ? 'Lift your left thumb to keep your aim' : 'Keep that angle'}, then ${fire}.`;
      if (v.stage === 'lead') {
        if (v.failures === 0) return `Aim a little ahead of the moving rival, then ${fire}.`;
        const cue = v.failures >= 2 ? 'The rival is slower now.' : 'Try again.';
        return `${cue} Aim for the gold ring just ahead, then ${fire}.`;
      }
      if (v.stage === 'wound') return `This larger rival will survive. Aim, then ${fire} to expose its gems.`;
      if (v.cue === 'recovering') return 'The split shell shows exposed gems. Move closer while the mint recovery ring fades.';
      if (v.stage === 'approach') return 'The split shell shows exposed gems. Move toward the injured rival.';
      if (v.stage === 'steal') return `Close enough. ${hold} to steal exposed gems: you grow and the rival shrinks.`;
      return 'Theft makes you bigger. Keep inhaling and move close for a mouth finish.';
    }
    if (v.lesson === 'blackhole') return v.stage === 'capture' ? `${hold} toward the marked rival to capture it.` : `Release, aim at the distant black core, then ${fire}.`;
    if (v.lesson === 'weapon') return v.stage === 'collect' ? 'Collect three matching parts. After the first, follow their radar marks to assemble your weapon.'
      : v.stage === 'place' ? (this.touch ? 'Assembled. Tap Place weapon to deploy your Pulsar.' : 'Assembled. Press E to place your Pulsar.')
      : 'Placed. Your Pulsar locks, charges and fires a wave. Its mint shield means it cannot hurt you. Watch the marked rival.';
    if (v.stage === 'injured-escape') return v.phase === 'ready' ? `${this.touch ? 'Hold the left stick right' : 'Steer right'}, away from the pursuer. Keep moving when the lesson starts, until your shell closes.` : 'Keep moving right, away from the pursuer. Your shell heals after seven seconds; breathing returns when it closes.';
    if (['ready'].includes(v.phase)) return 'A pursuer starts behind you. Move right and quick-tap a puff to push them back. The air will not stop them for you.';
    if (v.cue === 'move-clear') return 'The gust pushed the pursuer back. Keep moving: there is no shield or stun.';
    if (v.cue === 'wrapping') return 'The wave is wrapping behind you. Keep moving clear.';
    return `Move right, away from the pursuer. ${this.touch ? 'Quick-tap INHALE' : 'Tap Space'} to send a brief gust behind you.`;
  }
  private hint(v: SyncedPractice): string {
    if (v.lesson === 'asteroid') return v.stage === 'hook' ? 'Walk into the relic; do not inhale it. Your size is already enough to tow it.'
      : v.stage === 'tow' ? 'Your body reaching the relay is not enough. Walk beyond it so the relic behind you enters the cyan ring.'
      : 'Use the asteroid map, not inhale. A missed strike restores the asteroid you earned by delivering the relic.';
    if (v.lesson === 'defense') return v.stage === 'injured-escape' ? 'Use movement only. Smaller bodies can outrun the larger pursuer; wait for the cracks to close.' : 'Use a quick tap, not a hold. The puff wraps behind you and shoves once. Both players can still move, so keep fleeing.';
    if (v.stage === 'finish') return 'Keep the cracked rival in front. Move closer while inhaling; theft makes the size gap work for you.';
    if (['aim', 'shatter', 'wound', 'shoot'].includes(v.stage)) return this.touch ? 'Aim with the left stick. Lift to keep that direction, then tap FIRE.' : `${DESKTOP_LOADED_AIM} Release Space before tapping it again.`;
    return 'Follow the single outlined target. Only this step needs another try.';
  }
  private lessonGroup(title: string, lessons: readonly PracticeLesson[]): string {
    return `<h3 class="practice-group">${title}</h3><div class="practice-lessons">${lessons.map(id => `<button type="button" data-lesson="${id}"><strong>${LESSON_NAMES[id]}</strong><span>${descriptions[id]}</span><small>${this.store.value.lessons[id] === 'completed' ? 'Completed' : this.store.value.lessons[id] === 'skipped' ? 'Unfinished · skipped' : this.store.value.legacyCompleted[id] ? id === 'asteroid' ? 'Updated — tow the relic' : 'Updated — try the escape gust' : this.store.value.lessons[id] === 'in-progress' ? 'Unfinished · in progress' : 'Ready to try'}</small></button>`).join('')}</div>`;
  }
  open = (): void => {
    this.cancel(); this.store.offered(); this.returnFocus = document.activeElement as HTMLElement;
    this.chooser.innerHTML = `<div class="practice-dialog"><div class="practice-dialog-heading"><h2 id="practice-title">Practice / Tutorials</h2><button type="button" data-do="close" aria-label="Close lesson picker">Close</button></div><p>Three short lessons cover the basics. Try the advanced ones once you meet those things in the arena.</p><button type="button" data-do="sequence" class="practice-start practice-primary">Start tutorial</button>${this.lessonGroup('Basics', CORE_LESSONS)}${this.lessonGroup('Advanced', PRACTICE_LESSONS.filter(id => !CORE_LESSONS.includes(id)))}<button type="button" data-do="${this.active ? 'exit' : 'close'}">${this.active ? 'Exit tutorial' : 'Keep playing'}</button></div>`;
    this.chooser.hidden = false; this.chooser.querySelector<HTMLButtonElement>('.practice-start')?.focus();
  };
  private close(): void { this.chooser.hidden = true; this.returnFocus?.focus(); this.returnFocus = null; }
  private startAttempt(): void {
    this.panel.querySelector('details')?.removeAttribute('open');
    if (!this.view || !['ready'].includes(this.view.phase)) return;
    this.cancel(true); this.command('practice:ready', { attempt: this.view.attempt });
    (document.activeElement as HTMLElement | null)?.blur();
  }
  private pointerDown = (event: PointerEvent): void => {
    const action = (event.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.do;
    if (event.pointerType === 'mouse' || action !== 'ready') return;
    // A second thumb need not produce a compatibility click while the stick is held.
    event.preventDefault(); this.readyTouchAt = performance.now();
    this.startAttempt();
  };
  private click = (event: MouseEvent): void => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button'); if (!button) return;
    const lesson = button.dataset.lesson;
    if (isPracticeLesson(lesson)) { this.begin(lesson); this.choose(lesson); (document.activeElement as HTMLElement | null)?.blur(); return; }
    switch (button.dataset.do) {
      case 'sequence': this.begin('basics'); this.choose('basics', true); (document.activeElement as HTMLElement | null)?.blur(); break;
      case 'open': this.open(); break;
      case 'aim-asteroid': window.dispatchEvent(new CustomEvent('ascend:asteroid-aim', { detail: { opener: button } })); break;
      case 'sound': sound.toggle(); break;
      case 'music': music.toggle(); break;
      case 'mouse': this.cancel(); setMouseControl(!mouseControlEnabled()); break;
      case 'ready':
        if (!event.detail || performance.now() - this.readyTouchAt >= 700) this.startAttempt();
        break;
      case 'close': this.close(); break;
      case 'exit': this.stop(); this.exit(); break;
      case 'skip-shot':
        if (this.view?.stage === 'lead' && this.view.phase === 'waiting') {
          this.cancel();
          this.command('practice:skip-shot', { attempt: this.view.attempt });
        }
        break;
      case 'skip':
        if (this.view && isPracticeLesson(this.view.lesson)) { this.cancel(); this.store.mark(this.view.lesson, 'skipped'); this.command('practice:skip', { attempt: this.view.attempt }); if (!this.view.sequence) this.open(); }
        else { this.stop(); this.exit(); }
        break;
    }
  };
  private key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    if (e.key !== 'Tab') return;
    const buttons = [...this.chooser.querySelectorAll<HTMLButtonElement>('button')].filter(button => !button.disabled && button.getClientRects().length);
    if (!buttons.length) return;
    // iOS WebKit can skip buttons in native Tab navigation. Cycle explicitly so
    // an attached keyboard stays inside the lesson picker on every platform.
    e.preventDefault();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = current < 0 ? (e.shiftKey ? buttons.length - 1 : 0) : (current + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };
}
