import { tierBuckets } from '../data';
import type { CosmicItem } from '../types';

/**
 * Fixed reel window. Only this many slots are ever mounted, so the reel never
 * renders the full 1,000+ item catalog.
 */
export const REEL_SLOT_COUNT = 32;
export const REEL_SLOT_WIDTH_PX = 104;
/**
 * Manual reel at base cadence: 780 ms, i.e. 62% of the 1250 ms gate cycle.
 *
 * This is a tuned constant, not an arbitrary one: at 780 ms the easing below
 * crosses the 32-slot strip's 31 dividers such that exactly **23** ticks survive
 * the 40 ms lead-in and 24 ms tail guard, which is the documented "23 rising
 * ticks" beat of a full spin. Changing this value changes the tick count.
 */
export const REEL_BASE_DURATION_MS = 780;
/** Manual reel once the cooldown is compressed; also the generic lower bound. */
export const REEL_MIN_DURATION_MS = 240;
/** "Fast spin" preference (spec §1.1 instant-skip): readable, but barely a spin. */
export const REEL_FAST_DURATION_MS = 200;
/** Auto-roll strip: short enough to keep up, long enough to still tick. */
export const REEL_AUTO_DURATION_MS = 280;
/**
 * The reel always finishes this long before the gate reopens, so the landed
 * result is readable and the button never unlocks mid-spin.
 */
export const REEL_SETTLE_BEAT_MS = 120;
export const REEL_MAX_TICKS = 24;
export const REEL_EASING = 'cubic-bezier(0.16, 0.84, 0.44, 1)';

const EASING_X1 = 0.16;
const EASING_Y1 = 0.84;
const EASING_X2 = 0.44;
const EASING_Y2 = 1;

const DECOYS_PER_TIER = 8;
const DECOY_STRIDE = 7;
const MIN_TICK_TIME_MS = 40;
const TICK_TAIL_GUARD_MS = 24;

function buildDecoyPool(): readonly CosmicItem[] {
  const pool: CosmicItem[] = [];

  for (const { items } of tierBuckets) {
    const step = Math.max(1, Math.floor(items.length / DECOYS_PER_TIER));
    let taken = 0;

    for (let index = 0; index < items.length && taken < DECOYS_PER_TIER; index += step) {
      pool.push(items[index]);
      taken += 1;
    }
  }

  return pool;
}

/**
 * Built once at module load (<= 40 entries), never per spin. Decoys are drawn
 * from this pool with a coprime stride so the reel looks varied without any
 * catalog scan inside the roll handler.
 */
export const REEL_DECOY_POOL = buildDecoyPool();

export interface ReelSlot {
  key: string;
  item: CosmicItem;
  isWinner: boolean;
}

export function buildReelSlots(
  winner: CosmicItem,
  slotCount = REEL_SLOT_COUNT,
  random: () => number = Math.random,
): ReelSlot[] {
  const decoyCount = Math.max(1, slotCount - 1);
  const poolSize = REEL_DECOY_POOL.length;
  const slots: ReelSlot[] = [];

  if (poolSize === 0) {
    slots.push({ key: `winner-${winner.id}`, item: winner, isWinner: true });
    return slots;
  }

  const start = Math.floor(random() * poolSize) % poolSize;

  for (let index = 0; index < decoyCount; index += 1) {
    const item = REEL_DECOY_POOL[(start + index * DECOY_STRIDE) % poolSize];
    slots.push({ key: `${index}-${item.id}`, item, isWinner: false });
  }

  slots.push({ key: `winner-${winner.id}`, item: winner, isWinner: true });

  return slots;
}

/** Distance the strip travels so the final (winner) slot lands on the pointer. */
export function getReelLandingOffsetPx(slotCount = REEL_SLOT_COUNT): number {
  return (slotCount - 0.5) * REEL_SLOT_WIDTH_PX;
}

export interface ReelTimingOptions {
  autoRoll: boolean;
  /** "Fast spin" preference: play the short strip instead of the full reel. */
  fastRoll?: boolean;
  cooldownMs: number;
}

/**
 * The reel always plays. It is the core feedback of a roll, not decoration, so
 * `prefers-reduced-motion` must not skip it (that preference only dampens the
 * shake/flash in CSS and freezes the rarity aura into a still glow). The
 * explicit FAST toggle does shorten it, because that is a deliberate player
 * choice, and auto-spin uses a short strip so it keeps up with the cadence.
 *
 * Invariant: `0 <= durationMs <= cooldownMs - REEL_SETTLE_BEAT_MS`. The strip
 * therefore always lands before the gate reopens, which keeps the reveal
 * readable and guarantees the button never unlocks while the reel is moving.
 */
export function getReelDurationMs({
  autoRoll,
  fastRoll = false,
  cooldownMs,
}: ReelTimingOptions): number {
  const budget = Math.max(0, cooldownMs - REEL_SETTLE_BEAT_MS);
  const target = autoRoll
    ? REEL_AUTO_DURATION_MS
    : fastRoll
      ? REEL_FAST_DURATION_MS
      : Math.min(
          REEL_BASE_DURATION_MS,
          Math.max(REEL_MIN_DURATION_MS, budget),
        );

  return Math.min(budget, target);
}

function cubicBezierAt(t: number, point1: number, point2: number): number {
  const inverse = 1 - t;
  return (
    3 * inverse * inverse * t * point1 +
    3 * inverse * t * t * point2 +
    t * t * t
  );
}

/**
 * Mirrors the CSS cubic-bezier used by the strip: returns the time fraction at
 * which the reel reaches `progress` (0-1) of its travel. Used only to schedule
 * <= REEL_MAX_TICKS pre-computed ticks, never inside a per-frame loop.
 */
function getTimeAtProgress(progress: number): number {
  let low = 0;
  let high = 1;
  let t = progress;

  // Solve y(t) = progress, then convert the bezier parameter to a CSS time
  // fraction through x(t). y(t) and x(t) are both monotonic for REEL_EASING,
  // and this only runs once per scheduled tick (<= 24 per spin).
  for (let iteration = 0; iteration < 14; iteration += 1) {
    if (cubicBezierAt(t, EASING_Y1, EASING_Y2) < progress) {
      low = t;
    } else {
      high = t;
    }

    t = (low + high) / 2;
  }

  return cubicBezierAt(t, EASING_X1, EASING_X2);
}

export interface ReelTick {
  atMs: number;
  progress: number;
}

export function getReelTicks(
  durationMs: number,
  slotCount = REEL_SLOT_COUNT,
): ReelTick[] {
  if (durationMs <= 0) {
    return [];
  }

  const crossings = Math.max(1, slotCount - 1);
  const ticks: ReelTick[] = [];

  for (let index = 1; index <= crossings; index += 1) {
    const progress = index / crossings;
    const atMs = getTimeAtProgress(progress) * durationMs;

    if (atMs < MIN_TICK_TIME_MS || atMs > durationMs - TICK_TAIL_GUARD_MS) {
      continue;
    }

    ticks.push({ atMs, progress });
  }

  if (ticks.length <= REEL_MAX_TICKS) {
    return ticks;
  }

  const step = Math.ceil(ticks.length / REEL_MAX_TICKS);
  const thinned = ticks.filter((_, index) => index % step === 0);
  const lastTick = ticks[ticks.length - 1];

  if (thinned[thinned.length - 1] !== lastTick) {
    thinned.push(lastTick);
  }

  return thinned;
}
