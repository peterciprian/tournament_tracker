import { useEffect, useRef } from "react";
import styles from "./focused-view.module.css";

type FocusedViewProps = {
  secondsLeft: number;
  isRunning: boolean;
  scoreA: number;
  scoreB: number;
  fullscreenMode: "pending" | "fullscreen" | "fallback";
  fullscreenError: string;
  onToggle: () => void;
  onExit: () => void;
};

export default function FocusedView({
  secondsLeft,
  isRunning,
  scoreA,
  scoreB,
  fullscreenMode,
  fullscreenError,
  onToggle,
  onExit,
}: FocusedViewProps) {
  const exitRef = useRef<HTMLButtonElement>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  useEffect(() => {
    exitRef.current?.focus();
  }, [fullscreenMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onExitRef.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const time = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`;

  return (
    <div className={styles.viewport} aria-label="Focused timer and scoreboard">
      <div className={styles.layout}>
        <header className={styles.header}>
          <div className={styles.identity}>
            <span className={styles.brandMark} aria-hidden="true">R</span>
            <div>
              <p className={styles.overline}>RINGSIDE · DEMO</p>
              <h1>Focused view</h1>
            </div>
          </div>
          <button ref={exitRef} className={styles.exitButton} type="button" onClick={onExit}>
            <span aria-hidden="true">↗</span> Exit focused view
          </button>
        </header>

        <section className={styles.timer} aria-labelledby="focused-timer-heading">
          <div className={styles.sectionLabel}>
            <h2 id="focused-timer-heading">Sample countdown</h2>
            <span className={styles.status}>
              <span className={isRunning ? styles.runningDot : styles.pausedDot} aria-hidden="true" />
              {secondsLeft === 0 ? "Reached zero" : isRunning ? "Preview running" : "Preview paused"}
            </span>
          </div>
          <div className={styles.clock} role="timer" aria-label={`Sample countdown ${time}`} aria-live="off">
            {time}
          </div>
          <p className={styles.timerCaption}>
            {secondsLeft === 0
              ? "Sample time reached zero · exit focused view to reset"
              : "Sample time · no result is determined at zero"}
          </p>
          <button
            className={styles.timerButton}
            type="button"
            onClick={onToggle}
            aria-label={isRunning ? "Pause sample countdown" : "Start or resume sample countdown"}
          >
            {isRunning ? "Pause preview" : "Start / resume preview"}
          </button>
        </section>

        <section className={styles.scores} aria-label="Local preview scores">
          <div className={`${styles.score} ${styles.scoreA}`}>
            <h2><span aria-hidden="true" /> Fencer A</h2>
            <output aria-label="Fencer A score">{scoreA}</output>
          </div>
          <div className={`${styles.score} ${styles.scoreB}`}>
            <h2><span aria-hidden="true" /> Fencer B</h2>
            <output aria-label="Fencer B score">{scoreB}</output>
          </div>
        </section>

        <footer className={styles.footer}>
          <p><strong>Local-only prototype.</strong> Not sent or saved; not authoritative. Do not use for a live bout.</p>
          {fullscreenMode === "fallback" && (
            <p className={styles.fallback}>Browser fullscreen unavailable or denied; filling the page viewport instead.</p>
          )}
          {fullscreenMode === "pending" && <p>Requesting browser fullscreen…</p>}
          {fullscreenError && <p className={styles.fallback}>{fullscreenError}</p>}
        </footer>
      </div>
    </div>
  );
}
