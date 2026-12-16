"use client";

import { useEffect, useRef, useState } from "react";
import CardSection from "./card-section";
import FocusedView from "./focused-view";
import Scoreboard from "./scoreboard";
import TimerHeader from "./timer-header";
import TimerSection from "./timer-section";
import type { CardColor, CardEntry, Fencer } from "./types";
import styles from "./timer-screen.module.css";

const DEMO_DURATION_SECONDS = 3 * 60;

export default function TimerScreen() {
  const [secondsLeft, setSecondsLeft] = useState(DEMO_DURATION_SECONDS);
  const [isRunning, setIsRunning] = useState(false);
  const [scoreA, setScoreA] = useState(0);
  const [scoreB, setScoreB] = useState(0);
  const [selectedFencer, setSelectedFencer] = useState<Fencer>("A");
  const [cards, setCards] = useState<CardEntry[]>([]);
  const [announcement, setAnnouncement] = useState(
    "Local interaction preview. Nothing has been sent or saved.",
  );
  const [focused, setFocused] = useState(false);
  const [fullscreenMode, setFullscreenMode] = useState<
    "pending" | "fullscreen" | "fallback"
  >("pending");
  const [fullscreenError, setFullscreenError] = useState("");
  const [requestPending, setRequestPending] = useState(false);
  const [exitPending, setExitPending] = useState(false);
  const screenRef = useRef<HTMLElement>(null);
  const enterButtonRef = useRef<HTMLButtonElement>(null);
  const focusedRef = useRef(false);
  const wasFullscreenRef = useRef(false);
  const hasOpenedRef = useRef(false);
  const requestPendingRef = useRef(false);
  const exitPendingRef = useRef(false);

  useEffect(() => {
    if (!focused && hasOpenedRef.current) {
      enterButtonRef.current?.focus();
    }
  }, [focused]);

  function finishFocusedView() {
    wasFullscreenRef.current = false;
    focusedRef.current = false;
    setFocused(false);
    setFullscreenError("");
    setAnnouncement("Focused view closed. Local preview only; nothing was saved.");
  }

  async function leaveBrowserFullscreen() {
    if (exitPendingRef.current || document.fullscreenElement !== screenRef.current) return;

    exitPendingRef.current = true;
    setExitPending(true);
    setFullscreenError("");
    try {
      await document.exitFullscreen();
      if (document.fullscreenElement !== screenRef.current && focusedRef.current) {
        finishFocusedView();
      }
    } catch {
      if (document.fullscreenElement === screenRef.current) {
        const message = "Could not exit browser fullscreen. Try Escape or the exit button again.";
        focusedRef.current = true;
        wasFullscreenRef.current = true;
        setFocused(true);
        setFullscreenMode("fullscreen");
        setFullscreenError(message);
        setAnnouncement(message);
      } else if (focusedRef.current) {
        finishFocusedView();
      }
    } finally {
      exitPendingRef.current = false;
      setExitPending(false);
    }
  }

  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement === screenRef.current) {
        wasFullscreenRef.current = true;
        if (!focusedRef.current) {
          void leaveBrowserFullscreen();
          return;
        }
        setFullscreenMode("fullscreen");
        setAnnouncement("Focused view opened in browser fullscreen. Local preview only.");
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        if (focusedRef.current) finishFocusedView();
      }
    };

    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const exitFocusedView = () => {
    if (document.fullscreenElement === screenRef.current) {
      void leaveBrowserFullscreen();
    } else {
      finishFocusedView();
    }
  };

  const enterFocusedView = () => {
    if (requestPendingRef.current || exitPendingRef.current) {
      setAnnouncement("Finishing the previous fullscreen request. Please try again shortly.");
      return;
    }
    const screen = screenRef.current;
    focusedRef.current = true;
    hasOpenedRef.current = true;
    setFocused(true);
    setFullscreenMode("pending");
    setFullscreenError("");
    setAnnouncement("Opening focused view. Local preview only.");

    if (!screen?.requestFullscreen || !document.fullscreenEnabled) {
      setFullscreenMode("fallback");
      setAnnouncement("Browser fullscreen is unavailable. Focused view fills the page viewport instead.");
      return;
    }

    requestPendingRef.current = true;
    setRequestPending(true);
    try {
      void screen.requestFullscreen().then(() => {
        if (document.fullscreenElement === screen) {
          wasFullscreenRef.current = true;
          if (!focusedRef.current) {
            void leaveBrowserFullscreen();
          } else {
            setFullscreenMode("fullscreen");
          }
        } else if (focusedRef.current) {
          finishFocusedView();
        }
      }).catch(() => {
        if (focusedRef.current) {
          setFullscreenMode("fallback");
          setAnnouncement("Browser fullscreen was unavailable or denied. Focused view fills the page viewport instead.");
        }
      }).finally(() => {
        requestPendingRef.current = false;
        setRequestPending(false);
      });
    } catch {
      requestPendingRef.current = false;
      setRequestPending(false);
      if (focusedRef.current) {
        setFullscreenMode("fallback");
        setAnnouncement("Browser fullscreen was unavailable or denied. Focused view fills the page viewport instead.");
      }
    }
  };

  useEffect(() => {
    if (!isRunning) return;

    const intervalId = window.setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isRunning]);

  useEffect(() => {
    if (secondsLeft !== 0 || !isRunning) return;

    setIsRunning(false);
    setAnnouncement(
      "The sample display reached zero. No bout end or result has been determined.",
    );
  }, [isRunning, secondsLeft]);

  const toggleTimer = () => {
    if (secondsLeft === 0) {
      setAnnouncement(
        "Sample countdown is at zero. Reset the demo timer to preview it again.",
      );
      return;
    }

    setIsRunning((running) => !running);
    setAnnouncement(
      isRunning
        ? "Sample countdown paused locally. No timer command was sent."
        : "Sample countdown started locally. No timer command was sent.",
    );
  };

  const resetDemoTimer = () => {
    setIsRunning(false);
    setSecondsLeft(DEMO_DURATION_SECONDS);
    setAnnouncement(
      "Sample display reset to three minutes. This is not a tournament timer command.",
    );
  };

  const changeScore = (fencer: Fencer, amount: number) => {
    const updateScore = fencer === "A" ? setScoreA : setScoreB;
    updateScore((current) => Math.max(0, current + amount));
    setAnnouncement(
      `Local demo score adjusted for Fencer ${fencer}. This change is not saved or authoritative.`,
    );
  };

  const addCard = (color: CardColor) => {
    setCards((current) => [
      ...current,
      { id: Date.now() + current.length, fencer: selectedFencer, color },
    ]);
    setAnnouncement(
      `${color} card added to the local demo list for Fencer ${selectedFencer}. No card effect has been applied.`,
    );
  };

  return (
    <main className={styles.screen} ref={screenRef}>
      {focused ? (
        <FocusedView
          secondsLeft={secondsLeft}
          isRunning={isRunning}
          scoreA={scoreA}
          scoreB={scoreB}
          fullscreenMode={fullscreenMode}
          fullscreenError={fullscreenError}
          onToggle={toggleTimer}
          onExit={exitFocusedView}
        />
      ) : (
      <>
      <TimerHeader />

      <div className={styles.content}>
        <section className={styles.prototypeNotice} aria-label="Prototype limitation">
          <span className={styles.noticeIcon} aria-hidden="true">
            !
          </span>
          <p>
            <strong>Local-only prototype.</strong> Commands are not sent or saved;
            this display is not authoritative. Do not use it to run a live bout.
          </p>
        </section>

        <div className={styles.focusedViewAction}>
          <div>
            <strong>Need a larger display?</strong>
            <span>
              {requestPending || exitPending
                ? "Finishing the previous fullscreen request. Please try again shortly."
                : "Show the countdown and scores with a pause control."}
            </span>
          </div>
          <button
            ref={enterButtonRef}
            className={styles.focusedViewButton}
            type="button"
            aria-disabled={requestPending || exitPending}
            onClick={enterFocusedView}
          >
            <span aria-hidden="true">⛶</span> Enter focused view
          </button>
        </div>

        <div className={styles.mainGrid}>
          <TimerSection
            secondsLeft={secondsLeft}
            isRunning={isRunning}
            onToggle={toggleTimer}
            onReset={resetDemoTimer}
          />
          <Scoreboard
            scoreA={scoreA}
            scoreB={scoreB}
            onAdjust={changeScore}
          />
          <CardSection
            cards={cards}
            selectedFencer={selectedFencer}
            onFencerChange={setSelectedFencer}
            onAddCard={addCard}
          />
        </div>

        <footer className={styles.statusBar}>
          <div className={styles.operationStatus}>
            <span className={styles.statusGlyph} aria-hidden="true">
              i
            </span>
            <div>
              <strong>Disconnected · preview only</strong>
              <p>Changes remain in this page session and are not sent anywhere.</p>
            </div>
          </div>
          <span className={styles.version}>Demo · Match 07</span>
        </footer>
      </div>
      </>
      )}
      <p className={styles.srOnly} aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </main>
  );
}
