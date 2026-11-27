import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { TierId } from '../../types';
import { getTierStyle } from './tierStyle';

interface RarityAuraProps {
  tierId: TierId;
  /**
   * Element the glow must stay centred on (the reveal card). The card is
   * auto-height and sits well above the middle of its container — a toolbar sits
   * above it and the roll controls, salvage select and pity counters sit below —
   * so centring the stack on the viewport leaves the halo visibly low. When the
   * anchor is missing the aura falls back to the container centre.
   */
  anchorRef?: RefObject<HTMLElement>;
  onComplete: () => void;
}

/**
 * Total lifetime of the animated aura. Mirrored into `--aura-duration` so the
 * CSS keyframes and the unmount timer can never drift apart.
 */
const AURA_DURATION_MS = 1900;
/** Static hold used when the player asked for reduced motion. */
const STILL_AURA_DURATION_MS = 900;

/**
 * Per-tier intensity budget: the whole stack (halo, veil, bloom, sweeps, rays,
 * rings and motes) scales with this single multiplier, so the aura ramps up from
 * Galaxy to Cosmic without introducing new colour values — the tint itself still
 * comes from `--tier-accent` / `--tier-glow` / `--tier-text`. The mote count is
 * gated in CSS per tier (4 / 6 / 8) on top of this. A flat record keeps the
 * lookup O(1) per reveal.
 */
const TIER_AURA_OPACITY: Record<TierId, number> = {
  earth: 0.4,
  solar: 0.52,
  galaxy: 0.64,
  extragalactic: 0.82,
  cosmic: 1,
};

/**
 * Eight drifting motes, declared once at module scope so a reveal never allocates
 * an array or a new key list. Positions/delays live in CSS per modifier class.
 */
const AURA_MOTES = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/**
 * High-rarity celebration layer for Galaxy and above.
 *
 * Deliberately not a canvas: the previous burst required a JS animation frame
 * loop that stepped and repainted every particle, which is the first thing an
 * Android WebView drops when the main thread is busy finishing a reel. This is a
 * fixed stack of static, GPU-composited layers — a wide breathing halo, a drifting
 * nebula veil, the hollow-core bloom, a broad rotating energy wedge, a field of
 * thin counter-rotating light rays, an expanding shockwave ring, two offset pulse
 * rings and eight drifting motes.
 *
 * Only `transform` and `opacity` are animated and every gradient is painted once,
 * so a frame costs the compositor the same amount of work no matter how large the
 * collection is — strictly O(1) per frame, with no per-frame JS at all. The layer
 * count is a compile-time constant; the single timer below only schedules the
 * unmount. Deliberately no `filter: blur()` on these full-screen layers: a live
 * blur forces a full-surface re-raster every frame on Android WebView.
 */
export function RarityAura({
  tierId,
  anchorRef,
  onComplete,
}: RarityAuraProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onCompleteRef = useRef(onComplete);
  const reducedMotion = useReducedMotion();

  onCompleteRef.current = onComplete;

  useEffect(() => {
    const timer = window.setTimeout(
      () => onCompleteRef.current(),
      reducedMotion ? STILL_AURA_DURATION_MS : AURA_DURATION_MS,
    );

    return () => window.clearTimeout(timer);
  }, [reducedMotion]);

  /**
   * Anchor the whole layer stack to the reveal card instead of the viewport.
   *
   * Every layer is positioned against `.rarity-aura-stack`, so translating that
   * one frame moves the halo, veil, bloom, sweep, ray field, both rings and every
   * mote by the same vector and keeps them concentric with the card — no
   * per-layer offsets to keep in sync when a tier changes the stack.
   *
   * Measured in a layout effect so the very first painted frame is already
   * centred, then re-measured on resize, scroll, zoom (visualViewport) and any
   * change to the card's own box (long names wrap differently per tier), so the
   * glow tracks the result instead of drifting.
   */
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }

    const recenter = () => {
      const box = root.getBoundingClientRect();
      const anchor = anchorRef?.current?.getBoundingClientRect();
      // `App` only mounts the aura while ROLL is the active tab, but a card that
      // is hidden, collapsed or mid-remount still reports a zero-sized rect: fall
      // back to the container centre instead of dividing a missing card into the
      // offset.
      const hasAnchor =
        anchor !== undefined && (anchor.width > 0 || anchor.height > 0);
      const dx = hasAnchor
        ? anchor.left + anchor.width / 2 - (box.left + box.width / 2)
        : 0;
      const dy = hasAnchor
        ? anchor.top + anchor.height / 2 - (box.top + box.height / 2)
        : 0;
      // The offsets are measured in viewport pixels, but the translate is applied
      // in the aura's own (possibly zoomed/scaled) coordinate space. Dividing by
      // the measured scale keeps the glow centred under a CSS `zoom` or a scaled
      // ancestor; plain page zoom and pinch zoom need nothing (CSS px are the same
      // unit on both sides) and measure a scale of exactly 1.
      const scale =
        root.offsetWidth > 0 ? box.width / root.offsetWidth : 1;
      const invScale = scale > 0 ? 1 / scale : 1;

      root.style.setProperty('--aura-dx', `${dx * invScale}px`);
      root.style.setProperty('--aura-dy', `${dy * invScale}px`);
    };

    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(recenter)
        : null;

    const observeAnchor = () => {
      const anchor = anchorRef?.current;
      if (observer && anchor) {
        observer.observe(anchor);
      }
    };

    // First pass: correct for every normal mount, before the browser paints.
    recenter();
    observeAnchor();

    // A sibling that mounts in the same commit attaches its ref only after this
    // effect has run, so take one more measurement on the next frame (a single
    // one-shot frame — no loop) before trusting the anchor.
    const frame = window.requestAnimationFrame(() => {
      recenter();
      observeAnchor();
    });

    window.addEventListener('resize', recenter);
    // Capture phase so scrolling containers are caught too, not just the page.
    window.addEventListener('scroll', recenter, true);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', recenter);
    viewport?.addEventListener('scroll', recenter);

    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', recenter);
      window.removeEventListener('scroll', recenter, true);
      viewport?.removeEventListener('resize', recenter);
      viewport?.removeEventListener('scroll', recenter);
    };
  }, [anchorRef]);

  const auraStyle = {
    ...getTierStyle(tierId),
    '--aura-opacity': TIER_AURA_OPACITY[tierId],
    '--aura-duration': `${AURA_DURATION_MS}ms`,
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={`rarity-aura${reducedMotion ? ' rarity-aura-still' : ''}`}
      data-tier={tierId}
      style={auraStyle}
      aria-hidden="true"
    >
      {/* Translated onto the reveal card by the effect above; every layer below
          is centred inside it so the stack stays concentric with the result. */}
      <div className="rarity-aura-stack">
        <span className="rarity-aura-halo" />
        <span className="rarity-aura-veil" />
        <span className="rarity-aura-bloom" />
        <span className="rarity-aura-sweep" />
        <span className="rarity-aura-beams" />
        <span className="rarity-aura-ring" />
        <span className="rarity-aura-pulse" />
        <span className="rarity-aura-pulse rarity-aura-pulse-late" />
        {AURA_MOTES.map((mote) => (
          <span
            key={mote}
            className={`rarity-aura-mote rarity-aura-mote-${mote}`}
          />
        ))}
      </div>
    </div>
  );
}
