"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { generatePools } from "../../lib/tournaments/pools";
import { latestRequest } from "../../lib/tournaments/visible-refresh";
import { postJson, requestJson } from "../timer/api";
import CategoryAdvancement from "./advancement";
import styles from "./workspace.module.css";

type Entrant = { id: string; name: string; club: string };
type Mode = "maximum" | "count";
type Revision = { version: number; operationId: string; rematches: boolean; mode: Mode; value: number; pools: string[][]; finalized: boolean; committedAt: string };
type Request = { operationId: string; expectedVersion: number; rematches: boolean; mode: Mode; value: number; pools: string[][]; finalized: boolean };
type Pending = { request: Request; phase: "unknown" | "conflict" | "rejected" };
type ScheduleRequest = { operationId: string; expectedPoolVersion: number; expectedScheduleVersion: number; durationSeconds: number };
type SchedulePending = { request: ScheduleRequest; phase: "unknown" | "review" };
type ScheduledMatch = { id: string; matchId: string; pool: number; bout: number; meeting: number; participantA: string; participantB: string; completedAt: string | null; result: { scoreA: number; scoreB: number } | null };
type Schedule = { version: number; poolRevisionVersion: number; operationId: string; rematches: boolean; committedAt: string; matches: ScheduledMatch[] };
type ScheduleHistory = { version: number; poolRevisionVersion: number; matchCount: number; committedAt: string };

function scheduleResponse(data: Record<string, unknown>): { schedule: Schedule | null; history: ScheduleHistory[] } | null {
  const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const integer = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  const match = (v: unknown) => record(v) && typeof v.id === "string" && typeof v.matchId === "string" &&
    integer(v.pool) && integer(v.bout) && integer(v.meeting) && typeof v.participantA === "string" &&
    typeof v.participantB === "string" && (v.completedAt === null || typeof v.completedAt === "string") &&
    (v.result === null || (record(v.result) && integer(v.result.scoreA) && integer(v.result.scoreB)));
  const schedule = data.schedule;
  if (data.status !== "ok" || !(schedule === null || (record(schedule) && integer(schedule.version) &&
      integer(schedule.poolRevisionVersion) && typeof schedule.operationId === "string" && typeof schedule.rematches === "boolean" &&
      typeof schedule.committedAt === "string" && Array.isArray(schedule.matches) && schedule.matches.every(match))) ||
      !Array.isArray(data.history) || !data.history.every((item) => record(item) && integer(item.version) &&
        integer(item.poolRevisionVersion) && integer(item.matchCount) && typeof item.committedAt === "string")) return null;
  return { schedule: schedule as Schedule | null, history: data.history as ScheduleHistory[] };
}

function PoolSchedule({ url, storageKey, tournamentId, categoryId, revision, entrants, blocked, contextIssue, draftChanged, refreshPools, onPendingChange }: {
  url: string; storageKey: string; tournamentId: string; categoryId: string; revision: Revision | null; entrants: Entrant[]; blocked: boolean;
  contextIssue: string; draftChanged: boolean; refreshPools: () => Promise<void>; onPendingChange: (pending: boolean) => void;
}) {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [history, setHistory] = useState<ScheduleHistory[]>([]);
  const [duration, setDuration] = useState("");
  const [pending, setPending] = useState<SchedulePending | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const busyRef = useRef(false);
  const loadGate = useRef(latestRequest()).current;

  const savePending = useCallback((item: SchedulePending | null) => {
    setPending(item);
    onPendingChange(!!item);
    try {
      if (item) sessionStorage.setItem(storageKey, JSON.stringify(item));
      else sessionStorage.removeItem(storageKey);
      setStorageWarning(false);
    } catch { setStorageWarning(!!item); }
  }, [onPendingChange, storageKey]);

  const load = useCallback(async () => {
    const isCurrent = loadGate.start();
    setLoading(true);
    setError("");
    try {
      const response = await requestJson(url);
      const result = response.ok ? scheduleResponse(response.data) : null;
      if (!result) throw new Error("Invalid schedule response");
      if (!isCurrent()) return;
      setSchedule(result.schedule);
      setHistory(result.history);
    } catch {
      if (isCurrent()) setError("Could not load the schedule. Check your connection and try again.");
    } finally { if (isCurrent()) setLoading(false); }
  }, [loadGate, url]);
  const refreshContext = useCallback(async () => {
    await Promise.all([load(), refreshPools()]);
  }, [load, refreshPools]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const item = JSON.parse(saved) as SchedulePending;
        const r = item.request;
        if (r && typeof r.operationId === "string" && ["unknown", "review"].includes(item.phase) &&
            Number.isInteger(r.expectedPoolVersion) && r.expectedPoolVersion > 0 &&
            Number.isInteger(r.expectedScheduleVersion) && r.expectedScheduleVersion >= 0 &&
            Number.isInteger(r.durationSeconds) && r.durationSeconds > 0) {
          setPending(item);
          onPendingChange(true);
          setDuration(String(r.durationSeconds));
        }
      }
    } catch { /* Storage is optional. */ }
    void load();
    return () => loadGate.invalidate();
  }, [load, loadGate, onPendingChange, storageKey]);

  async function send(item: SchedulePending) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice("Submitting schedule request…");
    try {
      const response = await requestJson(url, postJson(item.request));
      const result = response.ok ? scheduleResponse(response.data) : null;
      if (result) {
        loadGate.invalidate();
        setLoading(false);
        setError("");
        setSchedule(result.schedule);
        setHistory(result.history);
        savePending(null);
        setNotice("Schedule request accepted. The latest schedule is shown below; refresh the roster and pool setup to check for later changes.");
        await refreshPools();
      } else if (response.statusCode >= 400 && response.statusCode < 500) {
        savePending({ ...item, phase: "review" });
        setNotice(response.data.status === "already_scheduled"
          ? "This pool revision was already scheduled. Review the latest schedule."
          : response.data.status === "idempotency_conflict"
            ? "This operation ID was used for a different request. Review the latest schedule before trying again."
            : "The request was not accepted. The pool or schedule may have changed; review the latest versions before trying again.");
        await Promise.all([load(), refreshPools()]);
      } else {
        setNotice("The schedule outcome is unknown. Retry the same request before making further changes.");
      }
    } catch {
      setNotice("The schedule outcome is unknown. Retry the same request before making further changes.");
    } finally { busyRef.current = false; setBusy(false); }
  }

  const seconds = Number(duration);
  const validDuration = duration.trim() !== "" && Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= 2147483647;
  const assigned = revision?.pools.flat() ?? [];
  const ids = new Set(entrants.map((entrant) => entrant.id));
  const rosterChanged = !!revision && (assigned.length !== entrants.length || new Set(assigned).size !== assigned.length || assigned.some((id) => !ids.has(id)));
  const outdated = !!schedule && (!revision || schedule.poolRevisionVersion !== revision.version || rosterChanged);
  const canSchedule = !!revision?.finalized && !rosterChanged && !draftChanged && !blocked && !loading && !error && !busy && !pending &&
    validDuration && schedule?.poolRevisionVersion !== revision.version;

  function start() {
    if (!canSchedule || !revision) return;
    try {
      const item: SchedulePending = { phase: "unknown", request: { operationId: crypto.randomUUID(), expectedPoolVersion: revision.version, expectedScheduleVersion: schedule?.version ?? 0, durationSeconds: seconds } };
      savePending(item);
      void send(item);
    } catch { setNotice("Could not create an operation ID. Use a secure connection and try again."); }
  }

  const name = (id: string) => {
    const entrant = entrants.find((entry) => entry.id === id);
    return entrant ? `${entrant.name} (${entrant.club}, ${id})` : `Former or unavailable entrant (${id})`;
  };

  return <section className={styles.poolResults} aria-label="Pool match schedule">
    <div className={styles.poolResultsHead}><div><p className={styles.kicker}>MATCHES</p><h3>Pool schedule</h3></div><button type="button" className={styles.secondary} disabled={loading || busy} onClick={() => { void load(); void refreshPools(); }}>Refresh schedule and pools</button></div>
    <p className={styles.helper}>Scheduling creates matches from a finalized pool revision. Each pair meets once, or twice with sides reversed if rematches are allowed. A new finalized revision can be scheduled separately. Refresh the roster to check for registration changes.</p>
    {loading && <p role="status">Loading schedule…</p>}
    {error && <p className={styles.alert} role="alert">{error}</p>}
    {storageWarning && pending && <p className={styles.alert} role="alert">Retry details could not be saved in this browser. Keep this page open until the request is resolved.</p>}
    {(pending || notice) && <div className={styles.alert}><p role="status" aria-live="polite">{notice || (pending?.phase === "unknown" ? "A schedule request has an unknown outcome. Retry the same request." : "Review the latest schedule and pools before proceeding.")}</p>
      {pending && !busy && <div className={styles.actions}>{pending.phase === "unknown"
        ? <button type="button" className={styles.primary} onClick={() => void send(pending)}>Retry same request</button>
        : <button type="button" className={styles.primary} disabled={loading || !!error || blocked} onClick={() => { savePending(null); setNotice("Review the current pool revision and schedule before making a new request."); }}>I will review these versions</button>}</div>}
    </div>}
    {outdated && <p className={styles.alert} role="alert"><strong>Schedule needs review.</strong> It was created from pool revision {schedule?.poolRevisionVersion}; the current pool revision or registrations have changed. Existing matches remain available.</p>}
    {draftChanged && <p className={styles.helper}>Pool edits are not saved. Save and finalize the intended revision before scheduling.</p>}
    {rosterChanged && <p className={styles.alert}>The saved pool revision does not match the current roster. Review and finalize updated pools before scheduling.</p>}
    {!revision?.finalized && <p className={styles.helper}>Finalize a pool revision before scheduling matches.</p>}
    <label className={styles.field}>Match duration (seconds)<input type="number" min="1" max="2147483647" step="1" value={duration} disabled={busy || !!pending} onChange={(event) => setDuration(event.target.value)} /></label>
    <div className={styles.actions}><button type="button" className={styles.primary} disabled={!canSchedule} onClick={start}>Schedule matches</button></div>
    {schedule ? <>
      <p className={styles.helper}>Schedule v{schedule.version} · Pool revision v{schedule.poolRevisionVersion} · Rematches {schedule.rematches ? "allowed" : "not allowed"} · {schedule.matches.length} matches</p>
      {schedule.matches.length === 0 ? <p className={styles.empty}>No pairings in this revision. Scheduling alone does not determine an outcome.</p> : <ol className={styles.list}>{schedule.matches.map((match) => <li key={match.id}><div><strong>Pool {match.pool} · Bout {match.bout}{match.meeting > 1 ? ` · Meeting ${match.meeting}` : ""}</strong><small>{name(match.participantA)} vs {name(match.participantB)}</small><small>{match.completedAt && match.result ? `Recorded result: ${match.result.scoreA}–${match.result.scoreB}` : "No recorded result"}</small></div><Link className={styles.textButton} href={`/matches/${encodeURIComponent(match.matchId)}`}>Open match ↗</Link></li>)}</ol>}
    </> : !loading && !error && <p className={styles.empty}>No schedule yet.</p>}
    <details className={styles.poolHistory}><summary>Schedule history ({history.length})</summary><ol>{history.map((item) => <li key={item.version}><strong>Schedule v{item.version} · Pool revision v{item.poolRevisionVersion}</strong><span>{item.matchCount} matches · {new Date(item.committedAt).toLocaleString()}</span></li>)}</ol><p className={styles.helper}>The list above shows only the latest schedule; earlier matches remain in the tournament workspace.</p></details>
    <CategoryAdvancement
      tournamentId={tournamentId}
      categoryId={categoryId}
      entrants={entrants}
      revision={revision}
      schedule={schedule}
      blocked={blocked || !!error || loading || busy || !!pending}
      contextIssue={contextIssue || (loading ? "Loading the schedule." : error || (busy || pending ? "Resolve the schedule request before selecting qualifiers." : ""))}
      refreshContext={refreshContext}
    />
  </section>;
}

function isRevision(value: unknown): value is Revision {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return Number.isInteger(r.version) && typeof r.operationId === "string" && typeof r.rematches === "boolean" &&
    (r.mode === "maximum" || r.mode === "count") && Number.isInteger(r.value) && (r.value as number) > 0 &&
    Array.isArray(r.pools) && r.pools.every((pool) => Array.isArray(pool) && pool.every((id) => typeof id === "string")) &&
    typeof r.finalized === "boolean" && typeof r.committedAt === "string";
}

function readResponse(data: Record<string, unknown>): { revision: Revision | null; history: Revision[] } | null {
  if (data.status !== "ok" || !(data.revision === null || isRevision(data.revision)) ||
      !Array.isArray(data.history) || !data.history.every(isRevision)) return null;
  return { revision: data.revision as Revision | null, history: data.history as Revision[] };
}

export default function PoolSetup({ tournamentId, categoryId, entrants, refreshWorkspace, workspaceLoading }: { tournamentId: string; categoryId: string; entrants: Entrant[]; refreshWorkspace: () => Promise<void>; workspaceLoading: boolean }) {
  const [revision, setRevision] = useState<Revision | null>(null);
  const [history, setHistory] = useState<Revision[]>([]);
  const [rematches, setRematches] = useState<"" | "yes" | "no">("");
  const [mode, setMode] = useState<"" | Mode>("");
  const [value, setValue] = useState("");
  const [pools, setPools] = useState<string[][] | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const [schedulePending, setSchedulePending] = useState(false);
  const busyRef = useRef(false);
  const pendingRef = useRef<Pending | null>(null);
  const loadGate = useRef(latestRequest()).current;
  const draftInitializedRef = useRef(false);
  const url = `/api/tournaments/${encodeURIComponent(tournamentId)}/categories/${encodeURIComponent(categoryId)}/pools`;
  const storageKey = `tournament-pools-pending:${tournamentId}:${categoryId}`;

  const savePending = useCallback((next: Pending | null) => {
    pendingRef.current = next;
    setPending(next);
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
      setStorageWarning(false);
    } catch { setStorageWarning(!!next); }
  }, [storageKey]);

  const applyDraft = useCallback((r: Pick<Revision, "rematches" | "mode" | "value" | "pools">) => {
    setRematches(r.rematches ? "yes" : "no");
    setMode(r.mode);
    setValue(String(r.value));
    setPools(r.pools.map((pool) => [...pool]));
  }, []);

  const load = useCallback(async () => {
    const isCurrent = loadGate.start();
    setLoading(true);
    setError("");
    try {
      const response = await requestJson(url);
      const result = response.ok ? readResponse(response.data) : null;
      if (!result) throw new Error("Invalid response");
      if (!isCurrent()) return;
      setRevision(result.revision);
      setHistory(result.history);
      if (!draftInitializedRef.current && !pendingRef.current && result.revision) applyDraft(result.revision);
      draftInitializedRef.current = true;
    } catch {
      if (isCurrent()) setError("Could not load pool setup. Check your connection and try again.");
    } finally { if (isCurrent()) setLoading(false); }
  }, [applyDraft, loadGate, url]);
  const refreshPools = load;

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const item = JSON.parse(saved) as Pending;
        if (item.request && typeof item.request.operationId === "string" &&
            ["unknown", "conflict", "rejected"].includes(item.phase) &&
            isRevision({ ...item.request, version: 0, committedAt: "" })) {
          pendingRef.current = item;
          setPending(item);
          applyDraft(item.request);
        }
      }
    } catch { /* Storage is optional. */ }
    void load();
    return () => loadGate.invalidate();
  }, [applyDraft, load, loadGate, storageKey]);

  async function send(item: Pending) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice("Saving pool setup…");
    try {
      const response = await requestJson(url, postJson(item.request));
      const result = response.ok ? readResponse(response.data) : null;
      if (result) {
        loadGate.invalidate();
        setLoading(false);
        setError("");
        draftInitializedRef.current = true;
        setRevision(result.revision);
        setHistory(result.history);
        if (result.revision) applyDraft(result.revision);
        savePending(null);
        setNotice(item.request.finalized ? "Pool setup finalized. You can still edit it." : "Pool draft saved.");
      } else if (response.statusCode === 409) {
        savePending({ ...item, phase: "conflict" });
        setNotice("Another edit was saved first. Your draft is preserved; load the latest version and review before saving again.");
        await load();
      } else if (response.statusCode >= 400 && response.statusCode < 500) {
        savePending({ ...item, phase: "rejected" });
        setNotice("The server did not accept this request. Registrations may have changed; refresh the roster and review your draft before trying again.");
      } else {
        setNotice("The save outcome is unknown. Retry the same request before making further changes.");
      }
    } catch {
      setNotice("The save outcome is unknown. Retry the same request before making further changes.");
    } finally { busyRef.current = false; setBusy(false); }
  }

  const assigned = pools?.flat() || [];
  const entrantIds = new Set(entrants.map((entrant) => entrant.id));
  const stale = !!pools && (assigned.length !== entrants.length || new Set(assigned).size !== assigned.length || assigned.some((id) => !entrantIds.has(id)));
  const numericValue = Number(value);
  const validValue = Number.isSafeInteger(numericValue) && numericValue > 0 && numericValue <= 2147483647;
  const capacityError = mode === "maximum" && validValue && !!pools?.some((pool) => pool.length > numericValue);
  const countError = validValue && !!pools && (mode === "count" ? pools.length !== numericValue : mode === "maximum" && pools.length !== Math.ceil(assigned.length / numericValue));
  const invalidPools = !pools || pools.length === 0 || pools.some((pool) => pool.length === 0);
  const canSave = entrants.length >= 2 && !loading && !error && !busy && !pending && !schedulePending && !!rematches && !!mode && validValue && !stale && !capacityError && !countError && !invalidPools;
  const draftChanged = !!revision && (rematches !== (revision.rematches ? "yes" : "no") ||
    mode !== revision.mode || numericValue !== revision.value || JSON.stringify(pools) !== JSON.stringify(revision.pools));

  function generate() {
    if (!mode || !rematches || !validValue) {
      setNotice("Choose whether rematches are allowed, a pool method, and a positive whole number first.");
      return;
    }
    try {
      setPools(generatePools(entrants, mode, numericValue));
      setNotice("Pools generated. Review the groups and adjust them if needed.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not generate pools. Check your choices.");
    }
  }

  function move(id: string, from: number, to: number) {
    if (!pools || from === to) return;
    if (pools[from].length === 1) { setNotice("A pool cannot be empty. Move another entrant into it first."); return; }
    if (mode === "maximum" && validValue && pools[to].length >= numericValue) { setNotice("That pool is already at the maximum size."); return; }
    setPools(pools.map((pool, index) => index === from ? pool.filter((entry) => entry !== id) : index === to ? [...pool, id] : pool));
    setNotice("Entrant moved. Review the updated pool sizes and clubs.");
  }

  function swap(id: string, from: number, otherId: string) {
    if (!pools || !otherId) return;
    const to = pools.findIndex((pool) => pool.includes(otherId));
    if (to < 0 || from === to) return;
    setPools(pools.map((pool, index) => index === from ? pool.map((entry) => entry === id ? otherId : entry) :
      index === to ? pool.map((entry) => entry === otherId ? id : entry) : pool));
    setNotice("Entrants swapped. Review the updated clubs.");
  }

  function startSave(finalized: boolean) {
    if (!canSave || !pools || !mode || !rematches) return;
    try {
      const item: Pending = { phase: "unknown", request: { operationId: crypto.randomUUID(), expectedVersion: revision?.version ?? 0, rematches: rematches === "yes", mode, value: numericValue, pools: pools.map((pool) => [...pool]), finalized } };
      savePending(item);
      void send(item);
    } catch { setNotice("Could not create an operation ID. Use a secure connection and try again."); }
  }

  return <div className={styles.poolSetup}>
    <div className={styles.poolSummary}>
      <div><strong>{entrants.length} registered {entrants.length === 1 ? "entrant" : "entrants"}</strong><p>Pool assignments are a snapshot of the current registrations. Refresh the roster to see changes by others.</p><button type="button" className={styles.secondary} disabled={workspaceLoading} onClick={() => void refreshWorkspace()}>Refresh roster</button></div>
      <span className={styles.poolBadge}>{revision ? `${revision.finalized ? "Finalized" : "Draft"} · v${revision.version}` : "Not saved"}</span>
    </div>
    {entrants.length === 0 ? <p className={styles.empty}>No entrants in this category yet. Register someone to create pools.</p> : <details className={styles.entrantDetails} open={entrants.length === 1}>
      <summary>View registered entrants ({entrants.length})</summary>
      <ul>{entrants.map((entrant) => <li key={entrant.id}>{entrant.name} <span>· {entrant.club} · {entrant.id}</span></li>)}</ul>
    </details>}
    {entrants.length === 1 && <p className={styles.helper}>Only one entrant is registered. At least two are needed to save a pool setup; no competition outcome is decided.</p>}
    {loading && <p role="status" className={styles.helper}>Loading pool setup…</p>}
    {error && <div className={styles.alert} role="alert">{error}<div className={styles.actions}><button type="button" className={styles.secondary} onClick={() => void load()}>Try again</button></div></div>}
    {storageWarning && pending && <p className={styles.alert} role="alert">Retry details could not be saved in this browser. Keep this page open until the request is resolved.</p>}
    {(notice || pending) && <div className={styles.alert}><p role="status" aria-live="polite">{notice || (pending?.phase === "unknown" ? "A previous save has an unknown outcome. Retry the same request." : "A previous draft needs your review.")}</p>
      {pending && !busy && <div className={styles.actions}>
        {pending.phase === "unknown" ? <button type="button" className={styles.primary} onClick={() => void send(pending)}>Retry same request</button> : <>
          <button type="button" className={styles.primary} disabled={loading || !!error} onClick={() => { applyDraft(pending.request); savePending(null); setNotice("Your draft is ready to review against the latest saved version."); }}>Review and revise draft</button>
          <button type="button" className={styles.secondary} disabled={loading || !!error} onClick={() => { savePending(null); if (revision) applyDraft(revision); else { setPools(null); setMode(""); setValue(""); setRematches(""); } setNotice("Draft discarded."); }}>Discard draft</button>
        </>}
      </div>}
    </div>}
    {stale && <div className={styles.alert} role="alert"><strong>Registrations have changed.</strong> This pool snapshot no longer matches the current entrants. Generate pools again before saving; manual changes will be replaced.</div>}
    <fieldset className={styles.poolControls} disabled={loading || !!error || busy || !!pending || entrants.length === 0}>
      <legend>Pool preferences</legend>
      <fieldset className={styles.choiceGroup}><legend>Allow rematches?</legend><p className={styles.helper}>Record your preference for this category.</p>
        <label><input type="radio" name={`rematches-${categoryId}`} checked={rematches === "yes"} onChange={() => setRematches("yes")} /> Yes, allow rematches</label>
        <label><input type="radio" name={`rematches-${categoryId}`} checked={rematches === "no"} onChange={() => setRematches("no")} /> No rematches</label>
      </fieldset>
      <fieldset className={styles.choiceGroup}><legend>How should pools be sized?</legend>
        <label><input type="radio" name={`mode-${categoryId}`} checked={mode === "maximum"} onChange={() => setMode("maximum")} /> Maximum entrants per pool</label>
        <label><input type="radio" name={`mode-${categoryId}`} checked={mode === "count"} onChange={() => setMode("count")} /> Number of pools</label>
      </fieldset>
      <label className={styles.field}>{mode === "maximum" ? "Maximum entrants per pool" : mode === "count" ? "Number of pools" : "Value"}<input type="number" min="1" step="1" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} /></label>
      <div className={styles.actions}><button type="button" className={styles.secondary} onClick={generate}>{pools ? "Generate again" : "Generate pools"}</button></div>
      <p className={styles.helper}>Generation is reproducible and makes a best effort to spread clubs; it does not guarantee an optimal draw. Generating again replaces manual changes.</p>
    </fieldset>
    {pools && <div className={styles.poolResults}>
      <div className={styles.poolResultsHead}><div><p className={styles.kicker}>REVIEW / ADJUST</p><h3>Pool assignments</h3></div><span className={styles.poolBadge}>{pools.length} {pools.length === 1 ? "pool" : "pools"}</span></div>
      {capacityError && <p className={styles.alert} role="alert">A pool exceeds the selected maximum. Move entrants or generate again before saving.</p>}
      {countError && <p className={styles.alert} role="alert">The assignments do not match the selected pool setting. Generate again before saving.</p>}
      {invalidPools && <p className={styles.alert} role="alert">Every pool must contain at least one entrant.</p>}
      <div className={styles.poolGrid}>{pools.map((pool, index) => {
        const clubs = new Map<string, number>();
        pool.forEach((id) => { const club = entrants.find((e) => e.id === id)?.club; if (club) clubs.set(club, (clubs.get(club) || 0) + 1); });
        return <section className={styles.poolCard} key={index} aria-label={`Pool ${index + 1}`}>
          <div className={styles.poolCardHead}><h4>Pool {index + 1}</h4><span>{pool.length} {pool.length === 1 ? "entrant" : "entrants"}</span></div>
          <p className={styles.clubSummary}>Clubs: {[...clubs].map(([club, count]) => `${club} × ${count}`).join(", ") || "None available"}</p>
          <ul>{pool.map((id) => { const entrant = entrants.find((e) => e.id === id); return <li key={id}><div><strong>{entrant?.name || "No longer registered"}</strong><small>{entrant?.club || id}</small></div>
            {pools.length > 1 && entrant && <div>
              <label className={styles.moveLabel}>Move <span className={styles.srOnly}>{entrant.name}, {entrant.club}, {id}</span><select value={index} disabled={loading || !!error || busy || !!pending} onChange={(e) => move(id, index, Number(e.target.value))}>{pools.map((_, target) => <option key={target} value={target}>Pool {target + 1}</option>)}</select></label>
              <label className={styles.moveLabel}>Swap <span className={styles.srOnly}>{entrant.name}, {entrant.club}, {id}</span><select value="" disabled={loading || !!error || busy || !!pending} onChange={(e) => swap(id, index, e.target.value)}><option value="">Choose entrant</option>{pools.flatMap((otherPool, target) => target === index ? [] : otherPool.map((otherId) => { const other = entrants.find((e) => e.id === otherId); return <option key={otherId} value={otherId}>Pool {target + 1}: {other?.name || otherId} ({other?.club || otherId}, {otherId})</option>; }))}</select></label>
            </div>}
          </li>; })}</ul>
        </section>;
      })}</div>
      <div className={styles.actions}><button type="button" className={styles.primary} disabled={!canSave} onClick={() => startSave(false)}>Save draft</button><button type="button" className={styles.secondary} disabled={!canSave} onClick={() => startSave(true)}>Finalize pools</button></div>
      <p className={styles.helper}>Finalizing is optional and creates a saved revision. You can still edit or regenerate pools afterwards.</p>
    </div>}
    <details className={styles.poolHistory}><summary>Revision history ({history.length})</summary>
      {history.length === 0 ? <p className={styles.helper}>No saved revisions yet.</p> : <ol>{history.map((item) => <li key={`${item.version}-${item.operationId}`}><strong>Version {item.version} · {item.finalized ? "Finalized" : "Draft"}</strong><span>{new Date(item.committedAt).toLocaleString()} · {item.pools.length} pools · {item.mode === "maximum" ? `maximum ${item.value}` : `${item.value} requested`} · Rematches {item.rematches ? "allowed" : "not allowed"}</span><details><summary>View assignments</summary>{item.pools.map((pool, index) => <p key={index}>Pool {index + 1}: {pool.map((id) => { const entrant = entrants.find((e) => e.id === id); return entrant ? `${entrant.name} (${entrant.club}, ${id})` : id; }).join(", ") || "Empty"}</p>)}</details></li>)}</ol>}
      <p className={styles.helper}>Names and clubs shown here reflect the current roster; the saved revision contains entrant IDs.</p>
    </details>
    <PoolSchedule url={`${url}/schedule`} storageKey={`tournament-pool-schedule-pending:${tournamentId}:${categoryId}`}
      tournamentId={tournamentId} categoryId={categoryId}
      revision={revision} entrants={entrants} blocked={loading || !!error || busy || !!pending || workspaceLoading}
      contextIssue={loading ? "Loading pool setup." : error || (workspaceLoading ? "Loading the roster." : busy || pending ? "Resolve the pool setup request before selecting qualifiers." : "")}
      draftChanged={draftChanged} refreshPools={refreshPools} onPendingChange={setSchedulePending} />
  </div>;
}
