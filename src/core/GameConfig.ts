import { DESKTOP_SETTINGS, GAME, KEYS, OBSTACLE, STATE } from '../../server/constants/gameConstants'

export type KeyMappings = Readonly<Record<keyof typeof KEYS, readonly string[]>>

/** Shared input and state names, plus sizing for the single-player fallback. */
export default class GameConfig {
    readonly STATE = STATE
    private readonly debug = new URLSearchParams(window.location.search).get('debug') === 'true'
    private isDesktop: boolean
    deviceTier?: string
    targetFPS?: number

    constructor({ isDesktop = false }: { isDesktop?: boolean } = {}) {
        this.isDesktop = isDesktop
    }

    setDesktopMode(isDesktop: boolean): void {
        this.isDesktop = isDesktop
    }

    getWinningLine(canvasHeight?: number, baseCanvasHeight?: number): number {
        const scale = canvasHeight && baseCanvasHeight ? canvasHeight / baseCanvasHeight : 1
        return GAME.WINNING_LINE * scale
    }

    getObstacleMinWidthRatio(): number {
        return this.isDesktop ? DESKTOP_SETTINGS.OBSTACLE_MIN_WIDTH_RATIO : OBSTACLE.MIN_WIDTH_RATIO
    }

    getObstacleMaxWidthRatio(): number {
        return this.isDesktop ? DESKTOP_SETTINGS.OBSTACLE_MAX_WIDTH_RATIO : OBSTACLE.MAX_WIDTH_RATIO
    }

    getMaxCars(): number { return GAME.MAX_OBSTACLES }
    isDebugEnabled(): boolean { return this.debug }
    getKeys(): KeyMappings { return KEYS }
}
