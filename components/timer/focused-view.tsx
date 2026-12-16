import { useEffect, useRef } from "react";
import { formatTime } from "./types";
import styles from "./focused-view.module.css";

export default function FocusedView({ remainingMs, running, scoreA, scoreB, disabled, status, message, canRetry, fullscreenMode, onToggle, onRetry, onExit, nameA = "Fencer A", nameB = "Fencer B" }: {
  remainingMs: number;
  running: boolean;
  scoreA: number;
  scoreB: number;
  nameA?: string;
  nameB?: string;
  disabled: boolean;
  status: string;
  message: string;
  canRetry: boolean;
  fullscreenMode: "pending" | "fullscreen" | "fallback";
  onToggle: () => void;
  onRetry: () => void;
  onExit: () => void;
}) {
  const exitRef = useRef<HTMLButtonElement>(null);
  const exitCallback = useRef(onExit);
  exitCallback.current = onExit;
  useEffect(() => {
    exitRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") exitCallback.current(); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  const time = formatTime(remainingMs);
  return <div className={styles.viewport} aria-label="Focused timer and scoreboard">
    <div className={styles.layout}>
      <header className={styles.header}><div className={styles.identity}><span className={styles.brandMark} aria-hidden="true">R</span><div><p className={styles.overline}>RINGSIDE</p><h1>Focused view</h1></div></div><button ref={exitRef} className={styles.exitButton} type="button" onClick={onExit}>Exit focused view</button></header>
      <section className={styles.timer} aria-labelledby="focused-timer-heading">
        <div className={styles.sectionLabel}><h2 id="focused-timer-heading">Match clock</h2><span className={styles.status}>{running ? "Running" : "Paused"}</span></div>
        <div className={`${styles.clock} ${remainingMs < 0 ? styles.overtime : ""}`} role="timer" aria-label={`${remainingMs < 0 ? "Overtime" : "Time remaining"} ${time}`} aria-live="off">{time}</div>
        <p className={styles.timerCaption}>{remainingMs < 0 ? "Overtime · clock is below zero" : "Time remaining"}</p>
        <button className={styles.timerButton} type="button" disabled={disabled} onClick={onToggle}>{running ? "Pause" : "Start"}</button>
      </section>
      <section className={styles.scores} aria-label="Match scores"><div className={`${styles.score} ${styles.scoreA}`}><h2>{nameA}{nameA !== "Fencer A" && " (A)"}</h2><output aria-label={`${nameA} score`}>{scoreA}</output></div><div className={`${styles.score} ${styles.scoreB}`}><h2>{nameB}{nameB !== "Fencer B" && " (B)"}</h2><output aria-label={`${nameB} score`}>{scoreB}</output></div></section>
      <footer className={styles.footer} aria-live="polite"><p><strong>{status}.</strong> {message}</p>{canRetry && <button className={styles.exitButton} type="button" onClick={onRetry}>Retry pending command</button>}{fullscreenMode === "fallback" && <p className={styles.fallback}>Browser fullscreen unavailable; using the page viewport.</p>}</footer>
    </div>
  </div>;
}
