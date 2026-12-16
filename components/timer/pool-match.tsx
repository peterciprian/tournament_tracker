"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { postJson, requestJson } from "./api";
import type { Match } from "./types";
import styles from "./timer-screen.module.css";
import { isObject, isUuid } from "../../lib/matches/validation";

export type Outcome = "A" | "B" | "none";
export type Result = { version: number; scoreA: number; scoreB: number; outcome: Outcome | null; reason: string | null; committedAt: string };
export type PoolMatch = {
  id: string; matchId: string; categoryId: string; pool: number; bout: number; meeting: number;
  participantA: string; participantB: string; matchVersion: number; completedAt: string | null;
  result: Result | null; resultHistory: Result[];
};

function isResult(value: unknown): value is Result {
  return isObject(value) && Number.isInteger(value.version) && (value.version as number) > 0 &&
    Number.isInteger(value.scoreA) && (value.scoreA as number) >= 0 &&
    Number.isInteger(value.scoreB) && (value.scoreB as number) >= 0 &&
    (value.outcome === "A" || value.outcome === "B" || value.outcome === "none" || value.outcome === null) &&
    (value.reason === null || typeof value.reason === "string") && typeof value.committedAt === "string";
}

export function isPoolMatch(value: unknown): value is PoolMatch {
  return isObject(value) && isUuid(value.id) && isUuid(value.matchId) &&
    isUuid(value.categoryId) &&
    isUuid(value.participantA) && isUuid(value.participantB) &&
    Number.isInteger(value.pool) && Number.isInteger(value.bout) && Number.isInteger(value.meeting) &&
    Number.isInteger(value.matchVersion) && (value.completedAt === null || typeof value.completedAt === "string") &&
    (value.result === null || isResult(value.result)) && Array.isArray(value.resultHistory) &&
    value.resultHistory.every(isResult) && (value.completedAt === null ? value.result === null : value.result !== null);
}

export type PoolContext = { match: PoolMatch; categoryName: string; nameA: string; nameB: string; poolRevisionVersion: number; needsReview: boolean };

function isPoolContext(value: unknown): value is PoolContext {
  return isObject(value) && isPoolMatch(value.match) &&
    typeof value.categoryName === "string" && typeof value.nameA === "string" && typeof value.nameB === "string" &&
    Number.isInteger(value.poolRevisionVersion) && typeof value.needsReview === "boolean";
}

export function usePoolMatch(match: Match | undefined) {
  const [context, setContext] = useState<PoolContext | null>(null);
  const [current, setCurrent] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [lookup, setLookup] = useState<"loading" | "scheduled" | "not_scheduled" | "unavailable">("loading");
  const sequence = useRef(0);
  const matchId = match?.id;

  const refresh = useCallback(async () => {
    if (!matchId) {
      setContext(null);
      setCurrent(false);
      setLookup("loading");
      return;
    }
    const request = ++sequence.current;
    try {
      const response = await requestJson(`/api/matches/${encodeURIComponent(matchId)}/scheduled-context`);
      if (request !== sequence.current) return;
      if (response.statusCode === 404 && response.data.status === "not_found") {
        setContext(null);
        setCurrent(false);
        setLookup("not_scheduled");
        setUpdatedAt(performance.now());
        return;
      }
      if (!response.ok || response.data.status !== "ok" || !isPoolContext(response.data.context) ||
          response.data.context.match.matchId.toLowerCase() !== matchId.toLowerCase()) {
        throw new Error("Invalid scheduled match context");
      }
      setContext(response.data.context);
      setUpdatedAt(performance.now());
      setCurrent(true);
      setLookup("scheduled");
    } catch {
      if (request === sequence.current) {
        setContext(null);
        setCurrent(false);
        setLookup("unavailable");
      }
    }
  }, [matchId]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => void refresh(), 3000);
    return () => { sequence.current++; window.clearInterval(poll); };
  }, [refresh]);

  const invalidate = useCallback(() => { setCurrent(false); void refresh(); }, [refresh]);
  return { context, current, updatedAt, lookup, refresh: invalidate };
}

type ResultInput = { scoreA: number; scoreB: number; outcome: Outcome };
type Pending = { kind: "complete" | "correct"; operationId: string; expectedVersion: number; result: ResultInput; reason?: string | null };

export default function PoolResult({ pool, match, disabled, onLock, onRefresh }: {
  pool: PoolContext; match: Match; disabled: boolean; onLock: (locked: boolean) => void; onRefresh: () => void;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [scoreA, setScoreA] = useState("");
  const [scoreB, setScoreB] = useState("");
  const [outcome, setOutcome] = useState<Outcome | "">("");
  const [reason, setReason] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const pendingRef = useRef<Pending | null>(null);
  const sendingRef = useRef(false);
  const key = `pool-result:${pool.match.id}`;

  const store = useCallback((value: Pending | null) => {
    pendingRef.current = value;
    setPending(value);
    onLock(!!value);
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
      setStorageWarning(false);
    } catch { setStorageWarning(!!value); }
  }, [key, onLock]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) {
        const value: unknown = JSON.parse(saved);
        if (isObject(value) && (value.kind === "complete" || value.kind === "correct") && isUuid(value.operationId) &&
            Number.isInteger(value.expectedVersion) && isObject(value.result) &&
            Number.isInteger(value.result.scoreA) && Number.isInteger(value.result.scoreB) &&
            (value.result.outcome === "A" || value.result.outcome === "B" || value.result.outcome === "none") &&
            (value.kind === "complete" || value.reason === null || typeof value.reason === "string")) {
          store(value as Pending);
          setMessage("A previous result submission has an unknown outcome. Retry it before making changes.");
        }
      }
    } catch { /* Storage is optional. */ }
  }, [key, store]);

  async function send(item: Pending) {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setMessage("Submitting result…");
    const { kind, ...body } = item;
    try {
      const response = await requestJson(`/api/scheduled-matches/${encodeURIComponent(pool.match.id)}/${kind}`, postJson(body));
      if (response.ok && response.data.status === "ok") {
        store(null);
        setOutcome("");
        setMessage("Result saved. Refreshing…");
        onRefresh();
      } else if (["conflict", "invalid", "not_found", "idempotency_conflict"].includes(String(response.data.status))) {
        store(null);
        setMessage(`Result rejected: ${String(response.data.status).replaceAll("_", " ")}. Review the current match before trying again.`);
        onRefresh();
      } else setMessage("Result outcome unknown. Retry the same submission.");
    } catch {
      setMessage("Result outcome unknown. Retry the same submission.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  function submit(kind: Pending["kind"], result: ResultInput, why?: string) {
    if (disabled || pendingRef.current || sendingRef.current) return;
    try {
      const item: Pending = { kind, operationId: crypto.randomUUID(), expectedVersion: kind === "complete" ? match.version : pool.match.result!.version, result, ...(kind === "correct" ? { reason: why || null } : {}) };
      store(item);
      void send(item);
    } catch {
      setMessage("Cannot generate an operation ID. Use a secure browser connection.");
    }
  }

  return <section className={styles.statusBar} style={{ display: "block" }} aria-labelledby="pool-result-heading">
    <h2 id="pool-result-heading">Pool result</h2>
    <p>{pool.categoryName} · Pool {pool.match.pool} · Bout {pool.match.bout} · Meeting {pool.match.meeting}</p>
    <p>Pool revision {pool.poolRevisionVersion}{pool.needsReview ? " · Schedule needs review: pool setup or registrations changed. This match was not rewritten." : ""}</p>
    <p>A: {pool.nameA} · B: {pool.nameB}</p>
    {pool.match.result ? <>
      <p>Recorded result v{pool.match.result.version}: {pool.match.result.scoreA}–{pool.match.result.scoreB} · {pool.match.result.outcome ?? "outcome not recorded"}</p>
      <p>The live scoreboard, timer and cards remain editable. Changes to them do not change the recorded result or qualifier snapshot. Explicitly correct the result below to change it; corrections may require qualifier and bracket review.</p>
      <details><summary>Result history ({pool.match.resultHistory.length})</summary><ol>{pool.match.resultHistory.map((result) =>
        <li key={result.version}>v{result.version}: {result.scoreA}–{result.scoreB} · {result.outcome ?? "outcome not recorded"} · {result.committedAt}{result.reason && ` · ${result.reason}`}</li>)}</ol></details>
      <form onSubmit={(event) => {
        event.preventDefault();
        const a = Number(scoreA), b = Number(scoreB);
        if (scoreA === "" || scoreB === "" || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 2147483647 || b > 2147483647 || !outcome) return;
        if (window.confirm(`Correct the result to ${a}–${b}; outcome ${outcome}?`)) submit("correct", { scoreA: a, scoreB: b, outcome }, reason);
      }}>
        <p>Correct the result (the original score remains in history).</p>
        <label>A score <input type="number" min="0" max="2147483647" step="1" required value={scoreA} onChange={(event) => setScoreA(event.target.value)} /></label>{" "}
        <label>B score <input type="number" min="0" max="2147483647" step="1" required value={scoreB} onChange={(event) => setScoreB(event.target.value)} /></label>{" "}
        <label>Outcome <select required value={outcome} onChange={(event) => setOutcome(event.target.value as Outcome | "")}>
          <option value="">Select explicitly</option><option value="A">A wins</option><option value="B">B wins</option><option value="none">No winner</option>
        </select></label>{" "}
        <label>Reason (optional) <input maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} /></label>{" "}
        <button type="submit" className={styles.secondaryButton} disabled={disabled || !!pending || sending || !outcome}>Correct result</button>
      </form>
    </> : <>
      <p>Judge: confirm the current scoreboard and explicitly select the outcome. No outcome is inferred from the score. The clock does not finish the match automatically, and completing the match does not stop the clock.</p>
      <label>Outcome <select required value={outcome} onChange={(event) => setOutcome(event.target.value as Outcome | "")}>
        <option value="">Select explicitly</option><option value="A">A wins</option><option value="B">B wins</option><option value="none">No winner</option>
      </select></label>{" "}
      <button type="button" className={styles.primaryButton} disabled={disabled || !!pending || sending || !outcome} onClick={() => {
        if (!outcome) return;
        if (window.confirm(`Complete this match with score ${match.scoreA}–${match.scoreB}; outcome ${outcome}?`)) submit("complete", { scoreA: match.scoreA, scoreB: match.scoreB, outcome });
      }}>Complete match · {match.scoreA}–{match.scoreB}</button>
    </>}
    {pending && !sending && <button type="button" className={styles.secondaryButton} onClick={() => void send(pending)}>Retry pending result</button>}
    {storageWarning && pending && <p role="alert">Retry details could not be saved. Keep this page open until the submission is resolved.</p>}
    <p role="status">{message}</p>
  </section>;
}
