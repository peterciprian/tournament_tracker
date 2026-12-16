import { formatTime } from "./types";
import styles from "./timer-screen.module.css";

export default function TimerSection({ remainingMs, running, disabled, onToggle, onReset }: {
  remainingMs: number;
  running: boolean;
  disabled: boolean;
  onToggle: () => void;
  onReset: () => void;
}) {
  const time = formatTime(remainingMs);
  return (
    <section className={styles.timerCard} aria-labelledby="timer-heading">
      <div className={styles.sectionHeading}>
        <div><p className={styles.eyebrow}>MATCH CLOCK</p><h2 id="timer-heading">Timer</h2></div>
        <span className={styles.displayOnly}>{running ? "Running" : "Paused"}</span>
      </div>
      <div className={`${styles.clock} ${remainingMs < 0 ? styles.overtime : ""}`} role="timer" aria-label={`${remainingMs < 0 ? "Overtime" : "Time remaining"} ${time}`} aria-live="off">{time}</div>
      <p className={styles.clockCaption}>{remainingMs < 0 ? "Overtime · clock is below zero" : "Time remaining"}</p>
      <div className={styles.timerControls}>
        <button className={styles.primaryButton} type="button" disabled={disabled} onClick={onToggle}>{running ? "Pause" : "Start"}</button>
        <button className={styles.secondaryButton} type="button" disabled={disabled} onClick={onReset}>Reset timer</button>
      </div>
      <p className={styles.timerFootnote}>Reset is explicit. Reaching zero does not determine a result.</p>
    </section>
  );
}
