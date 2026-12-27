import type Game from '../core/Game'
import { KnockoutAppCard } from '../ui/AppPromo'
import { MovementPrediction } from './MovementPrediction'
import { ArenaCamera } from './ArenaCamera'
import { drawArena } from '../render/arena'
import { GemRenderer } from '../render/gems'
import { GemStreak } from '../render/pickupReadability'
import { CRITTER_SPOT_RANGE, critterNear } from '../render/critterSpot'
import type { CannonHitEffect } from '../render/cannonHits'
import { VISIBILITY_CHANGED, visibleName } from '../core/NameSafety'
import type { CombatRewardEvent, CombatRewardEffect } from '../render/combatRewards'
import type { InputState } from '../types'
import { EventBus, GameEvents } from '../core/EventBus'
import { BOMBS, CAMERA, EXHALE, GAME, INHALE, LATCH, RELIC, WEAPON_RECIPES } from '../../server/constants/gameConstants'
import { allWeapons } from '../../server/game/weaponKit'
import { isPracticeLesson } from '../../server/practice/definitions'
import { sound } from '../core/Sound'
import { buzz } from '../core/Haptics'
import type { MultiplayerManager, OnlineSession } from '../managers/MultiplayerManager'
import { WeaponPlacement } from '../ui/WeaponPlacement'
import { breathRate } from '../../server/game/airflow'
import type { HudRect } from '../render/hudReadability'
import { constrainArenaView } from '../../server/game/camera'
import { ArenaPreview } from '../core/ArenaPreview'
import { loadedTurnStep, turnStep } from '../../server/game/movement'
import { OnlineControls, type Breath } from '../core/OnlineControls'
import { Airflow } from '../render/airflow'
import { INTRO, IntroSpark, drawIntro, makeIntroSparks } from '../render/intro'
import { COMPACT, GOLD } from '../render/style'
import { View } from '../render/shared'
import { LifeRecord, loadBest } from '../core/LifeRecord'
import { stickerBook, type Sticker } from '../core/StickerBook'
import { panelFade, drawTopBar, drawLeaderboard, drawBanner, drawShiftChip, drawTrafficChip, drawNotices, drawKnockedOut, drawMessage, drawCapturePrompt } from '../render/hud'
import { drawRoundClock, drawRoundGo, drawRoundResults, type RoundResultView } from '../render/round'
import { CritterHint, GemHint, PreyHint, drawHint } from '../render/gemHint'
import { drawMinimap, drawCometInbound, minimapLayout } from '../render/minimap'
import type { SyncedGameState, SyncedPlayer } from '../types/synced'
import { clearIncoming, drawIncoming, noteIncomingLaunch } from '../render/incoming'
import { drawThreatChip } from '../render/threatCues'
import type { KnockoutCause } from '../ui/knockoutCause'
import { weaponRecipe } from '../render/weaponStyle'
import { RelicUnlockCue } from '../render/relicUnlock'
import { RelicCometAim } from '../ui/RelicCometAim'
import { RelicTutorial } from '../ui/RelicTutorial'

const RECONNECT_DELAY_MS = 3000
// Distances between unit vectors. Keep the existing threshold for ordinary inhales.
const AIM_CHANGE = 0.1
const FINE_AIM_CHANGE = 0.035 // about 2° during continuous tracking
const FINE_AIM_INTERVAL_MS = 100
// PlayerSchema.aimAt normalizes x/y. Signed 16-bit components keep loaded
// directions within 0.0013° while avoiding two 64-bit floats on the wire.
const AIM_SCALE = 32767
/** How long the screen shakes when you're hit */
const SHAKE_MS = 300
/** Zoom punch: a share of the view per point of burst shake strength, for hits on you, and the cap */
const ZOOM_KICK_PER_SHAKE = 0.004
const ZOOM_KICK_HURT = 0.04
const ZOOM_KICK_MAX = 0.045
/** Landing (or taking) a cannonball: a deeper punch, after the picture holds still for a beat */
const BIG_HIT_KICK = 0.1
const BIG_HIT_MS = 420
const HIT_FREEZE_MS = 70
const KNOCKOUT_FREEZE_MS = 110
/** Red edge glow after you're hit */
const HURT_FLASH_MS = 380
const HURT_FLASH_ALPHA = 0.42
/** Traffic is drawn at most this far ahead (seconds), in case updates stall */
const MAX_TRAFFIC_LEAD = 0.4
type BurstEvent = { x: number; y: number; count: number }
type ImpactEvent = {
    x?: number; y?: number; size?: number; angle?: number; kind?: string
    byId?: string; targetId?: string; projectileId?: string
    out?: boolean; glancing?: boolean; gems?: number
}
type BreakoutEvent = { id: string; name: string; captorId: string; captor: string; gems: number; x: number; y: number; size: number }
type CreditEvent = ImpactEvent & {
    how: string; by?: string; target?: string; earned?: number; surface?: string; struckName?: string
}

type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed'
type TurnDirection = -1 | 0 | 1

/** It plays once per page load */
let introPlayed = false

/**
 * Online: each match shares one server-authoritative arena. The server runs the world; this
 * mode hops your player the moment you press (telling the server about each hop) and draws the
 * part of the world around you, with a camera that follows you: gems, traffic, players, the
 * bursts when someone is hit or shoved, a leaderboard and a minimap.
 */
export class MultiplayerMode {
    constructor(readonly game: Game, readonly session: OnlineSession = { kind: 'play' }) {}
    get isPractice(): boolean { return this.session.kind === 'practice' }
    /** Stickers come only from real public play: not lessons, and not the menu's background preview. */
    private get countsForStickers(): boolean { return !this.isPractice && !this.showingPreview }
    private get showingPreview(): boolean { return this.session.kind === 'play' && this.session.preview === true }
    private practiceReset = -1
    cancelInput(preserveMovement = false): void {
        if (!preserveMovement) this.game.inputManager?.reset()
        this.clearControls(preserveMovement)
    }
    private publishActivity(text: string): void {
        if (!this.isPractice) window.dispatchEvent(new CustomEvent('ascend:activity', { detail: text }))
    }
    private wasLoaded = false
    private saidTwist = false
    private wasRushing = false
    /** When you last wriggled while caught, for the escape meter's bounce */
    wriggledAt = 0
    private wasCaptured = false
    private releaseControls = (): void => {
        this.relicCometAim?.close()
        this.clearControls()
    }
    private clearControls(preserveMovement = false): void {
        const captive = this.keyboardTurn?.captive
        this.controls?.reset(preserveMovement)
        this.sendSteer({ x: 0, y: 0 })
        this.multiplayerManager?.sendMessage('cancel', {})
        // Cancel also clears the server's loaded aim. Resend on return to play.
        if (this.aimedCaptive) this.sentAim = { x: 0, y: 0 }
        this.keyboardTurn = null
        if (captive) this.sendKeyboardTurn(captive, 0)
        this.resetMotion()
    }
    private visibilityChanged = (): void => { if (document.hidden) this.releaseControls() }
    private clearNames = (): void => {
        this.notices = []
        this.knockoutCause = null
        this.banner = null
    }
    private textFocused = (event: FocusEvent): void => {
        if ((event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"], .drawer, .safety-dialog')) this.releaseControls()
    }
    multiplayerManager: MultiplayerManager | null = null
    private status: ConnectionStatus = 'connecting'
    private disposed = false
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null
    /** The server warned that a deploy is replacing it, so the next disconnect should reconnect. */
    private serverUpdating = false
    /** Where each other player is drawn, eased toward the server position */
    drawnPositions = new Map<string, { x: number; y: number }>()
    /** Your own position, hopped on your screen right away */
    predicted: { x: number; y: number } | null = null
    private readonly camera = new ArenaCamera()
    get cameraRig() { return this.camera.rig }
    /** Each player's drawn size, springing toward their real size so growing and shrinking pop */
    drawnSizes = new Map<string, { size: number; speed: number }>()
    contactShapes = new Map<string, { angle:number; amount:number; speed:number; at:number }>()
    /** Each creature's growth pop: when it last gained a gem and how big the pop was (see drawPlayer) */
    gemPops = new Map<string, { at: number; amount: number }>()
    /** Creatures caught in a mouth: when and where each was caught, so it can be seen sliding in (see drawPlayer) */
    captures = new Map<string, { at: number; x: number; y: number }>()
    /** Creatures just back out of a mouth: when each came out, so it can be seen swelling back to size (see drawPlayer) */
    emerges = new Map<string, number>()

    private arenaPreview: ArenaPreview | null = null

    /** Each creature's airflow while it inhales (see drawAirflow) */
    flows = new Map<string, Airflow>()
    /** Canvas pixels per screen point (the HUD on phones is laid out in screen points) */
    cssScale = 1
    /** The opening: when it started (null until then), and what it pulls in */
    private introStart: number | null = null
    private introSparks: IntroSpark[] = []
    /** When your player was knocked out, for the "back in" countdown */
    knockedOutAt: number | null = null
    private readonly appCard = new KnockoutAppCard()
    /** The last time someone got you (and how), for the knocked-out screen: "Blasted by Drew" */
    knockoutCause: KnockoutCause | null = null
    /** How this life went and the device's best size, for the knocked-out screen */
    readonly lifeRecord = new LifeRecord()
    /** Device-only stickers and records (no gameplay effect); fed only by real public arenas. */
    readonly stickers = stickerBook()
    /** Each player's gems at the last state update, so a knockout can tell who was bigger. */
    private lastSizes = new Map<string, number>()
    private wasGulping = false
    /** First arena lives on this device get a quieter screen. Lessons always show everything they teach. */
    get newcomer(): boolean { return !this.isPractice && this.lifeRecord.newcomer }
    /** Messages at the top right: who joined, who shoved whom off the edge, who took the jackpot */
    notices: { text: string; at: number; strong: boolean; category?: 'weapon' }[] = []
    /** Whether everyone is protected right now (a shift's grace period) */
    inGrace = false
    /** The joystick, INHALE button and mouse steering (drawn on the canvas) */
    controls: OnlineControls | null = null
    private weaponPlacement: WeaponPlacement | null = null
    private relicCometAim: RelicCometAim | null = null
    private relicTutorial: RelicTutorial | null = null
    private relicUnlock = new RelicUnlockCue()
    private relicCometRequestId = 0
    private weaponRecord = '';
    private weaponSeen = new Map<number, { owner: string; phase: string; progress: number }>()
    private readonly movement = new MovementPrediction()
    /** Holding the button: inhaling (it never changes how you move) */
    private inhaleHeld = false
    private aim = { x: 0, y: -1 }
    /** The aim last sent (your eyes turn toward it for everyone), and which way you face */
    private sentAim = { x: 0, y: 0 }
    private sentAimAt = -Infinity
    private aimChangedAt = -Infinity
    private aimedCaptive = ''
    private keyboardTurn: { captive: string; direction: TurnDirection; sequence: number } | null = null
    private keyboardTurnSequence = 0
    localFacing = -Math.PI / 2
    /** How fast your creature is turning (radians a second; see turnStep) */
    private localSpin = 0
    /** Your breath, tracked from when the server starts and stops your inhale (see breathOf) */
    /** Your breath (0-1), worked out like the server does: drains while you inhale, refills from wherever it is */
    stamina = 1
    private staminaAt = 0
    breath: Breath = { phase: 'ready' }
    /** Gem bursts and hard hits to draw, the banner for hits you cause, and the shake they bring */
    gemBursts: { x: number; y: number; count: number; at: number }[] = []
    impacts: { x: number; y: number; size: number; at: number }[] = []
    banner: { title: string; sub: string; at: number; onPhones?: boolean; high?: boolean; holdMs?: number } | null = null
    /** The last round's result, for the results pause, and the "Go!" when the next round starts */
    roundResult: RoundResultView | null = null
    /** Who knocked you out this round and how often, for the results card */
    readonly roundRivals = new Map<string, number>()
    private rivalNotedAt = -Infinity
    roundGo: { round: number; twist?: string; at: number } | null = null
    private hitShake = { until: 0, strength: 0 }
    private facing = { x: 0, y: -1 }
    /** The steering last sent to the server */
    private sentSteer = { x: 0, y: 0 }
    private lastMoveAt = 0
    /** The view as last drawn, to find your player on screen for mouse steering */
    private lastView: View | null = null
    get renderView(): View | null { return this.lastView }
    minimapBottom = 0
    hudInsets = { top: 0, right: 0, bottom: 0, left: 0 }
    chromeBottom = 0
    chromeLeft = Infinity
    /**
     * Our clock minus the world's clock for the quickest update seen: lining the two up this way
     * places traffic by the server's own timing rather than by when updates happen to land
     */
    private clockGap = Infinity
    /** Where each gem is drawn, eased toward the server position as sprayed gems slide */
    readonly gems = new GemRenderer()
    /** Each player as of the last frame, to spot hits and pickups */
    private lastSeen = new Map<string, { alive: boolean; recovering: boolean; sliding: boolean; gems: number; cx: number; cy: number }>()
    cannonHits: CannonHitEffect[] = []
    rewardEffects: CombatRewardEffect[] = []
    private rewardSeen = new Set<string>()
    bursts: { x: number; y: number; size: number; color: string; at: number }[] = []
    /** Bomb blasts going off: a flash and a ring racing out to the blast's edge */
    blasts: { x: number; y: number; radius: number; at: number }[] = []
    /** Exhales: a puff of air out of a mouth, arcs rolling out through its cone */
    puffs: { by: string; x: number; y: number; facing: number; reach: number; recoil: number; slideX: number; slideY: number; at: number; slideOnly?: boolean }[] = []
    /** Gravity theft on screen: each victim's gems last frame, and the stolen gems in flight */
    theftGems = new Map<string, number>()
    theftParticles: { from: string; to: string; at: number; angle: number; flight: number; power: number }[] = []
    pickups: { amount: number; at: number }[] = []
    /** Your current run of pickups, for the streak chime */
    private gemStreak = new GemStreak()
    private shakeUntil = 0
    /** Wild critters: holding one last frame, and whether this visit has explained the spit */
    private wasHoldingCritter = false
    private taughtCritter = false
    /** Whether this visit has pointed out a nearby wild critter (once, until you catch one) */
    private spottedCritter = false
    /** First-life hint to chase gems, until you hold a few (see GemHint) */
    private readonly gemHint = new GemHint()
    /** ...then to try a critter, until one of yours hits someone (see CritterHint) */
    private readonly critterHint = new CritterHint()
    /** ...then at someone you've outgrown, until your first few catches */
    private readonly preyHint = new PreyHint()
    private hurtFlashUntil = 0
    /** The picture holds on the moment of a big hit until then (the world itself never pauses) */
    private freezeUntil = 0
    private bigHitAt = -Infinity
    /** Gems shown in the header (as Score), and the most this device has ever held (as High Score) */
    private shownGems = -1
    private bestGems = loadBest()

    async initialize(): Promise<void> {
        // Let a superseding session dispose this one before attaching any listeners.
        await Promise.resolve()
        if (this.disposed) return
        if (this.showingPreview) introPlayed = true // The join dialog is the opening.
        if (this.isPractice) document.body.classList.remove('intro-playing')
        // Coming from solo: put its game-over screen away; the online world never pauses
        this.game.uiManager?.hideGameOver()
        this.game.gameState = this.game.config.STATE.PLAYING
        // Touch and mouse controls drawn on the canvas; the D-pad and swipes are for solo
        if (this.game.canvas) this.controls = new OnlineControls(
            this.game.canvas, () => !!this.relicCometAim?.isOpen, () => this.relicCometAim?.stopStick(),
        )
        this.weaponPlacement = new WeaponPlacement(() => this.multiplayerManager?.sendMessage('placeWeapon', {}))
        if (!this.isPractice) {
            this.relicTutorial = new RelicTutorial(() => this.relicCometAim?.openTutorialAim())
        }
        this.relicCometAim = new RelicCometAim({
            onOpen: () => this.cancelInput(),
            onClose: () => this.controls?.reset(),
            onFire: point => this.multiplayerManager?.sendMessage('fireRelicComet', {
                ...point, requestId: ++this.relicCometRequestId,
            }),
        })
        window.addEventListener('blur', this.releaseControls)
        window.addEventListener(VISIBILITY_CHANGED, this.clearNames)
        document.addEventListener('visibilitychange', this.visibilityChanged)
        document.addEventListener('focusin', this.textFocused)
        document.body.classList.add('online-mode')
        const inputManager = this.game.inputManager
        if (inputManager) inputManager.swipesEnabled = false
        // Online, the header shows your gems and the most you've ever held on this device
        this.game.uiManager?.updateScore(0)
        if (!this.isPractice) this.game.uiManager?.updateHighScore(this.bestGems)

        const { MultiplayerManager } = await import('../managers/MultiplayerManager')
        if (this.disposed) return
        const eventBus = new EventBus()
        this.multiplayerManager = new MultiplayerManager(eventBus, this.session)
        eventBus.on(GameEvents.MULTIPLAYER_CONNECTED, () => {
            this.status = 'connected'
            this.clockGap = Infinity // a new world has its own clock
            this.predicted = null
            this.camera.center = null
            this.resetMotion()
            this.keyboardTurn = null
            this.sentSteer = { x: 2, y: 2 } // force fresh input into the new session
        })
        eventBus.on(GameEvents.PLAYER_JOINED, (data: { id: string; name: string }) => {
            if (data?.id && data.id !== this.multiplayerManager?.localSessionId) {
                this.publishActivity(`${String(data.name ?? 'Someone')} joined`)
            }
        })
        eventBus.on(GameEvents.MULTIPLAYER_DISCONNECTED, (data: { code?: number }) => {
            this.relicCometAim?.update(undefined, null, false)
            this.relicTutorial?.suspend()
            const updating = this.serverUpdating
            this.serverUpdating = false
            // A server update closes rooms with the same code as a finished lesson, so check the warning first.
            if (this.isPractice && !updating && (data.code === 4000 || data.code === 1000)) {
                this.status = 'closed'; this.game.practiceUI?.connectionClosed()
            } else if (!this.showingPreview) this.reconnectSoon()
        })
        eventBus.on('multiplayer:relicCometResult', (result: { ok: boolean; reason?: string; requestId?: number }) => {
            if (result.requestId !== this.relicCometRequestId) return
            const message = result.reason === 'busy' ? 'A comet is already inbound.'
                : result.reason === 'invalid-target' ? 'Choose an open spot inside the arena.'
                : 'The comet is unavailable right now.'
            this.relicCometAim?.resolve(result.ok ? 'accepted' : 'rejected', message)
        })
        eventBus.on(GameEvents.MULTIPLAYER_STATE_UPDATE, (state: SyncedGameState) => {
            if (typeof state?.time !== 'number') return
            const me = this.multiplayerManager?.getLocalPlayer() ?? undefined
            if (!this.isPractice && !this.showingPreview && state.relic?.phase !== 'disabled') {
                this.relicUnlock.update(me, performance.now())
            }
            if (!me || me.state !== 'alive' || me.gulping || me.capturedBy || me.flying || me.stunned) this.preyHint.noteAction(performance.now())
            if (me?.gulping && !this.wasGulping) {
                if (this.countsForStickers) this.stickers.noteGulp()
                if (!this.isPractice && !this.showingPreview) {
                    this.preyHint.noteCatch()
                    // Your own catch is news; tapping fires it
                    this.banner = { title: `You caught ${this.shownName(me.gulping)}!`, sub: 'AIM, THEN TAP TO FIRE', at: performance.now(), onPhones: true, high: true }
                }
            }
            this.wasGulping = Boolean(me?.gulping)
            if (this.countsForStickers) {
                this.lastSizes.clear()
                state.players?.forEach((player: SyncedPlayer, id: string) => this.lastSizes.set(id, Number(player.gems) || 0))
            }
            const damage = me?.weaponDamage ?? 0, knockouts = me?.weaponKnockouts ?? 0
            const record = `${damage}/${knockouts}`
            if (!this.isPractice && record !== this.weaponRecord) {
                this.weaponRecord = record
                window.dispatchEvent(new CustomEvent('ascend:weapon-record', { detail: { damage, knockouts } }))
            }
            const gap = performance.now() - state.time
            // Keep the quickest arrival, drifting up slowly in case the clocks wander
            this.clockGap = gap < this.clockGap ? gap : this.clockGap + (gap - this.clockGap) * 0.005
        })
        eventBus.on('multiplayer:combatReward', (data: CombatRewardEvent) => this.noteCombatReward(data))
        eventBus.on('multiplayer:credit', (data: CreditEvent) => this.noteCredit(data))
        eventBus.on('multiplayer:weaponTheft', (data: { by: string; byId: string; from: string; fromId: string; kind: string }) => {
            const localId = this.multiplayerManager?.localSessionId
            this.feedNotice(`${this.nameOf(data.byId, data.by)} stole a ${weaponRecipe(data.kind).name} part from ${this.nameOf(data.fromId, data.from)}!`, false, data.byId === localId || data.fromId === localId)
            if (data.byId === localId) {
                sound.play('gem')
                if (this.countsForStickers) this.stickers.noteWeaponTheft()
            }
        })
        eventBus.on('multiplayer:burst', (data: BurstEvent) => this.noteBurst(data))
        eventBus.on('multiplayer:impact', (data: ImpactEvent) => this.noteImpact(data))
        eventBus.on('multiplayer:critterHit', (data: { id?: string; targetId?: string; gems?: number; bonus?: number }) => {
            if (data?.id && data.id === this.multiplayerManager?.localSessionId) this.critterHint.finish()
            const localId = this.multiplayerManager?.localSessionId, gems = Math.max(0, Math.round(Number(data?.gems) || 0))
            if (!localId || this.showingPreview) return
            if (data.id === localId || data.targetId === localId) this.preyHint.noteAction(performance.now())
            if (data.id === localId && !this.isPractice) {
                this.noteHit(this.shownName(data.targetId), gems, Math.max(0, Math.round(Number(data?.bonus) || 0)))
            } else if (data.id === localId) this.addNotice(gems ? `Critter hit! ${gems} gems knocked loose. Grab them!` : 'Critter hit!', gems > 0)
            else if (data.targetId === localId && gems) this.addNotice(`A critter knocked ${gems} of your gems loose!`)
        })
        eventBus.on('multiplayer:launch', (data: { byId?: string; id?: string; x?: number; y?: number }) => {
            noteIncomingLaunch(this, data)
            const id = this.multiplayerManager?.localSessionId
            if (data?.byId === id || data?.id === id) {
                sound.play('launch')
                buzz(30)
                this.addShake(7)
            }
        })
        eventBus.on('multiplayer:loadedTurnStopped', (data: { captive: string; sequence: number; facing: number }) => {
            const turn = this.keyboardTurn
            if (turn?.direction !== 0 || turn.captive !== data?.captive || turn.sequence !== data.sequence || !Number.isFinite(data.facing)) return
            if (this.multiplayerManager?.getLocalPlayer()?.gulping !== turn.captive) return
            this.localFacing = data.facing
            this.localSpin = 0
            this.facing = { x: Math.cos(data.facing), y: Math.sin(data.facing) }
        })
        eventBus.on('multiplayer:gustGems', (data: { id?: string; targetId?: string; gems?: number }) => {
            const localId = this.multiplayerManager?.localSessionId, gems = Math.max(0, Math.round(Number(data?.gems) || 0))
            if (!localId || !gems || this.showingPreview) return
            if (data.id === localId) { sound.play('parry'); this.addNotice(`Knocked ${gems} gems loose! Grab them!`) }
            else if (data.targetId === localId) this.addNotice(`A gust knocked ${gems} of your gems loose!`)
        })
        eventBus.on('multiplayer:parry', (data: { id?: string }) => {
            if (data?.id === this.multiplayerManager?.localSessionId) { sound.play('parry'); this.addNotice('Suction broken! Move clear.') }
        })
        eventBus.on('multiplayer:surge', (data: { phase?: string }) => {
            if (!this.showingPreview) sound.play('surge')
            this.publishActivity(data?.phase === 'warning' ? 'Gem surge incoming — follow the gold marker!' : 'Gem surge! Jackpot in the final seconds.')
        })
        eventBus.on('multiplayer:blast', (data: { x: number; y: number; radius?: number }) => this.blasts.push({ x: Number(data?.x) || 0, y: Number(data?.y) || 0, radius: Number(data?.radius) || BOMBS.BLAST_RADIUS, at: performance.now() }))
        eventBus.on('multiplayer:exhale', (data: { id?: string; x?: number; y?: number; facing?: number; reach?: number; recoil?: number; breathLeft?: number; wallSlideX?: number; wallSlideY?: number }) => {
            if (data.id === this.multiplayerManager?.localSessionId) sound.play('gust')
            this.puffs.push({ by: String(data.id ?? ''), x: Number(data.x) || 0, y: Number(data.y) || 0, facing: Number(data.facing) || 0, reach: Number(data.reach) || 200, recoil: Number(data.recoil) || 0, slideX: Number(data.wallSlideX) || 0, slideY: Number(data.wallSlideY) || 0, at: performance.now() })
            if (data.id === this.multiplayerManager?.localSessionId && typeof data.breathLeft === 'number') {
                this.stamina = Math.max(0, Math.min(1, data.breathLeft))
                this.staminaAt = performance.now()
                this.breath = { phase: 'recovering', back: this.stamina }
            }
        })
        eventBus.on('multiplayer:wallSlip', (data: { id: string; wallSlideX: number; wallSlideY: number }) => {
            this.puffs.push({ by: data.id, x: 0, y: 0, facing: 0, reach: 0, recoil: 0, slideX: data.wallSlideX, slideY: data.wallSlideY, at: performance.now(), slideOnly: true })
        })
        eventBus.on('multiplayer:jackpot', (data: { byId: string; by: string; value: number }) => {
            this.feedNotice(`${this.nameOf(data?.byId, data?.by)} took the jackpot! +${data?.value ?? ''}`, true, data?.byId === this.multiplayerManager?.localSessionId)
            if (this.countsForStickers && data?.byId === this.multiplayerManager?.localSessionId) this.stickers.noteJackpot()
        })

        eventBus.on('multiplayer:breakout', (data: BreakoutEvent) => this.noteBreakout(data))
        eventBus.on('multiplayer:roundOver', (data: RoundResultView) => {
            this.roundResult = data
            this.banner = null
            if (!this.showingPreview) sound.play('surge')
        })
        eventBus.on('multiplayer:roundStart', (data: { round: number; twist?: string }) => {
            this.roundRivals.clear()
            if (this.showingPreview) return
            this.roundGo = { round: data.round, twist: data.twist, at: performance.now() }
            sound.play('ready')
        })
        eventBus.on('multiplayer:serverUpdating', () => {
            this.serverUpdating = true
            this.addNotice('The game is updating. Rejoining in a moment…', true)
        })
        eventBus.on('multiplayer:resumed', () => this.addNotice('Reconnected. Your creature is right where you left it.'))
        eventBus.on('multiplayer:arenaFallback', () => this.addNotice('That arena is full or closed. You joined another.'))
        // The menu preview turns into public play on this same mode, so register now and check when it fires.
        if (!this.isPractice) this.stickers.onEarn = this.stickerEarned
        if (!this.showingPreview) this.connect()
    }

    private async connect(): Promise<void> {
        if (!this.multiplayerManager || this.disposed) return
        const connected = await this.multiplayerManager.connect()
        if (this.disposed) return
        if (!connected && !this.multiplayerManager.isConnected()) {
            this.reconnectSoon()
        }
    }

    private reconnectSoon(): void {
        if (this.disposed || this.reconnectTimer) return
        this.status = 'reconnecting'
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null
            this.connect()
        }, RECONNECT_DELAY_MS)
    }

    /** The world as the server last described it, once connected */
    private worldState(): SyncedGameState | null | undefined {
        return this.status === 'connected' ? this.multiplayerManager?.getState() : null
    }

    update(inputState: InputState, _deltaTime: number, _timestamp: number): void {
        if (this.showingPreview) return
        const practice = this.multiplayerManager?.getState()?.practice
        if (this.isPractice && practice?.enabled) {
            const session = this.multiplayerManager?.session
            if (session?.kind === 'practice' && isPracticeLesson(practice.lesson)) { session.lesson = practice.lesson; session.sequence = practice.sequence }
            if (practice.resetSerial !== this.practiceReset) { this.cancelInput(true); this.predicted = null; this.practiceReset = practice.resetSerial
                // Reading freezes motion, but a thumb still held from the previous step stays prepared.
                // Explicit lesson selection, blur, pointer cancellation and exit still discard movement input.
                // Scenario inventories are setup, not pickups. Genuine in-attempt gains still animate.
                this.lastSeen.clear(); this.pickups = []; this.gemStreak.reset(); this.gemPops.clear(); this.drawnSizes.clear()
                this.stamina = 1; this.staminaAt = performance.now(); this.breath = { phase: 'ready' }
                const me = this.multiplayerManager?.getLocalPlayer()
                if (me) { this.facing = { x: Math.cos(me.facing), y: Math.sin(me.facing) }; this.aim = { ...this.facing }; this.localFacing = me.facing; this.sentAim = { x: 0, y: 0 } }
            }
            this.game.practiceUI?.update(practice)
        }
        this.moveLocalPlayer(inputState)
        this.showGems()
    }

    /** Route steering through the joystick or the selected desktop mode. */
    private steerVector(input: InputState, me: SyncedPlayer, turning = false): { x: number; y: number } {
        const view = this.lastView
        const canvas = this.game.canvas
        if (this.controls && view && canvas) {
            const position = this.predicted ?? me
            const x = (position.x + me.width / 2 - view.x) * view.scale + canvas.width / 2
            const y = (position.y + me.height / 2 - view.y) * view.scale + canvas.height / 2
            const pointer = this.controls.vector(x, y, me.width * view.scale)
            if (pointer) return pointer
        }
        if (this.controls?.followsMouse) return { x: 0, y: 0 }
        const x = turning ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0)
        const y = (input.down ? 1 : 0) - (input.up ? 1 : 0)
        const length = Math.hypot(x, y)
        return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: 0 }
    }

    /** Tell the server where you're steering, whenever it changes */
    private sendSteer(steer: { x: number; y: number }): void {
        const x = Math.round(steer.x * 100) / 100
        const y = Math.round(steer.y * 100) / 100
        const wasStill = this.sentSteer.x === 0 && this.sentSteer.y === 0
        const still = x === 0 && y === 0
        if (still === wasStill && Math.abs(x - this.sentSteer.x) < 0.04 && Math.abs(y - this.sentSteer.y) < 0.04) return
        this.sentSteer = { x, y }
        this.multiplayerManager?.sendMessage('steer', { x, y })
    }

    /** Send directions, never a requested facing. The server still applies the body's turn limits. */
    private sendAim(aim: { x: number; y: number }, loaded: boolean, now: number): void {
        const change = Math.hypot(aim.x - this.sentAim.x, aim.y - this.sentAim.y)
        if (loaded) {
            if (Math.hypot(aim.x - this.aim.x, aim.y - this.aim.y) >= 1e-6) this.aimChangedAt = now
            if (change < 1e-6) return
            const elapsed = now - this.sentAimAt
            // The first direction of a new capture is immediate. Coalesce subsequent
            // samples to one per simulation step, always using the latest direction.
            if ((this.sentAim.x || this.sentAim.y) && elapsed < GAME.STATE_UPDATE_RATE) return
            // Sample a slow sweep sparingly, but send even a tiny final correction
            // once the stick settles. Otherwise the server can stay 5° off forever.
            const settled = now - this.aimChangedAt >= GAME.STATE_UPDATE_RATE
            const tracking = change >= FINE_AIM_CHANGE && elapsed >= FINE_AIM_INTERVAL_MS
            if (change <= AIM_CHANGE && !settled && !tracking) return
        } else if (change <= AIM_CHANGE) return
        this.sentAim = aim
        this.sentAimAt = now
        this.multiplayerManager?.sendMessage('aim', loaded
            ? { x: Math.round(aim.x * AIM_SCALE), y: Math.round(aim.y * AIM_SCALE) }
            : aim)
    }

    private resetMotion(): void {
        this.movement.reset()
        this.inhaleHeld = false
    }

    private sendKeyboardTurn(captive: string, direction: TurnDirection | null): void {
        const previous = this.keyboardTurn
        if (direction === null) {
            this.keyboardTurn = null
            if (previous?.captive === captive) {
                this.multiplayerManager?.sendMessage('turnLoaded', { captive, direction })
                this.sentAim = { x: 0, y: 0 }
            }
            return
        }
        if (previous?.captive === captive && previous.direction === direction) return
        const turn = { captive, direction, sequence: ++this.keyboardTurnSequence }
        this.keyboardTurn = turn
        if (direction === 0) this.localSpin = 0
        this.multiplayerManager?.sendMessage('turnLoaded', turn)
    }

    /** Keep the header's Score (your gems) and High Score (your most on this device) current */
    private showGems(): void {
        const state = this.worldState()
        const localId = this.multiplayerManager?.localSessionId
        const me = state && localId ? state.players.get(localId) : undefined
        if (!me || me.gems === this.shownGems) return
        this.shownGems = me.gems
        this.bestGems = Math.max(this.bestGems, me.gems)
        this.game.uiManager?.updateScore(me.gems)
        if (!this.isPractice) this.game.uiManager?.updateHighScore(this.bestGems)
    }

    /**
     * Hop your player the moment you press (holding keeps hopping), and tell the server about
     * each hop. The server applies the same hops and decides hits; once you stop, your player
     * settles onto the server's position, and a big difference (a respawn) snaps to it.
     */
    private moveLocalPlayer(input: InputState): void {
        const now = performance.now()
        // The button: hold to inhale (taken every frame, so nothing waits for later)
        const events = this.controls?.takeEvents() ?? []
        const editing = !!this.relicCometAim?.isOpen || !!document.activeElement?.matches('input, textarea, [contenteditable="true"]') || !!document.querySelector('.drawer.active') || !!this.game.practiceUI?.modalOpen || !!this.game.joinUI?.isOpen
        if (editing) events.length = 0
        if (this.introPlaying) events.length = 0
        const deltaTime = this.lastMoveAt ? Math.min(0.1, (now - this.lastMoveAt) / 1000) : 0
        this.lastMoveAt = now
        if (this.relicCometAim?.isOpen) this.relicCometAim.aimWithStick(this.controls?.stickVector, deltaTime)

        const state = this.worldState()
        const localId = this.multiplayerManager?.localSessionId
        const me = state && localId ? state.players.get(localId) : undefined
        if (!state || !me) {
            this.predicted = null
            this.keyboardTurn = null
            return
        }
        const readingPractice = this.isPractice && ['ready'].includes(state.practice?.phase ?? '')
        // The round's results pause holds everyone still, like reading a lesson
        const roundResults = !this.isPractice && state.roundsOn && state.roundPhase === 'results'
        if (readingPractice || roundResults) {
            if (roundResults) this.inhaleHeld = false
            this.sendSteer({ x: 0, y: 0 })
            this.predicted = { x: me.x, y: me.y }
            if (readingPractice && state.practice.lesson === 'asteroid') {
                // Pickup/delivery can pause mid-turn; show the authoritative frozen pose while reading.
                this.localFacing = me.facing
                this.localSpin = 0
            }
            this.resetMotion()
            return
        }
        // Caught: every fresh press is a wriggle toward breaking free
        const presses = this.controls?.takePresses() ?? 0
        if (me.capturedBy && me.state === 'alive' && !editing) {
            for (let i = 0; i < Math.min(3, presses); i++) this.multiplayerManager?.sendMessage('wriggle', {})
            if (presses) this.wriggledAt = now
        }
        // Send releases before any disabled-movement early return, including while stunned or flying.
        const cancelled = events.includes('cancel')
        for (const event of events.filter(event => event === 'cancel' || event === 'exhale')) {
            this.inhaleHeld = false
            this.multiplayerManager?.sendMessage(event, {})
        }
        if (cancelled) {
            this.keyboardTurn = null
            if (me.gulping) this.sentAim = { x: 0, y: 0 }
        }
        const keyboardLoaded = Boolean(me.gulping && me.state === 'alive' && !me.flying && !me.capturedBy &&
            this.controls && !this.controls.touchDevice && !this.controls.followsMouse)
        const canTurn = !editing && !this.introPlaying && !cancelled && !me.stunned && !me.sliding && !me.recovering
        const turnDirection: TurnDirection = !canTurn || input.right === input.left ? 0 : input.right ? 1 : -1
        if (keyboardLoaded && this.keyboardTurn?.captive !== me.gulping) {
            this.localFacing = me.facing
            this.localSpin = 0
        }
        this.sendKeyboardTurn(me.gulping, keyboardLoaded ? turnDirection : null)
        // A hard impact stun blocks prediction; ordinary contact and air pushes do not.
        const steer = this.introPlaying || (me.stunned && !me.capturedBy) || editing ? { x: 0, y: 0 } : this.steerVector(input, me, keyboardLoaded)
        this.sendSteer(steer)
        if (me.state !== 'alive') {
            this.controls?.clearShotGesture()
            this.aimedCaptive = ''
            this.predicted = { x: me.x, y: me.y }
            this.resetMotion()
            return
        }
        if (me.gulping !== this.aimedCaptive) {
            this.controls?.clearShotGesture()
            this.aimedCaptive = me.gulping
            this.sentAim = { x: 0, y: 0 } // a different captive cannot inherit the previous shot's aim
        }
        if (!this.predicted) this.predicted = { x: me.x, y: me.y }
        const recovering = me.sliding || me.recovering
        const disabled = me.stunned || me.flying || me.capturedBy
        // Use the same aim during normal movement and post-impact knockback.
        if (!disabled && (!recovering || me.gulping)) {
            const steering = Math.hypot(steer.x, steer.y)
            const stickAim = me.gulping
                ? this.controls?.loadedStickAim(steer, steering, this.facing, now, deltaTime) : null
            const direction = stickAim ?? (steering > 0.2 ? { x: steer.x / steering, y: steer.y / steering } : this.facing)
            if (!keyboardLoaded && !recovering) this.facing = direction
            if (!keyboardLoaded && !editing && !cancelled && (this.inhaleHeld || me.gulping)) {
                this.sendAim(direction, Boolean(me.gulping), now)
            }
            this.aim = direction
        }
        // A prepared shot remains usable during knockback once the brief stun ends.
        if ((me.gulping || me.mouth === 'critter') && !disabled && recovering) {
            for (const event of events) if (event === 'tap' || event === 'inhale') this.multiplayerManager?.sendMessage(event, {})
        }
        if (recovering || disabled) {
            // Shoved or knocked into a skid: go where the server says, no steering until you've recovered
            this.predicted = {
                x: this.predicted.x + (me.x - this.predicted.x) * 0.5,
                y: this.predicted.y + (me.y - this.predicted.y) * 0.5,
            }
            this.resetMotion()
            if (me.stunned) this.inhaleHeld = false
            return
        }

        for (const event of events) {
            if (event === 'inhale') {
                this.inhaleHeld = true
                this.sentAim = { x: 0, y: 0 }
                this.multiplayerManager?.sendMessage('inhale', {})
            } else if (event === 'tap') {
                // A quick tap, never an inhale: fires a captive, or spits a bomb
                this.multiplayerManager?.sendMessage('tap', {})
            } else if (event === 'exhale' && this.inhaleHeld) {
                // Let go: stop inhaling (someone caught stays inside; the next press fires them)
                this.inhaleHeld = false
                this.multiplayerManager?.sendMessage('exhale', {})
            } else if (event === 'cancel' && this.inhaleHeld) {
                // Cut short (slid off, Esc, a cancelled touch): stop inhaling, never a launch
                this.inhaleHeld = false
                this.multiplayerManager?.sendMessage('cancel', {})
            }
        }

        // Move exactly the way the server does
        const box = { x: this.predicted.x, y: this.predicted.y, width: me.width, height: me.height }
        // Facing, worked out like the server does: the aim while inhaling, else where you steer
        const intent = this.inhaleHeld || me.gulping ? this.aim : steer
        // A focused latch adds a little aim toward its target, as on the server (your turning does the rest)
        const latched = me.latchTarget && me.latchPull > 0 && me.inhaling ? this.multiplayerManager?.getState()?.players?.get(me.latchTarget) : null
        let aimed = intent
        if (latched) {
            const dx = latched.x + latched.width / 2 - (me.x + me.width / 2)
            const dy = latched.y + latched.height / 2 - (me.y + me.height / 2)
            const d = Math.max(1e-6, Math.hypot(dx, dy))
            aimed = { x: intent.x + (dx / d) * LATCH.ASSIST * me.latchPull, y: intent.y + (dy / d) * LATCH.ASSIST * me.latchPull }
        }
        const turn = keyboardLoaded
            ? loadedTurnStep(this.localFacing, this.localSpin, turnDirection, me.width, deltaTime)
            : turnStep(this.localFacing, this.localSpin, Math.hypot(aimed.x, aimed.y) > 0.25 ? Math.atan2(aimed.y, aimed.x) : null, me.width, Boolean(me.inhaling), deltaTime)
        this.localFacing = turn.facing
        this.localSpin = turn.spin
        if (keyboardLoaded) this.facing = { x: Math.cos(turn.facing), y: Math.sin(turn.facing) }
        this.predicted = this.movement.advance(this, state, me, box, steer, now, deltaTime)
    }

    /** Mirror ordinary server breath drain and refill, including the accepted puff's cost. */
    breathOf(inhaling: boolean, now: number, beamQuality = 0): Breath {
        // A step at most a quarter second long, so coming back to a paused tab does not empty (or fill) it at once
        const elapsed = Math.min(250, Math.max(0, now - this.staminaAt))
        this.staminaAt = now
        // (a clean focused beam uses less breath, then none, then slowly refills it: see game/airflow)
        this.stamina = Math.min(1, Math.max(0, this.stamina + (inhaling ? elapsed * breathRate(beamQuality, this.stamina) : elapsed / INHALE.REFILL_MS)))
        if (inhaling) return { phase: 'inhaling', left: this.stamina }
        if (this.stamina < 1) return { phase: 'recovering', back: this.stamina }
        return { phase: 'ready' }
    }

    /** The world is bigger than the screen, so the canvas takes all the space it has */
    wantsFullCanvas(): boolean {
        return true
    }

    render(timestamp: number): void {
        const { ctx, canvas } = this.game
        if (!ctx || !canvas) return
        if (performance.now() < this.freezeUntil) return
        const state = this.worldState()
        if (this.showingPreview) {
            this.arenaPreview ??= new ArenaPreview()
            this.lastView = this.arenaPreview.draw(ctx, canvas, timestamp, this.game.joinUI?.previewBounds(), this.game.joinUI?.previewEditing)
            return
        }
        this.arenaPreview = null
        if (!state || !state.worldWidth) {
            this.game.drawBackground(timestamp)
            this.relicTutorial?.suspend()
            drawMessage(this, ctx, canvas, this.status === 'closed' ? 'Practice paused' : this.status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…', this.isPractice ? 'Your private lesson' : 'Joining the arena')
            return
        }
        const localId = this.multiplayerManager?.localSessionId ?? null
        const me = localId ? state.players.get(localId) : undefined
        this.trackKnockout(me)
        this.trackEvents(state, localId, timestamp)
        const canvasBox = canvas.getBoundingClientRect(), safe = this.game.responsiveManager.safeArea
        this.cssScale = canvas.width / Math.max(1, canvasBox.width)
        for (const side of ['top', 'right', 'bottom', 'left'] as const) this.hudInsets[side] = safe[side] * this.cssScale
        this.controls?.setInsets(this.hudInsets)
        const haulingPractice = this.isPractice && state.practice?.lesson === 'asteroid' && ['hook', 'tow'].includes(state.practice.stage)
        if (this.isPractice) {
            this.weaponPlacement?.update(state, localId, false)
            if (!haulingPractice) this.game.practiceUI?.layout(canvasBox, safe, this.controls?.touchBounds() ?? [])
        }
        let view = this.camera.update(this, canvas, canvasBox, state, me, timestamp)
        if (!CAMERA.LOCKED && timestamp < this.shakeUntil) {
            const strength = ((this.shakeUntil - timestamp) / SHAKE_MS) * 8
            view.x += (Math.random() - 0.5) * 2 * strength
            view.y += (Math.random() - 0.5) * 2 * strength
        }
        const jolt = this.extraShake()
        if (!CAMERA.LOCKED) { view.x += jolt.x; view.y += jolt.y }
        // The locked camera keeps you exactly centred, so hits land as a brief zoom punch about the
        // view's centre instead of a sideways shake: the same world point stays under your creature.
        const kick = CAMERA.LOCKED ? this.zoomKick(timestamp) : 0
        if (kick > 0) view = { ...view, scale: view.scale * (1 + kick), width: view.width / (1 + kick), height: view.height / (1 + kick) }
        if (!CAMERA.LOCKED) view = constrainArenaView(view, state.worldWidth, state.worldHeight,
            me?.state === 'alive' ? { x: (this.predicted ?? me).x + me.width / 2, y: (this.predicted ?? me).y + me.height / 2, width: me.width } : undefined)
        if (haulingPractice && me) {
            const u = canvasBox.width / canvas.width
            const occupied = (x: number, y: number, radius: number) => ({
                left: canvasBox.left + (canvas.width / 2 + (x - radius - view.x) * view.scale) * u - 8,
                right: canvasBox.left + (canvas.width / 2 + (x + radius - view.x) * view.scale) * u + 8,
                top: canvasBox.top + (canvas.height / 2 + (y - radius - view.y) * view.scale) * u - 8,
                bottom: canvasBox.top + (canvas.height / 2 + (y + radius - view.y) * view.scale) * u + 8,
            })
            const position = this.predicted ?? me
            this.game.practiceUI?.layout(canvasBox, safe, this.controls?.touchBounds() ?? [], [
                occupied(position.x + me.width / 2, position.y + me.height / 2, me.width / 2),
                occupied(state.relic.x, state.relic.y, RELIC.RADIUS),
            ])
        }
        this.lastView = view
        this.controls?.beginTouchFrame(view, timestamp)
        const leaderId = this.leaderId(state)
        this.inGrace = state.shiftPhase === 'grace'

        drawArena(this, ctx, canvas, state, view, localId, leaderId, me, timestamp)

        // Screen-space overlays: hidden while the opening plays, then fading in
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        this.drawHurtFlash(ctx, canvas, timestamp)
        const chrome = document.querySelector<HTMLElement>(document.body.classList.contains('bar-hidden') ? '.bar-tab' : '.app-header')?.getBoundingClientRect()
        this.chromeBottom = chrome && chrome.width > 0 ? Math.max(this.hudInsets.top, (chrome.bottom - canvasBox.top) * this.cssScale) : this.hudInsets.top
        this.fadeHeader(canvas, chrome, canvasBox, me)
        this.chromeLeft = chrome && chrome.width > 0 ? (chrome.left - canvasBox.left) * this.cssScale : canvas.width
        const hud = this.isPractice ? 1 : this.runIntro(ctx, canvas, timestamp)
        this.weaponPlacement?.update(state, localId, hud <= 0 || !!this.relicCometAim?.isOpen)
        this.relicCometAim?.update(state, localId, Boolean(hud > 0 && me?.relicCometReady &&
            (!this.isPractice || state.practice.lesson === 'asteroid' && ['waiting', 'resolving'].includes(state.practice.phase)) &&
            me.state === 'alive' && !me.capturedBy && !me.flying && !me.stunned && !me.recovering &&
            !me.sliding && !me.spawnProtected && state.shiftPhase !== 'grace' &&
            !this.game.joinUI?.isOpen && !document.querySelector('.drawer.active')), this.worldNow(state, timestamp))
        this.relicTutorial?.update(state, localId, Boolean(hud > 0 && !this.relicCometAim?.isOpen &&
            !this.game.joinUI?.isOpen && !this.game.practiceUI?.modalOpen && !document.querySelector('.drawer.active')), timestamp, !!this.relicCometAim?.canLaunch)
        this.relicCometAim?.showLauncher(!this.isPractice && !this.relicTutorial?.teachesLaunch)
        if (this.relicTutorial?.needsLayout) {
            const map = minimapLayout(this, canvas, state), u = this.cssScale
            const obstacles = this.controls?.touchBounds() ?? []
            obstacles.push({ left: canvasBox.left + map.x / u, right: canvasBox.left + (map.x + map.width) / u,
                top: canvasBox.top + map.y / u, bottom: canvasBox.top + (map.y + map.height) / u + 40 })
            // Reserve the score/leaderboard lane, including the extra local row.
            obstacles.push({ left: canvasBox.left + safe.left, right: canvasBox.left + safe.left + (COMPACT.matches ? 152 : 220),
                top: canvasBox.top + safe.top, bottom: canvasBox.top + safe.top + (COMPACT.matches ? (canvasBox.height < 500 ? 100 : 160) : 200) })
            if (me) {
                const position = this.predicted ?? me
                const size = me.width * view.scale / u, radius = size / 2
                const x = canvasBox.left + canvasBox.width / 2 + (position.x + me.width / 2 - view.x) * view.scale / u
                const y = canvasBox.top + canvasBox.height / 2 + (position.y + me.height / 2 - view.y) * view.scale / u
                const fx = Math.cos(this.localFacing), fy = Math.sin(this.localFacing)
                for (const side of [-1, 1]) {
                    const ex = x + fx * radius * .42 - fy * radius * .36 * side
                    const ey = y + fy * radius * .42 + fx * radius * .36 * side
                    const eye = radius * .28 + 4
                    obstacles.push({ left: ex - eye, right: ex + eye, top: ey - eye, bottom: ey + eye })
                }
            }
            for (const selector of ['.relic-comet-ready:not([hidden])', '.weapon-place-button:not([hidden])', '.app-header', '.bar-tab']) {
                const box = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect()
                if (box?.width && box.height) obstacles.push(box)
            }
            this.relicTutorial.layout({ left: canvasBox.left + safe.left + 12, right: canvasBox.right - safe.right - 12,
                top: canvasBox.top + safe.top + 64, bottom: canvasBox.bottom - safe.bottom - 12 }, obstacles)
            if (!this.relicTutorial.visible && !this.isPractice) this.relicCometAim?.showLauncher(true)
        }
        this.trackWeapon(state, localId)
        if (hud > 0) {
            ctx.globalAlpha = hud
            if (!this.isPractice) {
                if (me && COMPACT.matches) drawTopBar(this, ctx, canvas, state, me)
                drawMinimap(this, ctx, canvas, state, view, localId, leaderId)
                drawCometInbound(this, ctx, canvas, state, timestamp)
                drawLeaderboard(this, ctx, canvas, state, localId, leaderId)
                drawNotices(this, ctx, canvas)
                drawShiftChip(this, ctx, canvas, state, timestamp)
                drawTrafficChip(this, ctx, canvas, state, timestamp)
                drawRoundClock(this, ctx, canvas, state, timestamp)
                drawBanner(this, ctx, canvas)
                drawCapturePrompt(this, ctx, canvas, state, me, timestamp)
                this.gemHint.observe(me)
                if (me && !this.banner?.onPhones && !this.showingPreview && me.state === 'alive' && !me.capturedBy && !me.flying && !me.gulping && me.launchSafeUntil <= this.worldNow(state, timestamp) && !this.game.joinUI?.isOpen)
                {
                    const at = this.predicted ?? me, obstacles = this.phoneObstacles(canvas)
                    const critter = me.breathingBlocked ? null : this.preyHint.pick(state, me, at.x + me.width / 2, at.y + me.height / 2, !!this.controls?.touchDevice, timestamp) ?? this.critterHint.pick(state, me, at.x + me.width / 2, at.y + me.height / 2, Math.max(view.width, view.height) / 2, !!this.controls?.touchDevice)
                    if (critter) drawHint(ctx, canvas, view, me, at, critter.target, critter.text, this.cssScale, timestamp, 1, obstacles)
                    else if (this.gemHint.active) this.gemHint.draw(ctx, canvas, view, state, me, at, this.cssScale, timestamp, 1, obstacles)
                }
            }
            const loaded = Boolean(me?.gulping)
            if (loaded && !this.wasLoaded) sound.play('ready')
            this.wasLoaded = loaded
            const holdingCritter = me?.mouth === 'critter'
            const desktop = window.matchMedia('(pointer: fine)').matches
            if (holdingCritter && !this.wasHoldingCritter && !this.taughtCritter && !this.isPractice) {
                this.taughtCritter = true
                this.spottedCritter = true
                if (!me?.spawnProtected) this.addNotice(desktop ? 'Caught a critter! Tap Space to spit it at a rival and knock gems loose.' : 'Caught a critter! Tap to spit it at a rival and knock gems loose.', true)
            }
            if (!this.spottedCritter && !this.isPractice && me?.state === 'alive' && !me.mouth && state && critterNear(state.critters, me, CRITTER_SPOT_RANGE)) {
                this.spottedCritter = true
                this.addNotice(desktop ? 'Wild critter! Walk into it holding Space to catch it.' : 'Wild critter! Walk into it holding INHALE to catch it.', true)
            }
            this.wasHoldingCritter = holdingCritter
            const captured = Boolean(me?.capturedBy || me?.gulping)
            const rushing = Boolean(me?.rushing)
            if (rushing && !this.wasRushing) sound.play('surge')
            this.wasRushing = rushing
            if (captured && !this.wasCaptured) { sound.play('capture'); buzz(me?.capturedBy ? [30, 30, 30] : 35); this.addShake(6) }
            this.wasCaptured = captured
            if (this.controls) {
                this.controls.holdSpits = !this.isPractice && state.roundsOn && me?.mouth === 'critter'
                this.controls.action = me?.capturedBy ? 'CAPTURED' : me?.gulping ? 'FIRE' : me?.breathingBlocked ? 'INJURED' : me?.mouth ? 'SPIT' : 'INHALE'
                this.controls.struggle = me?.capturedBy ? Number(me.struggle) || 0 : 0
                this.controls.puffCooldown = Math.max(0, ((me?.puffReadyAt ?? 0) - this.worldNow(state, timestamp)) / 1000)
                this.controls.puffNeedsBreath = this.stamina < EXHALE.BREATH_COST
                this.controls.simpleLabels = this.newcomer
                this.controls.observeInhale(!!me?.inhaling, !!me && me.state === 'alive' && !me.stunned && !me.flying && !me.capturedBy && !me.breathingBlocked && !this.introPlaying && !(this.isPractice && ['ready'].includes(state.practice?.phase ?? '')))
            }
            ctx.save()
            if (this.isPractice && ['ready'].includes(state.practice?.phase ?? '')) ctx.globalAlpha *= .4
            this.controls?.draw(ctx, timestamp, this.breath)
            ctx.restore()
            drawIncoming(this, ctx, canvas, state, me, timestamp)
            if (!this.relicCometAim?.isOpen) drawThreatChip(this, ctx, canvas, state, me, localId, (id, p) => visibleName(id, String(p.name ?? ''), false))
            if (!this.isPractice && !this.relicCometAim?.isOpen && !this.relicTutorial?.visible && me?.state === 'alive') {
                this.relicUnlock.draw(ctx, canvas, this, timestamp)
            }
            const roundResults = !this.isPractice && state.roundsOn && state.roundPhase === 'results'
            if (roundResults) drawRoundResults(this, ctx, canvas, state, timestamp, localId)
            else if (me && me.state !== 'alive') drawKnockedOut(this, ctx, canvas)
            // Joining partway through a round: say what this one is about, once
            if (!this.saidTwist && hud >= 1 && !this.isPractice && !roundResults && me?.state === 'alive' && !this.game.joinUI?.isOpen) {
                this.saidTwist = true
                if (state.roundTwist && !this.roundGo) this.roundGo = { round: state.roundNumber, twist: state.roundTwist, at: performance.now() }
            }
            if (!this.isPractice && !roundResults) drawRoundGo(this, ctx, canvas)
            ctx.globalAlpha = 1
        }
        ctx.restore()
    }

    /**
     * How far ahead (seconds) to draw traffic: to where it will be when a hop you make now
     * reaches the server, which is where the server judges hits. Traffic moves in straight
     * lines, so this is exact, and it also keeps it moving smoothly between updates.
     */
    trafficLead(timestamp: number): number {
        const state = this.worldState()
        if (!state || typeof state.time !== 'number' || !Number.isFinite(this.clockGap)) return 0
        const sinceTick = timestamp - (state.time + this.clockGap)
        const roundTrip = this.multiplayerManager?.roundTripMs ?? 0
        return Math.max(0, Math.min(MAX_TRAFFIC_LEAD, (sinceTick + roundTrip) / 1000))
    }

    /** Our best guess at the world's clock right now */
    worldNow(state: SyncedGameState, timestamp: number): number {
        return Number.isFinite(this.clockGap) ? timestamp - this.clockGap : state.time
    }

    /**
     * News from the arena. The screen keeps only what involves you; the rest goes
     * to the activity log, so nothing is hidden from anyone who looks for it.
     */
    private feedNotice(text: string, strong: boolean, involvesYou: boolean): void {
        // The screen's messages are about you; everyone else's news only goes to the activity log
        if (!involvesYou) { this.publishActivity(text); return }
        this.addNotice(text, strong)
    }

    private addNotice(text: string, strong = false, category?: 'weapon'): void {
        this.publishActivity(text)
        if (category) this.notices = this.notices.filter(notice => notice.category !== category)
        this.notices.push({ text, at: performance.now(), strong, category })
        if (this.notices.length > 3) this.notices.shift()
    }

    /** Another creature's name for a banner, with the family filter applied like its label */
    private shownName(id: string | undefined, fallback = 'someone'): string {
        return visibleName(id, String(this.multiplayerManager?.getState()?.players.get(id ?? '')?.name ?? fallback))
    }

    /** Your critter landed: say on whom and what it shook loose, long enough to read, and keep it in the activity log */
    private noteHit(name: string, gems: number, bonus: number): void {
        const count = gems || bonus, loose = `${count} ${count === 1 ? 'gem' : 'gems'} ${gems ? 'knocked loose' : 'to grab'}`
        this.banner = { title: `You hit ${name}!`, sub: count ? loose.toUpperCase() : 'NO GEMS TO DROP', at: performance.now(), onPhones: true, high: true, holdMs: 1200 }
        this.publishActivity(`You hit ${name}!${count ? ` ${loose}.` : ''}`)
    }

    /** "You" for your own player, their name for anyone else */
    private nameOf(id: string | undefined, name: string | undefined): string {
        return id && id === this.multiplayerManager?.localSessionId ? 'You' : String(name ?? 'Someone')
    }

    /** Local collection feedback uses the existing expiring notices, never a permanent weapon panel. */
    private trackWeapon(state: SyncedGameState, localId: string | null | undefined): void {
        allWeapons(state).forEach((w, index) => {
            const before = this.weaponSeen.get(index)
            this.weaponSeen.set(index, { owner: w.owner, phase: w.phase, progress: w.progress })
            if (!before || !localId || w.owner !== localId) return
            const name = weaponRecipe(w.kind).name
            if (w.phase === 'carried' && before.phase !== 'carried') {
                this.addNotice(`${name} assembled — choose a spot`, false, 'weapon')
                if (this.countsForStickers) this.stickers.noteWeaponBuilt()
            } else if (w.phase === 'charging' && before.phase === 'carried') {
                this.addNotice(`${name} deployed`, false, 'weapon')
            } else if (w.phase === 'parts') {
                const count = [1, 2, 4].filter(bit => (w.progress & bit) !== 0).length
                const previous = before.owner === localId ? [1, 2, 4].filter(bit => (before.progress & bit) !== 0).length : 0
                if (count > previous) this.addNotice(previous === 0 ? `${name}: ${count}/3 parts — radar linked` : `${name}: ${count}/3 parts`, false, 'weapon')
            }
        })
    }

    /** Someone knocked someone else into trouble: say who did it, with a big banner if it was you */
    private noteCombatReward(data: CombatRewardEvent): void {
        if (!data || !Number.isFinite(data.x + data.y + data.size) || !data.eventId || this.rewardSeen.has(data.eventId)) return
        this.rewardSeen.add(data.eventId)
        if (this.rewardSeen.size > 256) {
            const oldest = this.rewardSeen.values().next()
            if (!oldest.done) this.rewardSeen.delete(oldest.value)
        }
        this.rewardEffects.push({ ...data, at: performance.now() })
        if (this.rewardEffects.length > 24) this.rewardEffects.shift()
    }

    private stickerEarned = (sticker: Sticker): void => {
        if (!this.countsForStickers || this.disposed) return
        this.addNotice(`Sticker earned: ${sticker.icon} ${sticker.name}!`, true)
        sound.play('ready')
    }

    private noteCredit(data: CreditEvent): void {
        const localId = this.multiplayerManager?.localSessionId
        if (this.countsForStickers) this.stickers.noteCredit(data, localId, this.lastSizes)
        const targetIsYou = data?.targetId === localId
        const involvesYou = targetIsYou || data?.byId === localId
        const target = targetIsYou ? 'you' : String(data?.target ?? 'someone')
        const how = String(data?.how ?? '')
        // One knockout can arrive as two credits (the shot and the crash)
        if (targetIsYou && data?.byId && data.byId !== localId && (data.out || how === 'mouth' || how === 'drain' || how === 'blackhole') && performance.now() - this.rivalNotedAt > 800) {
            this.rivalNotedAt = performance.now()
            this.roundRivals.set(data.byId, (this.roundRivals.get(data.byId) ?? 0) + 1)
        }
        if (how === 'relicComet') {
            const source = data?.byId === localId ? 'Your comet' : `${this.nameOf(data?.byId, data?.by)}’s comet`
            this.feedNotice(`${source} hit ${target} · ${Number(data?.gems) || 0} gems spilled`, true, involvesYou)
            return
        }
        if (how === 'mouth') {
            if (targetIsYou) this.knockoutCause = { how, by: String(data?.by ?? 'Someone'), at: performance.now() }
            this.publishActivity(`${this.nameOf(data?.byId, data?.by)} finished ${target} at the mouth`)
            return
        }
        if (how === 'drain') {
            if (targetIsYou) this.knockoutCause = { how, by: String(data?.by ?? 'Someone'), at: performance.now() }
            this.feedNotice(`${this.nameOf(data?.byId, data?.by)} drained ${target} dry!`, true, involvesYou)
            return
        }
        if (how === 'blackhole') {
            if (targetIsYou) this.knockoutCause = { how, by: String(data?.by ?? 'Someone'), at: performance.now() }
            const x = Number(data?.x), y = Number(data?.y)
            if (Number.isFinite(x) && Number.isFinite(y) && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.bursts.push({ x, y, size: 100, color: '#d6a0ff', at: performance.now() })
            this.feedNotice(`${this.nameOf(data?.byId, data?.by)} fired ${target} into a black hole!`, true, involvesYou)
            return
        }
        if (how === 'burnup') {
            const x = Number(data?.x), y = Number(data?.y)
            if (Number.isFinite(x) && Number.isFinite(y) && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.bursts.push({ x, y, size: Number(data?.size) || 20, color: GOLD, at: performance.now() })
            if (targetIsYou) this.knockoutCause = { how, by: String(data?.by ?? 'Someone'), at: performance.now() }
            else this.feedNotice(`${target} burned up in flight!`, true, involvesYou)
            return
        }
        if (how === 'cannon') {
            // Spending the ammunition is not another target hit or a second knockout.
            if (!data?.projectileId) {
                if (targetIsYou && data?.out) {
                    // You were the cannonball: the card names the captor who fired you, then what you hit.
                    this.knockoutCause = { how: 'cannonImpact', by: String(data.by ?? 'Someone'), at: performance.now(),
                        surface: typeof data.surface === 'string' ? data.surface : undefined,
                        struck: data.struckName ? String(data.struckName) : undefined }
                }
                return
            }
            if (targetIsYou && data?.out) this.knockoutCause = { how: 'cannon', by: String(data?.by ?? 'Someone'), at: performance.now() }
            if (!data?.byId) return // nobody's shot: the knockout card says it all
            const shotByYou = data?.byId === localId
            const flownByYou = data?.projectileId === localId
            // The celebration belongs to the shooter. The creature that was fired is the victim, not the winner.
            if (shotByYou && !targetIsYou) this.banner = { title: `You ${data?.out ? 'knocked out' : 'hit'} ${this.shownName(data?.targetId, data?.target)}!`, sub: data?.out ? `+${Number(data?.earned) || 0} GEMS EARNED` : `${Number(data?.gems) || 0} GEMS KNOCKED LOOSE`, at: performance.now(), onPhones: !this.isPractice }
            else if (flownByYou) this.addNotice(`${String(data?.by ?? 'Someone')} fired you into ${target}`)
            else this.feedNotice(`${String(data?.by ?? 'Someone')} landed a cannonball hit on ${target}!`, false, involvesYou)
            return
        }
        if (how in WEAPON_RECIPES) {
            this.noteImpact(data)
            if (data?.glancing && !data?.out) {
                if (data?.byId === localId) this.publishActivity(`${weaponRecipe(how).name}: +${Number(data?.earned) || 0} gems · graze`)
                return
            }
            const weapon = weaponRecipe(how).name
            if (targetIsYou && data?.out) this.knockoutCause = { how, by: String(data?.by ?? 'Someone'), at: performance.now(), title: `Hit by ${String(data?.by ?? 'Someone')}’s ${weapon}` }
            if (data?.byId === localId) {
                this.banner = { title: `You ${data?.out ? 'knocked out' : 'hit'} ${this.shownName(data?.targetId, data?.target)}!`, sub: `${weapon} · +${Number(data?.earned) || 0} gems earned`.toUpperCase(), at: performance.now(), onPhones: !this.isPractice }
                this.publishActivity(`${weapon}: +${Number(data?.earned) || 0} gems${data?.out ? ' · knockout' : ''}`)
            }
            else this.feedNotice(`${this.nameOf(data?.byId, data?.by)} blasted ${target} with ${weapon}!`, data?.out === true, involvesYou)
            return
        }
        if (targetIsYou && how !== 'stole' && data?.out) {
            this.knockoutCause = { how, by: String(data?.by ?? 'Someone'), at: performance.now() }
        }
        // Nobody did it: the knockout card says what happened, and it's no news to anyone else
        if (!data?.byId) return
        const verb = how === 'stole' ? 'robbed' : how === 'turbine' ? 'fed' : how === 'bomb' ? 'blew up' : 'shoved'
        const where = how === 'stole' ? `of ${Number(data?.gems) || 0} gems` : how === 'turbine' ? 'to a turbine' : how === 'edge' ? 'off the edge' : how === 'traffic' ? 'into traffic' : ''
        if (data?.byId === localId) {
            const name = this.shownName(data?.targetId, data?.target)
            const title = how === 'stole' ? `You stole ${Number(data?.gems) || 0} gems from ${name}!` : how === 'turbine' ? `You fed ${name} to a turbine!` : how === 'bomb' ? `You blew up ${name}!` : `You wrecked ${name}!`
            const parts =
                how === 'stole' ? []
                : how === 'bomb' ? [data?.out ? 'knocked out' : `${Number(data?.gems) || 0} gems knocked loose`]
                : [where, data?.out ? 'knocked out' : '']
            this.banner = { title, sub: parts.filter(Boolean).join(' · ').toUpperCase(), at: performance.now(), onPhones: !this.isPractice }
            return
        }
        const out = how !== 'turbine' && data?.out ? (targetIsYou ? ' and knocked you out' : ' and knocked them out') : ''
        this.feedNotice(`${this.nameOf(data?.byId, data?.by)} ${verb} ${target}${where ? ' ' + where : ''}${out}!`, data?.out === true, involvesYou)
    }

    /** A pile of gems burst out somewhere: draw it, and shake the screen if it was big and close */
    private noteBurst(data: BurstEvent): void {
        const x = Number(data?.x)
        const y = Number(data?.y)
        const count = Number(data?.count) || 0
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        this.gemBursts.push({ x, y, count, at: performance.now() })
        if (this.gemBursts.length > 12) this.gemBursts.shift()
        const me = this.predicted
        if (me && count >= 6 && Math.hypot(me.x - x, me.y - y) < 700) this.addShake(Math.min(10, 2 + count * 0.3))
    }

    /** A bump connected: a shockwave, and a jolt for the two players involved */
    private noteImpact(data: ImpactEvent): void {
        const x = Number(data?.x)
        const y = Number(data?.y)
        const size = Number(data?.size) || 20
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        const cannon = data?.kind === 'cannon'
        const localId = this.multiplayerManager?.localSessionId
        const involved = data?.byId === localId || data?.targetId === localId || data?.projectileId === localId
        if (cannon) {
            this.cannonHits.push({ x, y, size, angle: Number(data.angle) || 0, lost: Number(data.gems) || 0, out: data.out === true, targetId: String(data.targetId), local: involved, at: performance.now() })
            if (this.cannonHits.length > 16) this.cannonHits.shift()
        } else this.impacts.push({ x, y, size: data?.glancing ? Math.min(32, size) : size, at: performance.now() })
        if (this.impacts.length > 12) this.impacts.shift()
        if (data?.glancing) return
        if (involved) {
            this.addShake(Math.min(9, 3 + size * 0.04))
            sound.play(cannon && Number(data.gems) > 0 ? data.out ? 'shatter' : 'cannon' : 'impact')
            // Your shot landing, or one landing on you, is the biggest moment in the game
            if (cannon && (data.byId === localId || data.targetId === localId)) this.slam(data.out === true)
            else if (data.kind === 'critter') buzz(25)
        }
    }

    private headerFaded = false
    /** Desktop: the top bar turns see-through while your creature is behind it, like the panels drawn on the canvas */
    private fadeHeader(canvas: HTMLCanvasElement, bar: DOMRect | undefined, box: DOMRect, me: SyncedPlayer | undefined): void {
        const u = this.cssScale
        const faded = !!bar && bar.width > 0 && !this.isPractice && panelFade(this, canvas, me, 'header',
            { x: (bar.left - box.left) * u, y: (bar.top - box.top) * u, width: bar.width * u, height: bar.height * u }).glass < .7
        if (faded === this.headerFaded) return
        this.headerFaded = faded
        document.body.classList.toggle('header-see-through', faded)
    }

    /** Where the score, leaderboard, map and round clock were last drawn */
    hudRects = new Map<string, HudRect>()

    /** Thumb controls and corner panels in canvas pixels, for text that must stay clear of them */
    phoneObstacles(canvas: HTMLCanvasElement): HudRect[] {
        const box = canvas.getBoundingClientRect(), u = canvas.width / Math.max(1, box.width)
        const thumbs = (this.controls?.touchBounds() ?? []).map(b => ({ x: (b.left - box.left) * u, y: (b.top - box.top) * u, width: (b.right - b.left) * u, height: (b.bottom - b.top) * u }))
        return COMPACT.matches ? [...thumbs, ...this.hudRects.values()] : thumbs
    }

    /** Someone wriggled out of a mouth: a pop at the captor, and a banner for whoever got away */
    private noteBreakout(data: BreakoutEvent): void {
        const localId = this.multiplayerManager?.localSessionId
        const x = Number(data?.x), y = Number(data?.y)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        this.bursts.push({ x, y, size: Number(data.size) || 40, color: '#9df5ff', at: performance.now() })
        if (data.id === localId) {
            this.banner = { title: 'You broke free!', sub: data.gems > 0 ? `${data.gems} GEMS SHAKEN LOOSE` : 'NOW RUN', at: performance.now(), onPhones: true }
            sound.play('parry')
            this.addShake(8)
        } else if (data.captorId === localId) {
            this.addNotice(`${data.name} broke free! Fire sooner next time.`, true)
            sound.play('hurt')
            this.addShake(6)
        }
    }

    private slam(knockout: boolean): void {
        buzz(knockout ? [60, 40, 90] : 55)
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const freeze = knockout ? KNOCKOUT_FREEZE_MS : HIT_FREEZE_MS
        this.freezeUntil = performance.now() + freeze
        this.bigHitAt = this.freezeUntil
    }

    private addShake(strength: number): void {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const now = performance.now()
        const current = now < this.hitShake.until ? this.hitShake.strength : 0
        this.hitShake = { until: now + 280, strength: Math.max(strength, current) }
    }

    /**
     * Zoom punch for the locked camera (a share of the view, 0 when idle). Hits on you punch harder
     * than bursts nearby; it rises at once and eases out, so it reads as impact, not as camera drift.
     */
    zoomKick(timestamp: number): number {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 0
        const now = performance.now()
        const burst = this.hitShake.until > now ? this.hitShake.strength * ZOOM_KICK_PER_SHAKE * ((this.hitShake.until - now) / 280) ** 2 : 0
        const hurt = this.shakeUntil > timestamp ? ZOOM_KICK_HURT * ((this.shakeUntil - timestamp) / SHAKE_MS) ** 2 : 0
        const big = now - this.bigHitAt
        const slam = big >= 0 && big < BIG_HIT_MS ? BIG_HIT_KICK * (1 - big / BIG_HIT_MS) ** 2 : 0
        return Math.max(slam, Math.min(ZOOM_KICK_MAX, Math.max(burst, hurt)))
    }

    /** A red edge glow for a moment after you're hit, so you know it was you even in a busy fight. */
    private drawHurtFlash(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, timestamp: number): void {
        const left = this.hurtFlashUntil - timestamp
        if (left <= 0 || this.isPractice) return
        const alpha = HURT_FLASH_ALPHA * (left / HURT_FLASH_MS)
        const w = canvas.width, h = canvas.height
        const glow = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .32, w / 2, h / 2, Math.hypot(w, h) / 2)
        glow.addColorStop(0, 'rgba(255, 70, 90, 0)')
        glow.addColorStop(1, `rgba(255, 70, 90, ${alpha.toFixed(3)})`)
        ctx.save()
        ctx.fillStyle = glow
        ctx.fillRect(0, 0, w, h)
        ctx.restore()
    }

    /** This frame's extra screen shake from bursts and hits */
    private extraShake(): { x: number; y: number } {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return { x: 0, y: 0 }
        const now = performance.now()
        const left = this.hitShake.until - now
        if (left <= 0) return { x: 0, y: 0 }
        const amount = this.hitShake.strength * (left / 280)
        return { x: Math.sin(now * 0.09) * amount, y: Math.cos(now * 0.13) * amount }
    }

    /** Where a player is drawn this frame (its center) */
    centerOf(id: string, player: SyncedPlayer): { x: number; y: number } {
        const at = this.drawnPositions.get(id) ?? player
        return { x: at.x + player.width / 2, y: at.y + player.height / 2 }
    }

    /** Whoever has the most gems (nobody, until someone has one) */
    private leaderId(state: SyncedGameState): string | null {
        let leader: string | null = null
        let most = 0
        state.players.forEach((player: SyncedPlayer, id: string) => {
            if (player.state === 'alive' && player.gems > most) {
                most = player.gems
                leader = id
            }
        })
        return leader
    }

    /** Spot hits and pickups by comparing each player with the last frame */
    private trackEvents(state: SyncedGameState, localId: string | null, timestamp: number): void {
        const seen = new Set<string>()
        state.players.forEach((player: SyncedPlayer, id: string) => {
            seen.add(id)
            const before = this.lastSeen.get(id)
            const alive = player.state === 'alive'
            if (before) {
                const hit = (player.recovering && !before.recovering) || (!alive && before.alive)
                if (hit) {
                    // Gold when gems burst out, red when it knocked them out
                    const color = alive ? GOLD : '#ff6b6b'
                    this.bursts.push({ x: before.cx, y: before.cy, size: player.width, color, at: timestamp })
                    if (id === localId) {
                        this.shakeUntil = timestamp + SHAKE_MS
                        this.hurtFlashUntil = timestamp + HURT_FLASH_MS
                        sound.play(alive ? 'hurt' : 'knockout')
                    }
                } else if (id === localId && player.gems > before.gems) {
                    sound.play('gem')
                    // Stealing: a "+1" for each gem coming in (head-on, whoever is winning the exchange); otherwise what you grabbed
                    const gained = player.gems - before.gems
                    // A long streak of pickups earns a chime and a ring (display only)
                    if (this.gemStreak.add(gained, timestamp) !== null) {
                        sound.play('streak')
                        this.gems.celebrate(id, timestamp)
                    }
                    if (player.stealingFrom && gained <= 6) for (let i = 0; i < gained; i++) this.pickups.push({ amount: 1, at: timestamp + i * 70 })
                    else this.pickups.push({ amount: gained, at: timestamp })
                } else if (id === localId && player.gems < before.gems && this.beingRobbed(state, id)) {
                    // Gems pulled out of you: a "-1" for each one, one after another
                    const lost = before.gems - player.gems
                    if (lost <= 6) for (let i = 0; i < lost; i++) this.pickups.push({ amount: -1, at: timestamp + i * 70 })
                    else this.pickups.push({ amount: -lost, at: timestamp })
                }
                // Every gem shows: the creature pops a little as each one comes in
                if (alive && player.gems > before.gems) {
                    // 2.5% a gem, adding to whatever pop is still settling, up to 5% (so a fast drain swells rather than vibrates)
                    const last = this.gemPops.get(id)
                    const left = last ? last.amount * Math.max(0, 1 - (timestamp - last.at) / 130) : 0
                    this.gemPops.set(id, { at: timestamp, amount: Math.min(0.05, left + 0.025 * (player.gems - before.gems)) })
                }
                if (player.sliding && !before.sliding) {
                    // Shoved: a small white ring, and a nudge of your screen if it's you
                    const cx = player.x + player.width / 2
                    const cy = player.y + player.height / 2
                    this.bursts.push({ x: cx, y: cy, size: player.width * 0.6, color: 'rgba(255, 255, 255, 0.9)', at: timestamp })
                    if (id === localId) this.shakeUntil = Math.max(this.shakeUntil, timestamp + SHAKE_MS / 2)
                }
            }
            this.lastSeen.set(id, {
                alive,
                recovering: player.recovering,
                sliding: player.sliding,
                gems: player.gems,
                cx: player.x + player.width / 2,
                cy: player.y + player.height / 2,
            })
        })
        for (const id of this.lastSeen.keys()) {
            if (!seen.has(id)) this.lastSeen.delete(id)
        }
    }

    /** Whether anyone is stealing gems from this player right now */
    private beingRobbed(state: SyncedGameState, id: string): boolean {
        let robbed = false
        state.players.forEach((other: SyncedPlayer) => {
            if (String(other.robbing ?? '').split(',').includes(id)) robbed = true
        })
        return robbed
    }

    /**
     * The opening over the arena (see drawIntro), once per page load, with nothing else on screen
     * and the controls off; returns how visible the HUD should be (it fades in after)
     */
    private runIntro(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, timestamp: number): number {
        if (this.introStart === null) {
            if (introPlayed) return 1
            introPlayed = true
            this.introStart = timestamp
            this.introSparks = makeIntroSparks()
            document.body.classList.add('intro-playing')
            // The header just went away on phones: let the canvas take the whole screen
            window.dispatchEvent(new Event('resize'))
        }
        const t = timestamp - this.introStart
        if (t < INTRO.MS) {
            drawIntro(ctx, canvas, t, this.introSparks)
            return 0
        }
        if (this.introSparks.length) {
            this.introSparks = []
            document.body.classList.remove('intro-playing')
        }
        return Math.min(1, (t - INTRO.MS) / INTRO.HUD_FADE_MS)
    }

    /** Whether the opening is still playing (the controls are off until it's done) */
    private get introPlaying(): boolean {
        if (this.isPractice) return false
        return this.introStart !== null && this.introSparks.length > 0
    }

    private trackKnockout(me: SyncedPlayer | undefined): void {
        if (me && !this.isPractice) this.lifeRecord.observe(me.state === 'alive', Number(me.gems) || 0, performance.now())
        if (me && this.countsForStickers) this.stickers.observe(me.state === 'alive', Number(me.gems) || 0, performance.now())
        if (me && me.state !== 'alive') {
            if (this.knockedOutAt === null) {
                this.knockedOutAt = performance.now()
                // The arena's natural pause: a quiet, once-per-visit pointer to the Android app (Android browsers only)
                // (never over a round's results, which put everyone out for an instant)
                if (!this.isPractice && !this.showingPreview && this.worldState()?.roundPhase !== 'results') this.appCard.knockedOut()
            }
        } else {
            if (this.knockedOutAt !== null) {
                this.camera.resetTracking()
                if (me) this.faceAsPlaced(me)
            }
            this.knockedOutAt = null
        }
    }

    /** You land facing somebody: keep the direction the arena gave you until you steer */
    private faceAsPlaced(me: SyncedPlayer): void {
        this.localFacing = me.facing
        this.localSpin = 0
        this.facing = { x: Math.cos(me.facing), y: Math.sin(me.facing) }
        this.aim = { ...this.facing }
    }

    postUpdate(): void {
        // The server decides hits; nothing to check here
    }

    reset(): void {
        // Nothing to reset: the world runs on the server
    }

    completeReset(): void {
        // Nothing to reset: the world runs on the server
    }

    dispose(): void {
        document.body.classList.remove('header-see-through')
        if (this.disposed) return
        this.appCard.dispose()
        this.cancelInput()
        clearIncoming(this)
        window.removeEventListener('blur', this.releaseControls)
        window.removeEventListener(VISIBILITY_CHANGED, this.clearNames)
        document.removeEventListener('visibilitychange', this.visibilityChanged)
        document.removeEventListener('focusin', this.textFocused)
        this.weaponPlacement?.dispose()
        this.relicCometAim?.dispose()
        this.relicTutorial?.dispose()
        if (!this.isPractice) {
            // Leaving public play ends that life, so a later arena (say, after a lesson) starts fresh.
            this.stickers.leave(performance.now())
            if (this.stickers.onEarn === this.stickerEarned) this.stickers.onEarn = null
        }
        this.disposed = true
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
        this.reconnectTimer = null
        this.multiplayerManager?.disconnect()
        this.multiplayerManager = null
        this.drawnPositions.clear()
        this.gems.clear()
        this.controls?.dispose()
        this.controls = null
        document.body.classList.remove('online-mode')
        const inputManager = this.game.inputManager
        if (inputManager) inputManager.swipesEnabled = true
        // Hand the header back to solo's scores
        this.game.uiManager?.updateScore(this.game.score)
        this.game.uiManager?.updateHighScore(this.game.highScore)
    }
}
