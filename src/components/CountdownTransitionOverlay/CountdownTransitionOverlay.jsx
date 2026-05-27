import React, { useEffect, useMemo, useRef, useState } from "react";
import "./CountdownTransitionOverlay.css";
import ViewportOverlayPortal from "../ViewportOverlayPortal";
import { getIntroText, LobbyStatus } from "./introStatus";

export const OVERLAY_EXIT_ANIMATION_MS = 320;

export default function CountdownTransitionOverlay({
  visible,
  introStage,
  lobbyStatus,
  preFightStatus,
  fightStatus,
  countdownValue,
  player1Name,
  player2Name,
  mode = "pvp",
  onAnimationDone,
}) {
  const [shouldRender, setShouldRender] = useState(visible);
  const [isHiding, setIsHiding] = useState(false);
  const hideTimeoutRef = useRef(null);
  const wasVisibleRef = useRef(visible);

  useEffect(() => {
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }

    if (visible) {
      setShouldRender(true);
      setIsHiding(false);
      wasVisibleRef.current = true;
      return;
    }

    if (wasVisibleRef.current && shouldRender) {
      setIsHiding(true);
      hideTimeoutRef.current = setTimeout(() => {
        setIsHiding(false);
        setShouldRender(false);
        wasVisibleRef.current = false;
        onAnimationDone?.();
      }, OVERLAY_EXIT_ANIMATION_MS);
    }
  }, [onAnimationDone, shouldRender, visible]);

  useEffect(() => {
    if (!shouldRender) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [shouldRender]);

  useEffect(() => {
    return () => {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, []);

  const numericCountdown = Number.isFinite(countdownValue) ? countdownValue : 0;
  const resolvedLobbyStatus =
    lobbyStatus || (numericCountdown > 0 ? LobbyStatus.COUNTDOWN_RUNNING : null);
  const hasNames = Boolean(player1Name || player2Name);
  const stageLabel = useMemo(
    () =>
      getIntroText({
        fightStatus,
        preFightStatus: preFightStatus || introStage,
        lobbyStatus: resolvedLobbyStatus,
        legacyIntroStage: introStage,
        mode,
      }),
    [fightStatus, introStage, mode, preFightStatus, resolvedLobbyStatus]
  );
  const accentLabel = useMemo(() => {
    if (fightStatus) {
      return mode === "raid" ? "Рейд" : "Дуэль";
    }

    if (introStage || preFightStatus || resolvedLobbyStatus) {
      return mode === "raid" ? "Подготовка рейда" : "Подготовка матча";
    }

    return mode === "raid" ? "Рейд" : "Дуэль";
  }, [fightStatus, introStage, mode, preFightStatus, resolvedLobbyStatus]);
  const overlayState = visible
    ? "visible"
    : isHiding
      ? "hiding"
      : shouldRender
        ? "rendered"
        : "hidden";

  return (
    <ViewportOverlayPortal>
      <div
        className={`countdown-transition-overlay${shouldRender ? " is-rendered" : ""}${
          visible ? " is-visible" : ""
        }${isHiding ? " is-hiding" : ""}`}
        aria-hidden={!visible && !isHiding}
        data-state={overlayState}
        data-visible={visible ? "true" : "false"}
        data-testid="countdown-transition-overlay"
      >
        <div className="countdown-transition-overlay__backdrop" aria-hidden="true" />
        <div
          className="countdown-transition-overlay__panel"
          role="status"
          aria-live="polite"
          data-interactive={visible ? "true" : "false"}
        >
          <p className="countdown-transition-overlay__label">{accentLabel}</p>
          <h2 className="countdown-transition-overlay__title">{stageLabel}</h2>
          {hasNames && (
            <p className="countdown-transition-overlay__players">
              {player1Name || "Игрок 1"}
              <span className="countdown-transition-overlay__players-separator">vs</span>
              {player2Name || "Игрок 2"}
            </p>
          )}
          <div className="countdown-transition-overlay__value" data-testid="countdown-value">
            {numericCountdown > 0 ? numericCountdown : "GO"}
          </div>
        </div>
      </div>
    </ViewportOverlayPortal>
  );
}
