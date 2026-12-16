/// <reference types="vite/client" />

/** Shared client contracts and browser globals. Network types are generated in types/synced.ts. */

export interface GameObject {
    x: number
    y: number
    width: number
    height: number
    update(time: number, score: number, scalingInfo?: ScalingInfo): void
    render(ctx: CanvasRenderingContext2D, scalingInfo?: ScalingInfo | number): void
}

export interface InputState {
    up: boolean
    down: boolean
    left: boolean
    right: boolean
    restart?: boolean  // Made optional since many places don't provide it
    shoot?: boolean
    [key: string]: boolean | undefined
}

export interface ScalingInfo {
    scaleX?: number
    scaleY?: number
    offsetX?: number
    offsetY?: number
    canvasWidth?: number
    canvasHeight?: number
    baseWidth?: number
    baseHeight?: number
    devicePixelRatio?: number
    isDesktop?: boolean
    isMobile?: boolean
    isTablet?: boolean
    // Legacy support for existing code
    widthScale: number
    heightScale: number
    pixelRatio: number
    reducedResolution?: boolean
}

export interface PerformanceStats {
    fps?: number
    frameTime?: number
    averageFrameTime?: number
    memoryUsage?: number
    renderTime?: number
    updateTime?: number
    // Legacy support for existing code
    avgFrameTime: number
    maxFrameTime: number
    minFrameTime: number
    frameCount: number
}

declare global {
    interface Window {
        game?: import('./core/Game').default
        drawerUI?: import('./ui/DrawerUI').DrawerUI
    }
}
