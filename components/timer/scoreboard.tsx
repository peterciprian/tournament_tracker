import styles from "./timer-screen.module.css";
import type { Fencer } from "./types";

type ScoreboardProps = {
  scoreA: number;
  scoreB: number;
  onAdjust: (fencer: Fencer, amount: number) => void;
};

type ScoreRowProps = {
  fencer: Fencer;
  score: number;
  onAdjust: (amount: number) => void;
};

export default function Scoreboard({
  scoreA,
  scoreB,
  onAdjust,
}: ScoreboardProps) {
  return (
    <section className={styles.scoreCard} aria-labelledby="score-heading">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>LOCAL PREVIEW</p>
          <h2 id="score-heading">Scoreboard</h2>
        </div>
        <span className={styles.scoreLabel}>Score</span>
      </div>

      <div className={styles.scoreRows}>
        <ScoreRow
          fencer="A"
          score={scoreA}
          onAdjust={(amount) => onAdjust("A", amount)}
        />
        <div className={styles.scoreSeparator} aria-hidden="true" />
        <ScoreRow
          fencer="B"
          score={scoreB}
          onAdjust={(amount) => onAdjust("B", amount)}
        />
      </div>
      <p className={styles.scoreFootnote}>
        Score buttons change this local preview only.
      </p>
    </section>
  );
}

function ScoreRow({ fencer, score, onAdjust }: ScoreRowProps) {
  const name = `Fencer ${fencer}`;
  const markerClass = fencer === "A" ? styles.dotA : styles.dotB;

  return (
    <div className={styles.scoreRow}>
      <div className={styles.fencerName}>
        <span className={`${styles.participantDot} ${markerClass}`} aria-hidden="true" />
        <span>{name}</span>
      </div>
      <output className={styles.scoreValue} aria-label={`${name} score`}>
        {score}
      </output>
      <div className={styles.scoreControls} aria-label={`${name} score controls`}>
        <button
          className={styles.scoreButton}
          type="button"
          onClick={() => onAdjust(-1)}
          disabled={score === 0}
          aria-label={`Subtract one from ${name} local demo score`}
        >
          <span aria-hidden="true">−</span>
        </button>
        <button
          className={`${styles.scoreButton} ${styles.addButton}`}
          type="button"
          onClick={() => onAdjust(1)}
          aria-label={`Add one to ${name} local demo score`}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
    </div>
  );
}
