"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { latestRequest, refreshOnVisible } from "../../lib/tournaments/visible-refresh";
import { postJson, requestJson } from "../timer/api";
import styles from "./workspace.module.css";

type Entrant = { id: string; name: string; club: string };
type PoolRevision = { version: number; pools: string[][]; finalized: boolean };
type ScheduledMatch = { id: string; participantA: string; participantB: string; completedAt: string | null; result: { scoreA: number; scoreB: number } | null };
type Schedule = { version: number; poolRevisionVersion: number; matches: ScheduledMatch[] };
type SelectionItem = { participantId: string; poolIndex: number };
type Selection = {
  version: number;
  operationId: string;
  poolVersion: number;
  scheduleVersion: number;
  selections: SelectionItem[];
  committedAt: string;
  stale?: boolean;
};
type BracketSlot = { participantId: string | null; bye: boolean };
type BracketDraft = {
  version: number;
  operationId: string;
  selectionVersion: number;
  slots: BracketSlot[];
  thirdPlace: boolean;
  complete: boolean;
  committedAt: string;
  stale?: boolean;
};
type Eligibility = {
  poolVersion: number;
  scheduleVersion: number;
  poolFinalized: boolean;
  scheduleValid: boolean;
  resultsComplete: boolean;
  selectionStale: boolean;
  draftStale: boolean;
  needsReview: boolean;
  resultFingerprint: string | null;
};
type Advancement = {
  status: string;
  selection: Selection | null;
  draft: BracketDraft | null;
  selectionHistory: Selection[];
  draftHistory: BracketDraft[];
  eligibility: Eligibility;
};
type SelectionRequest = {
  operationId: string;
  expectedVersion: number;
  expectedPoolVersion: number;
  expectedScheduleVersion: number;
  expectedResultFingerprint: string;
  selections: SelectionItem[];
};
type BracketRequest = {
  operationId: string;
  expectedVersion: number;
  expectedSelectionVersion: number;
  slots: BracketSlot[];
  thirdPlace: boolean;
};
type Pending =
  | { kind: "selection"; request: SelectionRequest; phase: "unknown" | "review" }
  | { kind: "bracket"; request: BracketRequest; phase: "unknown" | "review" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function nonnegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function readSelection(value: unknown): value is Selection {
  return isRecord(value) && nonnegativeInteger(value.version) && typeof value.operationId === "string" &&
    nonnegativeInteger(value.poolVersion) && nonnegativeInteger(value.scheduleVersion) &&
    typeof value.committedAt === "string" && (value.stale === undefined || typeof value.stale === "boolean") &&
    Array.isArray(value.selections) && value.selections.every((item) =>
      isRecord(item) && typeof item.participantId === "string" && nonnegativeInteger(item.poolIndex));
}

function readSlot(value: unknown): value is BracketSlot {
  return isRecord(value) && (value.participantId === null || typeof value.participantId === "string") &&
    typeof value.bye === "boolean" && (value.participantId === null || !value.bye);
}

function readDraft(value: unknown): value is BracketDraft {
  return isRecord(value) && nonnegativeInteger(value.version) && typeof value.operationId === "string" &&
    nonnegativeInteger(value.selectionVersion) && Array.isArray(value.slots) && value.slots.every(readSlot) &&
    typeof value.thirdPlace === "boolean" && typeof value.complete === "boolean" &&
    typeof value.committedAt === "string" && (value.stale === undefined || typeof value.stale === "boolean");
}

function readEligibility(value: unknown): value is Eligibility {
  return isRecord(value) && nonnegativeInteger(value.poolVersion) && nonnegativeInteger(value.scheduleVersion) &&
    typeof value.poolFinalized === "boolean" && typeof value.scheduleValid === "boolean" &&
    typeof value.resultsComplete === "boolean" && typeof value.selectionStale === "boolean" &&
    typeof value.draftStale === "boolean" && typeof value.needsReview === "boolean" &&
    (value.resultFingerprint === null || typeof value.resultFingerprint === "string");
}

function readAdvancement(data: Record<string, unknown>): Advancement | null {
  const draft = Object.hasOwn(data, "draft") ? data.draft : data.bracketDraft;
  const draftHistory = Object.hasOwn(data, "draftHistory") ? data.draftHistory : data.bracketDraftHistory;
  const eligibility = Object.hasOwn(data, "eligibility") ? data.eligibility : data.live;
  if (!["ok", "needs_review", "conflict", "invalid", "not_found", "idempotency_conflict"].includes(String(data.status)) ||
      !(data.selection === null || readSelection(data.selection)) ||
      !(draft === null || readDraft(draft)) ||
      !Array.isArray(data.selectionHistory) || !data.selectionHistory.every(readSelection) ||
      !Array.isArray(draftHistory) || !draftHistory.every(readDraft) ||
      !readEligibility(eligibility)) return null;
  return {
    status: String(data.status),
    selection: data.selection as Selection | null,
    draft: draft as BracketDraft | null,
    selectionHistory: data.selectionHistory as Selection[],
    draftHistory: draftHistory as BracketDraft[],
    eligibility,
  };
}

export default function CategoryAdvancement({
  tournamentId,
  categoryId,
  entrants,
  revision,
  schedule,
  blocked,
  contextIssue,
  refreshContext,
}: {
  tournamentId: string;
  categoryId: string;
  entrants: Entrant[];
  revision: PoolRevision | null;
  schedule: Schedule | null;
  blocked: boolean;
  contextIssue: string;
  refreshContext: () => Promise<void>;
}) {
  const baseUrl = `/api/tournaments/${encodeURIComponent(tournamentId)}/categories/${encodeURIComponent(categoryId)}/advancement`;
  const storageKey = `tournament-advancement-pending:${tournamentId}:${categoryId}`;
  const [data, setData] = useState<Advancement | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [slots, setSlots] = useState<BracketSlot[]>([]);
  const [thirdPlace, setThirdPlace] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const busyRef = useRef(false);
  const pendingRef = useRef<Pending | null>(null);
  const selectionTouchedRef = useRef(false);
  const loadGate = useRef(latestRequest()).current;
  const draftInitializedRef = useRef(false);

  const savePending = useCallback((next: Pending | null) => {
    pendingRef.current = next;
    setPending(next);
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
      setStorageWarning(false);
    } catch {
      setStorageWarning(!!next);
    }
  }, [storageKey]);

  const hydrateDrafts = useCallback((next: Advancement) => {
    if (!selectionTouchedRef.current) {
      setSelectedIds(next.selection?.selections.map((item) => item.participantId) ?? []);
    }
    setSlots(next.draft ? next.draft.slots.map((slot) => ({ ...slot })) : []);
    setThirdPlace(next.draft?.thirdPlace ?? false);
  }, []);

  const load = useCallback(async () => {
    const isCurrent = loadGate.start();
    setLoading(true);
    setError("");
    try {
      const response = await requestJson(baseUrl);
      const result = response.ok ? readAdvancement(response.data) : null;
      if (!result) throw new Error("Invalid advancement response");
      if (!isCurrent()) return;
      setData(result);
      if (!draftInitializedRef.current && !pendingRef.current) hydrateDrafts(result);
      draftInitializedRef.current = true;
    } catch {
      if (isCurrent()) setError("Could not load qualifier and bracket data. Check your connection and try again.");
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [baseUrl, hydrateDrafts, loadGate]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const item = JSON.parse(saved) as Pending;
        if (item && (item.kind === "selection" || item.kind === "bracket") &&
            item.request && typeof item.request.operationId === "string" &&
            (item.phase === "unknown" || item.phase === "review")) {
          pendingRef.current = item;
          setPending(item);
          if (item.kind === "selection" && Array.isArray(item.request.selections)) {
            const ids = item.request.selections.filter((entry) => entry && typeof entry.participantId === "string").map((entry) => entry.participantId);
            setSelectedIds(ids);
            selectionTouchedRef.current = true;
          }
          if (item.kind === "bracket" && Array.isArray(item.request.slots)) {
            setSlots(item.request.slots);
            setThirdPlace(item.request.thirdPlace);
          }
        }
      }
    } catch { /* Retry storage is optional. */ }
    void load();
    return () => loadGate.invalidate();
  }, [load, loadGate, storageKey]);

  useEffect(() => refreshOnVisible(document, window, () => {
    void load();
    void refreshContext();
  }), [load, refreshContext]);

  function applyResult(result: Advancement, item: Pending) {
    loadGate.invalidate();
    setLoading(false);
    setError("");
    draftInitializedRef.current = true;
    setData(result);
    savePending(null);
    if (item.kind === "selection") {
      const ids = result.selection?.selections.map((selection) => selection.participantId) ?? [];
      setSelectedIds(ids);
      selectionTouchedRef.current = false;
      if (!result.draft) setSlots([]);
    } else {
      setSlots(result.draft?.slots.map((slot) => ({ ...slot })) ?? []);
      setThirdPlace(result.draft?.thirdPlace ?? false);
    }
    const currentOperation = item.kind === "selection" ? result.selection?.operationId : result.draft?.operationId;
    setNotice(currentOperation !== item.request.operationId
      ? "Your request was already saved, but a newer revision now exists. Showing the latest revision."
      : item.kind === "selection"
      ? "Qualifier selection saved as a versioned revision."
      : "Bracket draft saved. This records a draft only; it does not create matches or determine outcomes.");
    void refreshContext();
  }

  async function send(item: Pending) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(item.kind === "selection" ? "Saving qualifier selection…" : "Saving bracket draft…");
    try {
      const url = item.kind === "selection" ? `${baseUrl}/qualifiers` : `${baseUrl}/bracket`;
      const response = await requestJson(url, postJson(item.request));
      const result = readAdvancement(response.data);
      if (response.ok && result?.status === "ok") {
        applyResult(result, item);
      } else if (response.statusCode === 409 || result?.status === "conflict" || result?.status === "needs_review") {
        savePending({ ...item, phase: "review" });
        setNotice(result?.status === "needs_review"
          ? "The latest pools, schedule, or results need review. Your exact request is preserved; refresh before revising."
          : "Another revision was saved first. Your exact request is preserved while the latest data is refreshed.");
        await Promise.all([load(), refreshContext()]);
      } else if ((response.statusCode >= 400 && response.statusCode < 500) ||
          ["invalid", "not_found", "idempotency_conflict"].includes(String(result?.status))) {
        savePending({ ...item, phase: "review" });
        setNotice(`The request was not accepted (${String(result?.status || response.statusCode).replaceAll("_", " ")}). Refresh and review the current versions before making a new request.`);
        await Promise.all([load(), refreshContext()]);
      } else {
        setNotice("The outcome is unknown. Retry the exact same operation ID and payload before making further changes.");
      }
    } catch {
      setNotice("The outcome is unknown. Retry the exact same operation ID and payload before making further changes.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const eligibility = data?.eligibility;
  const assignedEntrants = revision?.pools.flat() ?? [];
  const entrantIds = new Set(entrants.map((entrant) => entrant.id));
  const rosterChanged = !!revision && (assignedEntrants.length !== entrants.length ||
    new Set(assignedEntrants).size !== assignedEntrants.length || assignedEntrants.some((id) => !entrantIds.has(id)));
  const contextMatches = !!revision && !!schedule && !!eligibility &&
    revision.finalized && eligibility.poolFinalized && eligibility.scheduleValid &&
    schedule.poolRevisionVersion === revision.version && eligibility.poolVersion === revision.version &&
    schedule.version === eligibility.scheduleVersion && schedule.matches.length > 0 && !rosterChanged;
  const resultsComplete = !!eligibility?.resultsComplete &&
    !!schedule?.matches.length && schedule.matches.every((match) => match.completedAt !== null && match.result !== null);
  const selectionIsStale = !data || !!eligibility?.selectionStale || !contextMatches || !resultsComplete ||
    (!!data.selection && data.selection.stale);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectionPayload = (revision?.pools ?? []).flatMap((pool, poolIndex) =>
    pool.filter((participantId) => selectedSet.has(participantId)).map((participantId) => ({ participantId, poolIndex })));
  const canSaveSelection = !!revision && !!eligibility && contextMatches && resultsComplete &&
    !!eligibility.resultFingerprint && selectionPayload.length === selectedIds.length &&
    new Set(selectedIds).size === selectedIds.length &&
    !loading && !error && !busy && !pending && !blocked;

  const qualifierIds = data?.selection?.selections.map((item) => item.participantId) ?? [];
  const qualifierSet = new Set(qualifierIds);
  const slotParticipantIds = slots.flatMap((slot) => slot.participantId ? [slot.participantId] : []);
  const slotIdSet = new Set(slotParticipantIds);
  const coverageValid = slotParticipantIds.length === qualifierIds.length &&
    slotIdSet.size === qualifierIds.length && qualifierIds.every((id) => slotIdSet.has(id)) &&
    slotParticipantIds.every((id) => qualifierSet.has(id));
  const slotCoverageCurrent = !!data?.selection && !selectionIsStale && !data.selection.stale;
  const canSaveBracket = !!data?.selection && slotCoverageCurrent && coverageValid &&
    !loading && !error && !busy && !pending && !blocked;
  const unresolvedSlots = slots.filter((slot) => slot.participantId === null && !slot.bye).length;
  const name = (id: string) => {
    const entrant = entrants.find((entry) => entry.id === id);
    return entrant ? `${entrant.name} · ${entrant.club}` : `Unavailable entrant · ${id}`;
  };

  function startSelection() {
    if (!canSaveSelection || !data || !eligibility) return;
    try {
      const item: Pending = {
        kind: "selection",
        phase: "unknown",
        request: {
          operationId: crypto.randomUUID(),
          expectedVersion: data.selection?.version ?? 0,
          expectedPoolVersion: eligibility.poolVersion,
          expectedScheduleVersion: eligibility.scheduleVersion,
          expectedResultFingerprint: eligibility.resultFingerprint!,
          selections: selectionPayload.map((entry) => ({ ...entry })),
        },
      };
      savePending(item);
      void send(item);
    } catch {
      setNotice("Could not create an operation ID. Use a secure connection and try again.");
    }
  }

  function startBracket() {
    if (!canSaveBracket || !data?.selection) return;
    try {
      const item: Pending = {
        kind: "bracket",
        phase: "unknown",
        request: {
          operationId: crypto.randomUUID(),
          expectedVersion: data.draft?.version ?? 0,
          expectedSelectionVersion: data.selection.version,
          slots: slots.map((slot) => ({ ...slot })),
          thirdPlace,
        },
      };
      savePending(item);
      void send(item);
    } catch {
      setNotice("Could not create an operation ID. Use a secure connection and try again.");
    }
  }

  function revisePending() {
    if (!pending || pending.phase !== "review" || busy) return;
    const item = pending;
    if (item.kind === "selection") {
      setSelectedIds(item.request.selections.map((entry) => entry.participantId));
      selectionTouchedRef.current = true;
    } else {
      setSlots(item.request.slots.map((slot) => ({ ...slot })));
      setThirdPlace(item.request.thirdPlace);
    }
    savePending(null);
    setNotice("Your preserved draft is editable. Review it against the refreshed pool, schedule, and selection versions.");
  }

  function discardPending() {
    savePending(null);
    selectionTouchedRef.current = false;
    if (data) hydrateDrafts(data);
    setNotice("The unresolved request draft was discarded. The latest saved revisions remain unchanged.");
  }

  function updateSelection(participantId: string, checked: boolean) {
    selectionTouchedRef.current = true;
    setSelectedIds((current) => checked
      ? current.includes(participantId) ? current : [...current, participantId]
      : current.filter((id) => id !== participantId));
  }

  return <section className={styles.advancement} aria-labelledby={`advancement-heading-${categoryId}`}>
    <div className={styles.poolResultsHead}>
      <div><p className={styles.kicker}>NEXT / REVIEW ONLY</p><h3 id={`advancement-heading-${categoryId}`}>Qualifiers &amp; bracket draft</h3></div>
      <button type="button" className={styles.secondary} disabled={loading || busy} onClick={() => {
        void load();
        void refreshContext();
      }}>Refresh advancement and pool context</button>
    </div>
    <p className={styles.helper}>Choose qualifiers from completed pool results, then place them in an editable bracket draft. Saving does not create matches, advance participants, or decide outcomes.</p>
    {loading && <p className={styles.helper} role="status">Loading advancement revisions…</p>}
    {error && <div className={styles.alert} role="alert"><p>{error}</p><button type="button" className={styles.secondary} onClick={() => { void load(); void refreshContext(); }}>Try again</button></div>}
    {contextIssue && <p className={styles.alert} role="status">Qualifier selection unavailable: {contextIssue} Use “Refresh advancement and pool context” to retry loading.</p>}
    {storageWarning && pending && <p className={styles.alert} role="alert">Retry details could not be saved in this browser. Keep this page open until the request is resolved.</p>}
    {(pending || notice) && <div className={styles.alert}>
      <p role="status" aria-live="polite">{notice || (pending?.phase === "unknown"
        ? "A request has an unknown outcome. Retry the exact same request."
        : "A previous request needs review; its operation ID and payload are preserved.")}</p>
      {pending && !busy && <div className={styles.actions}>
        {pending.phase === "unknown"
          ? <button type="button" className={styles.primary} onClick={() => void send(pending)}>Retry exact same request</button>
          : <>
            <button type="button" className={styles.primary} disabled={loading || !!error || blocked} onClick={revisePending}>Review preserved draft</button>
            <button type="button" className={styles.secondary} disabled={loading || !!error || blocked} onClick={discardPending}>Discard request draft</button>
          </>}
      </div>}
    </div>}
    {!revision?.finalized && <p className={styles.alert} role="status">Finalize a pool revision before selecting qualifiers.</p>}
    {revision?.finalized && !schedule && <p className={styles.alert} role="status">No saved pool schedule is available. Schedule pool matches before selecting qualifiers.</p>}
    {rosterChanged && <p className={styles.alert} role="status">The saved pools do not match the roster. Refresh the roster and review the pool assignments.</p>}
    {revision && schedule && eligibility && (schedule.poolRevisionVersion !== revision.version ||
      eligibility.poolVersion !== revision.version || eligibility.scheduleVersion !== schedule.version ||
      !eligibility.poolFinalized || !eligibility.scheduleValid) &&
      <p className={styles.alert} role="status">The pool, schedule, and advancement context do not match. Refresh advancement and pool context; review the finalized pools and schedule if the mismatch remains.</p>}
    {schedule && schedule.matches.length === 0 && <p className={styles.alert} role="status">The schedule has no pool matches. Review the pools and schedule before selecting qualifiers.</p>}
    {schedule && schedule.matches.length > 0 && !resultsComplete && <p className={styles.alert} role="status">Qualifier selection requires a completed result for every scheduled pool match and server confirmation. Record missing results or refresh advancement and pool context. No standings or winners are inferred here.</p>}
    {contextMatches && resultsComplete && !eligibility?.resultFingerprint && <p className={styles.alert} role="status">The results fingerprint is unavailable. Refresh advancement and pool context before saving qualifiers.</p>}
    {(revision && schedule && (rosterChanged || eligibility?.needsReview || eligibility?.selectionStale ||
      eligibility?.draftStale || (data?.selection && data.selection.stale) || (data?.draft && data.draft.stale))) &&
      <p className={styles.alert} role="alert"><strong>Advancement needs review.</strong> The saved pool revision, schedule, results, selection, or bracket draft no longer matches the current context. Refresh the roster and saved revisions before making a new selection.</p>}
    {data?.status === "needs_review" && <p className={styles.alert} role="alert">The server reports that advancement data needs review. Existing revisions are shown for reference and are not treated as current.</p>}

    <div className={styles.advancementBlock}>
      <div className={styles.poolResultsHead}><div><p className={styles.kicker}>01 / QUALIFIER SELECTION</p><h4>Select from each pool</h4></div>
        <span className={styles.poolBadge}>{selectedIds.length} selected</span></div>
      {!revision || revision.pools.length === 0
        ? <p className={styles.empty}>No saved pools are available.</p>
        : <div className={styles.qualifierGrid}>{revision.pools.map((pool, poolIndex) => <fieldset className={styles.qualifierPool} key={poolIndex} disabled={loading || !!error || busy || !!pending || blocked || !contextMatches || !resultsComplete}>
          <legend>Pool {poolIndex + 1}</legend>
          <p className={styles.helper}>Select any number of eligible participants in this pool.</p>
          {pool.map((id) => <label className={styles.qualifierOption} key={id}>
            <input type="checkbox" checked={selectedSet.has(id)} onChange={(event) => updateSelection(id, event.target.checked)} />
            <span><strong>{name(id)}</strong><small>{id}</small></span>
          </label>)}
        </fieldset>)}</div>}
      {selectedIds.length === 0 && <p className={styles.helper}>No participants selected. Selection is an organizer choice, not an automatically generated standing.</p>}
      {selectedIds.filter((id) => !assignedEntrants.includes(id)).map((id) =>
        <p className={styles.alert} key={id}>Previously selected but not in current pools: {name(id)}{" "}
          <button type="button" className={styles.secondary} disabled={loading || busy || !!pending || blocked}
            onClick={() => updateSelection(id, false)}>Remove from selection</button></p>)}
      <div className={styles.actions}><button type="button" className={styles.primary} disabled={!canSaveSelection} onClick={startSelection}>Save qualifier selection</button></div>
      {data?.selection && <p className={styles.helper}>Saved selection v{data.selection.version} · Pool v{data.selection.poolVersion} · Schedule v{data.selection.scheduleVersion} · {data.selection.selections.length} selected{data.selection.stale ? " · stale" : ""}</p>}
    </div>

    <div className={styles.advancementBlock}>
      <div className={styles.poolResultsHead}><div><p className={styles.kicker}>02 / BRACKET DRAFT</p><h4>Arrange selected qualifiers</h4></div>
        <span className={styles.poolBadge}>{slots.length} slots</span></div>
      {!data?.selection && <p className={styles.empty}>Save a qualifier selection before arranging bracket slots.</p>}
      {data?.selection && <>
        <p className={styles.helper}>Use Move up and Move down to set any slot position. Every selected qualifier must appear exactly once; unresolved slots and explicit byes are additional draft slots.</p>
        {!coverageValid && <p className={styles.alert} role="alert">Coverage is incomplete: assign every currently selected qualifier exactly once before saving. A byed or unresolved slot does not count as a participant assignment.</p>}
        {coverageValid && unresolvedSlots > 0 && <p className={styles.helper}>This draft has {unresolvedSlots} unresolved slot{unresolvedSlots === 1 ? "" : "s"}. Saving remains allowed when qualifier coverage is exact; the saved draft will be incomplete.</p>}
        {slots.length === 0 && <p className={styles.empty}>No slots yet. Add slots and explicitly choose their occupants.</p>}
        <ol className={styles.bracketSlots} aria-label="Bracket draft positions">
          {slots.map((slot, index) => {
            const selectedInOtherSlot = new Set(slots.flatMap((entry, otherIndex) =>
              otherIndex !== index && entry.participantId ? [entry.participantId] : []));
            return <li key={`slot-${index}`}>
              <span className={styles.slotPosition}>Position {index + 1}</span>
              <label className={styles.slotSelect}>Participant
                <select value={slot.participantId ?? ""} disabled={loading || !!error || busy || !!pending || blocked || selectionIsStale}
                  onChange={(event) => {
                    const participantId = event.target.value || null;
                    setSlots((current) => current.map((entry, slotIndex) =>
                      slotIndex === index ? { participantId, bye: false } : entry));
                  }}>
                  <option value="">Unresolved slot</option>
                  {qualifierIds.map((id) => <option key={id} value={id} disabled={selectedInOtherSlot.has(id)}>{name(id)}</option>)}
                </select>
              </label>
              {slot.participantId === null && <label className={styles.byeToggle}>
                <input type="checkbox" checked={slot.bye} disabled={loading || !!error || busy || !!pending || blocked || selectionIsStale}
                  onChange={(event) => setSlots((current) => current.map((entry, slotIndex) =>
                    slotIndex === index ? { participantId: null, bye: event.target.checked } : entry))} />
                Explicit bye
              </label>}
              <div className={styles.slotActions}>
                <button type="button" className={styles.secondary} aria-label={`Move position ${index + 1} up`} disabled={index === 0 || loading || !!pending || busy || blocked}
                  onClick={() => setSlots((current) => current.map((entry, slotIndex) =>
                    slotIndex === index - 1 ? current[index] : slotIndex === index ? current[index - 1] : entry))}>Move up</button>
                <button type="button" className={styles.secondary} aria-label={`Move position ${index + 1} down`} disabled={index === slots.length - 1 || loading || !!pending || busy || blocked}
                  onClick={() => setSlots((current) => current.map((entry, slotIndex) =>
                    slotIndex === index ? current[index + 1] : slotIndex === index + 1 ? current[index] : entry))}>Move down</button>
                <button type="button" className={styles.secondary} aria-label={`Remove position ${index + 1}`} disabled={loading || !!pending || busy || blocked}
                  onClick={() => setSlots((current) => current.filter((_, slotIndex) => slotIndex !== index))}>Remove</button>
              </div>
            </li>;
          })}
        </ol>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} disabled={loading || !!error || busy || !!pending || blocked || selectionIsStale}
            onClick={() => setSlots((current) => [...current, { participantId: null, bye: false }])}>Add unresolved slot</button>
          <button type="button" className={styles.secondary} disabled={loading || !!error || busy || !!pending || blocked || selectionIsStale}
            onClick={() => setSlots((current) => [...current, { participantId: null, bye: true }])}>Add explicit bye</button>
        </div>
        <label className={styles.thirdPlace}>
          <input type="checkbox" checked={thirdPlace} disabled={loading || !!error || busy || !!pending || blocked || selectionIsStale}
            onChange={(event) => setThirdPlace(event.target.checked)} />
          Record intent for an optional third-place bout
        </label>
        <p className={styles.helper}>A saved draft records slot positions, unresolved slots, byes, and the optional third-place choice. It does not create matches or imply who wins or advances.</p>
        <div className={styles.actions}><button type="button" className={styles.primary} disabled={!canSaveBracket} onClick={startBracket}>Save bracket draft</button></div>
        {data.draft && <p className={styles.helper}>Saved draft v{data.draft.version} · Selection v{data.draft.selectionVersion} · {data.draft.complete ? "all slots assigned or explicitly byed" : "incomplete slots"}{data.draft.stale ? " · stale" : ""}</p>}
      </>}
    </div>

    <details className={styles.advancementHistory}><summary>Qualifier selection history ({data?.selectionHistory.length ?? 0})</summary>
      {!data?.selectionHistory.length ? <p className={styles.helper}>No saved selections yet.</p> : <ol>{data.selectionHistory.map((item) => <li key={item.version}>
        <strong>Selection v{item.version}{item.stale ? " · stale" : ""}</strong><span>{new Date(item.committedAt).toLocaleString()} · Pool v{item.poolVersion} · Schedule v{item.scheduleVersion} · {item.selections.map((entry) => `${name(entry.participantId)} (Pool ${entry.poolIndex + 1})`).join(", ") || "No participants"}</span>
      </li>)}</ol>}
    </details>
    <details className={styles.advancementHistory}><summary>Bracket draft history ({data?.draftHistory.length ?? 0})</summary>
      {!data?.draftHistory.length ? <p className={styles.helper}>No saved bracket drafts yet.</p> : <ol>{data.draftHistory.map((item) => <li key={item.version}>
        <strong>Draft v{item.version}{item.stale ? " · stale" : ""}</strong><span>{new Date(item.committedAt).toLocaleString()} · Selection v{item.selectionVersion} · {item.slots.map((slot, index) => `Position ${index + 1}: ${slot.participantId ? name(slot.participantId) : slot.bye ? "Explicit bye" : "Unresolved"}`).join("; ") || "No slots"} · Third place {item.thirdPlace ? "included" : "not included"}</span>
      </li>)}</ol>}
    </details>
  </section>;
}
