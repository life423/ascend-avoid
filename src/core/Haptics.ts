/** Short phone buzzes for the biggest moments. Does nothing where the device or browser has no vibration. */
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

export function buzz(pattern: number | number[]): void {
    if (reduced.matches || document.hidden || typeof navigator.vibrate !== 'function') return
    try { navigator.vibrate(pattern) } catch { /* optional */ }
}
