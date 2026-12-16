import type { PerformanceStats, ScalingInfo } from '../types'

// Import player and background entities
import Background from '../entities/Background'
import Player from '../entities/Player'
import ResponsiveManager from '../managers/ResponsiveManager'
import TouchControls from '../ui/TouchControls'
import { ANDROID_FIREFOX_RENDERING } from '../render/browserRendering'
import ParticleSystem from '../entities/ParticleSystem'
import InputManager from '../managers/InputManager'
import ObstacleManager from '../managers/ObstacleManager'
import UIManager from '../managers/UIManager'
import GameConfig from './GameConfig'

import { PracticeUI } from '../practice/PracticeUI'
import type { PracticeLesson } from '../../server/practice/definitions'
import { MultiplayerMode } from '../modes/MultiplayerMode'
import { SinglePlayerMode } from '../modes/SinglePlayerMode'
import { JoinUI } from '../ui/JoinUI'
import { requestedArenaRoom } from '../network/arenaLink'

export default class Game {
    // Canvas and rendering context
    canvas: HTMLCanvasElement
    ctx: CanvasRenderingContext2D
    responsiveManager!: ResponsiveManager

    // UI elements
    scoreElement: HTMLElement | null
    highScoreElement: HTMLElement | null

    // Game state
    score: number
    highScore: number
    gameState: string
    private frameRequest = 0
    lastFrameTime: number
    isDesktop: boolean

    // Core components
    config: GameConfig
    player!: Player
    background!: Background
    touchControls!: TouchControls
    practiceUI: PracticeUI | null = null
    joinUI: JoinUI | null = null
    private modeGeneration = 0
    currentGameMode: MultiplayerMode | SinglePlayerMode | null

    // Manager components
    inputManager: InputManager | null
    obstacleManager: ObstacleManager | null
    uiManager: UIManager | null
    particleSystem: ParticleSystem | null

    // Responsive scaling info
    scalingInfo: ScalingInfo

    // Performance monitoring
    frameTimes: number[]
    frameTimeIndex: number
    frameTimeWindow: number
    performanceStats: PerformanceStats

    /**
     * Creates a new Game instance
     */
    constructor() {
        const canvas = document.querySelector<HTMLCanvasElement>('.game-canvas, #gameCanvas')
        if (!canvas) throw new Error('Game canvas is missing')
        this.canvas = canvas
        const context = canvas.getContext('2d', ANDROID_FIREFOX_RENDERING
            ? { alpha: false, willReadFrequently: true }
            : { alpha: false })
        if (!context) throw new Error('2D canvas is unavailable')
        this.ctx = context

        this.scoreElement = document.querySelector(
            '.score-value.current-score'
        )
        this.highScoreElement = document.querySelector(
            '.score-value.high-score'
        )

        // Game state
        this.score = 0
        this.highScore = 0
        this.lastFrameTime = 0
        this.currentGameMode = null

        // Performance monitoring
        this.frameTimes = []
        this.frameTimeIndex = 0
        this.frameTimeWindow = 60 // Store last 60 frames for analysis
        this.performanceStats = {
            avgFrameTime: 0,
            maxFrameTime: 0,
            minFrameTime: Infinity,
            frameCount: 0,
        }

        // Device detection now handled by ResponsiveManager
        // Default to desktop for initial rendering before ResponsiveManager initializes
        this.isDesktop = window.matchMedia('(min-width: 1200px)').matches

        // Create configuration with platform detection
        this.config = new GameConfig({
            isDesktop: this.isDesktop,
        })

        // Set initial game state
        this.gameState = this.config.STATE.READY

        // Initialize managers
        this.inputManager = null
        this.obstacleManager = null
        this.uiManager = null

        // Game scaling information
        this.scalingInfo = {
            widthScale: 1,
            heightScale: 1,
            pixelRatio: 1,
            reducedResolution: false,
        }

        this.particleSystem = null

        // Initialize game
        this.init()
    }

    /**
     * Initialize the game and all its components
     */
    async init(): Promise<void> {

        // Create UI manager
        this.uiManager = new UIManager({
            scoreElement: this.scoreElement || document.createElement('div'),
            highScoreElement:
                this.highScoreElement || document.createElement('div'),
            config: this.config,
        })

        // Show loading screen while we set up
        this.uiManager.showLoading('Starting game...')

        // Initialize the responsive manager
        this.responsiveManager = new ResponsiveManager(this)
        this.responsiveManager.init(this.canvas)

        // Get the scaling info from the responsive manager
        this.scalingInfo = this.responsiveManager.getScalingInfo()

        // Set callback for resize events
        this.responsiveManager.onResize = this.onResize.bind(this)

        // Create background
        this.background = new Background(this.canvas)

        // Create player
        this.player = new Player(this.canvas)

        // Initialize particle system
        this.particleSystem = new ParticleSystem({
            canvas: this.canvas,
            poolSize: 200,
            maxParticles: 500,
        })

        // Initialize obstacle manager
        this.obstacleManager = new ObstacleManager({
            canvas: this.canvas,
            config: this.config,
        })
        this.obstacleManager.initialize()

        // Initialize input manager
        this.inputManager = new InputManager({
            keyMappings: this.config.getKeys(),
        })

        // Listen for restart events from input manager
        document.addEventListener(
            'game:restart',
            this.handleRestartEvent
        )

        // Set up touch controls if needed
        this.setupTouchControls()

        this.practiceUI = new PracticeUI(
            (lesson, sequence = false) => {
                const mode = this.currentGameMode
                if (mode instanceof MultiplayerMode && mode.isPractice && mode.multiplayerManager?.isConnected()) {
                    mode.cancelInput(); mode.multiplayerManager.sendMessage(sequence ? 'practice:start' : 'practice:lesson', { lesson })
                } else void this.initializeGameMode('practice', lesson, sequence)
            },
            () => { void this.initializeGameMode('multiplayer') },
            (type, data) => { if (this.currentGameMode instanceof MultiplayerMode) this.currentGameMode.multiplayerManager?.sendMessage(type, data) },
            preserveMovement => { if (this.currentGameMode instanceof MultiplayerMode) this.currentGameMode.cancelInput(preserveMovement) }
        )

        await this.initializeGameMode('preview')
        const offerTutorial = this.practiceUI.offerAtJoin()
        this.joinUI = new JoinUI(async destination => {
            if (destination === 'tutorial') {
                await this.initializeGameMode('practice', 'basics', true)
                const mode = this.currentGameMode
                if (mode instanceof MultiplayerMode && mode.isPractice && await mode.multiplayerManager?.connect()) {
                    this.practiceUI?.begin('basics')
                    return true
                }
                await this.initializeGameMode('preview')
                return false
            }
            const mode = this.currentGameMode
            if (!(mode instanceof MultiplayerMode) || !await mode.multiplayerManager?.joinArena()) return false
            mode.cancelInput()
            if (offerTutorial) this.practiceUI?.skipJoinTutorial()
            return true
        })
        this.joinUI.open(!offerTutorial)

        // Hide loading screen
        this.uiManager.hideLoading()

        // Set game state to playing
        this.gameState = this.config.STATE.PLAYING

        // Start game loop
        this.frameRequest = requestAnimationFrame(this.gameLoop)
    }

    /**
     * Initialize the specified game mode
     * @param mode - The mode to initialize
     * @returns A promise that resolves when the mode is initialized
     */
    async initializeGameMode(
        mode: 'singlePlayer' | 'multiplayer' | 'practice' | 'preview', lesson: PracticeLesson = 'basics', sequence = false
    ): Promise<void> {
        const generation = ++this.modeGeneration
        // Clean up any existing game mode
        if (this.currentGameMode) {
            this.currentGameMode.dispose()
            this.currentGameMode = null
        }

        try {
            // Create the appropriate game mode directly
            switch (mode) {
                case 'practice':
                    this.currentGameMode = new MultiplayerMode(this, { kind: 'practice', lesson, sequence, token: Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('') })
                    break
                case 'multiplayer':
                    this.currentGameMode = new MultiplayerMode(this)
                    break
                case 'preview':
                    this.currentGameMode = new MultiplayerMode(this, { kind: 'play', preview: true, roomId: requestedArenaRoom() })
                    break

                case 'singlePlayer':
                default:
                    this.currentGameMode = new SinglePlayerMode(this)
                    break
            }

            // Initialize the game mode
            const initializing = this.currentGameMode
            await initializing.initialize()
            if (generation !== this.modeGeneration) { initializing.dispose(); return }
            // The online world fills the page; solo keeps its shape
            this.responsiveManager?.handleResize()
        } catch (error) {
            if (generation !== this.modeGeneration) return
            console.error(`Failed to initialize game mode ${mode}:`, error)
            // Fallback to single player mode if multiplayer fails
            if (mode === 'multiplayer') {
                return this.initializeGameMode('singlePlayer')
            }
            throw error
        }
    }

    /**
     * Callback for when canvas or window size changes
     * Called when the window is resized or orientation changes
     */
    onResize(
        _widthScale?: number,
        _heightScale?: number,
        _isDesktop?: boolean
    ): void {
        // Get updated scaling info from responsive manager
        this.scalingInfo = this.responsiveManager.getScalingInfo()

        // Update device detection
        this.isDesktop = window.innerWidth >= 1024

        // Update game config with new device info
        this.config.setDesktopMode(this.isDesktop)

        // Update game elements with new dimensions
        if (this.player) {
            this.player.resetPosition()
        }

        if (this.background) {
            this.background.resize()
        }

        if (this.obstacleManager) {
            // Update obstacles
            const obstacles = this.obstacleManager.getObstacles()
            for (const obstacle of obstacles) {
                obstacle.calculateHeight()
            }
        }

    }

    /**
     * Set up touch controls for mobile screens
     * Always creates touch controls for small screens
     */
    setupTouchControls(): void {
        // Always create touch controls - they will be shown/hidden based on screen size
        this.touchControls = new TouchControls(this)

        // Check screen size to determine if controls should be shown
        const isSmallScreen = window.innerWidth < 768
        const isLargeDisplay =
            document.body.classList.contains('desktop-layout') ||
            document.body.classList.contains('large-screen')

        // Only show on small screens not in desktop mode
        if (isSmallScreen && !isLargeDisplay) {
            this.touchControls.show()
        }

        // Register touch buttons with input manager
        if (this.inputManager && this.touchControls.buttonElements) {
            for (const [direction, button] of Object.entries(
                this.touchControls.buttonElements
            )) {
                if (button) {
                    this.inputManager.registerTouchButton(
                        button as HTMLElement,
                        direction
                    )
                }
            }
        }

        // Set up canvas touch events
        if (this.inputManager) {
            this.inputManager.setupTouchControls(this.canvas)
        }
    }

    /**
     * Handle restart event from input manager
     * Can be triggered by keyboard or touch controls
     */
    private readonly handleRestartEvent = (): void => {
        // Only handle restart events in specific states
        if (this.gameState === this.config.STATE.GAME_OVER) {
            // Complete reset from game over state
            this.currentGameMode?.completeReset()
        } else if (this.gameState === this.config.STATE.PLAYING) {
            // In playing state, just reset positions but continue playing
            this.resetGame()
        }

        // Trigger any UI updates needed
        if (this.uiManager) {
            this.uiManager.hideGameOver() // Hide game over UI if visible
        }
    }

    /**
     * Main game loop
     * @param timestamp - Current animation timestamp
     */
    private readonly gameLoop = (timestamp: number): void => {
        // Performance measurement - start time
        const frameStartTime = performance.now()

        // Request next frame first to ensure smooth animation
        this.frameRequest = requestAnimationFrame(this.gameLoop)

        // Calculate delta time (in seconds) with capping to prevent physics issues
        // when tab becomes active again after being inactive
        let deltaTime = 0
        if (this.lastFrameTime !== 0) {
            deltaTime = (timestamp - this.lastFrameTime) / 1000

            // Cap deltaTime to prevent large jumps
            // This prevents objects from "teleporting" if the game is inactive
            deltaTime = Math.min(deltaTime, 0.1)
        }

        this.lastFrameTime = timestamp

        try {
            // Skip updates if game is paused or in game over state
            if (this.gameState !== this.config.STATE.PLAYING) {
                // Just render the current state without updating
                this.render(timestamp)
                // Performance tracking - measure render-only time
                this.trackFrameTime(performance.now() - frameStartTime)
                return
            }

            // Get current input state
            const inputState = this.inputManager
                ? this.inputManager.getInputState()
                : { up: false, down: false, left: false, right: false }

            // 1. Update phase - delegate to current game mode
            if (this.currentGameMode) {
                this.currentGameMode.update(inputState, deltaTime, timestamp)
            }

            // 2. Update common systems (particles, etc)
            this.particleSystem?.update(deltaTime)

            // 3. Render phase
            this.render(timestamp)

            // 4. Post-update phase (check win/lose conditions)
            this.currentGameMode?.postUpdate()

            // Performance tracking - measure full frame time
            this.trackFrameTime(performance.now() - frameStartTime)
        } catch (error) {
            console.error('Error in game loop:', error)
        }
    }

    /**
     * Track frame time for performance monitoring
     * @param frameTime - Time taken to process this frame in ms
     */
    trackFrameTime(frameTime: number): void {
        // Store frame time in circular buffer
        this.frameTimes[this.frameTimeIndex] = frameTime
        this.frameTimeIndex = (this.frameTimeIndex + 1) % this.frameTimeWindow

        // Update performance stats every 60 frames
        this.performanceStats.frameCount++
        if (this.performanceStats.frameCount % 60 === 0) {
            // Calculate stats from the frame time buffer
            let sum = 0
            let max = 0
            let min = Infinity

            for (let i = 0; i < this.frameTimes.length; i++) {
                const time = this.frameTimes[i] || 0
                sum += time
                max = Math.max(max, time)
                if (time > 0) {
                    // Only consider valid times for minimum
                    min = Math.min(min, time)
                }
            }

            // Update stats
            const validTimes = this.frameTimes.filter(t => t > 0)
            this.performanceStats.avgFrameTime = sum / (validTimes.length || 1)
            this.performanceStats.maxFrameTime = max
            this.performanceStats.minFrameTime = min === Infinity ? 0 : min

            // Log stats if debug mode is enabled
            if (this.config.isDebugEnabled()) {
                console.log(
                    `Performance: avg=${this.performanceStats.avgFrameTime.toFixed(
                        2
                    )}ms, ` +
                        `min=${this.performanceStats.minFrameTime.toFixed(
                            2
                        )}ms, ` +
                        `max=${this.performanceStats.maxFrameTime.toFixed(2)}ms`
                )
            }
        }
    }

    /**
     * Render the game
     * @param timestamp - Current animation timestamp
     */
    render(timestamp: number): void {
        try {
            this.background.update(timestamp)
        } catch (error) {
            console.error('Error updating background:', error)
            this.ctx.fillStyle = '#0a192f'
            this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
        }

        this.currentGameMode?.render(timestamp)
    }

    resetGame(): void {
        this.currentGameMode?.reset()
    }
    /**
     * Draw debug information
     * @param timestamp - Current animation timestamp
     */
    drawDebugInfo(_timestamp: number): void {
        this.ctx.save()
        this.ctx.fillStyle = '#ffffff'
        this.ctx.font = '12px monospace'
        this.ctx.textAlign = 'left'

        const debugLines = [
            `FPS: ${Math.round(
                1000 / (this.performanceStats.avgFrameTime || 16)
            )}`,
            `Frame Time: ${this.performanceStats.avgFrameTime.toFixed(2)}ms`,
            `Scale: ${this.scalingInfo.widthScale.toFixed(
                2
            )}x${this.scalingInfo.heightScale.toFixed(2)}`,
            `Canvas: ${this.canvas.width}x${this.canvas.height}`,
            `Player: (${this.player?.x.toFixed(0)}, ${this.player?.y.toFixed(
                0
            )})`,
            `Game State: ${this.gameState}`,
            `Obstacles: ${this.obstacleManager?.getObstacles().length || 0}`,
            `Particles: ${
                this.particleSystem?.getStats().activeParticles || 0
            }`,
        ]

        debugLines.forEach((line, index) => {
            this.ctx.fillText(line, 10, 20 + index * 15)
        })

        this.ctx.restore()
    }

    /**
     * Clean up resources when game is destroyed
     */
    dispose(): void {
        cancelAnimationFrame(this.frameRequest)
        // Remove event listeners
        document.removeEventListener(
            'game:restart',
            this.handleRestartEvent
        )

        // Clean up game mode
        if (this.currentGameMode) {
            this.currentGameMode.dispose()
            this.currentGameMode = null
        }

        // Clean up managers
        if (this.responsiveManager) {
            this.responsiveManager.dispose()
        }

        this.touchControls?.dispose()
        this.inputManager?.dispose()
        this.uiManager?.dispose()
    }
}
