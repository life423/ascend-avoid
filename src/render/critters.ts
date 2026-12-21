/** Placeholder look for wild critters until the critter sprites land: a small round body, ears and eyes */
export const CRITTER_COLORS = ['#ff9fb2', '#9be7ff', '#b8f28b', '#ffd27a', '#c9a7ff', '#ffb38a'] as const

export function drawCritter(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kind: number,
    facing: number, flying: boolean, timestamp: number): void {
    const color = CRITTER_COLORS[((kind % CRITTER_COLORS.length) + CRITTER_COLORS.length) % CRITTER_COLORS.length]
    // A little hop while wandering; a straight streak while flying
    const hop = flying ? 0 : Math.abs(Math.sin(timestamp / 140 + kind)) * r * 0.25
    const cy = y - hop
    ctx.save()
    if (flying) {
        ctx.strokeStyle = color
        ctx.globalAlpha = 0.35
        ctx.lineWidth = r * 1.2
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x - Math.cos(facing) * r * 3, cy - Math.sin(facing) * r * 3)
        ctx.lineTo(x, cy)
        ctx.stroke()
        ctx.globalAlpha = 1
    }
    // Ears
    ctx.fillStyle = color
    for (const side of [-1, 1]) {
        const a = -Math.PI / 2 + side * 0.55
        ctx.beginPath()
        ctx.arc(x + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85, r * 0.38, 0, Math.PI * 2)
        ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(x, cy, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(10, 14, 26, 0.55)'
    ctx.lineWidth = Math.max(1, r * 0.14)
    ctx.stroke()
    // Eyes look where it's heading; dizzy crosses while flying
    const lx = Math.cos(facing) * r * 0.18, ly = Math.sin(facing) * r * 0.18
    for (const side of [-1, 1]) {
        const ex = x + side * r * 0.36 + lx, ey = cy - r * 0.08 + ly
        if (flying) {
            ctx.strokeStyle = '#151a2b'
            ctx.lineWidth = Math.max(1, r * 0.13)
            const s = r * 0.16
            ctx.beginPath()
            ctx.moveTo(ex - s, ey - s); ctx.lineTo(ex + s, ey + s)
            ctx.moveTo(ex + s, ey - s); ctx.lineTo(ex - s, ey + s)
            ctx.stroke()
        } else {
            ctx.fillStyle = '#151a2b'
            ctx.beginPath()
            ctx.arc(ex, ey, r * 0.17, 0, Math.PI * 2)
            ctx.fill()
        }
    }
    ctx.restore()
}
