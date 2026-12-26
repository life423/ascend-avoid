import type { SyncedPinwheel } from '../types/synced';
import { SHOCKWAVE } from '../../server/constants/gameConstants';
import { ownershipStroke, WEAPON_OWNERSHIP } from './weaponOwnership';
import { drawWeaponBody, drawWeaponGloss } from './weaponArt';
import { pulsarHeading, pulsarRadius } from '../../server/game/pulsar';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** A braced forward emitter releases a crescent, then rotates independently of the traveling front. */
export function drawPulsarArray(ctx: CanvasRenderingContext2D, w: SyncedPinwheel, now: number, own: boolean, unit: number, bodyVisible: boolean, waveVisible: boolean): void {
    const windup = w.phase === 'active' ? Math.max(0, Math.min(1, 1 - (w.beatAt - now) / SHOCKWAVE.WINDUP_MS)) : 0;
    const age = now - w.pulseAt;
    if (waveVisible) {
        const progress = Math.min(1, age / SHOCKWAVE.WAVE_MS), radius = pulsarRadius(age);
        const alpha = age <= SHOCKWAVE.WAVE_MS ? .6 + .4 * (1 - progress) : .6 * (1 - (age - SHOCKWAVE.WAVE_MS) / SHOCKWAVE.FADE_MS);
        const start = w.pulseFacing - SHOCKWAVE.HALF_ARC, end = w.pulseFacing + SHOCKWAVE.HALF_ARC;
        ctx.save(); ctx.translate(w.pulseX - w.x, w.pulseY - w.y); ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(206, 101, 255, ${alpha * .25})`; ctx.lineWidth = 18;
        ctx.beginPath(); ctx.arc(0, 0, radius, start, end); ctx.stroke();
        ctx.save(); ctx.globalAlpha = age <= SHOCKWAVE.WAVE_MS ? 1 : alpha;
        ctx.beginPath(); ctx.arc(0, 0, radius, start, end);
        ownershipStroke(ctx, own ? WEAPON_OWNERSHIP.mint : WEAPON_OWNERSHIP.hostile, 2.5 * unit, unit);
        ctx.restore();
        ctx.strokeStyle = own ? `rgba(128,255,241,${alpha * .65})` : `rgba(241,211,255,${alpha * .65})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, Math.max(36, radius - 12), start + .05, end - .05); ctx.stroke();
        for (let i = 0; i <= 6; i++) {
            const a = start + (end - start) * i / 6; ctx.save(); ctx.rotate(a); ctx.fillStyle = `rgba(244,199,255,${alpha})`;
            ctx.fillRect(radius - 5, -1.5, 10, 3); ctx.restore();
        }
        ctx.restore();
    }
    if (!bodyVisible) return;
    ctx.save(); ctx.rotate(w.phase === 'active' ? pulsarHeading(w, now) : w.angle);
    const recoil = w.pulseAt > 0 && age >= 0 && age < SHOCKWAVE.FOLLOW_THROUGH_MS && !reducedMotion.matches
        ? Math.sin(Math.PI * age / SHOCKWAVE.FOLLOW_THROUGH_MS) * 7 : 0;
    ctx.translate(-recoil, 0);
    // Two forward claws make orientation readable without a target ray, and close as the beat winds up.
    for (const side of [-1, 1]) {
        ctx.save(); ctx.translate(0, side * (25 - windup * 5)); ctx.scale(1, side); drawWeaponBody(ctx, 'pulsar-claw'); ctx.restore();
    }
    drawWeaponBody(ctx, 'pulsar');
    ctx.fillStyle = `rgba(255,235,255,${.35 + .65 * windup})`;
    ctx.beginPath(); ctx.ellipse(27, 0, 9 + windup * 7, 8 + windup * 4, 0, 0, Math.PI * 2); ctx.fill();
    if (windup > 0) {
        ctx.strokeStyle = own ? WEAPON_OWNERSHIP.mint : WEAPON_OWNERSHIP.hostile; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(27, 0, 13 + windup * 4, -SHOCKWAVE.HALF_ARC, SHOCKWAVE.HALF_ARC); ownershipStroke(ctx, own ? WEAPON_OWNERSHIP.mint : WEAPON_OWNERSHIP.hostile, 1.5 * unit, unit);
    }
    ctx.restore();
    drawWeaponGloss(ctx, 26);
}
