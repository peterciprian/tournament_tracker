import styles from "./timer-screen.module.css";

type TimerSectionProps = {
  secondsLeft: number;
  isRunning: boolean;
  onToggle: () => void;
  onReset: () => void;
};

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export default function TimerSection({
  secondsLeft,
  isRunning,
  onToggle,
  onReset,
}: TimerSectionProps) {
  const formattedTime = formatTime(secondsLeft);

  return (
    <section className={styles.timerCard} aria-labelledby="timer-heading">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>SAMPLE COUNTDOWN</p>
          <h2 id="timer-heading">Timer display</h2>
        </div>
        <span className={styles.displayOnly}>
          {isRunning ? "Preview running" : "Display only"}
        </span>
      </div>

      <div
        className={styles.clock}
        role="timer"
        aria-label={`Sample countdown ${formattedTime}`}
        aria-live="off"
      >
        {formattedTime}
      </div>
      <p className={styles.clockCaption}>
        {secondsLeft === 0
          ? "Display reached zero · no result determined"
          : "Three-minute sample · not tournament time"}
      </p>

      <div className={styles.timerControls} aria-label="Local timer preview controls">
        <button
          className={styles.primaryButton}
          type="button"
          onClick={onToggle}
          aria-label={isRunning ? "Pause sample countdown" : "Start sample countdown"}
        >
          <span aria-hidden="true">{isRunning ? "Ⅱ" : "▶"}</span>
          {isRunning ? "Pause preview" : "Start preview"}
        </button>
        <button
          className={styles.secondaryButton}
          type="button"
          onClick={onReset}
        >
          Reset sample
        </button>
      </div>
      <p className={styles.timerFootnote}>
        The countdown runs only in this page. Reaching zero does not adjudicate a
        match.
      </p>
    </section>
  );
}
