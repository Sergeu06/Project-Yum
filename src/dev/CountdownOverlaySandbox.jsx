import React, { useEffect, useMemo, useRef, useState } from "react";
import CountdownTransitionOverlay from "../components/CountdownTransitionOverlay/CountdownTransitionOverlay";

export default function CountdownOverlaySandbox() {
  const [playersInLobby, setPlayersInLobby] = useState(1);
  const [countdown, setCountdown] = useState(null);
  const [introStage, setIntroStage] = useState(null);
  const [gameScreenVisible, setGameScreenVisible] = useState(false);
  const [clickProbe, setClickProbe] = useState(0);
  const intervalRef = useRef(null);

  const countdownValue = Number.isFinite(countdown) ? countdown : 0;
  const showCountdownOverlay =
    Boolean(introStage) || (playersInLobby === 2 && countdownValue > 0);

  useEffect(() => {
    if (playersInLobby !== 2 || intervalRef.current) return undefined;

    setGameScreenVisible(false);
    setIntroStage(null);
    setCountdown(3);
    intervalRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (typeof prev !== "number") return prev;
        if (prev <= 1) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [playersInLobby]);

  const handleConnectSecondPlayer = () => {
    setPlayersInLobby(2);
  };

  const handleReset = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setPlayersInLobby(1);
    setCountdown(null);
    setIntroStage(null);
    setGameScreenVisible(false);
    setClickProbe(0);
  };

  const handleAnimationDone = () => {
    if (countdown === 0) {
      setGameScreenVisible(true);
    }
  };

  const stageText = useMemo(() => {
    if (gameScreenVisible) return "Game Screen";
    if (showCountdownOverlay) return "Overlay active";
    return "Lobby";
  }, [gameScreenVisible, showCountdownOverlay]);

  return (
    <div style={{ minHeight: "100vh", padding: 24 }}>
      <h1>Countdown Overlay Sandbox</h1>
      <p data-testid="sandbox-state">{stageText}</p>
      <p>Игроков в лобби: {playersInLobby}</p>
      <button
        type="button"
        onClick={handleConnectSecondPlayer}
        disabled={playersInLobby === 2}
      >
        подключить 2-го игрока
      </button>
      <button type="button" onClick={handleReset} style={{ marginLeft: 12 }}>
        Сбросить
      </button>

      {gameScreenVisible && <div data-testid="game-screen">Game Screen</div>}

      <button
        type="button"
        data-testid="sandbox-click-probe"
        onClick={() => setClickProbe((prev) => prev + 1)}
        style={{ marginTop: 12 }}
      >
        Probe clicks: {clickProbe}
      </button>

      <CountdownTransitionOverlay
        visible={showCountdownOverlay}
        introStage={introStage}
        countdownValue={countdownValue}
        player1Name="Игрок 1"
        player2Name="Игрок 2"
        mode="pvp"
        onAnimationDone={handleAnimationDone}
      />
    </div>
  );
}
