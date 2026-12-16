import styles from "./timer-screen.module.css";
import type { Fencer } from "./types";

export default function Scoreboard({ scoreA, scoreB, disabled, onAdjust, nameA = "Fencer A", nameB = "Fencer B" }: {
  scoreA: number;
  scoreB: number;
  disabled: boolean;
  nameA?: string;
  nameB?: string;
  onAdjust: (fencer: Fencer, delta: 1 | -1) => void;
}) {
  return (
    <section className={styles.scoreCard} aria-labelledby="score-heading">
      <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>MATCH SCORE</p><h2 id="score-heading">Scoreboard</h2></div></div>
      <div className={styles.scoreRows}>
        {(["A", "B"] as const).map((fencer) => {
          const score = fencer === "A" ? scoreA : scoreB;
          const name = fencer === "A" ? nameA : nameB;
          return <div className={styles.scoreRow} key={fencer}>
            <div className={styles.fencerName}><span className={`${styles.participantDot} ${fencer === "A" ? styles.dotA : styles.dotB}`} aria-hidden="true" />{name}{name !== `Fencer ${fencer}` && ` (${fencer})`}</div>
            <output className={styles.scoreValue} aria-label={`${name} score`}>{score}</output>
            <div className={styles.scoreControls}>
              <button className={styles.scoreButton} type="button" disabled={disabled} onClick={() => onAdjust(fencer, -1)} aria-label={`Subtract one from ${name}`}>−</button>
              <button className={`${styles.scoreButton} ${styles.addButton}`} type="button" disabled={disabled} onClick={() => onAdjust(fencer, 1)} aria-label={`Add one to ${name}`}>+</button>
            </div>
          </div>;
        })}
      </div>
    </section>
  );
}
