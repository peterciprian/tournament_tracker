"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { postJson, requestJson } from "../timer/api";
import { isWorkspaceSnapshot, type WorkspaceSnapshot } from "../../lib/tournaments/validation";
import PoolSetup from "./pool-setup";
import styles from "./workspace.module.css";

type Workspace = WorkspaceSnapshot;
type CommandType = "create_category" | "edit_category" | "create_participant" | "edit_participant" | "register_participant";
type Command = { operationId: string; expectedVersion: number; type: CommandType; payload: Record<string, string> };
type MatchRequest = { operationId: string; tournamentId: string; name: string; durationSeconds: number };
type Pending = { kind: "command"; request: Command; phase: "unknown" | "conflict" | "rejected" } |
  { kind: "match"; request: MatchRequest; phase: "unknown" | "rejected" };
type Match = Workspace["matches"][number];

export default function TournamentWorkspace({ tournamentId }: { tournamentId: string }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [categoryEditVersion, setCategoryEditVersion] = useState<number | null>(null);
  const [participantId, setParticipantId] = useState("");
  const [participantName, setParticipantName] = useState("");
  const [club, setClub] = useState("");
  const [participantEditVersion, setParticipantEditVersion] = useState<number | null>(null);
  const [initialCategory, setInitialCategory] = useState("");
  const [registrationCategory, setRegistrationCategory] = useState("");
  const [registrationParticipant, setRegistrationParticipant] = useState("");
  const [poolCategory, setPoolCategory] = useState("");
  const [matchName, setMatchName] = useState("");
  const [duration, setDuration] = useState("180");
  const busyRef = useRef(false);
  const pendingRef = useRef<Pending | null>(null);
  const pendingKey = `tournament-workspace-pending:${tournamentId}`;

  const savePending = useCallback((next: Pending | null) => {
    pendingRef.current = next;
    setPending(next);
    try {
      if (next) sessionStorage.setItem(pendingKey, JSON.stringify(next));
      else sessionStorage.removeItem(pendingKey);
      setStorageWarning(false);
    } catch { setStorageWarning(!!next); }
  }, [pendingKey]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await requestJson(`/api/tournaments/${encodeURIComponent(tournamentId)}`);
      if (response.data.status === "not_found") throw new Error("Tournament not found. Check the link and try again.");
      if (!response.ok || response.data.status !== "ok" || !isWorkspaceSnapshot(response.data.workspace, tournamentId)) throw new Error("We couldn't load this tournament. Please try again.");
      setWorkspace(response.data.workspace);
    } catch (error) {
      setLoadError(error instanceof Error && error.message.startsWith("Tournament not found") ? error.message : "We couldn't load this tournament. Please try again.");
    } finally { setLoading(false); }
  }, [tournamentId]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(pendingKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Pending;
        if ((parsed.kind === "command" || parsed.kind === "match") && parsed.request && typeof parsed.request.operationId === "string") {
          pendingRef.current = parsed;
          setPending(parsed);
        }
      }
    } catch { /* Storage is optional. */ }
    setReady(true);
    void load();
  }, [load, pendingKey]);

  async function send(item: Pending) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(item.kind === "match" ? "Creating match…" : "Saving changes…");
    try {
      const url = item.kind === "match" ? "/api/matches" : `/api/tournaments/${encodeURIComponent(tournamentId)}/commands`;
      const response = await requestJson(url, postJson(item.request));
      const status = response.data.status;
      if (status === "ok" && response.ok) {
        if (item.kind === "command") {
          if (!isWorkspaceSnapshot(response.data.workspace, tournamentId)) throw new Error("Invalid response");
          setWorkspace(response.data.workspace);
          if (item.request.type === "create_category" || item.request.type === "edit_category") {
            setCategoryId(""); setCategoryName(""); setCategoryEditVersion(null);
          } else if (item.request.type === "create_participant" || item.request.type === "edit_participant") {
            setParticipantId(""); setParticipantName(""); setClub(""); setInitialCategory(""); setParticipantEditVersion(null);
          } else {
            setRegistrationParticipant(""); setRegistrationCategory("");
          }
        } else {
          const match = response.data.match as { id?: unknown } | undefined;
          if (!match || typeof match.id !== "string") throw new Error("Invalid response");
          setWorkspace((current) => current ? { ...current, matches: [{ id: match.id as string, name: item.request.name }, ...current.matches.filter((m) => m.id !== match.id)] } : current);
          void load();
          setMatchName(""); setDuration("180");
        }
        savePending(null);
        setMessage(item.kind === "match" ? "Match created. Open it from the list below." : "Changes saved.");
      } else if (item.kind === "command" && status === "conflict") {
        if (isWorkspaceSnapshot(response.data.workspace, tournamentId)) setWorkspace(response.data.workspace);
        else void load();
        savePending({ ...item, phase: "conflict" });
        setMessage("The workspace changed before your edit was saved. Review the latest data and your draft below.");
      } else if (["invalid", "not_found", "idempotency_conflict"].includes(String(status))) {
        savePending({ ...item, phase: "rejected" });
        setMessage(`The request was not applied (${String(status).replaceAll("_", " ")}). Review your details before trying again.`);
      } else {
        setMessage("The outcome is unknown. Retry the same request safely before making other changes.");
      }
    } catch {
      setMessage("The outcome is unknown. Retry the same request safely before making other changes.");
    } finally { busyRef.current = false; setBusy(false); }
  }

  function startCommand(type: CommandType, payload: Record<string, string>, editVersion?: number | null) {
    if (!workspace || pendingRef.current || busyRef.current) return;
    try {
      const item: Pending = { kind: "command", phase: "unknown", request: { operationId: crypto.randomUUID(), expectedVersion: editVersion ?? workspace.version, type, payload } };
      savePending(item); void send(item);
    } catch { setMessage("Could not generate an operation ID. Use a secure connection and try again."); }
  }

  function startMatch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRef.current || busyRef.current) return;
    const seconds = Number(duration);
    if (!matchName.trim() || !Number.isInteger(seconds) || seconds < 1 || seconds > 2147483647) {
      setMessage("Enter a match name and a whole-number duration between 1 and 2147483647 seconds."); return;
    }
    try {
      const item: Pending = { kind: "match", phase: "unknown", request: { operationId: crypto.randomUUID(), tournamentId, name: matchName.trim(), durationSeconds: seconds } };
      savePending(item); void send(item);
    } catch { setMessage("Could not generate an operation ID. Use a secure connection and try again."); }
  }

  function revise() {
    if (!pending || pending.phase === "unknown" || busy) return;
    if (pending.kind === "match") {
      setMatchName(pending.request.name); setDuration(String(pending.request.durationSeconds));
    } else {
      const { type, payload } = pending.request;
      if (type === "create_category" || type === "edit_category") {
        setCategoryId(payload.categoryId || ""); setCategoryName(payload.name); setCategoryEditVersion(workspace?.version ?? null);
      } else if (type === "create_participant" || type === "edit_participant") {
        setParticipantId(payload.participantId || ""); setParticipantName(payload.name); setClub(payload.club); setInitialCategory(payload.categoryId || ""); setParticipantEditVersion(workspace?.version ?? null);
      } else {
        setRegistrationCategory(payload.categoryId); setRegistrationParticipant(payload.participantId);
      }
    }
    savePending(null);
    setMessage("Your draft is back in the form. Review it against the latest workspace, then submit when ready.");
  }

  const locked = !ready || busy || !!pending || !workspace || !!loadError || loading;
  const categories = workspace?.categories || [];
  const participants = workspace?.participants || [];
  const eligible = participants.filter((p) => !workspace?.registrations.some((r) => r.categoryId === registrationCategory && r.participantId === p.id));
  return <main className={styles.page}>
    <header className={styles.header}>
      <Link href="/" className={styles.brand}><span className={styles.mark} aria-hidden="true">R</span><span><small>RINGSIDE</small><strong>Tournament workspace</strong></span></Link>
      <Link href="/" className={styles.headerLink}>Match setup <span aria-hidden="true">↗</span></Link>
    </header>
    <div className={styles.content}>
      <div className={styles.intro}>
        <div><p className={styles.eyebrow}>TOURNAMENT WORKSPACE <span aria-hidden="true">/</span> PUBLIC</p><h1>{workspace?.name || "Tournament"}</h1><p>Organize your people and categories, then get matches underway.</p></div>
        {workspace && <div className={styles.version}><span className={styles.dot} /> Workspace version {workspace.version}</div>}
      </div>
      <div className={styles.notice}><strong>Public editing</strong><span>Anyone with this link can make changes. Share it with care.</span></div>
      {loading && !workspace && <div className={styles.state} role="status">Loading tournament workspace…</div>}
      {loadError && <div className={styles.alert} role="alert"><p>{loadError}</p><button type="button" className={styles.secondary} onClick={() => void load()}>Try again</button></div>}
      {storageWarning && pending && <div className={styles.alert} role="alert">This browser could not save the retry details. Keep this page open until the request is resolved.</div>}
      {(message || pending) && <section className={styles.alert} aria-label="Save status">
        <p role="status" aria-live="polite">{busy ? message : message || (pending?.phase === "unknown" ? "A previous request has an unknown outcome. Retry it safely before continuing." : "A previous request needs your review.")}</p>
        {pending && !busy && <>
          {pending.kind === "command" && pending.phase === "conflict" && <div className={styles.review}>
            <strong>Unsaved draft · {pending.request.type.replaceAll("_", " ")}</strong>
            <dl>{Object.entries(pending.request.payload).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
            {pending.request.type === "edit_category" && <p>Current category: {workspace?.categories.find((c) => c.id === pending.request.payload.categoryId)?.name || "Not available"}</p>}
            {pending.request.type === "edit_participant" && <p>Current participant: {(() => { const p = workspace?.participants.find((p) => p.id === pending.request.payload.participantId); return p ? `${p.name} · ${p.club}` : "Not available"; })()}</p>}
          </div>}
          <div className={styles.actions}>
            {pending.phase === "unknown" && <button className={styles.primary} type="button" onClick={() => void send(pending)}>Retry same request</button>}
            {pending.phase !== "unknown" && <button className={styles.primary} type="button" disabled={loading || !!loadError || !workspace} onClick={revise}>Review and revise draft</button>}
            {pending.phase !== "unknown" && <button className={styles.secondary} type="button" onClick={() => { savePending(null); setMessage("Draft discarded."); }}>Discard draft</button>}
          </div>
        </>}
      </section>}
      {workspace && <>
        <div className={styles.stats} aria-label="Tournament overview">
          <div><span>Categories</span><strong>{categories.length.toString().padStart(2, "0")}</strong></div>
          <div><span>Participants</span><strong>{participants.length.toString().padStart(2, "0")}</strong></div>
          <div><span>Registrations</span><strong>{workspace.registrations.length.toString().padStart(2, "0")}</strong></div>
        </div>
        <div className={styles.grid}>
          <section className={styles.card} aria-labelledby="categories-heading">
            <div className={styles.sectionHead}><div><p className={styles.kicker}>01 / ORGANIZE</p><h2 id="categories-heading">Categories</h2><p>Group participants for your tournament.</p></div><span className={styles.count}>{categories.length}</span></div>
            {categories.length === 0 ? <p className={styles.empty}>No categories yet. Add your first one below.</p> : <ul className={styles.list}>{categories.map((c) => <li key={c.id}><div><strong>{c.name}</strong><small>{workspace.registrations.filter((r) => r.categoryId === c.id).length} registered · ID {c.id}</small></div><button type="button" className={styles.textButton} disabled={locked} onClick={() => { setCategoryId(c.id); setCategoryName(c.name); setCategoryEditVersion(workspace.version); }}>Edit <span className={styles.srOnly}>{c.name}, ID {c.id}</span></button></li>)}</ul>}
            <form onSubmit={(e) => { e.preventDefault(); if (categoryName.trim()) startCommand(categoryId ? "edit_category" : "create_category", categoryId ? { categoryId, name: categoryName.trim() } : { name: categoryName.trim() }, categoryId ? categoryEditVersion : null); }}>
              <fieldset disabled={locked}><legend>{categoryId ? "Edit category" : "Add a category"}</legend>
                <label className={styles.field}>Category name<input required maxLength={200} value={categoryName} onChange={(e) => setCategoryName(e.target.value)} placeholder="e.g. Open division" /></label>
                <div className={styles.actions}><button className={styles.primary}>{categoryId ? "Save category" : "Add category"}</button>{categoryId && <button type="button" className={styles.secondary} onClick={() => { setCategoryId(""); setCategoryName(""); }}>Cancel edit</button>}</div>
              </fieldset>
            </form>
          </section>
          <section className={styles.card} aria-labelledby="participants-heading">
            <div className={styles.sectionHead}><div><p className={styles.kicker}>02 / PEOPLE</p><h2 id="participants-heading">Participants</h2><p>Build your roster and manage details.</p></div><span className={styles.count}>{participants.length}</span></div>
            {participants.length === 0 ? <p className={styles.empty}>No participants yet. Add someone to get started.</p> : <ul className={styles.list}>{participants.map((p) => <li key={p.id}><div><strong>{p.name}</strong><small>{p.club} · ID {p.id}</small><small>{workspace.registrations.filter((r) => r.participantId === p.id).map((r) => { const c = categories.find((c) => c.id === r.categoryId); return c ? `${c.name} (${c.id})` : r.categoryId; }).join(", ") || "Not registered in a category"}</small></div><button type="button" className={styles.textButton} disabled={locked} onClick={() => { setParticipantId(p.id); setParticipantName(p.name); setClub(p.club); setParticipantEditVersion(workspace.version); }}>Edit <span className={styles.srOnly}>{p.name}, {p.club}, ID {p.id}</span></button></li>)}</ul>}
            <form onSubmit={(e) => { e.preventDefault(); if (participantName.trim() && club.trim()) startCommand(participantId ? "edit_participant" : "create_participant", participantId ? { participantId, name: participantName.trim(), club: club.trim() } : { name: participantName.trim(), club: club.trim(), ...(initialCategory ? { categoryId: initialCategory } : {}) }, participantId ? participantEditVersion : null); }}>
              <fieldset disabled={locked}><legend>{participantId ? "Edit participant" : "Add a participant"}</legend>
                <div className={styles.fields}><label className={styles.field}>Name<input required maxLength={200} value={participantName} onChange={(e) => setParticipantName(e.target.value)} placeholder="Full name" /></label><label className={styles.field}>Club<input required maxLength={200} value={club} onChange={(e) => setClub(e.target.value)} placeholder="Club or team" /></label></div>
                {!participantId && <label className={styles.field}>Register in a category <span>(optional)</span><select value={initialCategory} onChange={(e) => setInitialCategory(e.target.value)}><option value="">No category yet</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.id}</option>)}</select></label>}
                <div className={styles.actions}><button className={styles.primary}>{participantId ? "Save participant" : "Add participant"}</button>{participantId && <button type="button" className={styles.secondary} onClick={() => { setParticipantId(""); setParticipantName(""); setClub(""); }}>Cancel edit</button>}</div>
              </fieldset>
            </form>
          </section>
          <section className={styles.card} aria-labelledby="registrations-heading">
            <div className={styles.sectionHead}><div><p className={styles.kicker}>03 / ENTRIES</p><h2 id="registrations-heading">Register existing participant</h2><p>One person can enter multiple categories.</p></div></div>
            <form onSubmit={(e) => { e.preventDefault(); if (registrationCategory && registrationParticipant) startCommand("register_participant", { categoryId: registrationCategory, participantId: registrationParticipant }); }}>
              <fieldset disabled={locked || !categories.length || !participants.length}>
                <label className={styles.field}>Category<select required value={registrationCategory} onChange={(e) => { setRegistrationCategory(e.target.value); setRegistrationParticipant(""); }}><option value="">Select category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.id}</option>)}</select></label>
                <label className={styles.field}>Participant<select required value={registrationParticipant} onChange={(e) => setRegistrationParticipant(e.target.value)}><option value="">Select participant</option>{eligible.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.club} · {p.id}</option>)}</select></label>
                {registrationCategory && eligible.length === 0 && <p className={styles.helper}>Everyone is already registered in this category.</p>}
                <div className={styles.actions}><button className={styles.primary}>Register participant</button></div>
              </fieldset>
            </form>
            {(!categories.length || !participants.length) && <p className={styles.helper}>Add a category and a participant first.</p>}
          </section>
          <section className={styles.card} aria-labelledby="matches-heading">
            <div className={styles.sectionHead}><div><p className={styles.kicker}>04 / MATCH DAY</p><h2 id="matches-heading">Matches</h2><p>Create a shared match clock. For scheduled pool matches, use the links under Category pools below to access results.</p></div></div>
            {workspace.matches.length === 0 ? <p className={styles.empty}>No matches yet.</p> : <ul className={styles.list}>{workspace.matches.map((m) => <li key={m.id}><div><strong>{m.name}</strong><small>ID {m.id}</small></div><Link className={styles.textButton} href={`/matches/${encodeURIComponent(m.id)}`}>Open match <span aria-hidden="true">↗</span></Link></li>)}</ul>}
            <button type="button" className={styles.secondary} disabled={locked} onClick={() => void load()}>Refresh workspace</button>
            <form onSubmit={startMatch}><fieldset disabled={locked}><legend>New match</legend>
              <label className={styles.field}>Match name<input required maxLength={200} value={matchName} onChange={(e) => setMatchName(e.target.value)} placeholder="e.g. Pool 1 · Match 1" /></label>
              <label className={styles.field}>Duration in seconds<input type="number" min="1" max="2147483647" step="1" required value={duration} onChange={(e) => setDuration(e.target.value)} /></label>
              <div className={styles.actions}><button className={styles.primary}>Create match <span aria-hidden="true">→</span></button></div>
            </fieldset></form>
          </section>
        </div>
        <section className={`${styles.card} ${styles.poolWorkspace}`} aria-labelledby="pools-heading">
          <div className={styles.sectionHead}><div><p className={styles.kicker}>05 / POOL SETUP</p><h2 id="pools-heading">Category pools</h2><p>Prepare and review groups for one category at a time.</p></div></div>
          {categories.length === 0 ? <p className={styles.empty}>Add a category and register participants before setting up pools.</p> : <>
            <label className={styles.field}>Category<select value={poolCategory} onChange={(e) => setPoolCategory(e.target.value)}><option value="">Select a category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.id}</option>)}</select></label>
            {poolCategory && <PoolSetup key={poolCategory} tournamentId={tournamentId} categoryId={poolCategory} entrants={participants.filter((p) => workspace.registrations.some((r) => r.categoryId === poolCategory && r.participantId === p.id))} refreshWorkspace={load} workspaceLoading={loading} />}
          </>}
        </section>
      </>}
      <footer className={styles.footer}>RINGSIDE <span>·</span> Shared tournament tools</footer>
    </div>
  </main>;
}
