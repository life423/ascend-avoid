import type { SyncedPractice } from '../types/synced';
import { CORE_LESSONS, PRACTICE_LESSONS, type PracticeLesson, isPracticeLesson, nextCoreLesson } from '../../server/practice/definitions';
import { coaching, farewell, hintFor, LESSON_BLURBS, LESSON_NAMES } from './copy';
import { drawGuide, drawLesson, type Mood } from './art';
import { browserPracticeStore } from './progress';
import { sound } from '../core/Sound';
import { music } from '../core/Music';
import { GAME_AUDIO_AVAILABLE } from '../core/AudioPolicy';
import { mouseControlEnabled, setMouseControl } from '../core/MouseControl';
import './practice.css';
import { freeAreas, type Bounds } from './layout';

/** Which thumb the step is about, so a ghost thumb can show the gesture on the real control. */
const GESTURES: Record<string, 'drag' | 'hold' | 'tap'> = {
  grow: 'drag', snatch: 'hold', bonk: 'tap', capture: 'hold', shatter: 'tap', lead: 'tap', wound: 'tap', shoot: 'tap',
  'rear-cover': 'tap', 'injured-escape': 'drag',
};
export class PracticeUI {
  private store = browserPracticeStore();
  private root = document.createElement('div');
  private panel = document.createElement('section');
  private chooser = document.createElement('div');
  private guide = document.createElement('canvas');
  private thumb = document.createElement('div');
  private mood: Mood | '' = '';
  private touches = new Set<number>();
  private view: SyncedPractice | null = null;
  private active = false;
  private pendingLesson: PracticeLesson | null = null;
  private signature = '';
  private currentLesson = '';
  private returnFocus: HTMLElement | null = null;
  private readyTouchAt = -Infinity;
  private layoutKey = '';
  private controlsTop = Infinity;
  private touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  constructor(private choose: (lesson: PracticeLesson, sequence?: boolean) => void, private exit: () => void, private command: (type: string, data: unknown) => void, private cancel: (preserveMovement?: boolean) => void) {
    this.root.className = 'practice-ui';
    this.root.dataset.touch = String(this.touch);
    this.panel.className = 'practice-panel'; this.panel.hidden = true;
    this.panel.setAttribute('aria-label', 'Current tutorial lesson');
    this.chooser.className = 'practice-chooser'; this.chooser.hidden = true;
    this.chooser.setAttribute('role', 'dialog'); this.chooser.setAttribute('aria-modal', 'true'); this.chooser.setAttribute('aria-labelledby', 'practice-title');
    this.guide.className = 'practice-guide'; this.guide.setAttribute('aria-hidden', 'true');
    this.thumb.className = 'practice-thumb'; this.thumb.hidden = true; this.thumb.setAttribute('aria-hidden', 'true');
    if (this.touch) {
      // The ghost thumb steps aside while a real one is down.
      window.addEventListener('pointerdown', event => { if (event.pointerType === 'touch') this.touches.add(event.pointerId); }, true);
      for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, event => { this.touches.delete(event.pointerId); }, true);
    }
    this.root.append(this.panel, this.thumb, this.chooser); document.body.append(this.root);
    this.root.addEventListener('click', this.click);
    this.root.addEventListener('pointerdown', this.pointerDown);
    this.chooser.addEventListener('keydown', this.key);
    window.addEventListener('ascend:practice-open', this.open);
  }
  get modalOpen(): boolean { return !this.chooser.hidden; }
  get occupiedBottom(): number { return this.panel.hidden ? 0 : this.panel.getBoundingClientRect().bottom; }
  get actionsTop(): number {
    if (this.panel.hidden) return Infinity;
    if (this.panel.dataset.dockActions === 'true') return this.controlsTop;
    const actions = this.panel.querySelector<HTMLElement>('.practice-actions');
    return actions && getComputedStyle(actions).position === 'fixed' ? actions.getBoundingClientRect().top : Infinity;
  }
  layout(canvas: DOMRect, safe: { top: number; right: number; bottom: number; left: number }, controls: Bounds[], subjects: Bounds[] = []): void {
    this.showThumb(controls);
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
    this.controlsTop = controls.length ? Math.min(...controls.map(b => b.top)) : Infinity;
    // On phones the last asteroid step puts its buttons inside the card, so no bar covers the giant.
    const portrait = canvas.height > canvas.width;
    if ((portrait ? canvas.width <= 560 : canvas.height <= 560 && canvas.width >= 640) && this.view?.lesson === 'asteroid' && this.view.stage === 'strike') {
      if (!portrait) {
        // Sideways there is room beside the target, which stands on the right, and above the joystick.
        this.panel.style.left = `${view.left}px`;
        this.panel.style.width = `${Math.min(480, (view.right - view.left) * .62)}px`;
        this.panel.style.maxHeight = `${Math.max(44, Math.min(this.controlsTop, view.bottom) - view.top - 8)}px`;
        this.controlsTop = Infinity;
      }
      this.panel.dataset.dockActions = 'true';
      actions.dataset.scroll = 'false';
      actions.style.left = actions.style.top = actions.style.maxWidth = actions.style.maxHeight = actions.style.height = actions.style.padding = '';
      this.layoutKey = '';
      return;
    }
    delete this.panel.dataset.dockActions;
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
  private showThumb(controls: Bounds[]): void {
    const step = this.view?.cue === 'loaded' ? 'bonk' : this.view?.stage ?? '';
    const gesture = this.touch && this.view?.phase === 'waiting' && !this.modalOpen ? GESTURES[step] : undefined;
    const spot = gesture && controls[gesture === 'drag' ? 0 : 1];
    this.thumb.hidden = !spot || this.touches.size > 0;
    if (!spot || !gesture) return;
    this.thumb.dataset.gesture = gesture;
    this.thumb.style.left = `${(spot.left + spot.right) / 2}px`; this.thumb.style.top = `${(spot.top + spot.bottom) / 2}px`;
    this.thumb.style.setProperty('--reach', `${(spot.right - spot.left) / 2}px`);
  }
  private render(html: string, mood: Mood): void {
    this.panel.innerHTML = html; this.panel.prepend(this.guide);
    this.panel.dataset.mood = mood;
    if (mood !== this.mood) { this.mood = mood; drawGuide(this.guide, mood); }
  }
  private say({ title, text }: { title: string; text: string }): string {
    return `<p class="practice-instruction" role="status"><strong>${title}</strong> <span>${text}</span></p>`;
  }
  begin(lesson: PracticeLesson): void {
    this.pendingLesson = lesson;
    this.active = true; this.view = null; this.signature = ''; this.currentLesson = '';
    delete this.panel.dataset.dockActions; this.controlsTop = Infinity;
    this.store.mark(lesson, 'in-progress'); this.close(); document.body.classList.add('practice-mode');
    this.panel.hidden = false;
    this.render(`<div class="practice-heading"><span>${LESSON_NAMES[lesson]}</span></div>${this.say({ title: 'Here we go!', text: 'Setting up your practice arena…' })}${this.actions()}`, 'calm');
  }
  stop(): void {
    this.cancel(); this.active = false; this.view = null; this.close(); this.panel.hidden = this.thumb.hidden = true;
    delete this.panel.dataset.dockActions; this.controlsTop = Infinity;
    document.body.classList.remove('practice-mode');
  }
  connectionClosed(): void {
    if (!this.active) return;
    this.cancel(); this.close(); this.view = null;
    this.render(`${this.say({ title: 'Practice paused', text: 'Your private session ended. Pick any lesson to start again.' })}<div class="practice-actions"><button type="button" data-do="open" class="practice-primary">Choose lesson</button><button type="button" data-do="exit">Exit tutorial</button></div>`, 'oops');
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
    const next = nextCoreLesson(lesson), over = view.phase === 'complete' || view.phase === 'finished';
    const completed = over && !(view.phase === 'complete' && view.sequence && next);
    const active = ['waiting', 'resolving'].includes(view.phase);
    let message = over ? farewell(view) : coaching(view, this.touch, mouseControlEnabled());
    if (view.phase === 'success') message = this.split(view.feedback || 'That worked!');
    if (view.phase === 'reset') message = this.split(view.feedback || 'Let’s try that again.');
    const detailOpen = this.panel.querySelector('details')?.open ?? false;
    const injury = view.stage === 'injured-escape' && view.phase === 'ready';
    const done = over ? view.total : view.phase === 'success' ? view.passed + 1 : view.passed;
    const steps = `<span class="practice-steps"><span class="practice-sr">${over ? 'Finished' : `Step ${Math.min(view.passed + 1, view.total)} of ${view.total}`}</span>${Array.from({ length: view.total }, (_, i) => `<i data-state="${i < done ? 'done' : i === done ? 'now' : 'todo'}"></i>`).join('')}</span>`;
    this.panel.dataset.phase = view.phase;
    this.render(`<div class="practice-heading"><button type="button" data-do="open" aria-label="Choose any lesson">${LESSON_NAMES[lesson]} <span aria-hidden="true">⌄</span></button>${steps}</div>${this.say(message)}${active && view.feedback ? `<p class="practice-feedback">${view.feedback}</p>` : ''}${view.failures >= 2 && active && view.stage !== 'lead' ? `<p class="practice-hint">${hintFor(view, this.touch)}</p>` : ''}${injury ? `<details${detailOpen ? ' open' : ''}><summary>What does cracked mean?</summary><p>A cracked shell leaks gems and can be swallowed. You can still run, and fire anything already in your cheeks. It heals by itself.</p></details>` : ''}${this.lessonActions(view, completed)}`,
      over || view.phase === 'success' ? 'cheer' : view.phase === 'reset' ? 'oops' : 'calm');
  }
  /** The server's outcome opens with a cheer or an ouch: make that the headline. */
  private split(feedback: string): { title: string; text: string } {
    const end = feedback.search(/[!.] /);
    return end < 0 ? { title: feedback, text: '' } : { title: feedback.slice(0, end + 1), text: feedback.slice(end + 2) };
  }
  private soundButton(): string { return GAME_AUDIO_AVAILABLE ? `<button type="button" data-do="sound" data-action="sound" aria-label="Mute sound effects" aria-pressed="${sound.muted}">Effects ${sound.muted ? 'off' : 'on'}</button>` : ''; }
  private musicButton(): string { return GAME_AUDIO_AVAILABLE ? `<button type="button" data-do="music" data-action="music" aria-label="Background music" aria-pressed="${music.enabled}">Music ${music.enabled ? 'on' : 'off'}</button>` : ''; }
  private lessonActions(view: SyncedPractice, completed: boolean): string {
    const primary = view.phase === 'ready' ? '<button type="button" data-do="ready" class="practice-primary">Ready</button>' : view.lesson === 'asteroid' && view.stage === 'strike' && view.phase === 'waiting' && view.cue !== 'inbound' ? '<button type="button" data-do="aim-asteroid" class="practice-primary">Aim asteroid</button>' : '';
    const skip = view.stage === 'lead'
      ? `<button type="button" data-do="skip-shot"${view.phase === 'waiting' ? '' : ' disabled'}${view.failures >= 3 ? ' class="practice-primary"' : ''}>Skip shot</button>`
      : '<button type="button" data-do="skip">Skip lesson</button>';
    const rest = (completed ? '<button type="button" data-do="exit" class="practice-primary">Play now</button><button type="button" data-do="open">Other lessons</button>' : `${skip}<button type="button" data-do="exit">Exit tutorial</button>`) + `${this.soundButton()}${this.musicButton()}${this.mouseButton()}`;
    return `<div class="practice-actions" role="group" aria-label="Tutorial actions">${this.touch ? rest + primary : primary + rest}</div>`;
  }
  private mouseButton(): string { return `<button type="button" data-do="mouse" data-action="mouse" role="switch" aria-label="Mouse steering" aria-checked="${mouseControlEnabled()}">Steering <span>${mouseControlEnabled() ? 'Mouse' : 'Keyboard'}</span></button>`; }
  private actions(): string { return `<div class="practice-actions"><button type="button" data-do="skip">Skip lesson</button><button type="button" data-do="exit">Exit tutorial</button>${this.soundButton()}${this.musicButton()}${this.mouseButton()}</div>`; }
  private lessonState(id: PracticeLesson): string {
    const status = this.store.value.lessons[id];
    if (status === 'completed') return 'Completed';
    if (status === 'skipped') return 'Skipped';
    if (this.store.value.legacyCompleted[id]) return id === 'asteroid' ? 'Updated: tow the relic' : 'Updated: try the escape puff';
    return status === 'in-progress' ? 'In progress' : 'Ready to try';
  }
  private lessonGroup(title: string, lessons: readonly PracticeLesson[]): string {
    return `<h3 class="practice-group">${title}</h3><div class="practice-lessons">${lessons.map(id => `<button type="button" data-lesson="${id}" data-status="${this.store.value.lessons[id]}"><canvas data-picture="${id}" aria-hidden="true"></canvas><strong>${LESSON_NAMES[id]}</strong><span>${LESSON_BLURBS[id]}</span><small>${this.lessonState(id)}</small></button>`).join('')}</div>`;
  }
  open = (): void => {
    this.cancel(); this.store.offered(); this.returnFocus = document.activeElement as HTMLElement;
    this.chooser.innerHTML = `<div class="practice-dialog"><div class="practice-dialog-heading"><canvas class="practice-guide" aria-hidden="true"></canvas><div><h2 id="practice-title">Practice / Tutorials</h2><p>Three quick lessons and you’re ready.</p></div><button type="button" data-do="close" aria-label="Close lesson picker">Close</button></div><button type="button" data-do="sequence" class="practice-start practice-primary">Start tutorial</button>${this.lessonGroup('Start here', CORE_LESSONS)}${this.lessonGroup('Fancy tricks', PRACTICE_LESSONS.filter(id => !CORE_LESSONS.includes(id)))}<button type="button" class="practice-leave" data-do="${this.active ? 'exit' : 'close'}">${this.active ? 'Exit tutorial' : 'Keep playing'}</button></div>`;
    const guide = this.chooser.querySelector<HTMLCanvasElement>('.practice-guide');
    if (guide) drawGuide(guide, 'calm');
    for (const canvas of this.chooser.querySelectorAll<HTMLCanvasElement>('[data-picture]')) if (isPracticeLesson(canvas.dataset.picture)) drawLesson(canvas, canvas.dataset.picture);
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
      case 'mouse': this.cancel(); setMouseControl(!mouseControlEnabled()); this.signature = ''; break;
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
