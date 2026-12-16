import Link from "next/link";
import styles from "./timer-screen.module.css";
import type { Match } from "./types";

export default function TimerHeader({ match, status }: { match: Match; status: string }) {
  return <header className={styles.identityBar}>
    <div className={styles.identityTop}>
      <div className={styles.brand}><span className={styles.brandMark} aria-hidden="true">R</span><div><p className={styles.brandEyebrow}>RINGSIDE</p><h1>{match.name}</h1></div></div>
      <div className={styles.connection}><span className={styles.connectionDot} aria-hidden="true" />{status}</div>
    </div>
    <div className={styles.matchIdentity}><div className={styles.matchDetails}><Link className={styles.tournamentName} href={`/tournaments/${encodeURIComponent(match.tournamentId)}`}>{match.tournamentName}</Link><span aria-hidden="true">/</span><span>{match.name}</span></div><Link href={`/tournaments/${encodeURIComponent(match.tournamentId)}`}>Tournament workspace</Link></div>
  </header>;
}
