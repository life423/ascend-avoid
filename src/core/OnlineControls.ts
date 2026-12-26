
/** What the button (or space) asks for: an inhale starting (pressed) and stopping (let go) */
/** inhale: hold begins; exhale: release stops inhaling; cancel: interrupted press; tap: puff, spit or fire. */
import { sound } from './Sound'
import { EXHALE } from '../../server/constants/gameConstants'
import { mouseControlEnabled, MOUSE_CONTROL_EVENT } from './MouseControl'
import type { Bounds } from '../practice/layout'
import type { View } from '../render/shared'
import { HUD_FONT } from '../render/style'
export type ControlEvent = 'inhale' | 'exhale' | 'cancel' | 'tap'

/**
 * How long a press can last and still be a tap. The button decides nothing until then: let go
 * within it and it's a tap (fire a captive, spit a bomb), never a moment of inhaling; keep holding
 * past it and the inhale starts
 */
const TAP_MS = 180
// A swipe cancels a tap. These are canvas units, independent of stick travel.
const FIRE_TAP_DRIFT = 24
const PUFF_TAP_DRIFT = 12
type Aim = { x: number; y: number }
type StickHistory = { raw: Aim; turn: number; changedAt: number; reversedAt: number; dampUntil: number }
type ActionTouch = {
    originX: number; originY: number
    started: number; loaded: boolean; drift: number
}
const PUFF_COST = `${Math.round(EXHALE.BREATH_COST * 100)}%`

/** Your breath, for the button and the ring around your creature: draining while you inhale, refilling while you catch it */
export type Breath = { phase: 'ready' } | { phase: 'inhaling'; left: number } | { phase: 'recovering'; back: number }

/** How far (px) the joystick's knob travels from its center */
const STICK_RADIUS = 68
const MIN_STICK_RADIUS = 40
const HOME_PADDING = 28
const CONTROL_GAP = 12
/** Pushed less than this share of the way, the joystick doesn't steer */
const DEAD_ZONE = 0.25
// A loaded shot follows a light push at 29.4% of travel on any stick size.
const LOADED_AIM_STRENGTH = stickStrength(0.294)
const DIRECT_AIM_STRENGTH = stickStrength(0.55)
const REVERSAL_MS = 180
const SETTLE_MS = 12
// A quiet render frame can fall between touch samples. Allow for 50 ms gaps
// plus scheduling variation, but start fresh after a deliberate pause.
const AIM_PAUSE_MS = 80
const MAX_SMOOTHING_MS = 65
const DIRECT_TURN_COS = Math.cos(12 * Math.PI / 180)

/** Same response for every use of the stick. Full speed a little before the edge. */
function stickStrength(reach: number): number {
    return Math.min(1, ((reach - DEAD_ZONE) / (1 - DEAD_ZONE)) * 1.25)
}

/** The button's radius (px) */
const BUTTON_RADIUS = 50
const FONT = 'Montserrat, system-ui, sans-serif'
const OUTLINE = 'rgba(20, 10, 38, 0.92)'
/** The action button's rim: gold when ready, quiet lilac while your breath returns, coral when you must let go. */
const RIM = { ready: '#ffd166', inhaling: '#5b4688', recovering: '#75659a', release: '#ffa07a' }
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

/** Clear immediately for moving objects. Ease the fill back after a brief gap between frames. */
function revealAmount(elapsed: number): number {
    if (reducedMotion.matches) return elapsed === 0 ? 1 : 0
    return Math.max(0, Math.min(1, 1 - (elapsed - 50) / 160))
}

/** Whether a key went to a text box (the drawer's name box, say), so it shouldn't steer, inhale or toggle anything */
function isTyping(e: KeyboardEvent): boolean {
    const target = e.target as HTMLElement | null
    return !!target && (!!target.closest('input, textarea, button, select, a') || target.isContentEditable)
}

/**
 * Touch and mouse controls for the online game, drawn on the canvas. On a touchscreen, a joystick
 * appears wherever your thumb lands on the left half, and the right half is the button: hold it to
 * inhale or tap to act. Only the left stick sets direction. In mouse steering mode, move the cursor over the arena to steer.
 * Space works like the on-screen button (Esc stops an inhale). The
 * arrow keys and WASD stay with the InputManager.
 */
export class OnlineControls {
    /** Where you land loaded, holding the button spits too, not only a quick tap */
    holdSpits = false
    action: 'INHALE' | 'CAPTURED' | 'INJURED' | 'FIRE' | 'SPIT' = 'INHALE'
    /** While you're caught: how close you are to breaking free, 0 to 1 */
    struggle = 0
    puffCooldown = 0
    puffNeedsBreath = false
    /** A newcomer's labels: just the verb, without the puff timer and breath cost (display only). */
    simpleLabels = false
    /** A held press cannot silently restart after exhaustion or a denied inhale. */
    releaseToInhale = false
    private inhaleConfirmed = false

    /** Whether this device has a touchscreen (the joystick and INHALE button are drawn only then) */
    readonly touchDevice: boolean
    private stick: { id: number; originX: number; originY: number; x: number; y: number; history?: StickHistory } | null = null
    private mouse: { id: number; x: number; y: number } | null = null
    /** The action button never contributes a direction, even during a drag. */
    private press: { id: number | 'key'; at: number; held: boolean; touch?: ActionTouch } | null = null
    private events: ControlEvent[] = []
    private presses = 0
    /** Fresh presses since the last call: each one is a wriggle while you're caught */
    takePresses(): number { const count = this.presses; this.presses = 0; return count }
    private touchedOnce = false
    private insets = { top: 0, right: 0, bottom: 0, left: 0 }
    setInsets(insets: typeof this.insets): void { this.insets = insets }
    // Short landscape/windows need room for the arena and DOM controls too.
    // Minimum visible diameters stay 80px for the stick and 56px for the action.
    private get controlScale(): number { return Math.min(1, (this.canvas.width - this.insets.left - this.insets.right) / 320, (this.canvas.height - this.insets.top - this.insets.bottom) / 480) }
    private get stickRadius(): number { return Math.max(MIN_STICK_RADIUS, STICK_RADIUS * this.controlScale) }
    // Both controls use the original lower-left joystick inset, even during a drag.
    private get homeInset(): number { return this.stickRadius + HOME_PADDING }
    private readonly finePointer = window.matchMedia('(pointer: fine)')
    get followsMouse(): boolean { return this.finePointer.matches && mouseControlEnabled() }

    private stickLayout(action = this.actionLayout()) {
        const { width, height } = this.canvas
        const { left, top, bottom } = this.insets
        const travel = this.stickRadius
        const stick = this.stick
        if (!stick) {
            const knob = Math.min(28, travel / 2)
            return { x: left + this.homeInset, y: height - bottom - this.homeInset,
                radius: travel, knob, reach: travel + knob, dx: 0, dy: 0 }
        }

        // Anchor the base once per press. Only move it inward where even the
        // smallest ring would run off the screen or cover the action button.
        const margin = MIN_STICK_RADIUS + 3
        const y = Math.max(top + margin, Math.min(height - bottom - margin, stick.originY))
        const clearance = action.radius + CONTROL_GAP
        const gapX = Math.sqrt(Math.max(0, (clearance + MIN_STICK_RADIUS) ** 2 - (y - action.y) ** 2))
        const x = Math.max(left + margin, Math.min(stick.originX, width / 2, action.x - gapX))

        // Fit the artwork only. Input always uses the real touch origin and full
        // travel, including the dead zone. A drag never moves the base or toolbar.
        // A viewport can transiently collapse on rotation. Never pass a negative radius to Canvas.
        const space = Math.max(MIN_STICK_RADIUS, Math.min(
            x - left - 3, y - top - 3, height - bottom - y - 3,
            Math.hypot(x - action.x, y - action.y) - clearance,
        ))
        const radius = Math.min(travel, space)
        const knob = Math.min(28, radius / 2)
        const limit = Math.min(radius, space - knob)
        const dx = stick.x - stick.originX, dy = stick.y - stick.originY
        const scale = limit / Math.max(travel, Math.hypot(dx, dy))
        return { x, y, radius, knob, reach: limit + knob, dx: dx * scale, dy: dy * scale }
    }

    private actionLayout() {
        const radius = Math.max(28, BUTTON_RADIUS * this.controlScale)
        const { width, height } = this.canvas
        const { left, right, bottom } = this.insets
        const inset = this.homeInset
        // Mirror the resting stick. On very narrow screens give the two rims room.
        const minX = left + inset + this.stickRadius + radius + CONTROL_GAP
        const x = Math.min(width - right - radius - 3, Math.max(width - right - inset, minX))
        return { x, y: height - bottom - inset, radius }
    }

    private touchFrame?: {
        view: View
        time: number
        stick: ReturnType<OnlineControls['stickLayout']>
        action: ReturnType<OnlineControls['actionLayout']>
    }
    private stickOverlap = -Infinity
    private actionOverlap = -Infinity

    beginTouchFrame(view: View, time: number): void {
        if (!this.touchDevice) return
        const action = this.actionLayout()
        this.touchFrame = { view, time, stick: this.stickLayout(action), action }
    }

    /** Use the rendered pose, including camera motion and the stick's moving knob. */
    revealBody(x: number, y: number, radius: number): void {
        const frame = this.touchFrame
        if (!frame) return
        const { view, time, stick, action } = frame
        const sx = this.canvas.width / 2 + (x - view.x) * view.scale
        const sy = this.canvas.height / 2 + (y - view.y) * view.scale
        const reach = radius * view.scale + 6
        if ((sx - stick.x) ** 2 + (sy - stick.y) ** 2 <= (reach + stick.radius) ** 2 ||
            (sx - stick.x - stick.dx) ** 2 + (sy - stick.y - stick.dy) ** 2 <= (reach + stick.knob) ** 2) {
            this.stickOverlap = time
        }
        if ((sx - action.x) ** 2 + (sy - action.y) ** 2 <= (reach + action.radius) ** 2) {
            this.actionOverlap = time
        }
    }

    /** CSS-space footprints include the stick's full knob travel, avoiding movement-induced jumps. */
    touchBounds(): Bounds[] {
        if (!this.touchDevice) return []
        const box = this.canvas.getBoundingClientRect(), sx = box.width / this.canvas.width, sy = box.height / this.canvas.height
        const action = this.actionLayout(), stick = this.stickLayout(action)
        return [{ ...stick, reach: stick.reach + 1 }, { ...action, reach: action.radius + 24 }].map(c => ({
            left: box.left + (c.x - c.reach) * sx, right: box.left + (c.x + c.reach) * sx,
            top: box.top + (c.y - c.reach) * sy, bottom: box.top + (c.y + c.reach) * sy,
        }))
    }

    constructor(
        private canvas: HTMLCanvasElement,
        private readonly aimingOnMap = () => false,
        private readonly onStickRelease?: () => void,
    ) {
        this.touchDevice = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0
        canvas.style.touchAction = 'none'
        canvas.addEventListener('pointerdown', this.onDown)
        canvas.addEventListener('pointerleave', this.onLeave)
        window.addEventListener(MOUSE_CONTROL_EVENT, this.mousePreferenceChanged)
        canvas.addEventListener('contextmenu', this.preventMenu)
        window.addEventListener('pointermove', this.onMove)
        window.addEventListener('pointerup', this.onUp)
        window.addEventListener('pointercancel', this.onCancel)
        document.addEventListener('keydown', this.onKeyDown)
        document.addEventListener('keyup', this.onKeyUp)
    }

    reset(preserveMovement = false): void {
        this.touchFrame = undefined
        this.stickOverlap = this.actionOverlap = -Infinity
        if (this.stick) this.stick.history = undefined
        if (!preserveMovement) {
            this.stick = null
            this.mouse = null
        }
        this.press = null
        this.events = []
    }

    dispose(): void {
        this.canvas.style.touchAction = ''
        this.canvas.removeEventListener('pointerdown', this.onDown)
        this.canvas.removeEventListener('pointerleave', this.onLeave)
        window.removeEventListener(MOUSE_CONTROL_EVENT, this.mousePreferenceChanged)
        this.canvas.removeEventListener('contextmenu', this.preventMenu)
        window.removeEventListener('pointermove', this.onMove)
        window.removeEventListener('pointerup', this.onUp)
        window.removeEventListener('pointercancel', this.onCancel)
        document.removeEventListener('keydown', this.onKeyDown)
        document.removeEventListener('keyup', this.onKeyUp)
    }

    /** What the button asked for since the last call */
    takeEvents(): ControlEvent[] {
        // A press held past the tap window becomes an inhale (decided here, once a frame, button or key)
        if (this.press && !this.press.held && performance.now() - this.press.at >= TAP_MS) {
            this.press.held = true
            if (!this.press.touch || this.action === 'INHALE' || this.action === 'SPIT' && this.holdSpits) this.events.push('inhale')
        }
        const events = this.events
        this.events = []
        return events
    }

    /** Follow real server state, with time for an initial press to be acknowledged. No input repeats. */
    observeInhale(inhaling: boolean, available: boolean): void {
        if (!this.press?.held || this.action !== 'INHALE') {
            this.inhaleConfirmed = false
            this.releaseToInhale = false
            return
        }
        if (inhaling) this.inhaleConfirmed = true
        this.releaseToInhale = available && !inhaling && (this.inhaleConfirmed || performance.now() - this.press.at > 800)
    }

    /** A loaded gesture belongs to one captive. Leave an ongoing inhale alone. */
    clearShotGesture(): void {
        if (this.stick) this.stick.history = undefined
        if (this.press?.touch?.loaded) this.press = null
    }

    /** Shared analog input for walking and moving the asteroid reticle. */
    get stickVector(): { x: number; y: number } | null {
        if (!this.stick) return null
        const dx = (this.stick.x - this.stick.originX) / this.stickRadius
        const dy = (this.stick.y - this.stick.originY) / this.stickRadius
        const reach = Math.hypot(dx, dy)
        if (reach < DEAD_ZONE) return { x: 0, y: 0 }
        const push = stickStrength(reach)
        return { x: (dx / reach) * push, y: (dy / reach) * push }
    }

    /** Only repeated small reversals on compact sticks need damping. Walking always uses the raw vector. */
    loadedStickAim(steer: Aim, strength: number, previous: Aim, now: number, dt: number): Aim | null {
        const stick = this.stick
        if (!stick) return null
        if (strength < LOADED_AIM_STRENGTH) {
            if (!strength) stick.history = undefined
            return null
        }
        const raw = { x: steer.x / strength, y: steer.y / strength }
        const radius = this.stickRadius
        if (radius >= STICK_RADIUS || strength >= DIRECT_AIM_STRENGTH) {
            stick.history = undefined
            return raw
        }
        const history = stick.history
        if (!history || now - history.changedAt > REVERSAL_MS || raw.x * previous.x + raw.y * previous.y < DIRECT_TURN_COS) {
            stick.history = { raw, turn: 0, changedAt: now, reversedAt: -Infinity, dampUntil: -Infinity }
            return raw
        }
        // The cross product gives turn direction even when aiming across the angle wrap.
        const turn = history.raw.x * raw.y - history.raw.y * raw.x
        if (Math.abs(turn) > 1e-6) {
            if (turn * history.turn < 0) {
                if (now - history.reversedAt < REVERSAL_MS) history.dampUntil = now + REVERSAL_MS
                history.reversedAt = now
            }
            history.turn = turn
            history.raw = raw
            history.changedAt = now
        } else if (now - history.changedAt >= SETTLE_MS) {
            // Only a sustained hold clears the reversal history. Dipping below
            // the aim threshold and returning at a new angle is still movement.
            if (now - history.changedAt >= AIM_PAUSE_MS) stick.history = undefined
            return raw
        }
        if (now >= history.dampUntil) return raw
        // Ease out with stick travel. Scale by elapsed time so high refresh rates stay steady.
        const compact = (STICK_RADIUS - radius) / (STICK_RADIUS - MIN_STICK_RADIUS)
        const light = (DIRECT_AIM_STRENGTH - strength) / (DIRECT_AIM_STRENGTH - LOADED_AIM_STRENGTH)
        const weight = Math.exp(-dt * 1000 / (MAX_SMOOTHING_MS * Math.sqrt(compact * light)))
        const x = raw.x + (previous.x - raw.x) * weight
        const y = raw.y + (previous.y - raw.y) * weight
        const length = Math.hypot(x, y)
        return { x: x / length, y: y / length }
    }

    /**
     * The joystick or mouse steering as a direction no longer than 1 (a light push, or the cursor
     * close by, walks slower), or null when neither is in use. (playerX, playerY) is where your
     * player is on the canvas.
     */
    vector(playerX: number, playerY: number, playerSize: number): { x: number; y: number } | null {
        if (this.stick) return this.stickVector
        if (this.followsMouse && this.mouse) {
            const dx = this.mouse.x - playerX
            const dy = this.mouse.y - playerY
            const distance = Math.hypot(dx, dy)
            const stopAt = Math.max(8, playerSize / 2)
            if (distance < stopAt) return { x: 0, y: 0 }
            // Slowing as you reach the cursor
            const push = Math.min(1, (distance - stopAt) / (playerSize * 2 + 40))
            return { x: (dx / distance) * push, y: (dy / distance) * push }
        }
        return null
    }

    /**
     * Draw the controls. On a touchscreen: the joystick (or, until you touch it, a faint pulsing one
     * where thumbs usually land) and the INHALE button, whose rim shows your breath draining while
     * you inhale and refilling while you catch it. With a keyboard: a small label for space that
     * also shows your breath.
     */
    draw(ctx: CanvasRenderingContext2D, timestamp: number, breath: Breath): void {
        const { height } = this.canvas
        const inhaling = breath.phase === 'inhaling'
        const recovering = breath.phase === 'recovering'
        const share = breath.phase === 'inhaling' ? breath.left : breath.phase === 'recovering' ? breath.back : 1
        const low = inhaling && share < 0.25
        const release = this.releaseToInhale && this.action === 'INHALE'
        const breathColor = release ? '#ffd47d' : !inhaling
            ? 'rgba(255, 255, 255, 0.45)'
            : share > 0.5
              ? '#a0e6ff'
              : share > 0.25
                ? '#ffd166'
                : reducedMotion.matches ? '#ff8585' : `rgba(255, 107, 107, ${0.75 + 0.25 * Math.sin(timestamp / 60)})`
        ctx.save()
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        if (!this.touchDevice) {
            // The keyboard: a small label for space, which also shows your breath
            ctx.textAlign = 'left'
            ctx.font = `700 12px ${FONT}`
            ctx.fillStyle = inhaling ? breathColor : `rgba(255, 255, 255, ${recovering ? 0.35 : 0.65})`
            const fireHint = this.followsMouse ? 'SPACE  tap to FIRE' : 'A/D or ←/→ to aim · SPACE to fire'
            const hint = this.action === 'CAPTURED' ? 'SPACE  tap fast to break free!' : this.action === 'INJURED' ? 'Injured · move to escape' : this.action === 'FIRE' ? fireHint : this.action === 'SPIT' ? 'SPACE  tap to SPIT' : release ? 'SPACE  release, then hold again' : inhaling ? 'SPACE  inhaling' : this.simpleLabels ? 'SPACE  hold to inhale' : `SPACE  hold to inhale · ${this.puffCooldown > 0 ? `puff in ${this.puffCooldown.toFixed(1)}s` : this.puffNeedsBreath ? `puff needs ${PUFF_COST} breath` : `puff costs ${PUFF_COST} breath`}`
            if (release) ctx.fillStyle = breathColor
            ctx.fillText(hint, 14 + this.insets.left, height - this.insets.bottom - 16)
            if (inhaling || recovering) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
                ctx.fillRect(14 + this.insets.left, height - this.insets.bottom - 34, 140, 5)
                ctx.fillStyle = breathColor
                ctx.fillRect(14 + this.insets.left, height - this.insets.bottom - 34, 140 * Math.max(0, Math.min(1, share)), 5)
            }
            ctx.restore()
            return
        }
        const frame = this.touchFrame?.time === timestamp ? this.touchFrame : undefined
        const action = frame?.action ?? this.actionLayout()
        const aiming = this.aimingOnMap()
        if (aiming) {
            // The touch map leaves the movement stick exposed for aiming.
            ctx.fillStyle = '#140c28'
            ctx.fillRect(0, 0, this.canvas.width, height)
        }
        this.drawStick(ctx, timestamp, frame?.stick ?? this.stickLayout(action))
        if (aiming) { ctx.restore(); return }
        const { x, y, radius: r } = action

        // Fade only the interior. The rim, breath meter and labels stay readable over a rival.
        const reveal = revealAmount(timestamp - this.actionOverlap)
        const pulse = reducedMotion.matches ? 0 : Math.sin(timestamp / 90)
        ctx.fillStyle = inhaling
            ? `rgba(178, 140, 255, ${(0.2 + 0.05 * pulse) * (1 - reveal)})`
            : `rgba(24, 12, 48, ${0.04 + (recovering ? 0.23 : 0.38) * (1 - reveal)})`
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.lineWidth = 6.5
        ctx.strokeStyle = OUTLINE
        ctx.stroke()
        ctx.lineWidth = 4
        ctx.strokeStyle = release ? RIM.release : recovering || this.action === 'CAPTURED' ? RIM.recovering : inhaling ? RIM.inhaling : RIM.ready
        ctx.stroke()
        // Its rim: your breath while you inhale or catch it
        if (inhaling || recovering) {
            ctx.strokeStyle = release ? RIM.release : recovering ? '#cbb8f0' : breathColor
            ctx.lineWidth = inhaling ? 5 : 4
            ctx.beginPath()
            ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.01, share))
            ctx.stroke()
        }
        // Caught: the rim fills as you wriggle free
        if (this.action === 'CAPTURED') {
            ctx.strokeStyle = '#4fe0cc'
            ctx.lineWidth = 7
            ctx.beginPath()
            ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.01, Math.min(1, this.struggle)))
            ctx.stroke()
        }
        // The same soft shine as the critters, just inside the rim. It clears with the fill.
        if (reveal < 1) {
            ctx.strokeStyle = `rgba(255, 255, 255, ${(recovering ? 0.16 : 0.34) * (1 - reveal)})`
            ctx.lineWidth = 3
            ctx.lineCap = 'round'
            for (const [from, to] of [[-2.55, -2.0], [-1.85, -1.78]]) {
                ctx.beginPath()
                ctx.arc(x, y, r - 7, from, to)
                ctx.stroke()
            }
        }
        // Center the complete label block, including its helper, rather than centering only INHALE.
        ctx.fillStyle = release ? RIM.release : recovering ? '#cbbfe0' : low ? '#ff9999' : '#fff3d6'
        ctx.strokeStyle = OUTLINE
        ctx.lineJoin = 'round'
        ctx.textBaseline = 'alphabetic'
        const helper = r < 40 ? '' : release ? 'HOLD AGAIN' : this.action === 'INJURED' ? 'MOVE TO ESCAPE' : this.action === 'CAPTURED' ? 'TAP FAST' : this.action === 'INHALE' ? this.simpleLabels ? '' : this.puffCooldown > 0 ? `PUFF ${this.puffCooldown.toFixed(1)}s` : this.puffNeedsBreath ? `NEED ${PUFF_COST} BREATH` : `PUFF −${PUFF_COST}` : ''
        const lines = [{ text: release ? 'LET GO' : this.action === 'CAPTURED' ? 'ESCAPE' : this.action, weight: 700, size: 19 }, ...(helper ? [{ text: helper, weight: 600, size: 11.5 }] : [])]
        const measured = lines.map(line => {
            ctx.font = `${line.weight} ${line.size}px ${HUD_FONT}`
            const width = ctx.measureText(line.text).width
            const size = Math.min(line.size, line.size * (2 * r - 24) / Math.max(1, width))
            const font = `${line.weight} ${size}px ${HUD_FONT}`
            ctx.font = font
            const metrics = ctx.measureText(line.text)
            return { ...line, font, metrics, height: metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent }
        })
        const gap = helper ? 8 : 0
        let top = y - (measured.reduce((sum, line) => sum + line.height, 0) + gap) / 2
        for (const line of measured) {
            ctx.font = line.font
            const tx = x + (line.metrics.actualBoundingBoxLeft - line.metrics.actualBoundingBoxRight) / 2
            const ty = top + line.metrics.actualBoundingBoxAscent
            ctx.lineWidth = line.size >= 14 ? 3.5 : 2.5
            ctx.strokeText(line.text, tx, ty)
            ctx.fillText(line.text, tx, ty)
            top += line.height + gap
        }
        ctx.restore()
    }

    private drawStick(ctx: CanvasRenderingContext2D, timestamp: number, layout: ReturnType<OnlineControls['stickLayout']>): void {
        const { x, y, radius, knob, dx, dy } = layout
        const reveal = revealAmount(timestamp - this.stickOverlap)
        const active = !!this.stick
        const hint = !active && !this.touchedOnce && !reducedMotion.matches ? 0.10 * Math.sin(timestamp / 300) : 0
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(203, 180, 255, ${(active ? 0.08 : 0.05) * (1 - reveal)})`
        ctx.fill()
        // The base rim would cut straight across the hollow knob at full travel.
        const distance = Math.hypot(dx, dy)
        if (distance > radius - knob) {
            const angle = Math.atan2(dy, dx)
            const gap = Math.acos(Math.min(1, (distance ** 2 + radius ** 2 - knob ** 2) / (2 * distance * radius)))
            ctx.beginPath()
            ctx.arc(x, y, radius, angle + gap, angle - gap + 2 * Math.PI)
        }
        ctx.strokeStyle = `rgba(224, 208, 255, ${active ? 0.55 : 0.38 + hint})`
        ctx.lineWidth = 2
        ctx.stroke()

        ctx.beginPath()
        ctx.arc(x + dx, y + dy, knob, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(226, 210, 255, ${(active ? 0.2 : 0.12) * (1 - reveal)})`
        ctx.fill()
        ctx.lineWidth = 4.5
        ctx.strokeStyle = OUTLINE
        ctx.stroke()
        ctx.lineWidth = 2.5
        ctx.strokeStyle = `rgba(255, 243, 214, ${active ? 0.96 : 0.72 + hint})`
        ctx.stroke()
    }

    private toCanvas(e: PointerEvent): { x: number; y: number } {
        const rect = this.canvas.getBoundingClientRect()
        return {
            x: (e.clientX - rect.left) * (this.canvas.width / rect.width),
            y: (e.clientY - rect.top) * (this.canvas.height / rect.height),
        }
    }

    /** The button pressed (by a pointer on the right half, or the space bar): nothing yet; held past TAP_MS it becomes an inhale (see takeEvents) */
    private pressDown(id: number | 'key', touch?: ActionTouch): void {
        if (this.press) return
        this.inhaleConfirmed = false
        this.releaseToInhale = false
        this.press = { id, at: performance.now(), held: false, touch }
        this.presses++
    }

    /** The button let go: within the tap window it was a tap (never an inhale); past it, the inhale stops */
    private pressUp(id: number | 'key', releasedAt?: number): void {
        if (this.press?.id !== id) return
        this.inhaleConfirmed = false
        this.releaseToInhale = false
        const { held, touch } = this.press
        this.press = null
        if (touch?.loaded && releasedAt !== undefined) {
            // Use event time even if a busy frame missed the hold threshold.
            if (releasedAt - touch.started > TAP_MS) this.events.push('exhale')
            else if (touch.drift <= FIRE_TAP_DRIFT) this.events.push('tap')
        } else if (held) this.events.push('exhale')
        else if (!touch || touch.drift <= PUFF_TAP_DRIFT) this.events.push('tap')
    }

    /** Slid off the button, pressed Esc, or the touch was cancelled: an inhale stops (but it isn't a release); a press still undecided was nothing */
    private cancelPress(): void {
        this.inhaleConfirmed = false
        this.releaseToInhale = false
        if (!this.press) return
        if (this.press.held) this.events.push('cancel')
        this.press = null
    }

    private onDown = (e: PointerEvent): void => {
        sound.unlock()
        const point = this.toCanvas(e)
        if (e.pointerType === 'mouse') {
            if (!this.followsMouse) return
            if (e.button !== 0) return
            this.mouse = { id: e.pointerId, x: point.x, y: point.y }
        } else if (point.x < this.canvas.width / 2) {
            if (this.stick) return
            this.touchedOnce = true
            this.stick = { id: e.pointerId, originX: point.x, originY: point.y, x: point.x, y: point.y }
        } else if (!this.aimingOnMap() && !this.press) {
            this.touchedOnce = true
            this.pressDown(e.pointerId, {
                originX: point.x, originY: point.y, started: e.timeStamp, loaded: this.action === 'FIRE', drift: 0,
            })
        }
        e.preventDefault()
    }

    private measureDrift(touch: ActionTouch, e: PointerEvent): void {
        const point = this.toCanvas(e)
        const distance = Math.hypot(point.x - touch.originX, point.y - touch.originY)
        // An out-and-back FIRE swipe must never become a shot. Keep the original puff rule.
        touch.drift = touch.loaded ? Math.max(touch.drift, distance) : distance
    }

    private onMove = (e: PointerEvent): void => {
        if (e.pointerType === 'mouse') {
            if (!this.followsMouse) { this.mouse = null; return }
            const editing = document.activeElement?.matches('input, textarea, [contenteditable="true"]')
            if (e.target !== this.canvas || editing || document.querySelector('.drawer.active')) { this.mouse = null; return }
            this.mouse = { id: e.pointerId, ...this.toCanvas(e) }
            return
        }
        if (this.stick?.id === e.pointerId) {
            const point = this.toCanvas(e)
            this.stick.x = point.x
            this.stick.y = point.y
        } else if (this.mouse?.id === e.pointerId) {
            const point = this.toCanvas(e)
            this.mouse.x = point.x
            this.mouse.y = point.y
        } else if (this.press?.id === e.pointerId && this.press.touch) {
            const touch = this.press.touch
            if (touch.loaded) {
                for (const sample of e.getCoalescedEvents?.() ?? []) this.measureDrift(touch, sample)
            }
            this.measureDrift(touch, e)
        }
    }

    private releaseTouch(e: PointerEvent): void {
        if (this.stick?.id === e.pointerId) {
            this.stick = null
            // A thumb can lift and press again before the next animation frame.
            this.onStickRelease?.()
        }
    }

    /** The system cancelled a pointer (a gesture took over, the page lost it): the stick lets go, and a press is cut short, never released */
    private onCancel = (e: PointerEvent): void => {
        this.releaseTouch(e)
        if (this.mouse?.id === e.pointerId) this.mouse = null
        if (this.press?.id === e.pointerId) this.cancelPress()
    }

    private onUp = (e: PointerEvent): void => {
        if (this.press?.id === e.pointerId && this.press.touch?.loaded) this.measureDrift(this.press.touch, e)
        this.pressUp(e.pointerId, e.timeStamp)
        this.releaseTouch(e)
    }

    private onLeave = (e: PointerEvent): void => {
        if (e.pointerType === 'mouse') this.mouse = null
    }

    private mousePreferenceChanged = (): void => { this.mouse = null }

    private onKeyDown = (e: KeyboardEvent): void => {
        if (this.aimingOnMap() || isTyping(e) || document.querySelector('.drawer.active')) return
        sound.unlock()
        if (e.code === 'Escape') this.cancelPress()
        if (e.code !== 'Space') return
        e.preventDefault()
        if (!e.repeat) this.pressDown('key')
    }

    private onKeyUp = (e: KeyboardEvent): void => {
        if (e.code !== 'Space') return
        if (isTyping(e)) { this.cancelPress(); return }
        e.preventDefault()
        this.pressUp('key')
    }

    private preventMenu = (e: Event): void => {
        e.preventDefault()
    }
}
