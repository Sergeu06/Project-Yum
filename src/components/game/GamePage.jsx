import React, { useCallback, useEffect, useState, useRef } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  databaseRef,
  get,
  onValue,
  off,
  set,
  runDatabaseTransaction,
  db,
  doc,
  getDoc,
  database,
} from "../firebase"; // Firestore
import { motion, AnimatePresence } from "framer-motion";
import { addEnergy, spendEnergy } from "../game-logic/energyManager";
import initGame from "../game-logic/initGame";
import endTurn from "../game-logic/endTurn";

import HPBar from "./HPBar";
import PlayerInfo from "./PlayerInfo";
import TurnControls from "./TurnControls";
import PlayedCards from "./PlayedCards";
import OpponentHand from "./OpponentHand";

// 👇 добавляем
import FramedCard from "../../utils/FramedCard";
import { renderCardStats } from "../../utils/renderCardStats";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import { useDrag, useDragLayer, useDrop } from "react-dnd";
import { getEmptyImage } from "react-dnd-html5-backend";
import useResolvingPhase from "../game-logic/useResolvingPhase";
import useLobbyPresence from "../game-logic/useLobbyPresence";
import { usePerformance } from "../../perf/PerformanceContext";
import { usePageActivity } from "../../perf/usePageActivity";
import { debugLog } from "../../perf/debugLog";
import { normalizeCombatCardRuntime } from "../../utils/cardCombatStats";
import { safeSet } from "../../utils/rtdb";

import "./game.css";
import "./animations.css";
import "./playerhand.css";

const DRAG_CARD_TYPE = "PVP_HAND_CARD";
const PVP_TUTORIAL_STORAGE_KEY = "pvp_tutorial_seen_v1";
const COMBAT_LOG_VISIBILITY_KEY = "pvp_combat_log_visible_v1";
const RELOAD_FORFEIT_MARKER_MAX_AGE_MS = 60000;

const STAT_HINTS = {
  cost: "Стоимость карты: сколько энергии нужно потратить.",
  dot: "DoT (урон по времени): наносит урон в следующие ходы.",
  multiplier: "Множитель: усиливает урон/DoT на ограниченное число ходов.",
  priority: "Приоритет определяет порядок срабатывания карт.",
};

const appendLogEntry = (setLog, entry, max = 80) => {
  setLog((prev) => {
    const next = [...prev, { id: `${Date.now()}-${Math.random()}`, ...entry }];
    return next.slice(-max);
  });
};

const sortPlayedCards = (cards = []) =>
  [...cards].sort((a, b) => {
    const aTs = Number(a.ts ?? 0);
    const bTs = Number(b.ts ?? 0);
    if (aTs !== bTs) return aTs - bTs;
    return String(a.id ?? "").localeCompare(String(b.id ?? ""));
  });

const normalizeRuntimeCard = (card, fallbackId = null) =>
  normalizeCombatCardRuntime(
    { ...(card || {}), id: card?.id ?? fallbackId },
    fallbackId
  );

function DraggableHandCard({
  card,
  index,
  canPlay,
  isOverPlayerBoard,
  onPlayCard,
  renderStats,
  moveCard,
}) {
  const [{ isDragging }, dragRef, preview] = useDrag(
    () => ({
      type: DRAG_CARD_TYPE,
      item: () => {
        debugLog("[DnD] drag start", { cardId: card.id, canPlay });
        return {
          cardId: card.id,
          cost: card.cost ?? card.value ?? 0,
          card,
          index,
        };
      },
      canDrag: true,
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
      end: (item, monitor) => {
        debugLog("[DnD] drag end", {
          cardId: item?.cardId,
          didDrop: monitor.didDrop(),
        });
        if (monitor.didDrop()) return;
        if (!canPlay || !item?.cardId) return;
        const clientOffset = monitor.getClientOffset();
        if (!isOverPlayerBoard?.(clientOffset)) return;
        debugLog("[DnD] drop fallback: play from drag end", {
          cardId: item.cardId,
          source: "drag-fallback",
        });
        onPlayCard?.(item.cardId, "drag-fallback");
      },
    }),
    [card.id, canPlay, isOverPlayerBoard, onPlayCard]
  );
  const [, dropRef] = useDrop(
    () => ({
      accept: DRAG_CARD_TYPE,
      hover: (item) => {
        if (!item?.cardId || item.cardId === card.id) return;
        if (item.index === undefined) return;
        if (item.index === index) return;
        moveCard(item.index, index);
        item.index = index;
      },
    }),
    [card.id, index, moveCard]
  );
  const setCardRef = (node) => {
    dragRef(node);
    dropRef(node);
  };

  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  useEffect(() => {
    if (!isDragging) return;
    debugLog("[DnD] dragging", { cardId: card.id });
  }, [isDragging, card.id]);

  return (
    <div
      ref={setCardRef}
      className="card-in-hand-wrapper"
      data-allow-native-drag="true"
      title={card.name}
      style={{ opacity: isDragging ? 0.6 : 1 }}
    >
      <FramedCard
        card={card}
        showLevel={true}
        showName={false}
        showPriority={true}
        stopTouchStartPropagation={false}
      />

      {card.value !== undefined && (
        <div className="card-corner cost">{card.value}</div>
      )}

      {renderStats(card)}
    </div>
  );
}

function DragPreviewLayer({ card, offset, canPlay, renderStats }) {
  if (!card || !offset) return null;

  return (
    <div className="drag-layer">
      <div
        className="drag-layer-inner"
        style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
      >
        <div
          className={`drag-preview ${
            canPlay ? "drag-preview-allowed" : "drag-preview-blocked"
          }`}
        >
          <div className="drag-preview-card">
            <FramedCard
              card={card}
              showLevel={true}
              showName={false}
              showPriority={true}
            />
            {card.value !== undefined && (
              <div className="card-corner cost">{card.value}</div>
            )}
            {renderStats(card)}
          </div>
        </div>
      </div>
    </div>
  );
}

const formatMultiplierValue = (value) => {
  if (!isFinite(value)) return null;
  const rounded = Math.round(value * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, "");
};

function GamePage() {
  const [searchParams] = useSearchParams();
  const uid = searchParams.get("start");
  const lobbyId = searchParams.get("lobby");
  const timerInterval = useRef(null);
  const [, setCanUndo] = useState(false);

  const [isHost, setIsHost] = useState(false);
  const [firstTimerStarted, setFirstTimerStarted] = useState(false);
  const [opponentPlayed, setOpponentPlayed] = useState([]);
  const [showRound, setShowRound] = useState(false);

  const [gameData, setGameData] = useState(null);
  const [hand, setHand] = useState([]);
  const [deck, setDeck] = useState([]);
  const [playedCards, setPlayedCards] = useState([]);
  const [opponentHandCount, setOpponentHandCount] = useState(null);
  const [recipes, setRecipes] = useState(0);
  const [round, setRound] = useState(1);
  const [showDamageFlash, setShowDamageFlash] = useState(false);
  const [turnEnded, setTurnEnded] = useState(false);
  const [opponentTurnEnded, setOpponentTurnEnded] = useState(false);
  const [waitingForOpponent, setWaitingForOpponent] = useState(false);
  const [priorityUid, setPriorityUid] = useState(null);
  const [handVisible, setHandVisible] = useState(true);
  const [isMobileViewport, setIsMobileViewport] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth <= 767;
  });
  const navigate = useNavigate();
  const { isTransitioning } = usePerformance();
  const isActive = usePageActivity({ isTransitioning });

  const [timer, setTimer] = useState(30);
  const [, setAutoEndTriggered] = useState(false);

  const [processedCardIds, setProcessedCardIds] = useState(new Set());
  const [roundPhase, setRoundPhase] = useState("play");

  const [effectsByUid, setEffectsByUid] = useState({});
  const [combatLog, setCombatLog] = useState([]);
  const [showHelp, setShowHelp] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showCombatLog, setShowCombatLog] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem(COMBAT_LOG_VISIBILITY_KEY) !== "0";
  });
  const [privateMatchConfig, setPrivateMatchConfig] = useState(null);
  const [playerDropZoneBounds, setPlayerDropZoneBounds] = useState(null);
  const battleRootRef = useRef(null);
  const battleDividerRef = useRef(null);
  const playerHandRef = useRef(null);
  const prevPlayedCountRef = useRef(0);
  const prevOpponentPlayedCountRef = useRef(0);
  const prevRoundRef = useRef(1);
  const reloadForfeitRequestedRef = useRef(false);
  const [reloadForfeitInProgress, setReloadForfeitInProgress] = useState(false);
  const reloadForfeitKey =
    uid && lobbyId ? `pvp_reload_forfeit_${uid}_${lobbyId}` : null;

  useEffect(() => {
    const originalBodyOverflow = document.body.style.overflow;
    const originalBodyOverscroll = document.body.style.overscrollBehavior;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    const originalHtmlOverscroll = document.documentElement.style.overscrollBehavior;

    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";
    document.documentElement.style.overflow = "hidden";
    document.documentElement.style.overscrollBehavior = "none";

    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.body.style.overscrollBehavior = originalBodyOverscroll;
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.documentElement.style.overscrollBehavior = originalHtmlOverscroll;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const syncViewportMode = () => {
      setIsMobileViewport(window.innerWidth <= 767);
    };

    syncViewportMode();
    window.addEventListener("resize", syncViewportMode);

    return () => {
      window.removeEventListener("resize", syncViewportMode);
    };
  }, []);

  // eslint-disable-next-line no-use-before-define
  useEffect(() => {
    debugLog("[GamePage][LobbyFlow] OPEN_GAME_ROUTE", {
      startParam: uid,
      lobbyParam: lobbyId,
      url: window.location.href,
    });

    if (!uid || !lobbyId) {
      console.error("[GamePage][LobbyFlow] Missing required query params", {
        startParam: uid,
        lobbyParam: lobbyId,
      });
    }
  }, [lobbyId, uid]);

  // eslint-disable-next-line no-use-before-define
  useEffect(() => {
    if (!reloadForfeitKey || typeof window === "undefined") return;

    const markReloadForfeit = () => {
      window.sessionStorage.setItem(
        reloadForfeitKey,
        JSON.stringify({ at: Date.now() })
      );
    };

    window.addEventListener("beforeunload", markReloadForfeit);
    window.addEventListener("pagehide", markReloadForfeit);

    return () => {
      window.removeEventListener("beforeunload", markReloadForfeit);
      window.removeEventListener("pagehide", markReloadForfeit);
    };
  }, [reloadForfeitKey]);

  useEffect(() => {
    if (!reloadForfeitKey || !uid || !lobbyId || typeof window === "undefined") return;

    const rawMarker = window.sessionStorage.getItem(reloadForfeitKey);
    if (!rawMarker) return;

    window.sessionStorage.removeItem(reloadForfeitKey);

    let markerAge = 0;
    try {
      const parsedMarker = JSON.parse(rawMarker);
      markerAge = Date.now() - Number(parsedMarker?.at || 0);
    } catch (error) {
    }

    if (markerAge > RELOAD_FORFEIT_MARKER_MAX_AGE_MS) return;

    reloadForfeitRequestedRef.current = true;
    setReloadForfeitInProgress(true);

    let cancelled = false;

    const resetReloadForfeitState = () => {
      reloadForfeitRequestedRef.current = false;
      setReloadForfeitInProgress(false);
    };

    const forfeitReloadedPlayer = async () => {
      try {
        const lobbyRef = databaseRef(database, `lobbies/${lobbyId}`);
        const lobbySnap = await get(lobbyRef);
        if (!lobbySnap.exists()) {
          if (!cancelled) resetReloadForfeitState();
          return;
        }

        const lobbyData = lobbySnap.val();
        if (lobbyData?.status === "end") {
          if (!cancelled) resetReloadForfeitState();
          return;
        }

        const players = Array.isArray(lobbyData?.players) ? lobbyData.players : [];
        const opponentUid = players.find((playerId) => playerId !== uid);
        if (!opponentUid) {
          if (!cancelled) resetReloadForfeitState();
          return;
        }

        await runDatabaseTransaction(lobbyRef, (currentLobby) => {
          if (!currentLobby || currentLobby.status === "end") return currentLobby;

          const currentPlayers = Array.isArray(currentLobby.players)
            ? currentLobby.players
            : [];
          const winner = currentPlayers.find((playerId) => playerId !== uid) || opponentUid;

          return {
            ...currentLobby,
            status: "end",
            winner,
            loser: uid,
            endedAt: Date.now(),
            endReason: "disconnect",
          };
        });

        if (cancelled) return;
        navigate(
          `/result?lobby=${lobbyId}&winner=${opponentUid}&loser=${uid}&start=${uid}`,
          { replace: true }
        );
      } catch (error) {
        console.error("[GamePage] reload forfeit failed", error);
        if (!cancelled) {
          resetReloadForfeitState();
        }
      }
    };

    forfeitReloadedPlayer();

    return () => {
      cancelled = true;
    };
  }, [lobbyId, navigate, reloadForfeitKey, uid]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      COMBAT_LOG_VISIBILITY_KEY,
      showCombatLog ? "1" : "0"
    );
  }, [showCombatLog]);

  useEffect(() => {
    if (localStorage.getItem(PVP_TUTORIAL_STORAGE_KEY) === "1") return;
    setShowTutorial(true);
  }, []);

  useEffect(() => {
    if (playedCards.length <= prevPlayedCountRef.current) {
      prevPlayedCountRef.current = playedCards.length;
      return;
    }
    const latestCard = playedCards[playedCards.length - 1];
    const cardCost = latestCard?.cost ?? latestCard?.value ?? 0;
    appendLogEntry(setCombatLog, {
      text: `Вы сыграли ${latestCard?.name || "карту"} (-${cardCost} энергии).`,
      type: "player",
    });
    prevPlayedCountRef.current = playedCards.length;
  }, [playedCards]);

  useEffect(() => {
    if (opponentPlayed.length <= prevOpponentPlayedCountRef.current) {
      prevOpponentPlayedCountRef.current = opponentPlayed.length;
      return;
    }
    const latestCard = opponentPlayed[opponentPlayed.length - 1];
    appendLogEntry(setCombatLog, {
      text: `Соперник сыграл ${latestCard?.name || "карту"}.`,
      type: "opponent",
    });
    prevOpponentPlayedCountRef.current = opponentPlayed.length;
  }, [opponentPlayed]);

  useEffect(() => {
    if (round <= prevRoundRef.current) return;
    appendLogEntry(setCombatLog, {
      text: `Раунд ${round} начался. Энергия: ${recipes}.`,
      type: "system",
    });
    prevRoundRef.current = round;
  }, [recipes, round]);

  // --- функция старта таймера ---
  const writeTurnTimer = useCallback(async (duration = 25) => {
    if (!lobbyId) return;

    const adjustedDuration =
      Number(privateMatchConfig?.modifiers?.turnTimerSeconds) || duration;

    const timerRef = databaseRef(database, `lobbies/${lobbyId}/turnTimerStart`);
    await set(timerRef, { start: Date.now(), duration: adjustedDuration });
    debugLog(
      `[Таймер] хост установил новый таймер хода с длительностью ${adjustedDuration}`
    );
  }, [lobbyId, privateMatchConfig?.modifiers?.turnTimerSeconds]);

  const startNewTurnTimer = useCallback(async (duration = 25) => {
    if (!isHost) return;
    await writeTurnTimer(duration);
  }, [isHost, writeTurnTimer]);

  const startFirstRound = useCallback(async () => {
    if (!lobbyId || !uid) return;

    const roundRef = databaseRef(database, `lobbies/${lobbyId}/round`);
    const priorityRef = databaseRef(database, `lobbies/${lobbyId}/priority`);

    await set(roundRef, 1);
    await set(priorityRef, uid);
    await writeTurnTimer(25);
    setFirstTimerStarted(true);
  }, [lobbyId, uid, writeTurnTimer]);

  const handleEndTurn = useCallback(async () => {
    debugLog("[GamePage] нажата кнопка 'Завершить ход'");

    try {
      await endTurn(uid, lobbyId);
      setTurnEnded(true);
      setPlayedCards((prev) =>
        prev.map((c) => ({
          ...c,
          locked: true,
        }))
      );

      if (!opponentTurnEnded) {
        setWaitingForOpponent(true);
      }
    } catch (e) {
      console.error("[GamePage] ошибка при завершении хода:", e);
    }
  }, [lobbyId, opponentTurnEnded, uid]);

  useResolvingPhase({
    uid,
    lobbyId,
    isHost,
    turnEnded,
    opponentTurnEnded,
    playedCards,
    opponentPlayed,
    priorityUid,
    effectsByUid,
    setEffectsByUid,
    setProcessedCardIds,
    processedCardIds,
    setRoundPhase,
    setWaitingForOpponent,
    setTurnEnded,
    setOpponentTurnEnded,
    setAutoEndTriggered,
    setPlayedCards,
    setOpponentPlayed,
    hand,
    setHand,
    deck,
    setDeck,
    gameData,
    startNewTurnTimer,
    database,
    setShowRound,
    setShowDamageFlash,
    setHandVisible,
    navigate,
    setCanUndo,
    privateMatchConfig,
  });

  useLobbyPresence({
    database,
    lobbyId,
    uid,
    opponentUid: gameData?.opponentUid,
  });

  useEffect(() => {
    if (!lobbyId || !uid || !isActive) return;
    const handCountRef = databaseRef(
      database,
      `lobbies/${lobbyId}/handCounts/${uid}`
    );
    set(handCountRef, hand.length);
  }, [hand.length, isActive, lobbyId, uid]);

  useEffect(() => {
    if (!lobbyId || !gameData?.opponentUid) return;
    const opponentHandRef = databaseRef(
      database,
      `lobbies/${lobbyId}/handCounts/${gameData.opponentUid}`
    );
    const handleSnapshot = (snap) => {
      const value = snap.val();
      const count = Number(value);
      setOpponentHandCount(Number.isFinite(count) ? count : 0);
    };
    onValue(opponentHandRef, handleSnapshot);
    return () => off(opponentHandRef, "value", handleSnapshot);
  }, [gameData?.opponentUid, lobbyId]);

  // Подписка на завершение игры
  useEffect(() => {
    if (!lobbyId) return;

    const statusRef = databaseRef(database, `lobbies/${lobbyId}/status`);
    onValue(statusRef, (snap) => {
      const val = snap.val();
      debugLog("[GamePage] статус лобби:", val);
      if (val === "end") {
        reloadForfeitRequestedRef.current = false;
        setReloadForfeitInProgress(false);
        if (reloadForfeitKey && typeof window !== "undefined") {
          window.sessionStorage.removeItem(reloadForfeitKey);
        }
        // подгружаем данные победителя/проигравшего
        get(databaseRef(database, `lobbies/${lobbyId}`)).then((snap) => {
          if (snap.exists()) {
            const lobby = snap.val();
            const { winner, loser } = lobby;
            navigate(
              `/result?lobby=${lobbyId}&winner=${winner}&loser=${loser}&start=${uid}`
            );
          }
        });
      }
    });

    return () => off(statusRef);
  }, [lobbyId, navigate, reloadForfeitKey, uid]);

  useEffect(() => {
    if (!lobbyId || !uid || !isActive) return;
    const energyRef = databaseRef(database, `lobbies/${lobbyId}/energy/${uid}`);
    onValue(energyRef, (snap) => {
      const val = snap.val();
      if (val !== null) setRecipes(val); // синхронизация локального отображения
    });
    return () => off(energyRef);
  }, [isActive, lobbyId, uid]);
  useEffect(() => {
    if (!lobbyId || !uid || !gameData?.opponentUid || !isActive) return;

    const playerHpRef = databaseRef(database, `lobbies/${lobbyId}/hp/${uid}`);
    const opponentHpRef = databaseRef(
      database,
      `lobbies/${lobbyId}/hp/${gameData.opponentUid}`
    );

    onValue(playerHpRef, (snap) => {
      const hp = snap.val();
      if (hp !== null) {
        setGameData((prev) => ({
          ...prev,
          player: { ...prev.player, hp },
        }));
      }
    });

    onValue(opponentHpRef, (snap) => {
      const hp = snap.val();
      if (hp !== null) {
        setGameData((prev) => ({
          ...prev,
          opponent: { ...prev.opponent, hp },
        }));
      }
    });

    return () => {
      off(playerHpRef);
      off(opponentHpRef);
    };
  }, [isActive, lobbyId, uid, gameData?.opponentUid]);

  useEffect(() => {
    if (!lobbyId || !uid || !gameData?.opponentUid || !isActive) return;

    const playerMaxHpRef = databaseRef(database, `lobbies/${lobbyId}/maxHp/${uid}`);
    const opponentMaxHpRef = databaseRef(
      database,
      `lobbies/${lobbyId}/maxHp/${gameData.opponentUid}`
    );

    const unsubPlayerMax = onValue(playerMaxHpRef, (snap) => {
      const maxHp = snap.val();
      if (maxHp !== null) {
        setGameData((prev) => ({
          ...prev,
          player: { ...prev.player, maxHp },
        }));
      }
    });

    const unsubOpponentMax = onValue(opponentMaxHpRef, (snap) => {
      const maxHp = snap.val();
      if (maxHp !== null) {
        setGameData((prev) => ({
          ...prev,
          opponent: { ...prev.opponent, maxHp },
        }));
      }
    });

    return () => {
      unsubPlayerMax();
      unsubOpponentMax();
    };
  }, [isActive, lobbyId, uid, gameData?.opponentUid]);

  useEffect(() => {
    if (!lobbyId || !uid || !gameData?.opponentUid || !isActive) return;

    const uids = [uid, gameData.opponentUid];

    const dotRefs = [];
    const multRefs = [];

    uids.forEach((who) => {
      const dotRef = databaseRef(database, `lobbies/${lobbyId}/effects/${who}/dot`);
      const multRef = databaseRef(
        database,
        `lobbies/${lobbyId}/effects/${who}/multiplier`
      );

      dotRefs.push(dotRef);
      multRefs.push(multRef);

      onValue(dotRef, (snap) => {
        const dot = snap.val() || [];
        setEffectsByUid((prev) => ({
          ...prev,
          [who]: { ...(prev[who] || {}), dot },
        }));
      });

      onValue(multRef, (snap) => {
        const mult = snap.val() ?? null;
        setEffectsByUid((prev) => ({
          ...prev,
          [who]: { ...(prev[who] || {}), mult },
        }));
      });
    });

    return () => {
      dotRefs.forEach((r) => off(r));
      multRefs.forEach((r) => off(r));
    };
  }, [isActive, lobbyId, uid, gameData?.opponentUid]);

  useEffect(() => {
    if (!lobbyId || !isActive) return;

    const priorityRef = databaseRef(database, `lobbies/${lobbyId}/priority`);
    onValue(priorityRef, (snap) => {
      const val = snap.val();
      debugLog("[DEBUG] priority from RTDB:", val); // <- добавь это
      setPriorityUid(val);
    });

    return () => off(priorityRef);
  }, [isActive, lobbyId]);
  useEffect(() => {
    if (!lobbyId || !isActive) return;

    const roundRef = databaseRef(database, `lobbies/${lobbyId}/round`);
    onValue(roundRef, (snap) => {
      const val = snap.val();
      if (val) setRound(val);
    });

    return () => off(roundRef);
  }, [isActive, lobbyId]);
  useEffect(() => {
    async function fetchDeckAndHand() {
      try {
        // берём документ пользователя
        const userDoc = await getDoc(doc(db, "users", uid));
        if (!userDoc.exists()) {
          return;
        }

        const userData = userDoc.data();
        const playerDeck = userData.deck_pvp || []; // 👉 берём массив deck_pvp
        debugLog("[GamePage] deck_pvp:", playerDeck);

        if (!Array.isArray(playerDeck) || playerDeck.length === 0) {
          return;
        }

        // перемешиваем
        const shuffled = [...playerDeck].sort(() => 0.5 - Math.random());

        // тянем данные карт из RTDB
        const cardPromises = shuffled.map(async (cardId) => {
          const snapshot = await get(databaseRef(database, `cards/${cardId}`));
          if (!snapshot.exists()) {
            return null;
          }
          return normalizeRuntimeCard(snapshot.val(), cardId);
        });

        const cards = (await Promise.all(cardPromises)).filter(Boolean).map((card) => {
          if (!privateMatchConfig?.modifiers?.noCost) return card;
          return {
            ...card,
            cost: 0,
            value: 0,
            energyCost: 0,
          };
        });

        debugLog("[GamePage] загруженные карты:", cards);

        setHand(cards.slice(0, 4));
        setDeck(cards.slice(4));
      } catch (err) {
        console.error("[GamePage] fetchDeckAndHand error:", err);
      }
    }

    let rafId = null;
    if (uid && isActive) {
      rafId = requestAnimationFrame(() => {
        fetchDeckAndHand();
      });
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isActive, privateMatchConfig?.modifiers?.noCost, uid]);

  // загрузка данных лобби и определение хоста
  useEffect(() => {
    if (!uid || !lobbyId || reloadForfeitRequestedRef.current || reloadForfeitInProgress) return;
    debugLog("[GamePage] загрузка игры()", { uid, lobbyId });

    const loadGame = async () => {
      try {
        const lobbySnap = await get(databaseRef(database, `lobbies/${lobbyId}`));
        const lobbyData = lobbySnap.val();
        if (lobbyData?.status === "end" && lobbyData?.winner && lobbyData?.loser) {
          reloadForfeitRequestedRef.current = false;
          if (reloadForfeitKey && typeof window !== "undefined") {
            window.sessionStorage.removeItem(reloadForfeitKey);
          }
          navigate(
            `/result?lobby=${lobbyId}&winner=${lobbyData.winner}&loser=${lobbyData.loser}&start=${uid}`
          );
          return;
        }
        if (!lobbyData?.players) return;
        setPrivateMatchConfig(lobbyData.privateMatch || null);

        // определяем хоста
        const isCurrentHost = lobbyData.players[0] === uid;
        setIsHost(isCurrentHost);

        const opponentUid = lobbyData.players.find((p) => p !== uid);
        const game = await initGame(uid, opponentUid, lobbyId, lobbyData.privateMatch || null);

        const playerData = game.players[uid];
        const opponentData = game.players[opponentUid];

        // ✅ вот сюда вставляем запись HP в RTDB
        await Promise.all([
          set(databaseRef(database, `lobbies/${lobbyId}/hp/${uid}`), playerData.hp),
          set(
            databaseRef(database, `lobbies/${lobbyId}/maxHp/${uid}`),
            playerData.maxHp
          ),
          set(
            databaseRef(database, `lobbies/${lobbyId}/hp/${opponentUid}`),
            opponentData.hp
          ),
          set(
            databaseRef(database, `lobbies/${lobbyId}/maxHp/${opponentUid}`),
            opponentData.maxHp
          ),
        ]);

        setGameData({
          player: playerData,
          opponent: opponentData,
          opponentUid,
        });
        if (isCurrentHost) {
          await startFirstRound();
        }
        await set(
          databaseRef(database, `lobbies/${lobbyId}/recipes/${uid}`),
          playerData.recipes || 0
        );
        setRecipes(playerData.recipes || 0);
        debugLog(
          `%c[GamePage] Хост: ${lobbyData.players[0]}, Гость: ${lobbyData.players[1]}`,
          "color: deepskyblue; font-weight: bold"
        );
      } catch (e) {
        console.error("[GamePage] ошибка при загрузке игры:", e);
      }
    };

    const rafId = requestAnimationFrame(() => {
      loadGame();
    });
    return () => cancelAnimationFrame(rafId);
  // eslint-disable-next-line no-use-before-define
  }, [lobbyId, navigate, reloadForfeitInProgress, reloadForfeitKey, startFirstRound, uid]);
  // подписка на завершение хода соперника
  useEffect(() => {
    if (!lobbyId || !gameData?.opponentUid || !isActive) return;

    const oppTurnRef = databaseRef(
      database,
      `lobbies/${lobbyId}/turns/${gameData.opponentUid}`
    );

    onValue(oppTurnRef, (snap) => {
      const val = snap.val();
      debugLog("[GamePage] ход соперника завершён:", val);
      setOpponentTurnEnded(!!val); // true, если соперник завершил
    });

    return () => off(oppTurnRef);
  }, [isActive, lobbyId, gameData?.opponentUid]);

  // подписка на завершение хода соперника
  useEffect(() => {
    if (!lobbyId || !gameData?.opponentUid || !isActive) return;

    const oppPlayedRef = databaseRef(
      database,
      `lobbies/${lobbyId}/playedCards/${gameData.opponentUid}`
    );
    onValue(oppPlayedRef, (snap) => {
      const val = snap.val();
      if (!val) {
        debugLog("[GamePage] сыгранные карты соперника очищены");

        setOpponentPlayed([]); // 👈 сбрасываем руку соперника
      } else {
        const cards = sortPlayedCards(
          Object.entries(val).map(([id, raw]) => normalizeRuntimeCard(raw, id))
        );
        debugLog("[GamePage] сыгранные карты соперника:", cards);
        setOpponentPlayed(cards);
      }
    });

    return () => off(oppPlayedRef);
  }, [isActive, lobbyId, gameData?.opponentUid]);

  useEffect(() => {
    if (!lobbyId || !uid || !isActive) return;

    const playerPlayedRef = databaseRef(
      database,
      `lobbies/${lobbyId}/playedCards/${uid}`
    );
    onValue(playerPlayedRef, (snap) => {
      const val = snap.val();
      if (!val) {
        debugLog("[GamePage] сыгранные карты игрока очищены");
        setPlayedCards([]);
        return;
      }

      const cards = sortPlayedCards(
        Object.entries(val).map(([id, raw]) => normalizeRuntimeCard(raw, id))
      );
      debugLog("[GamePage] сыгранные карты игрока:", cards);
      setPlayedCards((prev) => {
        const prevById = new Map(prev.map((card) => [card.id, card]));
        return cards.map((card) => {
          const prevCard = prevById.get(card.id);
          return prevCard?.locked ? { ...card, locked: true } : card;
        });
      });
    });

    return () => off(playerPlayedRef);
  }, [isActive, lobbyId, uid]);

  // синхронизированный таймер
  useEffect(() => {
    if (!lobbyId || !isActive) return;

    const timerRef = databaseRef(database, `lobbies/${lobbyId}/turnTimerStart`);
    onValue(timerRef, (snap) => {
      const val = snap.val();
      if (!val) return;

      const { start, duration } = val;
      debugLog("[Таймер] получен старт таймера:", val);

      if (timerInterval.current) clearInterval(timerInterval.current);

      timerInterval.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - start) / 1000);
        const remaining = duration - elapsed;
        if (remaining <= 0) {
          clearInterval(timerInterval.current);
          setTimer(0);
          if (!turnEnded) {
            debugLog(
              "[Таймер] автоматическое завершение хода (время вышло)"
            );
            handleEndTurn();
          }
        } else {
          setTimer(remaining);
        }
      }, 1000);
    });

    return () => {
      off(timerRef);
      if (timerInterval.current) clearInterval(timerInterval.current);
    };
  // eslint-disable-next-line no-use-before-define
  }, [handleEndTurn, isActive, lobbyId, turnEnded]);

  useEffect(() => {
    if (!lobbyId || !isActive) return;

    const doneRef = databaseRef(database, `lobbies/${lobbyId}/resolvingDone`);
    onValue(doneRef, (snap) => {
      if (snap.exists()) {
        debugLog("[GamePage] resolvingDone received, reset flags only");

        // ⬇️ мы УЖЕ управляем фазами в useResolvingPhase
        setWaitingForOpponent(false);
        setTurnEnded(false);
        setOpponentTurnEnded(false);
        setAutoEndTriggered(false);
        setProcessedCardIds(new Set());
      }
    });

    return () => off(doneRef);
  }, [isActive, lobbyId]);

  // --- запуск первого таймера при заходе ---
  useEffect(() => {
    if (!uid || !lobbyId || !isHost || firstTimerStarted || !isActive) return;

    debugLog("[Timer] first round, set 40 sec timer");
    startNewTurnTimer(25);
    setFirstTimerStarted(true);
  }, [firstTimerStarted, isActive, isHost, lobbyId, startNewTurnTimer, uid]);
  // 👇 ставим где-то после всех useState, до return
  useEffect(() => {
    debugLog(
      `[Hand Debug] Текущее количество карт в руке: ${hand.length}, в колоде: ${deck.length}`
    );
    debugLog(
      "[Hand Debug] Состав руки:",
      hand.map((c) => c.id)
    );
  }, [hand, deck]);

  const isOverPlayerBoard = useCallback((point) => {
    if (!point || typeof window === "undefined") return false;

    const rootRect = battleRootRef.current?.getBoundingClientRect();
    if (
      rootRect &&
      (point.x < rootRect.left ||
        point.x > rootRect.right ||
        point.y < rootRect.top ||
        point.y > rootRect.bottom)
    ) {
      return false;
    }

    const dividerRect = battleDividerRef.current?.getBoundingClientRect();
    const dividerY = dividerRect
      ? dividerRect.top + dividerRect.height / 2
      : window.innerHeight / 2;
    if (point.y < dividerY) return false;

    const handRect = playerHandRef.current?.getBoundingClientRect();
    if (
      handRect &&
      point.x >= handRect.left &&
      point.x <= handRect.right &&
      point.y >= handRect.top &&
      point.y <= handRect.bottom
    ) {
      return false;
    }

    return true;
  }, []);

  const syncPlayerDropZoneBounds = useCallback(() => {
    if (typeof window === "undefined") return;

    const rootRect = battleRootRef.current?.getBoundingClientRect();
    const dividerRect = battleDividerRef.current?.getBoundingClientRect();
    const handRect = playerHandRef.current?.getBoundingClientRect();

    if (!rootRect || !dividerRect) {
      setPlayerDropZoneBounds(null);
      return;
    }

    const dividerY = Math.round(dividerRect.top + dividerRect.height / 2);
    const top = Math.max(Math.round(rootRect.top), dividerY);
    const zoneBottom = handRect
      ? Math.round(handRect.top)
      : Math.round(rootRect.bottom);
    const bottom = Math.max(0, Math.round(window.innerHeight - zoneBottom));
    const left = Math.round(rootRect.left);
    const right = Math.max(0, Math.round(window.innerWidth - rootRect.right));

    setPlayerDropZoneBounds((prev) => {
      const next = { top, bottom, left, right };
      if (
        prev &&
        prev.top === next.top &&
        prev.bottom === next.bottom &&
        prev.left === next.left &&
        prev.right === next.right
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const frame = window.requestAnimationFrame(syncPlayerDropZoneBounds);
    window.addEventListener("resize", syncPlayerDropZoneBounds);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", syncPlayerDropZoneBounds);
    };
  }, [
    handVisible,
    showRound,
    syncPlayerDropZoneBounds,
  ]);

  const handlePlayCard = async (cardId, source = "drag") => {
    const cardToPlay = hand.find((c) => c.id === cardId);
    if (!cardToPlay) {
      debugLog("[DnD] play aborted: card not found", { cardId, source });
      return;
    }
    if (turnEnded || roundPhase !== "play") {
      debugLog("[DnD] play blocked: phase/turn", {
        cardId,
        source,
        turnEnded,
        roundPhase,
      });
      return;
    }

    const cost = Number(cardToPlay.cost ?? cardToPlay.value ?? 0);

    // Попытка списания энергии через energyManager
    const spent = await spendEnergy(database, lobbyId, uid, cost);
    if (!spent) {
      debugLog("[DnD] play blocked: insufficient energy", { cardId, source });
      alert("Недостаточно энергии!");
      return;
    }

    // Убираем карту из руки и добавляем в сыгранные
    setHand((prev) => prev.filter((c) => c.id !== cardToPlay.id));
    const runtimeCard = normalizeRuntimeCard(cardToPlay, cardToPlay.id);
    const cardWithTs = {
      ...runtimeCard,
      ts: Date.now(),
      playedInRound: round, // 👈 КРИТИЧНО
    };
    setPlayedCards((prev) => [...prev, cardWithTs]);

    // RTDB сыгранные карты
    const playedRef = databaseRef(
      database,
      `lobbies/${lobbyId}/playedCards/${uid}/${cardToPlay.id}`
    );
    await safeSet(set, playedRef, cardWithTs);

    debugLog(`[GamePage][Energy] Карта сыграна: ${cardToPlay.id}, -${cost}`);
    debugLog("[DnD] play success", { cardId: cardToPlay.id, source });
  };

  const canDropCard = useCallback(
    (item) => {
      if (!item?.cardId) return false;
      if (turnEnded || roundPhase !== "play") return false;
      const cardCost = Number(item.cost ?? 0);
      if (!Number.isFinite(cardCost)) return false;
      const availableEnergy = Number(recipes ?? 0);
      return availableEnergy >= cardCost;
    },
    [recipes, roundPhase, turnEnded]
  );

  const [, rootDropRef] = useDrop(
    () => ({
      accept: DRAG_CARD_TYPE,
      canDrop: (item, monitor) =>
        canDropCard(item) && isOverPlayerBoard(monitor.getClientOffset()),
      drop: (item, monitor) => {
        const clientOffset = monitor.getClientOffset();
        debugLog("[DnD] root drop received", { item, clientOffset });
        if (!item?.cardId || !isOverPlayerBoard(clientOffset)) {
          return undefined;
        }
        handlePlayCard(item.cardId, "drop");
        return { droppedOnPlayerBoard: true };
      },
    }),
    [canDropCard, handlePlayCard, isOverPlayerBoard]
  );
  const setBattleRootRefs = useCallback(
    (node) => {
      battleRootRef.current = node;
      rootDropRef(node);
    },
    [rootDropRef]
  );

  const dragLayerState = useDragLayer((monitor) => ({
    isDragging: monitor.isDragging(),
    item: monitor.getItem(),
    currentOffset: monitor.getClientOffset(),
  }));
  const isPointerOverPlayerBoard = isOverPlayerBoard(
    dragLayerState.currentOffset
  );
  const draggedCard =
    dragLayerState.item?.card ??
    hand.find((card) => card.id === dragLayerState.item?.cardId);
  const draggedCardCost = Number(draggedCard?.cost ?? draggedCard?.value ?? 0);
  const canPlayDraggedCard = draggedCard
    ? !turnEnded &&
      roundPhase === "play" &&
      Number(recipes ?? 0) >= draggedCardCost
    : false;
  const dropState = dragLayerState.isDragging
    ? canPlayDraggedCard
      ? isPointerOverPlayerBoard
        ? "allowed-over"
        : "allowed"
      : isPointerOverPlayerBoard
        ? "blocked-over"
        : "blocked"
    : "idle";
  const showPlayerDropHint =
    dragLayerState.isDragging && roundPhase === "play" && !turnEnded;

  useEffect(() => {
    debugLog("[DnD] board state", {
      isPointerOverPlayerBoard,
      canPlayDraggedCard,
      roundPhase,
      turnEnded,
    });
  }, [canPlayDraggedCard, isPointerOverPlayerBoard, roundPhase, turnEnded]);

  const moveCard = useCallback((fromIndex, toIndex) => {
    setHand((prev) => {
      if (fromIndex < 0 || toIndex < 0) return prev;
      if (fromIndex >= prev.length || toIndex >= prev.length) return prev;
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    });
  }, []);

  const renderStats = (card) =>
    renderCardStats(card).map((stat, index) => (
      <div
        key={stat.label + index}
        className={`card-corner ${stat.type}`}
        title={STAT_HINTS[stat.type] || stat.label}
        aria-label={`${stat.label}. ${STAT_HINTS[stat.type] || ""}`}
        style={{
          bottom: `${-12 + index * 22}px`,
          left: -12,
          fontSize: "1em",
        }}
      >
        {stat.value !== null ? stat.value : "×"}
      </div>
    ));
  const handleUndoCard = async (card) => {
    // Возвращаем карту в руку
    const restoredCard = { ...card };
    delete restoredCard.canUndo;
    delete restoredCard.playedInRound;

    setHand((prev) => [...prev, restoredCard]);
    setPlayedCards((prev) => prev.filter((c) => c.id !== card.id));

    const cost = card.cost ?? card.value ?? 0;

    // Восстановление энергии через energyManager
    await addEnergy(database, lobbyId, uid, cost);

    // Убираем карту из RTDB сыгранных
    const playedRef = databaseRef(
      database,
      `lobbies/${lobbyId}/playedCards/${uid}/${card.id}`
    );
    await set(playedRef, null);

    debugLog(`[GamePage][Energy] Карта отменена: ${card.id}, +${cost}`);
  };

  if (!gameData) return <div>Загрузка...</div>;

  const buildMultiplierLabel = (effect) => {
    if (!effect?.multiplier || !effect?.turnsLeft) return null;
    const formatted = formatMultiplierValue(effect.multiplier);
    if (!formatted) return null;
    return `x${formatted}-${effect.turnsLeft}`;
  };
  const playerMultiplierLabel = buildMultiplierLabel(effectsByUid[uid]?.mult);
  const opponentMultiplierLabel = buildMultiplierLabel(
    effectsByUid[gameData.opponentUid]?.mult
  );
  const opponentHandDisplayCount =
    opponentHandCount ?? gameData.opponent.hand.length ?? 0;
  const battlePhaseLabel =
    roundPhase === "play" ? "Розыгрыш" : "Разрешение";
  // eslint-disable-next-line no-unused-vars
  const playerTurnStatus = turnEnded
    ? opponentTurnEnded
      ? "Раунд закрывается"
      : "Ход завершён"
    : "Ваш ход активен";
  // eslint-disable-next-line no-unused-vars
  const opponentTurnStatus = opponentTurnEnded
    ? "Ход завершён"
    : "В бою";
  // eslint-disable-next-line no-unused-vars
  const handStatusLabel = turnEnded
    ? "Ожидайте завершения фазы или ответа соперника."
    : "Перетащите карту на поле или завершите ход таймером.";

  const renderPlayerEnergy = (extraClassName = "") => (
    <div
      className={`recipes-container recipes-container--player ${extraClassName}`.trim()}
    >
      <AutoAwesomeIcon fontSize="small" />
      <div className="recipes-copy">
        <span className="recipes-value">{recipes}</span>
        <span className="recipes-label">Энергия</span>
      </div>
    </div>
  );

  const renderPlayerStatusBody = (showInlineEnergy = true) => (
    <>
      <PlayerInfo
        avatarUrl={gameData.player.avatar_url}
        nickname={gameData.player.nickname}
        lvl={gameData.player.lvl}
        position="bottom"
        multiplierLabel={playerMultiplierLabel}
      />
      <HPBar
        hp={gameData.player.hp}
        maxHp={gameData.player.maxHp}
        position="bottom"
        hasPriority={priorityUid === uid}
        multiplierLabel={playerMultiplierLabel}
      />
      {showInlineEnergy && (
        <div className="battle-status-card__utility">
          {renderPlayerEnergy()}
        </div>
      )}
    </>
  );

  return (
    <div className="game-container">
      <div ref={setBattleRootRefs} className="battle-root">
        <header className="battle-hud">
          <div className="battle-hud-column battle-hud-column--left">
            <div className="battle-status-card battle-status-card--opponent">
              <div className="battle-status-card__eyebrow">Соперник</div>
              <div className="battle-status-card__body">
                <PlayerInfo
                  avatarUrl={gameData.opponent.avatar_url}
                  nickname={gameData.opponent.nickname}
                  lvl={gameData.opponent.lvl}
                  position="top"
                  multiplierLabel={opponentMultiplierLabel}
                />
                <HPBar
                  hp={gameData.opponent.hp}
                  maxHp={gameData.opponent.maxHp}
                  position="top"
                  hasPriority={priorityUid === gameData.opponentUid}
                />
              </div>
              <div className="battle-status-card__meta">
              </div>
            </div>

            {showCombatLog && (
              <div className="combat-log-panel" aria-live="polite">
                <div className="combat-log-title">Combat Log</div>
                {combatLog.length === 0 ? (
                  <div className="combat-log-empty">
                    События боя появятся здесь…
                  </div>
                ) : (
                  combatLog.map((entry) => (
                    <div
                      key={entry.id}
                      className={`combat-log-item ${entry.type}`}
                    >
                      {entry.text}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="battle-hud-column battle-hud-column--center">
            <div className="battle-phase-strip">
              <span
                className={`battle-phase-chip ${
                  roundPhase === "play"
                    ? "battle-phase-chip--play"
                    : "battle-phase-chip--resolve"
                }`}
              >
                {battlePhaseLabel}
              </span>
              <span className="battle-round-chip">Раунд {round}</span>
            </div>

            {waitingForOpponent && roundPhase === "play" && (
              <div className="waiting-message">Ждём соперника...</div>
            )}

          </div>

          <div className="battle-hud-column battle-hud-column--right">
            <div className="battle-help-stack">
                <div className="recipes-container battle-hud-energy-hidden">
                <AutoAwesomeIcon fontSize="small" />
                <div className="recipes-copy">
                  <span className="recipes-value">{recipes}</span>
                  <span className="recipes-label">Энергия</span>
                </div>
                </div>

              <button
                type="button"
                className="battle-help-button"
                aria-label="Памятка PvP"
                onClick={() => setShowHelp((prev) => !prev)}
              >
                ?
              </button>
            </div>

            {showHelp && (
              <div className="battle-help-panel">
                <strong>Памятка боя</strong>
                <p>Энергия тратится на стоимость карты. Ходите эффективно.</p>
                <p>DoT наносит урон в следующих ходах.</p>
                <p>Множители усиливают прямой и периодический урон.</p>
                <p>Приоритет влияет на порядок срабатывания карт.</p>
                <label className="battle-help-toggle battle-help-toggle--combat-log">
                  <input
                    type="checkbox"
                    checked={showCombatLog}
                    onChange={() => setShowCombatLog((prev) => !prev)}
                  />
                  <span>Combat Log</span>
                </label>
                <button type="button" onClick={() => setShowTutorial(true)}>
                  Открыть туториал
                </button>
              </div>
            )}
          </div>
        </header>

        {showTutorial && (
          <div className="battle-tutorial-overlay" role="dialog" aria-modal="true">
            <div className="battle-tutorial-card">
              <h3>Короткий туториал дуэли</h3>
              <ol>
                <li>Разыгрывайте карты, если хватает энергии.</li>
                <li>DoT наносит урон по тикам в следующих раундах.</li>
                <li>Множители усиливают урон и DoT на несколько ходов.</li>
                <li>Перетащите карту на поле, чтобы сыграть.</li>
              </ol>
              <div className="battle-tutorial-actions">
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(PVP_TUTORIAL_STORAGE_KEY, "1");
                    setShowTutorial(false);
                  }}
                >
                  Понятно
                </button>
                <button type="button" onClick={() => setShowTutorial(false)}>
                  Пропустить
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="battle-stage">
          <div className="battle-stage__top">
            <OpponentHand
              count={opponentHandDisplayCount}
              hidden={!handVisible}
            />
          </div>

          <div className="battle-stage__board">
            <div className="board-center">
              <div className="board-half opponent">
                <PlayedCards
                  cards={opponentPlayed}
                  side="opponent"
                  bothTurnsEnded={turnEnded && opponentTurnEnded}
                />{" "}
              </div>

              <div
                className="board-half player"
                data-drop-state={dropState}
                data-drop-label={
                  showPlayerDropHint ? "Перетащите карту сюда" : ""
                }
              >
                <PlayedCards
                  cards={playedCards}
                  side="player"
                  onUndo={handleUndoCard}
                  turnEnded={turnEnded}
                  bothTurnsEnded={turnEnded && opponentTurnEnded}
                  roundPhase={roundPhase}
                />
              </div>

              <div
                ref={battleDividerRef}
                className={`battle-divider${
                  showRound ? " battle-divider--show-round" : ""
                }`}
              >
                <TurnControls
                  timer={timer}
                  turnEnded={turnEnded}
                  opponentTurnEnded={opponentTurnEnded}
                  onEndTurn={handleEndTurn}
                  roundPhase={roundPhase}
                />
                <AnimatePresence>
                  {showRound && (
                    <motion.div
                      className="round-indicator"
                      key={round}
                      initial={{ opacity: 0, scale: 0, x: "-50%", y: "-50%" }}
                      animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
                      exit={{ opacity: 0, scale: 0, x: "-50%", y: "-50%" }}
                      transition={{
                        duration: 0.4,
                        scale: { type: "spring", bounce: 0.3, damping: 5 },
                      }}
                    >
                      Раунд {round}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

            </div>

            <div
              aria-hidden="true"
              className={`player-drop-zone drop-target drop-target-${dropState}${
                showPlayerDropHint ? " drop-target-empty" : ""
              }`}
              style={
                playerDropZoneBounds
                  ? {
                      top: `${playerDropZoneBounds.top}px`,
                      bottom: `${playerDropZoneBounds.bottom}px`,
                      left: `${playerDropZoneBounds.left}px`,
                      right: `${playerDropZoneBounds.right}px`,
                    }
                  : undefined
              }
              data-drop-state={dropState}
              data-drop-label={
                showPlayerDropHint ? "РџРµСЂРµС‚Р°С‰РёС‚Рµ РєР°СЂС‚Сѓ СЃСЋРґР°" : ""
              }
            />

            {dragLayerState.isDragging && (
              <DragPreviewLayer
                card={draggedCard}
                offset={dragLayerState.currentOffset}
                canPlay={canPlayDraggedCard}
                renderStats={renderStats}
              />
            )}
          </div>

        </main>

        {isMobileViewport && (
          <div
            className={`player-mobile-status${
              handVisible ? "" : " player-mobile-status--compact"
            }`}
          >
            <div className="battle-status-card battle-status-card--player-inline battle-status-card--player-mobile">
              <div className="battle-status-card__eyebrow">Р’С‹</div>
              <div className="battle-status-card__body battle-status-card__body--player">
                {renderPlayerStatusBody(false)}
              </div>
              <div className="battle-status-card__meta">
              </div>
            </div>
            <div className="player-hand-energy-mobile">
              {renderPlayerEnergy("recipes-container--player-mobile")}
            </div>
          </div>
        )}

        <div
          className={`battle-status-card battle-status-card--player${
            handVisible ? "" : " battle-status-card--player-compact"
          }`}
        >
          <div className="battle-status-card__eyebrow">ВЫ</div>
          <div className="battle-status-card__body battle-status-card__body--player">
            <PlayerInfo
              avatarUrl={gameData.player.avatar_url}
              nickname={gameData.player.nickname}
              lvl={gameData.player.lvl}
              position="bottom"
              multiplierLabel={playerMultiplierLabel}
            />
            <HPBar
              hp={gameData.player.hp}
              maxHp={gameData.player.maxHp}
              position="bottom"
              hasPriority={priorityUid === uid}
              multiplierLabel={playerMultiplierLabel}
            />
            <div className="battle-status-card__utility">
              <div className="recipes-container recipes-container--player">
                <AutoAwesomeIcon fontSize="small" />
                <div className="recipes-copy">
                  <span className="recipes-value">{recipes}</span>
                  <span className="recipes-label">Энергия</span>
                </div>
              </div>
            </div>
          </div>
          <div className="battle-status-card__meta">
          </div>
        </div>

        {showDamageFlash && (
          <div
            key={Date.now()}
            className="damage-flash"
          />
        )}

        <div
          className={`player-bottom-bar ${handVisible ? "" : "hidden"}${
            dragLayerState.isDragging ? " dragging" : ""
          }`}
        >
          <div className="player-hand-platform" tabIndex={-1}>
            <div className="player-hand-topline">
              <div className="battle-status-card battle-status-card--player-inline">
                <div className="battle-status-card__eyebrow">Вы</div>
                <div className="battle-status-card__body battle-status-card__body--player">
                  <PlayerInfo
                    avatarUrl={gameData.player.avatar_url}
                    nickname={gameData.player.nickname}
                    lvl={gameData.player.lvl}
                    position="bottom"
                    multiplierLabel={playerMultiplierLabel}
                  />
                  <HPBar
                    hp={gameData.player.hp}
                    maxHp={gameData.player.maxHp}
                    position="bottom"
                    hasPriority={priorityUid === uid}
                    multiplierLabel={playerMultiplierLabel}
                  />
                  <div className="battle-status-card__utility">
                    <div className="recipes-container recipes-container--player">
                      <AutoAwesomeIcon fontSize="small" />
                      <div className="recipes-copy">
                        <span className="recipes-value">{recipes}</span>
                        <span className="recipes-label">Энергия</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="battle-status-card__meta">
                </div>
              </div>
              <div className="player-hand-energy-mobile">
                <div className="recipes-container recipes-container--player recipes-container--player-mobile">
                  <AutoAwesomeIcon fontSize="small" />
                  <div className="recipes-copy">
                    <span className="recipes-value">{recipes}</span>
                    <span className="recipes-label">Энергия</span>
                  </div>
                </div>
              </div>
            </div>

            <div ref={playerHandRef} className="player-hand">
              {hand.map((card, index) => {
                const cost = card.cost ?? card.value ?? 0;
                const canPlay =
                  !turnEnded && roundPhase === "play" && recipes >= cost;
                return (
                  <DraggableHandCard
                    key={card.id}
                    card={card}
                    index={index}
                    canPlay={canPlay}
                    isOverPlayerBoard={isOverPlayerBoard}
                    onPlayCard={handlePlayCard}
                    renderStats={renderStats}
                    moveCard={moveCard}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default GamePage;

