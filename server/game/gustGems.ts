import { EXHALE } from '../constants/gameConstants.js';
import { GEMS } from '../constants/world.js';

/**
 * Gems a puff or gust knocks loose from a creature it shoves. One rule for every creature: a share
 * of what the target holds, within a small floor and ceiling, never taking it below the knockout
 * line. Small creatures gain the most from it, because a giant carries far more to shake loose.
 */
export function gustGemsLoose(targetGems: number): number {
  const spare = Math.floor(targetGems) - GEMS.SURVIVE_AT;
  if (spare <= 0) return 0;
  const share = Math.ceil(targetGems * EXHALE.GEM_LOOSE_SHARE);
  return Math.min(spare, EXHALE.GEM_LOOSE_MAX, Math.max(EXHALE.GEM_LOOSE_MIN, share));
}
