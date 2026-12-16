"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { postJson, requestJson } from "../components/timer/api";
import { tournamentWorkspacePath } from "../lib/tournaments/validation";
import styles from "../components/timer/landing.module.css";

type Creation = {
  tournamentRequest: { operationId: string; name: string } | null;
  tournamentId: string | null;
  matchRequest: { operationId: string; tournamentId: string; name: string; durationSeconds: number } | null;
  matchName: string;
  durationSeconds: number;
};

const storageKey = "match-creation";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Page() {
  const router = useRouter();
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [tournamentName, setTournamentName] = useState("");
  const [tournamentId, setTournamentId] = useState("");
  const [matchName, setMatchName] = useState("");
  const [duration, setDuration] = useState("180");
  const [creation, setCreation] = useState<Creation | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [message, setMessage] = useState("");
  const busyRef = useRef(false);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const previous = JSON.parse(saved) as Creation;
        if (previous && typeof previous.matchName === "string" && Number.isFinite(previous.durationSeconds) && (previous.tournamentId || previous.tournamentRequest)) {
          setCreation(previous);
          setMessage("A previous creation has an unknown outcome. Retry to safely continue.");
        }
      }
    } catch { /* The form still works without session storage. */ }
    setReady(true);
  }, []);

  function save(next: Creation | null) {
    setCreation(next);
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Retry remains available while this page stays open. */ }
  }

  async function create(initial: Creation) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRejected(false);
    let current = initial;
    try {
      if (!current.tournamentId && current.tournamentRequest) {
        setMessage("Creating tournament…");
        const response = await requestJson("/api/tournaments", postJson(current.tournamentRequest));
        if (!response.ok || response.data.status !== "ok") {
          const definitive = ["invalid", "not_found", "idempotency_conflict", "conflict"].includes(String(response.data.status));
          setRejected(definitive);
          setMessage(definitive ? `Tournament rejected: ${String(response.data.status)}. You can revise the form.` : "Tournament outcome unknown. Retry with the same request.");
          return;
        }
        const tournament = response.data.tournament as { id?: unknown } | undefined;
        if (!tournament || typeof tournament.id !== "string" || !uuidPattern.test(tournament.id)) throw new Error("Invalid tournament response");
        current = { ...current, tournamentId: tournament.id };
        save(current);
      }
      if (!current.tournamentId) throw new Error("Missing tournament ID");
      if (!current.matchRequest) {
        current = { ...current, matchRequest: { operationId: crypto.randomUUID(), tournamentId: current.tournamentId, name: current.matchName, durationSeconds: current.durationSeconds } };
        save(current);
      }
      setMessage("Creating match…");
      const response = await requestJson("/api/matches", postJson(current.matchRequest!));
      if (!response.ok || response.data.status !== "ok") {
        const definitive = ["invalid", "not_found", "idempotency_conflict", "conflict"].includes(String(response.data.status));
        setRejected(definitive);
        setMessage(definitive ? `Match rejected: ${String(response.data.status)}. You can revise the form.` : "Match outcome unknown. Retry with the same request.");
        return;
      }
      const match = response.data.match as { id?: unknown } | undefined;
      if (!match || typeof match.id !== "string" || !uuidPattern.test(match.id)) throw new Error("Invalid match response");
      save(null);
      router.push(`/matches/${encodeURIComponent(match.id)}`);
    } catch {
      setMessage("Creation outcome unknown or service unavailable. Retry with the same request.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || creation) return;
    const seconds = Number(duration);
    if (!matchName.trim() || !Number.isInteger(seconds) || seconds <= 0 ||
      (mode === "new" && !tournamentName.trim()) || (mode === "existing" && !uuidPattern.test(tournamentId.trim()))) {
      setMessage("Enter a match name, a positive whole number of seconds, and a tournament name or valid UUID.");
      return;
    }
    try {
      const next: Creation = {
        tournamentRequest: mode === "new" ? { operationId: crypto.randomUUID(), name: tournamentName.trim() } : null,
        tournamentId: mode === "existing" ? tournamentId.trim() : null,
        matchRequest: null,
        matchName: matchName.trim(),
        durationSeconds: seconds,
      };
      save(next);
      void create(next);
    } catch {
      setMessage("Cannot generate an operation ID. Use a secure browser connection and try again.");
    }
  }

  function openWorkspace() {
    const path = tournamentWorkspacePath(tournamentId.trim());
    if (!path) {
      setMessage("Enter a valid tournament UUID to open its workspace.");
      return;
    }
    router.push(path);
  }

  function revise() {
    if (creation?.tournamentId) {
      setMode("existing");
      setTournamentId(creation.tournamentId);
    }
    if (creation) {
      setMatchName(creation.matchName);
      setDuration(String(creation.durationSeconds));
    }
    save(null);
    setRejected(false);
    setMessage("Revise the form and submit again.");
  }

  return <main className={styles.page}>
    <header className={styles.header}><span className={styles.mark} aria-hidden="true">R</span><div><p>RINGSIDE</p><strong>Match timer</strong></div></header>
    <div className={styles.content}>
      <div className={styles.intro}><p className={styles.eyebrow}>SHARED MATCH CLOCK</p><h1>Set up a match.</h1><p>Create a tournament and its first match, or add a match to an existing tournament.</p></div>
      <section className={styles.notice}><strong>Public editing.</strong> Anyone with a match link can change its timer, scores and cards. Share links accordingly.</section>
      <form className={styles.form} onSubmit={submit}>
        <fieldset disabled={!!creation || busy || !ready}>
          <legend>Tournament</legend>
          <div className={styles.modes}>
            <label><input type="radio" name="mode" checked={mode === "new"} onChange={() => setMode("new")} /> New tournament</label>
            <label><input type="radio" name="mode" checked={mode === "existing"} onChange={() => setMode("existing")} /> Existing tournament</label>
          </div>
          {mode === "new" ? <label className={styles.field}>Tournament name<input required value={tournamentName} onChange={(event) => setTournamentName(event.target.value)} placeholder="e.g. Spring Open" /></label> : <>
            <label className={styles.field}>Tournament UUID<input required value={tournamentId} onChange={(event) => setTournamentId(event.target.value)} placeholder="00000000-0000-0000-0000-000000000000" /></label>
            <button className={styles.secondary} type="button" onClick={openWorkspace}>Open workspace <span aria-hidden="true">→</span></button>
          </>}
          <h2 className={styles.subheading}>Match details</h2>
          <label className={styles.field}>Match name<input required value={matchName} onChange={(event) => setMatchName(event.target.value)} placeholder="e.g. Pool 1 · Match 1" /></label>
          <label className={styles.field}>Duration in seconds<input type="number" min="1" step="1" required value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
          <button className={styles.primary} type="submit">Create match <span aria-hidden="true">→</span></button>
        </fieldset>
        <div className={styles.status} role="status" aria-live="polite">
          {message && <p>{message}</p>}
          {creation && !busy && <div className={styles.actions}><button className={styles.primary} type="button" onClick={() => void create(creation)}>Retry creation</button>{rejected && <button className={styles.secondary} type="button" onClick={revise}>Revise details</button>}</div>}
          {creation?.tournamentId && <p>Tournament ID: {creation.tournamentId} · <Link href={`/tournaments/${encodeURIComponent(creation.tournamentId)}`}>Open tournament workspace</Link></p>}
        </div>
      </form>
      <p className={styles.footer}>No automatic card penalties or results. Keep the tournament UUID to add more matches later.</p>
    </div>
  </main>;
}
