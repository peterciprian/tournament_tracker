import styles from "./timer-screen.module.css";

export default function TimerHeader() {
  return (
    <header className={styles.identityBar}>
      <div className={styles.identityTop}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            R
          </span>
          <div>
            <p className={styles.brandEyebrow}>RINGSIDE · DEMO</p>
            <h1>Match timer</h1>
          </div>
        </div>
        <div className={styles.connection} aria-label="Connection status: not connected">
          <span className={styles.connectionDot} aria-hidden="true" />
          <span>Not connected</span>
        </div>
      </div>

      <div className={styles.matchIdentity}>
        <div className={styles.matchDetails}>
          <span className={styles.tournamentName}>Demo tournament</span>
          <span className={styles.identityDivider} aria-hidden="true">
            /
          </span>
          <span>Open longsword · Pool 2</span>
          <span className={styles.identityDivider} aria-hidden="true">
            /
          </span>
          <span>Match 07 · Ring 2</span>
        </div>
        <div className={styles.participantIdentity} aria-label="Match participants">
          <span className={styles.participantTag}>
            <span className={`${styles.participantDot} ${styles.dotA}`} aria-hidden="true" />
            Fencer A
          </span>
          <span className={styles.vs}>vs</span>
          <span className={styles.participantTag}>
            <span className={`${styles.participantDot} ${styles.dotB}`} aria-hidden="true" />
            Fencer B
          </span>
        </div>
      </div>
    </header>
  );
}
