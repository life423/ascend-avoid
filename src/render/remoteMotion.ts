type Point = { x: number; y: number }
type Track = Point & { filter?: Point & { at: number } }

// Two successive 20 ms low-pass filters. Integrate both together so a patch
// changes speed gradually and the response time is independent of display Hz.
export function followRemote(drawn: Track, target: Point, now: number): void {
    const mid = drawn.filter ??= { x: drawn.x, y: drawn.y, at: now }
    const dt = Math.max(0, now - mid.at) / 20
    const decay = Math.exp(-dt)
    drawn.x = target.x + (drawn.x - target.x + dt * (mid.x - target.x)) * decay
    drawn.y = target.y + (drawn.y - target.y + dt * (mid.y - target.y)) * decay
    mid.x = target.x + (mid.x - target.x) * decay
    mid.y = target.y + (mid.y - target.y) * decay
    mid.at = now
}
