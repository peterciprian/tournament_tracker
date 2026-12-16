"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import CardSection from "./card-section";
import FocusedView from "./focused-view";
import Scoreboard from "./scoreboard";
import TimerHeader from "./timer-header";
import TimerSection from "./timer-section";
import { postJson, requestJson } from "./api";
import PoolResult, { usePoolMatch } from "./pool-match";
import type { CardColor, Fencer, Match } from "./types";
import styles from "./timer-screen.module.css";

type Snapshot = { match: Match; serverMs: number; midpoint: number };
type Command = {
  operationId: string;
  expectedVersion: number;
  type: "start" | "pause" | "reset" | "score" | "card";
  payload: Record<string, unknown>;
};

function isMatch(value: unknown): value is Match {
  if (!value || typeof value !== "object") return false;
  const m = value as Match;
  return typeof m.id === "string" && typeof m.tournamentId === "string" &&
    typeof m.tournamentName === "string" && typeof m.name === "string" &&
    Number.isFinite(m.durationSeconds) && Number.isFinite(m.remainingMs) &&
    typeof m.running === "boolean" && (m.startedAt === null || (typeof m.startedAt === "string" && Number.isFinite(Date.parse(m.startedAt)))) &&
    (!m.running || m.startedAt !== null) && Number.isFinite(m.scoreA) &&
    Number.isFinite(m.scoreB) && Number.isInteger(m.version) && Array.isArray(m.cards) &&
    m.cards.every((card) => card && (typeof card.id === "string" || typeof card.id === "number") && (card.fencer === "A" || card.fencer === "B") && (card.color === "Yellow" || card.color === "Red" || card.color === "Black"));
}

export default function TimerScreen({ matchId }: { matchId: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [now, setNow] = useState(0);
  const [lastSuccess, setLastSuccess] = useState<number | null>(null);
  const [availability, setAvailability] = useState<"loading" | "available" | "unavailable" | "not_found">("loading");
  const [pending, setPending] = useState<Command | null>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [resultPending, setResultPending] = useState(false);
  const [selectedFencer, setSelectedFencer] = useState<Fencer>("A");
  const [focused, setFocused] = useState(false);
  const [fullscreenMode, setFullscreenMode] = useState<"pending" | "fullscreen" | "fallback">("pending");
  const screenRef = useRef<HTMLElement>(null);
  const focusButtonRef = useRef<HTMLButtonElement>(null);
  const focusedRef = useRef(false);
  const snapshotRef = useRef<Snapshot | null>(null);
  const pendingRef = useRef<Command | null>(null);
  const sendingRef = useRef(false);
  const activeRef = useRef(false);
  const requestId = useRef(0);
  const appliedRequest = useRef(0);
  const storageKey = `match-command:${matchId}`;

  const storePending = useCallback((command: Command | null) => {
    pendingRef.current = command;
    setPending(command);
    try {
      if (command) sessionStorage.setItem(storageKey, JSON.stringify(command));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Retry remains available while this page stays open. */ }
  }, [storageKey]);

  const refresh = useCallback(async () => {
    const sequence = ++requestId.current;
    const started = performance.now();
    try {
      const result = await requestJson(`/api/matches/${encodeURIComponent(matchId)}`);
      const ended = performance.now();
      if (!activeRef.current || sequence < appliedRequest.current) return false;
      if (!result.ok || result.data.status !== "ok") {
        appliedRequest.current = sequence;
        setAvailability(result.data.status === "not_found" ? "not_found" : "unavailable");
        return false;
      }
      const match = result.data.match;
      const serverMs = typeof result.data.serverTime === "string" ? Date.parse(result.data.serverTime) : NaN;
      if (!isMatch(match) || match.id.toLowerCase() !== matchId.toLowerCase() || !Number.isFinite(serverMs)) throw new Error("Invalid match snapshot");
      const previous = snapshotRef.current;
      if (previous && (match.version < previous.match.version || (match.version === previous.match.version && serverMs < previous.serverMs))) return false;
      const next = { match, serverMs, midpoint: (started + ended) / 2 };
      appliedRequest.current = sequence;
      snapshotRef.current = next;
      setSnapshot(next);
      setNow(ended);
      setLastSuccess(ended);
      setAvailability("available");
      return true;
    } catch {
      if (activeRef.current && sequence >= appliedRequest.current) {
        appliedRequest.current = sequence;
        setAvailability("unavailable");
      }
      return false;
    }
  }, [matchId]);

  useEffect(() => {
    activeRef.current = true;
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const command = JSON.parse(saved) as Command;
        if (typeof command.operationId === "string" && Number.isInteger(command.expectedVersion) &&
          ["start", "pause", "reset", "score", "card"].includes(command.type) &&
          command.payload && typeof command.payload === "object") {
          pendingRef.current = command;
          setPending(command);
          setMessage("A previous command has an unknown outcome. Retry the same command to resolve it.");
        }
      }
    } catch { /* Storage is optional; no local match data is used. */ }
    void refresh();
    const poll = window.setInterval(() => void refresh(), 3000);
    const tick = window.setInterval(() => setNow(performance.now()), 250);
    return () => { activeRef.current = false; window.clearInterval(poll); window.clearInterval(tick); };
  }, [refresh, storageKey]);

  async function send(command: Command) {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setMessage("Sending command…");
    try {
      const result = await requestJson(`/api/matches/${encodeURIComponent(matchId)}/commands`, postJson(command));
      if (!activeRef.current) return;
      const status = result.data.status;
      if (result.ok && status === "ok") {
        storePending(null);
        setLastSuccess(null);
        setMessage("Command accepted. Refreshing match…");
        const updated = await refresh();
        if (activeRef.current) setMessage(updated ? "Command accepted." : "Command accepted, but the latest match is unavailable.");
      } else if (status === "conflict" || status === "invalid" || status === "not_found" || status === "idempotency_conflict") {
        storePending(null);
        setLastSuccess(null);
        setMessage(status === "conflict" ? "Conflict: the match changed elsewhere. Your command was not applied; review the refreshed match." : `Command rejected: ${String(status).replaceAll("_", " ")}. No local change was made.`);
        await refresh();
      } else {
        setMessage("Command outcome unknown. Retry the same command before making other changes.");
      }
    } catch {
      if (activeRef.current) setMessage("Command outcome unknown. Retry the same command before making other changes.");
    } finally {
      sendingRef.current = false;
      if (activeRef.current) setSending(false);
    }
  }

  const pool = usePoolMatch(snapshot?.match);
  const poolUnavailable = pool.lookup === "loading" || pool.lookup === "unavailable" ||
    (pool.lookup === "scheduled" && (!pool.current || now - pool.updatedAt > 9000 ||
    !pool.context || pool.context.match.matchVersion !== snapshot?.match.version));
  const stale = lastSuccess === null || now - lastSuccess > 9000;
  const disabled = availability !== "available" || stale || !!pending || sending || resultPending || poolUnavailable || !!pool.context?.match.completedAt;
  const resultDisabled = availability !== "available" || stale || !!pending || sending || poolUnavailable;
  const status = sending ? "Command pending" : pending || resultPending ? "Submission pending" : availability === "loading" ? "Connecting" : availability === "not_found" ? "Match not found" : availability === "unavailable" ? "Unavailable" : stale || poolUnavailable ? "Stale" : pool.context?.match.completedAt ? "Completed" : "Synced";

  function command(type: Command["type"], payload: Command["payload"] = {}) {
    if (disabled || lastSuccess === null || performance.now() - lastSuccess > 9000 || sendingRef.current || pendingRef.current || !snapshotRef.current) return;
    try {
      const next = { operationId: crypto.randomUUID(), expectedVersion: snapshotRef.current.match.version, type, payload };
      storePending(next);
      void send(next);
    } catch {
      setMessage("Cannot generate an operation ID. Use a secure browser connection and try again.");
    }
  }

  function exitFocused() {
    if (document.fullscreenElement === screenRef.current) {
      void document.exitFullscreen().catch(() => setMessage("Could not exit fullscreen. Try Escape or exit again."));
    } else {
      focusedRef.current = false;
      setFocused(false);
      window.setTimeout(() => focusButtonRef.current?.focus(), 0);
    }
  }

  useEffect(() => {
    const changed = () => {
      if (document.fullscreenElement !== screenRef.current) {
        focusedRef.current = false;
        setFocused(false);
        window.setTimeout(() => focusButtonRef.current?.focus(), 0);
      }
    };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  async function enterFocused() {
    focusedRef.current = true;
    setFocused(true);
    setFullscreenMode("pending");
    try {
      if (!screenRef.current?.requestFullscreen || !document.fullscreenEnabled) throw new Error("Unavailable");
      await screenRef.current.requestFullscreen();
      if (!focusedRef.current) {
        if (document.fullscreenElement === screenRef.current) await document.exitFullscreen();
      } else {
        setFullscreenMode("fullscreen");
      }
    } catch {
      if (focusedRef.current) setFullscreenMode("fallback");
    }
  }

  const match = snapshot?.match;
  const scoreA = pool.context?.match.result?.scoreA ?? match?.scoreA ?? 0;
  const scoreB = pool.context?.match.result?.scoreB ?? match?.scoreB ?? 0;
  const remainingMs = snapshot && match ? match.remainingMs - (match.running && match.startedAt ? snapshot.serverMs - Date.parse(match.startedAt) + Math.max(0, now - snapshot.midpoint) : 0) : 0;
  const retry = () => { if (pendingRef.current && !sendingRef.current) void send(pendingRef.current); };
  const connectionDetail = poolUnavailable ? "Pool match details unavailable, stale, or not in the current schedule. Controls are disabled." : availability === "unavailable" ? "The match service is unavailable." :
    availability === "not_found" ? "The match was not found." :
    availability === "available" && stale ? "The last match snapshot is stale." : "";
  const detail = `${message ? `${message} ` : ""}${connectionDetail ? `${connectionDetail} ` : ""}${status === "Synced" ? "Updates are polled every few seconds." : "Controls are disabled until the match is current."}`;

  return <main className={styles.screen} ref={screenRef}>
    {match && focused ? <FocusedView remainingMs={remainingMs} running={match.running} scoreA={scoreA} scoreB={scoreB} nameA={pool.context?.nameA} nameB={pool.context?.nameB} disabled={disabled} status={status} message={detail} canRetry={!!pending && !sending} fullscreenMode={fullscreenMode} onToggle={() => command(match.running ? "pause" : "start")} onRetry={retry} onExit={exitFocused} /> : <>
      {match ? <TimerHeader match={match} status={status} /> : <header className={styles.identityBar}><h1>Match timer</h1><Link href="/">Create a match</Link></header>}
      <div className={styles.content}>
        <section className={styles.prototypeNotice}><span className={styles.noticeIcon} aria-hidden="true">!</span><p><strong>Public editing.</strong> Anyone with this link can change this match. Check the sync status before acting.</p></section>
        <div className={`${styles.statusBar} ${styles.statusMessage}`} role="status" aria-live="polite">
          <div><strong>{status}</strong><p>{detail}</p></div>
          <div className={styles.actionRow}>{pending && !sending && <button className={styles.secondaryButton} type="button" onClick={retry}>Retry pending command</button>}<button className={styles.secondaryButton} type="button" onClick={() => void refresh()}>Refresh</button></div>
        </div>
        {match && <>
          {pool.context && <PoolResult pool={pool.context} match={match} disabled={resultDisabled} onLock={setResultPending} onRefresh={() => { pool.refresh(); void refresh(); }} />}
          <div className={styles.focusedViewAction}><div><strong>Share this match</strong><span>Copy the address from your browser. Tournament ID: {match.tournamentId}</span></div><button ref={focusButtonRef} className={styles.focusedViewButton} type="button" onClick={() => void enterFocused()}>Enter focused view</button></div>
          <div className={styles.mainGrid}>
            <TimerSection remainingMs={remainingMs} running={match.running} disabled={disabled} onToggle={() => command(match.running ? "pause" : "start")} onReset={() => { if (window.confirm("Reset the match timer?")) command("reset"); }} />
            <Scoreboard scoreA={scoreA} scoreB={scoreB} nameA={pool.context?.nameA} nameB={pool.context?.nameB} disabled={disabled} onAdjust={(fencer, delta) => command("score", { fencer, delta })} />
            <CardSection cards={match.cards} selectedFencer={selectedFencer} nameA={pool.context?.nameA} nameB={pool.context?.nameB} disabled={disabled} onFencerChange={setSelectedFencer} onAddCard={(color: CardColor) => command("card", { fencer: selectedFencer, color })} />
          </div>
          <footer className={styles.statusBar}><span>Match version {match.version}</span><span>All changes are shared.</span></footer>
        </>}
      </div>
    </>}
  </main>;
}
