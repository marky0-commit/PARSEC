import { useEffect, useRef } from 'react';
import {
  APP_DESCRIPTION,
  APP_STACK,
  APP_TAGLINE,
  APP_NAME,
  APP_VERSION,
  CREATOR_HANDLE,
  CREATOR_NAME,
  CREATOR_URL,
} from '../data/appInfo';

interface AboutModalProps {
  onClose: () => void;
}

/**
 * Credits screen. Reuses the Stats modal shell (`stats-modal-backdrop` /
 * `stats-modal`) so the overlay, width clamp, scroll behaviour and the phone
 * padding rule stay in one place — this component only adds the monochrome
 * lockup and the credit rows. Deliberately accent-free: it is metadata about
 * the game, not a game surface. `App` closes Stats before opening it, so two
 * `aria-modal` dialogs are never mounted together.
 */
export function AboutModal({ onClose }: AboutModalProps) {
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Land keyboard and screen-reader users inside the dialog instead of
    // leaving focus on the (now unmounted) Stats button behind it. Mount-only
    // on purpose: `App` re-renders on every auto-roll, and re-running this
    // would yank focus back from the GitHub link once per roll.
    closeButton.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="stats-modal-backdrop">
      <section
        className="stats-modal about-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-modal-title"
      >
        <header className="stats-modal-header">
          <div>
            <p className="synthesis-eyebrow">ABOUT &amp; CREDITS</p>
            <h2 id="about-modal-title">{APP_NAME}</h2>
          </div>
          <button
            ref={closeButton}
            className="stats-modal-close"
            type="button"
            onClick={onClose}
            aria-label="Close About and Credits"
          >
            ×
          </button>
        </header>

        <div className="about-lockup">
          <span className="about-mark" aria-hidden="true">
            <img src="/brand-mark.png" alt="" draggable={false} />
          </span>
          <div>
            <p className="about-tagline">{APP_TAGLINE}</p>
            <p className="about-version">VERSION {APP_VERSION}</p>
          </div>
        </div>

        <p className="about-description">{APP_DESCRIPTION}</p>

        <section className="about-credits" aria-labelledby="about-credits-title">
          <h3 id="about-credits-title">Created &amp; Developed by</h3>
          <p className="about-creator">{CREATOR_NAME}</p>
          <a
            className="about-link"
            href={CREATOR_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            github.com/{CREATOR_HANDLE}
            <span aria-hidden="true">↗</span>
          </a>
        </section>

        <dl className="about-meta">
          <div>
            <dt>BUILT WITH</dt>
            <dd>{APP_STACK.join(' · ')}</dd>
          </div>
          <div>
            <dt>SAVES</dt>
            <dd>ON THIS DEVICE ONLY</dd>
          </div>
          <div>
            <dt>OFFLINE PLAY</dt>
            <dd>NO ACCOUNTS · NO TRACKERS</dd>
          </div>
        </dl>

        <button className="about-close-button" type="button" onClick={onClose}>
          CLOSE
        </button>
      </section>
    </div>
  );
}
