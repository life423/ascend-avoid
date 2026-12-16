const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent

// Keep the Canvas 2D work bounded on the Android Firefox rendering path.
export const ANDROID_FIREFOX_RENDERING = /Android/.test(userAgent) && /Firefox\//.test(userAgent)

/** The game and sprite atlases require a working 2D canvas. */
export function requireContext2D(canvas: HTMLCanvasElement, options?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
    const context = canvas.getContext('2d', options)
    if (!context) throw new Error('2D canvas is unavailable')
    return context
}
