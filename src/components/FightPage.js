import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from "react";
import {
  databaseRef,
  push,
  get,
  update,
  onValue,
  set as rtdbSet,
  serverTimestamp,
  runDatabaseTransaction,
} from "./firebase"; // serverTimestamp можно импортировать отсюда

import { addMinutes, addHours, differenceInSeconds } from "date-fns";
import ArrowForwardIosIcon from "@mui/icons-material/ArrowForwardIos";

import {
  db,
  database,
  doc,
  getDoc,
  updateDoc,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
} from "./firebase";
import { useLocation, useNavigate } from "react-router-dom";
import "./FightPage.css";
import "./raid-boss/boss-container.css";
import CachedImage from "../utils/CachedImage";
import CountdownTransitionOverlay, { OVERLAY_EXIT_ANIMATION_MS } from "./CountdownTransitionOverlay/CountdownTransitionOverlay";
import { PreFightStatus } from "./CountdownTransitionOverlay/introStatus";
import ViewportOverlayPortal from "./ViewportOverlayPortal";
import { usePerformance } from "../perf/PerformanceContext";
import { usePageActivity } from "../perf/usePageActivity";
import useAmbientGlitch from "../hooks/useAmbientGlitch";
import {
  safeSet,
  safeUpdate,
  startCountdownTransaction,
  tickCountdownTransaction,
  markLobbyStartedTransaction,
} from "../utils/rtdb";
import {
  ensureDailyTasks,
  completeDailyTask,
  claimDailyTask,
  claimDailyTaskBonus,
} from "../utils/dailyTasks";
import { RAID_EVENTS, formatRaidCountdown, getRaidEventInfo } from "../utils/raidEvents";
import { debugLog } from "../perf/debugLog";
import { getRankLadder, getRankProgress, getRankTitle } from "../utils/ranks";
import FriendLobbyPanel from "./FriendLobbyPanel";
import useFriendLobby from "../hooks/useFriendLobby";
const MIN_PVP_DECK_SIZE = 10;
const MIN_RAID_DECK_SIZE = 7;

const INTRO_STEP_MS = 1500;
const INTRO_NAVIGATION_STAGE_DELAY_MS = 4 * INTRO_STEP_MS;
const OVERLAY_FINISH_FALLBACK_MS = OVERLAY_EXIT_ANIMATION_MS + 250;
const RAID_EVENT_DAY_LABELS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

function AutoFitRewardLabel({
  text,
  className = "claim-amount_FightPage claim-amount--autofit_FightPage",
  minFontSize = 12,
  maxFontSize = 28,
}) {
  const labelRef = useRef(null);
  const rafRef = useRef(null);

  const fitText = useCallback(() => {
    const element = labelRef.current;
    if (!element) return;
    if (element.clientWidth <= 0) return;

    let fontSize = maxFontSize;
    element.style.fontSize = `${fontSize}px`;

    while (fontSize > minFontSize && element.scrollWidth > element.clientWidth) {
      fontSize -= 1;
      element.style.fontSize = `${fontSize}px`;
    }
  }, [maxFontSize, minFontSize]);

  useLayoutEffect(() => {
    fitText();
  }, [fitText, text]);

  useEffect(() => {
    const element = labelRef.current;
    if (!element) return undefined;

    const runFit = () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = requestAnimationFrame(fitText);
    };

    runFit();

    let resizeObserver;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(runFit);
      resizeObserver.observe(element);
      if (element.parentElement) {
        resizeObserver.observe(element.parentElement);
      }
    } else {
      window.addEventListener("resize", runFit);
    }

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener("resize", runFit);
      }
    };
  }, [fitText]);

  return (
    <span ref={labelRef} className={className} title={text}>
      {text}
    </span>
  );
}

function FightPage({ uid, searchState, setSearchState, onCountdownVisibilityChange }) {
  const { isSearching, lobbyId } = searchState;
  const { isTransitioning } = usePerformance();
  const isActive = usePageActivity({ isTransitioning });
  const [elapsed, setElapsed] = useState(0);
  const [raidEnterError, setRaidEnterError] = useState(null);

  const [countdown, setCountdown] = useState(null);
  const [playersInLobby, setPlayersInLobby] = useState(0);
  const [introStage, setIntroStage] = useState(null);
  const [tip, setTip] = useState(null);
  const [player1Name, setPlayer1Name] = useState("");
  const [player2Name, setPlayer2Name] = useState("");
  const countdownValue = Number.isFinite(countdown) ? countdown : 0;
  const showCountdownOverlay =
    Boolean(introStage) || (playersInLobby === 2 && countdownValue > 0);
  const [overlayFinished, setOverlayFinished] = useState(false);

  const isCancelled = useRef(false);
  const countdownStartedRef = useRef(false);
  const navigationStartedRef = useRef(false);
  const countdownCompleteRef = useRef(false);
  const navigationCommittedRef = useRef(false);
  const [pendingNavigation, setPendingNavigation] = useState(null);
  const startedStatusRef = useRef(false);
  const intervalRef = useRef(null);
  const tickInProgressRef = useRef(false);
  const timeoutsRef = useRef([]);
  const overlayFinishTimeoutRef = useRef(null);
  const transientTipTimeoutRef = useRef(null);
  const activeLobbyIdRef = useRef(lobbyId);
  const navigate = useNavigate();
  const location = useLocation();
  const [showInfoModal, setShowInfoModal] = useState(null);
  const [showFriendLobby, setShowFriendLobby] = useState(false);
  const [showDuelModeMenu, setShowDuelModeMenu] = useState(false);
  const [isMobileBriefExpanded, setIsMobileBriefExpanded] = useState(false);
  const [isRankLadderExpanded, setIsRankLadderExpanded] = useState(false);
  const [playerSeasonInfo, setPlayerSeasonInfo] = useState({
    rank: "Бронза III",
    ri: 1000,
    riDelta: 0,
  });
  const [reconnectHintVisible, setReconnectHintVisible] = useState(false);
  const duelGlitch = useAmbientGlitch({
    minDelay: 4000,
    maxDelay: 10000,
    minDuration: 1000,
    maxDuration: 2600,
    // Во время countdown overlay отключаем glitch, чтобы избежать рваных кадров.
    enabled: !showCountdownOverlay,
  });

  // Raid entry confirmation
  const [showRaidConfirm, setShowRaidConfirm] = useState(false);
  const [raidBoss, setRaidBoss] = useState(null); // { name, hp, max_hp, image_url }
  const [raidEvent, setRaidEvent] = useState(null);
  const [eventCountdown, setEventCountdown] = useState(0);
  const [userTickets, setUserTickets] = useState(0);
  // --- состояние для двух лидербордов ---
  const [raidLeaderboard, setRaidLeaderboard] = useState([]);
  const [pvpLeaderboard, setPvpLeaderboard] = useState([]);
  const [activeBoard, setActiveBoard] = useState("raid"); // raid | pvp
  const [showLeaderboardModal, setShowLeaderboardModal] = useState(false);
  const [fullLeaderboard, setFullLeaderboard] = useState([]);
  const [modalBoardType, setModalBoardType] = useState("raid");

  // --- Claim state ---
  const [lastClaimAt, setLastClaimAt] = useState(null);
  const [canClaim, setCanClaim] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [selectedReward, setSelectedReward] = useState(null);
  const [claimLoaded, setClaimLoaded] = useState(false);

  const [lastDailyBoxClaimAt, setLastDailyBoxClaimAt] = useState(null);
  const [canDailyBoxClaim, setCanDailyBoxClaim] = useState(false);
  const [dailyBoxRemaining, setDailyBoxRemaining] = useState(0);
  const [showDailyBoxModal, setShowDailyBoxModal] = useState(false);
  const [selectedDailyBox, setSelectedDailyBox] = useState(null);
  const [dailyBoxReward, setDailyBoxReward] = useState(null);
  const [dailyBoxLoaded, setDailyBoxLoaded] = useState(false);
  const [dailyBoxes, setDailyBoxes] = useState([]);
  const [dailyBoxesLoading, setDailyBoxesLoading] = useState(false);
  const [showDailyTasksModal, setShowDailyTasksModal] = useState(false);
  const [dailyTaskState, setDailyTaskState] = useState({});
  const [dailyBonusState, setDailyBonusState] = useState({});
  const [dailyTasksLoaded, setDailyTasksLoaded] = useState(false);
  const [dailyResetRemaining, setDailyResetRemaining] = useState(0);
  const [collapsedDailyTaskIds, setCollapsedDailyTaskIds] = useState({});
  const dailyTasksSnapshotRef = useRef({ tasks: null, bonus: null });

  const logLobbyFlow = useCallback(
    (step, payload = {}) => {
      debugLog(`[FightPage][LobbyFlow] ${step}`, {
        lobbyId: activeLobbyIdRef.current,
        uid: uidRef.current,
        ...payload,
      });
    },
    []
  );

  const [showDailyBonusModal, setShowDailyBonusModal] = useState(false);
  const [selectedDailyBonus, setSelectedDailyBonus] = useState(null);

  const {
    funModes,
    friendLobbyId,
    friendLobby,
    busy: friendLobbyBusy,
    error: friendLobbyError,
    setError: setFriendLobbyError,
    setFriendLobbyId,
    createLobby,
    joinLobbyById,
    joinLobbyByCode,
    setReady: setFriendReady,
    setMode: setFriendMode,
    leaveLobby,
    closeLobby,
    startMatch,
  } = useFriendLobby({ uid, nickname: "Игрок" });

  const riProgress = useMemo(() => {
    return getRankProgress(playerSeasonInfo.ri);
  }, [playerSeasonInfo.ri]);
  const rankLadder = useMemo(() => getRankLadder(), []);
  const currentRiValue = Number(playerSeasonInfo.ri || 0);
  const riToNextRank = riProgress.isTopRank
    ? 0
    : Math.max(0, Number(riProgress.total || 0) - Number(riProgress.current || 0));
  const currentRankIndex = useMemo(() => {
    const matchedIndex = rankLadder.findIndex(
      (rank) => rank.title === playerSeasonInfo.rank
    );

    if (matchedIndex >= 0) {
      return matchedIndex;
    }

    const byRiIndex = rankLadder.findIndex((rank) =>
      rank.isTopRank
        ? currentRiValue >= rank.minRi
        : currentRiValue >= rank.minRi && currentRiValue <= rank.maxRi
    );

    return byRiIndex >= 0 ? byRiIndex : 0;
  }, [currentRiValue, playerSeasonInfo.rank, rankLadder]);
  const rankLadderPreview = useMemo(() => {
    if (!rankLadder.length) {
      return [];
    }

    const start = Math.max(0, currentRankIndex - 1);
    const end = Math.min(rankLadder.length, start + 3);
    return rankLadder.slice(Math.max(0, end - 3), end);
  }, [currentRankIndex, rankLadder]);

  useEffect(() => {
    if (!showDuelModeMenu) {
      setIsRankLadderExpanded(false);
    }
  }, [showDuelModeMenu]);

  const handleOpenDuelModeMenu = useCallback(() => {
    setIsRankLadderExpanded(false);
    setShowDuelModeMenu(true);
  }, []);

  const formatRankRange = (rank) =>
    rank.isTopRank
      ? `${Number(rank.minRi).toLocaleString()}+ RI`
      : `${Number(rank.minRi).toLocaleString()}-${Number(rank.maxRi).toLocaleString()} RI`;

  const handleOpenFriendLobby = useCallback(() => {
    setShowDuelModeMenu(false);
    setShowFriendLobby(true);
  }, []);

  const handleOpenRaidConfirm = useCallback(async () => {
    try {
      const userDoc = await getDoc(doc(db, "users", uid));
      const data = userDoc.data();
      const raidDeck = data?.deck_raid || [];

      if (raidDeck.length < MIN_RAID_DECK_SIZE) {
        alert(
          `Для участия в рейде необходимо минимум ${MIN_RAID_DECK_SIZE} карт в рейдовой колоде.`
        );
        return;
      }

      setShowRaidConfirm(true);
      setRaidBoss({
        name: "Загрузка",
        hp: "???",
        max_hp: "???",
        image_url: "/boss-placeholder.png",
      });
      setShowDuelModeMenu(false);
    } catch (error) {
      console.error("Ошибка подготовки рейда:", error);
      alert("Ошибка загрузки данных. Попробуйте позже.");
    }
  }, [uid]);

  const onCountdownVisibilityChangeRef = useRef(onCountdownVisibilityChange);
  const prevOverlayRef = useRef();
  const overlayCleanupSkipRef = useRef(true);
  useEffect(() => {
    onCountdownVisibilityChangeRef.current = onCountdownVisibilityChange;
  }, [onCountdownVisibilityChange]);
  useEffect(() => {
    if (!onCountdownVisibilityChangeRef.current) return;
    if (prevOverlayRef.current === showCountdownOverlay) return;
    prevOverlayRef.current = showCountdownOverlay;
    onCountdownVisibilityChangeRef.current(showCountdownOverlay);
  }, [showCountdownOverlay]);

  useEffect(() => {
    const isFirstMount = overlayCleanupSkipRef.current;
    overlayCleanupSkipRef.current = false;
    return () => {
      if (process.env.NODE_ENV !== "production" && isFirstMount) return;
      onCountdownVisibilityChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    let ignore = false;
    (async () => {
      try {
        const userSnap = await getDoc(doc(db, "users", uid));
        if (!userSnap.exists() || ignore) return;
        const stats = userSnap.data()?.stats || {};
        const ri = Number(stats.RI ?? 1000);
        const riDelta = Number(stats.last_ri_delta ?? 0);
        setPlayerSeasonInfo({
          ri,
          riDelta,
          rank: getRankTitle(ri),
        });
      } catch (error) {
        console.warn("[FightPage] failed to load player rank/ri", error);
      }
    })();

    return () => {
      ignore = true;
    };
  }, [uid]);

  const clearCountdownInterval = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const clearIntroTimeouts = useCallback(() => {
    timeoutsRef.current.forEach((timeoutId) => clearTimeout(timeoutId));
    timeoutsRef.current = [];
  }, []);

  const clearOverlayFinishTimeout = useCallback(() => {
    if (overlayFinishTimeoutRef.current) {
      clearTimeout(overlayFinishTimeoutRef.current);
      overlayFinishTimeoutRef.current = null;
    }
  }, []);

  const showTransientTip = useCallback((message, duration = 4200) => {
    if (transientTipTimeoutRef.current) {
      clearTimeout(transientTipTimeoutRef.current);
      transientTipTimeoutRef.current = null;
    }

    setTip(message);

    if (duration > 0) {
      transientTipTimeoutRef.current = setTimeout(() => {
        setTip((currentTip) => (currentTip === message ? null : currentTip));
        transientTipTimeoutRef.current = null;
      }, duration);
    }
  }, []);

  useEffect(() => () => clearOverlayFinishTimeout(), [clearOverlayFinishTimeout]);
  useEffect(
    () => () => {
      if (transientTipTimeoutRef.current) {
        clearTimeout(transientTipTimeoutRef.current);
      }
    },
    []
  );

  const markOverlayFinishedWithFallback = useCallback(() => {
    clearOverlayFinishTimeout();
    overlayFinishTimeoutRef.current = setTimeout(() => {
      logLobbyFlow("OVERLAY_FINISH_FALLBACK_TRIGGERED");
      setOverlayFinished(true);
    }, OVERLAY_FINISH_FALLBACK_MS);
  }, [clearOverlayFinishTimeout, logLobbyFlow]);

  const resetMatchRefs = useCallback(() => {
    countdownStartedRef.current = false;
    navigationStartedRef.current = false;
    countdownCompleteRef.current = false;
    navigationCommittedRef.current = false;
    setPendingNavigation(null);
    startedStatusRef.current = false;
    clearCountdownInterval();
    clearIntroTimeouts();
    clearOverlayFinishTimeout();
    setOverlayFinished(false);
  }, [clearCountdownInterval, clearIntroTimeouts, clearOverlayFinishTimeout]);

  const handleStartRankedSearch = useCallback(async () => {
    if (!uid || isSearching) {
      setShowDuelModeMenu(false);
      return;
    }

    try {
      const userSnap = await getDoc(doc(db, "users", uid));
      const pvpDeck = Array.isArray(userSnap.data()?.deck_pvp)
        ? userSnap.data().deck_pvp.filter(Boolean)
        : [];

      if (pvpDeck.length < MIN_PVP_DECK_SIZE) {
        showTransientTip(
          `Для рейтингового поиска нужно минимум ${MIN_PVP_DECK_SIZE} карт в дуэльной колоде.`
        );
        return;
      }

      setShowDuelModeMenu(false);
      setReconnectHintVisible(false);
      isCancelled.current = false;
      resetMatchRefs();

      const searchStartPath = `/fight?start=${uid}`;
      const startTimestamp = Date.now();
      const lobbiesRootRef = databaseRef(database, "lobbies");
      const lobbiesSnap = await get(lobbiesRootRef);
      const lobbies = lobbiesSnap.val() || {};
      let targetLobbyId = null;

      for (const [candidateLobbyId, lobby] of Object.entries(lobbies)) {
        if (!lobby || lobby.status !== "waiting") continue;

        const players = Array.isArray(lobby.players) ? lobby.players : [];
        if (players.length === 1 && players[0] === uid) {
          targetLobbyId = candidateLobbyId;
          break;
        }

        if (players.length !== 1 || players.includes(uid)) continue;

        const candidateRef = databaseRef(database, `lobbies/${candidateLobbyId}`);
        await runDatabaseTransaction(candidateRef, (currentLobby) => {
          if (currentLobby == null || currentLobby.status !== "waiting") {
            return currentLobby ?? null;
          }

          const currentPlayers = Array.isArray(currentLobby.players)
            ? currentLobby.players
            : [];
          if (currentPlayers.length !== 1 || currentPlayers.includes(uid)) {
            return currentLobby;
          }

          return {
            ...currentLobby,
            players: [...currentPlayers, uid],
            updatedAt: serverTimestamp(),
          };
        });

        const verifySnap = await get(candidateRef);
        const verifiedLobby = verifySnap.val();
        const verifiedPlayers = Array.isArray(verifiedLobby?.players)
          ? verifiedLobby.players
          : [];
        const verifiedStatus = verifiedLobby?.status;
        if (
          ["waiting", "Play", "started"].includes(verifiedStatus) &&
          verifiedPlayers.length === 2 &&
          verifiedPlayers.includes(uid)
        ) {
          targetLobbyId = candidateLobbyId;
          break;
        }
      }

      if (!targetLobbyId) {
        const newLobbyRef = push(lobbiesRootRef);
        await safeSet(rtdbSet, newLobbyRef, {
          players: [uid],
          status: "waiting",
          countdown: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        targetLobbyId = newLobbyRef.key;
      }

      setSearchState({
        isSearching: true,
        searchStartPath,
        startTimestamp,
        secondsElapsed: 0,
        lobbyId: targetLobbyId,
      });
    } catch (error) {
      console.error("[FightPage] ranked search start failed", error);
      showTransientTip("Не удалось начать поиск соперника. Попробуйте еще раз.");
    }
  }, [isSearching, resetMatchRefs, setSearchState, showTransientTip, uid]);

  const isActiveRef = useRef(isActive);
  const uidRef = useRef(uid);
  const pathnameRef = useRef(location.pathname);
  const navigateRef = useRef(navigate);
  const setSearchStateRef = useRef(setSearchState);
  const clearCountdownIntervalRef = useRef(clearCountdownInterval);
  const clearIntroTimeoutsRef = useRef(clearIntroTimeouts);
  const clearOverlayFinishTimeoutRef = useRef(clearOverlayFinishTimeout);
  const resetMatchRefsRef = useRef(resetMatchRefs);
  const lobbyRef = useMemo(
    () => (lobbyId ? databaseRef(database, `lobbies/${lobbyId}`) : null),
    [lobbyId]
  );

  useEffect(() => {
    activeLobbyIdRef.current = lobbyId;
  }, [lobbyId]);

  useEffect(() => {
    const urlInvite = new URLSearchParams(location.search).get("invite")
      || new URLSearchParams(location.search).get("lobby");
    const tgStartParam = window.Telegram?.WebApp?.initDataUnsafe?.start_param;
    const inviteTarget = (urlInvite || tgStartParam || "").trim();
    if (!inviteTarget) return;

    setShowFriendLobby(true);
    if (!friendLobbyId) {
      joinLobbyById(inviteTarget);
    }
  }, [friendLobbyId, joinLobbyById, location.search]);

  useEffect(() => {
    if (!showFriendLobby) return;
    if (!friendLobbyId || !friendLobby) return;
    if (friendLobby.status !== "in_game" || !friendLobby.matchId) return;
    navigate(`/game?start=${uid}&lobby=${friendLobby.matchId}`);
  }, [friendLobby, friendLobbyId, navigate, showFriendLobby, uid]);

  useEffect(() => {
    const persisted = {
      isSearching,
      lobbyId,
      playersInLobby,
      countdown,
      ts: Date.now(),
    };
    localStorage.setItem("pvp_last_search_state_v1", JSON.stringify(persisted));
  }, [countdown, isSearching, lobbyId, playersInLobby]);

  useEffect(() => {
    if (isSearching || lobbyId) return;
    const raw = localStorage.getItem("pvp_last_search_state_v1");
    if (!raw) return;
    try {
      const persisted = JSON.parse(raw);
      if (persisted?.isSearching && persisted?.lobbyId) {
        setReconnectHintVisible(true);
      }
    } catch (error) {
      console.warn("Не удалось прочитать pvp_last_search_state_v1", error);
    }
  }, [isSearching, lobbyId]);

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  useEffect(() => {
    uidRef.current = uid;
  }, [uid]);

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    setSearchStateRef.current = setSearchState;
  }, [setSearchState]);

  useEffect(() => {
    clearCountdownIntervalRef.current = clearCountdownInterval;
    clearIntroTimeoutsRef.current = clearIntroTimeouts;
    clearOverlayFinishTimeoutRef.current = clearOverlayFinishTimeout;
    resetMatchRefsRef.current = resetMatchRefs;
  }, [
    clearCountdownInterval,
    clearIntroTimeouts,
    clearOverlayFinishTimeout,
    resetMatchRefs,
  ]);

  const dailyTasks = useMemo(
    () => [
      {
        id: "daily_duel",
        title: "Быстрая дуэль",
        description: "Сыграйте 1 дуэль.",
        reward: { coins: 120 },
        rewardLabel: "+120 монет",
      },
      {
        id: "daily_raid",
        title: "Рейдовая вылазка",
        description: "Сыграйте 1 рейд.",
        reward: { tickets: 1 },
        rewardLabel: "+1 билет",
      },
      {
        id: "daily_upgrade",
        title: "Лёгкая прокачка",
        description: "Улучшите карту 1 раз.",
        reward: { SecretRecipes: 2 },
        rewardLabel: "+2 SecretRecipes",
      },
      {
        id: "daily_shop",
        title: "Пополнение запасов",
        description: "Купите 1 карту у поставщика.",
        reward: { coins: 80 },
        rewardLabel: "+80 монет",
      },
      {
        id: "daily_collection",
        title: "Наведение порядка",
        description: "Откройте коллекцию карт.",
        reward: { tickets: 1 },
        rewardLabel: "+1 билет",
      },
    ],
    []
  );
  const dailyTaskBonuses = useMemo(
    () => [
      {
        id: "bonus3",
        threshold: 3,
        reward: { coins: 150, SecretRecipes: 5 },
        label: "Бонус за 3 задания",
      },
      {
        id: "bonus5",
        threshold: 5,
        reward: { coins: 300, SecretRecipes: 10, tickets: 1 },
        label: "Бонус за 5 заданий",
      },
    ],
    []
  );
  const dailyTaskIds = useMemo(
    () => dailyTasks.map((task) => task.id),
    [dailyTasks]
  );
  const switchLeaderboard = async () => {
    const next = modalBoardType === "raid" ? "pvp" : "raid";
    setModalBoardType(next);

    try {
      const usersCollection = collection(db, "users");
      const leaderboardQuery =
        next === "raid"
          ? query(usersCollection, orderBy("stats.total_damage_raid", "desc"))
          : query(usersCollection, orderBy("stats.RI", "desc"));

      const querySnapshot = await getDocs(leaderboardQuery);
      const playersArray = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        playersArray.push({
          userId: docSnap.id,
          nickname: data.nickname || "Игрок",
          avatar: data.avatar_url || "/default-avatar.png",
          value:
            next === "raid"
              ? data.stats?.total_damage_raid || 0
              : data.stats?.RI || 0,
        });
      });

      setFullLeaderboard(playersArray);
    } catch (error) {
      console.error("Ошибка перелистывания лидерборда:", error);
    }
  };
  useEffect(() => {
    if (showRaidConfirm) {
      setRaidEnterError(null);
    }
  }, [showRaidConfirm]);

  useEffect(() => {
    if (!isActive) return;
    const updateEvent = () => {
      const { event, secondsRemaining } = getRaidEventInfo();
      setRaidEvent(event);
      setEventCountdown(secondsRemaining);
    };

    updateEvent();
    const timer = setInterval(updateEvent, 1000);
    return () => clearInterval(timer);
  }, [isActive]);

  useEffect(() => {
    if (!uid) return;
    const userRef = doc(db, "users", uid);

    getDoc(userRef).then((snap) => {
      if (snap.exists()) {
        setUserTickets(snap.data().tickets || 0);
      }
    });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let unsubscribe;

    const initDailyTasks = async () => {
      await ensureDailyTasks(database, uid, dailyTaskIds);
      const tasksRef = databaseRef(database, `users/${uid}/settings/dailyTasks`);
      unsubscribe = onValue(tasksRef, (snap) => {
        const data = snap.val() || {};
        const nextTasks = data.tasks || {};
        const nextBonus = data.bonus || {};
        const prevTasks = dailyTasksSnapshotRef.current.tasks;
        const prevBonus = dailyTasksSnapshotRef.current.bonus;
        const tasksChanged =
          JSON.stringify(prevTasks) !== JSON.stringify(nextTasks);
        const bonusChanged =
          JSON.stringify(prevBonus) !== JSON.stringify(nextBonus);
        if (tasksChanged) {
          dailyTasksSnapshotRef.current.tasks = nextTasks;
          setDailyTaskState(nextTasks);
        }
        if (bonusChanged) {
          dailyTasksSnapshotRef.current.bonus = nextBonus;
          setDailyBonusState(nextBonus);
        }
        setDailyTasksLoaded((prev) => prev || true);
      });
    };

    initDailyTasks();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [dailyTaskIds, uid]);

  // загрузка времени claim из DB
  useEffect(() => {
    if (!uid) return;

    const claimRef = databaseRef(database, `users/${uid}/settings/lastClaimAt`);

    return onValue(claimRef, (snap) => {
      const val = snap.val();

      if (!val) setLastClaimAt(null);
      else setLastClaimAt(new Date(val));

      setClaimLoaded(true); // <<< загружено
    });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;

    const dailyClaimRef = databaseRef(
      database,
      `users/${uid}/settings/lastDailyBoxClaimAt`
    );

    return onValue(dailyClaimRef, (snap) => {
      const val = snap.val();
      if (!val) setLastDailyBoxClaimAt(null);
      else setLastDailyBoxClaimAt(new Date(val));
      setDailyBoxLoaded(true);
    });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;

    const dailyRewardRef = databaseRef(
      database,
      `users/${uid}/settings/dailyBoxReward`
    );

    return onValue(dailyRewardRef, (snap) => {
      setDailyBoxReward(snap.val() || null);
    });
  }, [uid]);

  // таймер
  useEffect(() => {
    if (!isActive) return;
    if (!claimLoaded) return; // Данные ещё не получены — ничего не делаем

    if (!lastClaimAt) {
      // Уже точно знаем, что lastClaimAt отсутствует в БД
      setRemaining(0);
      setCanClaim(true);
      return;
    }

    const interval = setInterval(() => {
      const nextTime = addMinutes(lastClaimAt, 30);
      const diff = differenceInSeconds(nextTime, new Date());

      setRemaining(diff > 0 ? diff : 0);

      // canClaim пересчитываем только если изменилось состояние
      setCanClaim((prev) => {
        const nowCanClaim = diff <= 0;
        return prev !== nowCanClaim ? nowCanClaim : prev;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isActive, lastClaimAt, claimLoaded]);

  useEffect(() => {
    if (!isActive) return;
    if (!dailyBoxLoaded) return;
    if (dailyBoxReward) {
      setDailyBoxRemaining(0);
      setCanDailyBoxClaim(false);
      return;
    }

    if (!lastDailyBoxClaimAt) {
      setDailyBoxRemaining(0);
      setCanDailyBoxClaim(true);
      return;
    }

    const interval = setInterval(() => {
      const nextTime = addHours(lastDailyBoxClaimAt, 24);
      const diff = differenceInSeconds(nextTime, new Date());

      setDailyBoxRemaining(diff > 0 ? diff : 0);
      setCanDailyBoxClaim((prev) => {
        const nowCanClaim = diff <= 0;
        return prev !== nowCanClaim ? nowCanClaim : prev;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isActive, dailyBoxLoaded, dailyBoxReward, lastDailyBoxClaimAt]);

  useEffect(() => {
    if (!isActive) return;
    const updateResetTimer = () => {
      const now = new Date();
      const nextReset = new Date(now);
      nextReset.setHours(24, 0, 0, 0);
      const diffSeconds = differenceInSeconds(nextReset, now);
      setDailyResetRemaining(diffSeconds > 0 ? diffSeconds : 0);
    };

    updateResetTimer();
    const interval = setInterval(updateResetTimer, 1000);
    return () => clearInterval(interval);
  }, [isActive]);

  const completedDailyCount = useMemo(
    () =>
      dailyTasks.reduce(
        (count, task) =>
          dailyTaskState?.[task.id]?.completed ? count + 1 : count,
        0
      ),
    [dailyTaskState, dailyTasks]
  );
  const totalDailyTasksForProgress = useMemo(
    () => Math.max(1, dailyTasks.length),
    [dailyTasks.length]
  );
  const dailyProgressPercent = useMemo(
    () =>
      Math.min(
        100,
        (completedDailyCount / totalDailyTasksForProgress) * 100
      ),
    [completedDailyCount, totalDailyTasksForProgress]
  );

  const hasDailyTaskClaim = useMemo(
    () =>
      dailyTasks.some((task) => {
        const state = dailyTaskState?.[task.id];
        return state?.completed && !state?.claimed;
      }) ||
      dailyTaskBonuses.some((bonus) => {
        const isClaimed = dailyBonusState?.[bonus.id]?.claimed;
        return completedDailyCount >= bonus.threshold && !isClaimed;
      }),
    [dailyTasks, dailyTaskState, dailyTaskBonuses, dailyBonusState, completedDailyCount]
  );

  // обработчик claim
  useEffect(() => {
    if (!showDailyTasksModal) return;
    setCollapsedDailyTaskIds({});
  }, [showDailyTasksModal]);

  useEffect(() => {
    setCollapsedDailyTaskIds((prev) => {
      const next = {};
      dailyTasks.forEach((task) => {
        if (prev[task.id]) {
          next[task.id] = true;
        }
      });
      return next;
    });
  }, [dailyTasks]);

  const toggleDailyTaskCollapse = useCallback((taskId) => {
    setCollapsedDailyTaskIds((prev) => ({
      ...prev,
      [taskId]: !prev[taskId],
    }));
  }, []);

  const handleClaim = async (type) => {
    if (!canClaim || !type) return;

    // обновляем таймер
    await update(databaseRef(database, `users/${uid}/settings`), {
      lastClaimAt: serverTimestamp(),
    });

    const userRef = doc(db, "users", uid);
    const snap = await getDoc(userRef);
    const data = snap.data() || {};

    let reward = {
      coins: data.balance || 0,
      SecretRecipes: data.SecretRecipes || 0,
      tickets: data.tickets || 0,
    };

    if (type === "coins") reward.coins += 150;
    if (type === "SecretRecipes") reward.SecretRecipes += 2;
    if (type === "tickets") reward.tickets += 2;

    await updateDoc(userRef, {
      balance: reward.coins,
      SecretRecipes: reward.SecretRecipes,
      tickets: reward.tickets,
    });
  };

  const handleDailyBoxClaim = async () => {
    if (!canDailyBoxClaim || !selectedDailyBox) return;

    await update(databaseRef(database, `users/${uid}/settings`), {
      lastDailyBoxClaimAt: serverTimestamp(),
      dailyBoxReward: {
        boxId: selectedDailyBox.id,
        name: selectedDailyBox.name || "Лутбокс",
        image_url: selectedDailyBox.image_url || "",
      },
    });

    setShowDailyBoxModal(false);
    setSelectedDailyBox(null);
  };

  const handleDailyTaskClaim = async (task) => {
    if (!uid) return;
    const state = dailyTaskState?.[task.id];
    if (!state?.completed || state?.claimed) return;

    const userRef = doc(db, "users", uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return;
    const userDoc = userSnap.data();

    const updates = {};
    if (task.reward?.coins) {
      updates.balance = (userDoc.balance ?? 0) + task.reward.coins;
    }
    if (task.reward?.tickets) {
      updates.tickets = (userDoc.tickets ?? 0) + task.reward.tickets;
    }
    if (task.reward?.SecretRecipes) {
      updates.SecretRecipes =
        (userDoc.SecretRecipes ?? 0) + task.reward.SecretRecipes;
    }

    if (Object.keys(updates).length > 0) {
      await updateDoc(userRef, updates);
    }

    await claimDailyTask(database, uid, dailyTaskIds, task.id);
  };

  const handleDailyBonusClaim = async (bonus) => {
    if (!uid) return;
    const isClaimed = dailyBonusState?.[bonus.id]?.claimed;
    if (completedDailyCount < bonus.threshold || isClaimed) return;

    const userRef = doc(db, "users", uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return;
    const userDoc = userSnap.data();

    const updates = {};
    if (bonus.reward?.coins) {
      updates.balance = (userDoc.balance ?? 0) + bonus.reward.coins;
    }
    if (bonus.reward?.tickets) {
      updates.tickets = (userDoc.tickets ?? 0) + bonus.reward.tickets;
    }
    if (bonus.reward?.SecretRecipes) {
      updates.SecretRecipes =
        (userDoc.SecretRecipes ?? 0) + bonus.reward.SecretRecipes;
    }

    if (Object.keys(updates).length > 0) {
      await updateDoc(userRef, updates);
    }

    await claimDailyTaskBonus(database, uid, dailyTaskIds, bonus.id);
  };

  useEffect(() => {
    if (!showDailyBoxModal || dailyBoxesLoading || dailyBoxes.length > 0)
      return;

    const fetchDailyBoxes = async () => {
      try {
        setDailyBoxesLoading(true);
        const snapshot = await getDocs(collection(db, "box"));
        const data = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data(),
        }));
        setDailyBoxes(data);
      } catch (error) {
        console.error("Ошибка загрузки боксов:", error);
      } finally {
        setDailyBoxesLoading(false);
      }
    };

    fetchDailyBoxes();
  }, [showDailyBoxModal, dailyBoxesLoading, dailyBoxes.length]);

  // --- загрузка лидерборда PvP (топ-3 по RI) ---
  useEffect(() => {
    const fetchPvpLeaderboard = async () => {
      try {
        const usersCollection = collection(db, "users");
        const leaderboardQuery = query(
          usersCollection,
          orderBy("stats.RI", "desc"),
          limit(3)
        );
        const querySnapshot = await getDocs(leaderboardQuery);
        const topPlayers = [];
        querySnapshot.forEach((docSnap) => {
          const data = docSnap.data();
          topPlayers.push({
            userId: docSnap.id,
            nickname: data.nickname || "Игрок",
            avatar: data.avatar_url || "/default-avatar.png",
            value: data.stats?.RI || 0,
          });
        });
        setPvpLeaderboard(topPlayers);
      } catch (error) {
        console.error("Ошибка загрузки лидерборда PvP:", error);
      }
    };
    fetchPvpLeaderboard();
  }, []);
  useEffect(() => {
    if (!showRaidConfirm) return;

    const bossRef = databaseRef(database, "Raid_BOSS");

    get(bossRef).then((snap) => {
      if (!snap.exists()) {
        setRaidBoss(null);
        return;
      }

      const activeBoss = getActiveRaidBoss(snap.val());

      const normalizedBoss = activeBoss?.finished
        ? activeBoss
        : {
            ...activeBoss,
            hp: activeBoss.hp ?? 0,
            max_hp: activeBoss.max_hp ?? activeBoss.maxHp ?? 0,
            image_url: activeBoss.image_url ?? "/boss-placeholder.png",
          };

      setRaidBoss(normalizedBoss);
    });
  }, [showRaidConfirm]);

  // --- загрузка лидерборда рейда (топ-3) ---
  useEffect(() => {
    const fetchRaidLeaderboard = async () => {
      try {
        const usersCollection = collection(db, "users");
        const leaderboardQuery = query(
          usersCollection,
          orderBy("stats.total_damage_raid", "desc"),
          limit(3)
        );
        const querySnapshot = await getDocs(leaderboardQuery);
        const topPlayers = [];
        querySnapshot.forEach((docSnap) => {
          const data = docSnap.data();
          topPlayers.push({
            userId: docSnap.id,
            nickname: data.nickname || "Игрок",
            avatar: data.avatar_url || "/default-avatar.png",
            value: data.stats?.total_damage_raid || 0,
          });
        });
        setRaidLeaderboard(topPlayers);
      } catch (error) {
        console.error("Ошибка загрузки лидерборда рейда:", error);
      }
    };
    fetchRaidLeaderboard();
  }, []);
  // --- автопереключение каждые 6 секунд ---
  useEffect(() => {
    if (!isActive) return;
    const interval = setInterval(() => {
      setActiveBoard((prev) => (prev === "raid" ? "pvp" : "raid"));
    }, 6000);
    return () => clearInterval(interval);
  }, [isActive]);
  const getActiveRaidBoss = (bosses) => {
    if (!bosses) return null;

    const stages = Object.values(bosses).sort((a, b) => a.stage - b.stage);

    const active = stages.find((b) => b.hp > 0);

    return active || { finished: true };
  };

  // --- загрузка полного лидерборда по типу ---
  const openLeaderboardModal = async (type = "raid") => {
    setModalBoardType(type);
    setShowLeaderboardModal(true);
    try {
      const usersCollection = collection(db, "users");
      const leaderboardQuery =
        type === "raid"
          ? query(usersCollection, orderBy("stats.total_damage_raid", "desc"))
          : query(usersCollection, orderBy("stats.RI", "desc"));
      const querySnapshot = await getDocs(leaderboardQuery);
      const playersArray = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        playersArray.push({
          userId: docSnap.id,
          nickname: data.nickname || "Игрок",
          avatar: data.avatar_url || "/default-avatar.png",
          value:
            type === "raid"
              ? data.stats?.total_damage_raid || 0
              : data.stats?.RI || 0,
        });
      });
      setFullLeaderboard(playersArray);
    } catch (error) {
      console.error("Ошибка загрузки полного лидерборда:", error);
    }
  };

  const closeLeaderboardModal = () => setShowLeaderboardModal(false);
  const handleOpenProfile = (profileUserId) => {
    setShowLeaderboardModal(false);
    navigate(`/profile/${profileUserId}?start=${uid}`);
  };

  // при старте поиска сбрасываем таймер
  useEffect(() => {
    if (!isActive) return;
    if (!isSearching || !searchState.startTimestamp) {
      setElapsed(0);
      return;
    }

    const interval = setInterval(() => {
      const diff = Math.floor((Date.now() - searchState.startTimestamp) / 1000);
      setElapsed(diff);
    }, 1000);

    return () => clearInterval(interval);
  }, [isActive, isSearching, searchState.startTimestamp]);

  // --- подсказки
  useEffect(() => {
    if (!isActive) return;
    if (!isSearching) return setTip(null);
    const tips = [
      "💡 Подсказка: множители урона складываются в один эффект и имеют ограниченное число ходов — не тратьте их на пустой стол.",
      "🎯 Совет: эффект множителя применяется к урону и поэтапному урону — старайтесь разыгрывать DoT после усиления.",
      "🛡️ Подсказка: карты лечения срабатывают сразу и могут спасти от поражения в последний момент.",
      "⚔️ Подсказка: DoT-урон тикает несколько ходов подряд — это помогает пробивать защиту и давление без прямых атак.",
      "🔄 Совет: если рука «залипла», разыгрывайте дешёвые карты — добор в новых раундах возвращает сброшенные карты.",
      "📦 Подсказка: ланч-боксы лучше открывать сериями — шанс редких карт ощущается выше при накоплении.",
      "🔧 Совет: при нехватке энергии тратьте сначала карты с высоким эффектом на стоимость, а не самые дорогие.",
      "⚙️ Подсказка: в рейдах полезны карты, которые усиливают урон на несколько ходов — это увеличивает итоговый DPS.",
      "💰 Совет: дубликаты лучше продавать после апгрейда ключевых карт — так вы не теряете потенциал сборки.",
      "📈 Подсказка: следите за таймером — приоритет хода может менять порядок срабатывания одинаковых карт.",
      "👥 Совет: обменивайтесь стратегиями — знание меты помогает подбирать контр-карты к популярным колодам.",
    ];
    let tipTimeout;
    const showTip = () => {
      const randomTip = tips[Math.floor(Math.random() * tips.length)];
      setTip(randomTip);
      tipTimeout = setTimeout(showTip, Math.random() * 5000 + 5000);
    };
    showTip();
    return () => clearTimeout(tipTimeout);
  }, [isActive, isSearching]);

  // --- отмена поиска
  const handleCancelSearch = async () => {
    isCancelled.current = true;
    resetMatchRefs();
    if (!lobbyId) {
      setSearchState({
        isSearching: false,
        searchStartPath: null,
        secondsElapsed: 0,
        lobbyId: null,
      });
      return;
    }

    const lobbyRef = databaseRef(database, `lobbies/${lobbyId}`);
    const snapshot = await get(lobbyRef);
    const lobby = snapshot.val();

    if (lobby) {
      if (lobby.players?.length === 1 && lobby.players[0] === uid) {
        await safeSet(rtdbSet, lobbyRef, null);
      } else {
        const updatedPlayers = lobby.players.filter((p) => p !== uid);
        await safeUpdate(update, lobbyRef, { players: updatedPlayers });
      }
    }

    setSearchState({
      isSearching: false,
      searchStartPath: null,
      secondsElapsed: 0,
      lobbyId: null,
    });

    setPlayersInLobby(0);
    setCountdown(null);
    setIntroStage(null);
  };

  useEffect(() => {
    if (!isActive) {
      clearCountdownInterval();
      clearIntroTimeouts();
      setPlayersInLobby(0);
      setCountdown(null);
      setIntroStage(null);
    }
  }, [clearCountdownInterval, clearIntroTimeouts, isActive, lobbyId]);

  // --- подписка на изменения в лобби
  useEffect(() => {
    if (!lobbyRef) {
      resetMatchRefsRef.current?.();
      setPlayersInLobby(0);
      setCountdown(null); // reset to null so stale countdown doesn't stick
      setIntroStage(null);
      return undefined;
    }
    // Подписка должна зависеть только от lobbyId/lobbyRef, чтобы не пересоздаваться на тиках countdown.
    const unsubscribe = onValue(lobbyRef, async (snapshot) => {
      if (!isActiveRef.current || activeLobbyIdRef.current !== lobbyId) return;
      const lobby = snapshot.val();
      if (!lobby) {
        setSearchStateRef.current?.({
          isSearching: false,
          searchStartPath: null,
          secondsElapsed: 0,
          lobbyId: null,
        });
        setPlayersInLobby(0);
        setCountdown(null);
        setIntroStage(null);
        resetMatchRefsRef.current?.();
        return;
      }

      const playersCount = lobby.players?.length || 0;
      const nextCountdown =
        typeof lobby.countdown === "number" ? lobby.countdown : null;
      setPlayersInLobby((prev) =>
        prev === playersCount ? prev : playersCount
      );
      setCountdown((prev) => (prev === nextCountdown ? prev : nextCountdown));
      startedStatusRef.current = lobby.status === "started";

      if (playersCount < 2) {
        countdownStartedRef.current = false;
        navigationStartedRef.current = false;
        countdownCompleteRef.current = false;
        navigationCommittedRef.current = false;
        setPendingNavigation(null);
        startedStatusRef.current = false;
        clearCountdownIntervalRef.current?.();
        clearIntroTimeoutsRef.current?.();
        setCountdown((prev) => (prev === null ? prev : null));
        clearOverlayFinishTimeoutRef.current?.();
        setOverlayFinished(false);
        setIntroStage((prev) => (prev === null ? prev : null));
        if (
          lobby.players?.[0] === uidRef.current &&
          (lobby.countdown != null || lobby.status !== "waiting")
        ) {
          await safeUpdate(update, lobbyRef, { status: "waiting", countdown: null });
        }
      }

      if (playersCount === 2) {
        logLobbyFlow("SECOND_PLAYER_FOUND", {
          players: lobby.players,
          status: lobby.status,
          countdown: lobby.countdown,
        });
      }

      if (nextCountdown === 0) {
        clearCountdownIntervalRef.current?.();
      }

      if (
        playersCount === 2 &&
        lobby.status === "waiting" &&
        lobby.players[0] === uidRef.current &&
        typeof lobby.countdown !== "number" &&
        !countdownStartedRef.current
      ) {
        logLobbyFlow("START_COUNTDOWN_REQUEST", {
          status: lobby.status,
          countdown: lobby.countdown,
        });
        // ref-guard нужен, чтобы countdown запускался один раз и не зацикливал onValue.
        countdownStartedRef.current = true;
        clearOverlayFinishTimeoutRef.current?.();
        setOverlayFinished(false);
        clearCountdownIntervalRef.current?.();
        await runDatabaseTransaction(lobbyRef, startCountdownTransaction);
        logLobbyFlow("COUNTDOWN_STARTED", { countdown: 3 });
        // interval хранится в ref, чтобы не пересоздавать его на каждом тике.
        if (!intervalRef.current) {
          intervalRef.current = setInterval(async () => {
            if (
              !isActiveRef.current ||
              tickInProgressRef.current ||
              activeLobbyIdRef.current !== lobbyId
            )
              return;
            tickInProgressRef.current = true;
            try {
              await runDatabaseTransaction(lobbyRef, tickCountdownTransaction);
              logLobbyFlow("COUNTDOWN_TICK");
            } finally {
              tickInProgressRef.current = false;
            }
          }, 1000);
        }
      }

      if (
        playersCount === 2 &&
        ["Play", "started"].includes(lobby.status) &&
        lobby.countdown === 0
      ) {
        countdownCompleteRef.current = true;
        if (
          navigationStartedRef.current ||
          pathnameRef.current.startsWith("/game")
        )
          return;
        logLobbyFlow("INTRO_SEQUENCE_START", {
          status: lobby.status,
          countdown: lobby.countdown,
        });
        navigationStartedRef.current = true;
        clearIntroTimeoutsRef.current?.();
        if (!startedStatusRef.current && lobby.players[0] === uidRef.current) {
          startedStatusRef.current = true;
          if (activeLobbyIdRef.current === lobbyId) {
            await runDatabaseTransaction(lobbyRef, markLobbyStartedTransaction);
            logLobbyFlow("LOBBY_STATUS_MARKED_STARTED");
          }
        }
        const [uid1, uid2] = lobby.players;
        setPlayer1Name("Игрок 1");
        setPlayer2Name("Игрок 2");

        const scheduleIntro = (callback, delay) => {
          if (navigationStartedRef.current !== true) return;
          const timeoutId = setTimeout(callback, delay);
          timeoutsRef.current.push(timeoutId);
        };

        logLobbyFlow("INTRO_STAGE", { stage: PreFightStatus.SHOW_PLAYER_ONE_READY });
        setIntroStage(PreFightStatus.SHOW_PLAYER_ONE_READY);
        scheduleIntro(() => {
          logLobbyFlow("INTRO_STAGE", { stage: PreFightStatus.SHOW_MATCHUP_CONFIRMED });
          setIntroStage(PreFightStatus.SHOW_MATCHUP_CONFIRMED);
        }, INTRO_STEP_MS);
        scheduleIntro(() => {
          logLobbyFlow("INTRO_STAGE", { stage: PreFightStatus.SHOW_PLAYER_TWO_READY });
          setIntroStage(PreFightStatus.SHOW_PLAYER_TWO_READY);
        }, INTRO_STEP_MS * 2);
        scheduleIntro(() => {
          logLobbyFlow("INTRO_STAGE", { stage: PreFightStatus.SHOW_MATCH_STARTING });
          setIntroStage(PreFightStatus.SHOW_MATCH_STARTING);
        }, INTRO_STEP_MS * 3);
        scheduleIntro(() => {
          logLobbyFlow("INTRO_STAGE", { stage: "done" });
          setIntroStage(null);
          markOverlayFinishedWithFallback();
        }, INTRO_NAVIGATION_STAGE_DELAY_MS);

        Promise.all([
          getDoc(doc(db, "users", uid1)),
          getDoc(doc(db, "users", uid2)),
        ])
          .then(([doc1, doc2]) => {
            if (!navigationStartedRef.current) return;
            setPlayer1Name(doc1.exists() ? doc1.data().nickname || "Игрок 1" : "Игрок 1");
            setPlayer2Name(doc2.exists() ? doc2.data().nickname || "Игрок 2" : "Игрок 2");
          })
          .catch((error) => {
            console.error("Ошибка загрузки имён:", error);
          });
      }
    });
    return () => {
      unsubscribe();
      clearCountdownIntervalRef.current?.();
      clearIntroTimeoutsRef.current?.();
      clearOverlayFinishTimeoutRef.current?.();
    };
  }, [lobbyId, lobbyRef, logLobbyFlow, markOverlayFinishedWithFallback]);

  const formatTime = (totalSeconds) => {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;
  };

  const navigationReady =
    countdownCompleteRef.current && introStage === null && overlayFinished;
  const matchmakingStatus = !isSearching
    ? "Ожидание"
    : playersInLobby < 2
      ? "Поиск соперника"
      : countdownValue > 0
        ? `Старт через ${countdownValue}`
        : introStage
          ? "Синхронизация"
          : "Соперник найден";

  const navigateToGame = useCallback(() => {
    if (navigationCommittedRef.current) {
      debugLog("[FightPage][LobbyFlow] blocked: navigationCommitted", { lobbyId });
      return;
    }

    if (!lobbyId) {
      debugLog("[FightPage][LobbyFlow] blocked: no lobbyId");
      return;
    }

    if (!countdownCompleteRef.current) {
      debugLog("[FightPage][LobbyFlow] blocked: countdown not complete", {
        lobbyId,
        countdownValue,
      });
      return;
    }

    if (introStage !== null || !overlayFinished) {
      debugLog("[FightPage][LobbyFlow] blocked: overlay still visible", {
        lobbyId,
        introStage,
        overlayFinished,
        showCountdownOverlay,
      });
      return;
    }

    const target = `/game?start=${uidRef.current}&lobby=${lobbyId}`;
    logLobbyFlow("NAVIGATE_TO_GAME", {
      target,
      countdownComplete: countdownCompleteRef.current,
      introStage,
      overlayFinished,
    });

    navigationStartedRef.current = true;
    countdownCompleteRef.current = true;
    setPendingNavigation((prev) => {
      if (prev) return prev;
      const nextPendingNavigation = {
        target,
        lobbyId,
        uid: uidRef.current,
        createdAt: Date.now(),
      };
      logLobbyFlow("NAVIGATION_ENQUEUED", { target });
      return nextPendingNavigation;
    });
  }, [
    countdownValue,
    introStage,
    lobbyId,
    logLobbyFlow,
    overlayFinished,
    showCountdownOverlay,
  ]);

  const handleCountdownOverlayAnimationDone = useCallback(() => {
    logLobbyFlow("COUNTDOWN_OVERLAY_ANIMATION_DONE", {
      showCountdownOverlay,
      countdownComplete: countdownCompleteRef.current,
    });
    clearOverlayFinishTimeout();
    setIntroStage(null);
    setOverlayFinished(true);
  }, [clearOverlayFinishTimeout, logLobbyFlow, showCountdownOverlay]);

  useEffect(() => {
    if (!countdownCompleteRef.current) return;
    if (introStage !== null) return;
    if (overlayFinished) return;

    logLobbyFlow("OVERLAY_MARKED_FINISHED_WITHOUT_ANIMATION");
    setOverlayFinished(true);
  }, [introStage, logLobbyFlow, overlayFinished]);

  useEffect(() => {
    if (!navigationReady) return;
    navigateToGame();
  }, [navigateToGame, navigationReady]);

  useEffect(() => {
    if (!pendingNavigation) return;

    const reasons = [];
    if (!isActiveRef.current) reasons.push("inactive");
    if (!lobbyId || pendingNavigation.lobbyId !== lobbyId) {
      reasons.push("lobby_mismatch");
    }
    if (navigationCommittedRef.current) reasons.push("already_committed");

    if (reasons.length > 0) {
      logLobbyFlow("NAVIGATION_BLOCKED", {
        target: pendingNavigation.target,
        pendingLobbyId: pendingNavigation.lobbyId,
        pathname: location.pathname,
        reasons,
      });
      return;
    }

    navigationCommittedRef.current = true;
    setSearchStateRef.current?.({
      isSearching: false,
      searchStartPath: null,
      secondsElapsed: 0,
      lobbyId: null,
    });
    clearOverlayFinishTimeoutRef.current?.();
    setIntroStage(null);
    setCountdown(null);
    setPlayersInLobby(0);

    logLobbyFlow("NAVIGATION_COMMITTED", {
      target: pendingNavigation.target,
      pathname: location.pathname,
    });

    navigateRef.current?.(pendingNavigation.target, { replace: true });
    setPendingNavigation(null);
  }, [isActive, introStage, lobbyId, location.pathname, logLobbyFlow, pendingNavigation, showCountdownOverlay]);
  const currentLeaderboard =
    activeBoard === "raid" ? raidLeaderboard : pvpLeaderboard;
  const riValueLabel = Number(playerSeasonInfo.ri || 0).toLocaleString();
  const riDeltaValue = Number(playerSeasonInfo.riDelta || 0);
  const raidBossHealthPercent = raidBoss?.max_hp
    ? Math.max(
        0,
        Math.min(100, Math.round((raidBoss.hp / raidBoss.max_hp) * 100))
      )
    : null;
  const raidHeadline = raidBoss?.name || raidEvent?.title || "Стандартный рейд";
  const duelRankHint = riProgress.isTopRank
    ? "Максимальный ранг сезона"
    : `До следующего звания: ${riToNextRank} RI`;
  const raidEventLabel = raidEvent
    ? `${raidEvent.title} · ${formatRaidCountdown(eventCountdown)}`
    : "Текущий босс открыт и тратит 1 билет.";
  const raidStatusLabel =
    raidBossHealthPercent !== null
      ? `${raidBossHealthPercent}% HP босса`
      : `Доступно билетов: ${userTickets}`;
  const raidEntryLabel = userTickets > 0 ? "1 билет за вход" : "Билеты закончились";
  const raidEntryHint =
    userTickets > 0
      ? "Нужна рейдовая колода минимум из 7 карт."
      : "Нужен билет и рейдовая колода минимум из 7 карт.";
  const duelModeMeta = `Текущий рейтинг: ${riValueLabel} RI`;
  const pvpBattleFlow = [
    {
      title: "Старт матча",
      description:
        "Для входа нужна дуэльная колода минимум из 10 карт. В начале боя оба игрока получают стартовую энергию и первую руку.",
    },
    {
      title: "Розыгрыш карт",
      description:
        "Карты перетаскиваются из руки на поле. Каждая карта тратит энергию, поэтому важно распределять ресурсы на атаку, защиту и эффекты.",
    },
    {
      title: "Завершение хода",
      description:
        "После подготовки нажмите «Завершить ход» или дождитесь таймера. Разрешение боя начинается, когда ход закончили оба игрока.",
    },
    {
      title: "Разрешение раунда",
      description:
        "Карты срабатывают по приоритету, а при равенстве — по порядку выкладки. Урон, лечение, множители и DoT применяются последовательно.",
    },
    {
      title: "Следующий раунд",
      description:
        "Рука добирается до 4 карт, оба игрока получают +4 энергии, а активные DoT и множители продолжают работать, пока не закончатся их тики.",
    },
  ];
  const pvpBattleTips = [
    "Побеждает тот, кто первым обнулит HP соперника: темп важнее случайного добора.",
    "Множитель усиливает и прямой урон, и урон по времени, поэтому выгодно сочетать его с DoT-картами.",
    "Приоритет особенно важен в равных разменах: он решает, чья карта сработает раньше в спорной ситуации.",
  ];
  const raidBattleFlow = [
    {
      title: "Подготовка к рейду",
      description:
        "Для входа нужна колода Рейд минимум из 7 карт и 1 билет. Перед заходом полезно проверить текущий ивент и собрать колоду под его правила.",
    },
    {
      title: "Ивент дня",
      description:
        "В рейде всегда активен один ивент. Он меняется каждые 24 часа и может менять энергию, стоимость карт или общий темп боя.",
    },
    {
      title: "Цель захода",
      description:
        "Главная задача — нанести как можно больше урона текущему боссу. Урон идёт в сезонный прогресс и влияет на место в лидерборде рейда.",
    },
    {
      title: "Награда после боя",
      description:
        "После рейда начисляются золото и рецепты, а бонусная рулетка может добавить монеты, рецепты, билеты или карту.",
    },
  ];
  const raidBattleTips = [
    "Долгие бои лучше раскрывают DoT и множители, поэтому не все сильные карты дают максимум урона сразу.",
    "Смотрите активный ивент перед входом: иногда выгоднее брать дешёвые карты, а иногда — разгон по энергии.",
    "Если билетов мало, лучше идти в рейд подготовленной колодой, а не тратить попытку на случайный набор карт.",
  ];
  const raidEconomyTips = [
    "Забирайте ежедневную награду справа: там можно выбрать 100 монет, 10 рецептов или 5 билетов.",
    "Выполняйте ежедневные задания: сами задачи дают ресурсы, а бонусы за 3 и 5 задач добавляют ещё монеты, рецепты и билет.",
    "Играйте дуэли регулярно: за матч начисляется золото, а победы приносят больше, чем поражения.",
    "Не пропускайте награду после рейда: итог боя и рулетка могут заметно увеличить запас монет и рецептов.",
  ];
  return (
    <div className="fight-page">
      <div style={{ position: "relative", zIndex: 10 }}>
        {/* --- Лидерборд в правом верхнем углу --- */}
        <ViewportOverlayPortal>
          <div
            className="leaderboard-container"
            onClick={() => openLeaderboardModal(activeBoard)}
            title="Кликните для просмотра полного списка"
          >
          <h4 style={{ margin: "0 0 8px 0" }}>
            {activeBoard === "raid" ? "Лидерборд рейда" : "Лидерборд дуэли"}
          </h4>

          {/* 👇 ключ заставит React пересоздать div при смене activeBoard */}
          <div key={activeBoard} className="leaderboard-switch">
            {currentLeaderboard
              .length === 0 && <p>Загрузка...</p>}
            {currentLeaderboard.map(
              (player, index) => (
                <div
                  key={player.userId}
                  className="player-row"
                >
                  <span className="leaderboard-row__place">
                    {index + 1}.
                  </span>
                  <CachedImage
                    src={player.avatar}
                    alt={player.nickname}
                    className="leaderboard-row__avatar"
                  />
                  <span className="leaderboard-row__name" title={player.nickname}>
                    {player.nickname}
                  </span>
                  <span className="leaderboard-row__value" title={player.value.toLocaleString()}>
                    {player.value.toLocaleString()}
                  </span>
                </div>
              )
            )}
          </div>
          </div>
        </ViewportOverlayPortal>
        {/* --- Claim widget --- */}
        <div
          className="fight-utility-rail"
          aria-label="Быстрые действия"
        >
          <div className="fight-utility-item fight-utility-item--reward">
          <button
            type="button"
            className={`claim-widget_FightPage ${
              showClaimModal ? "hidden-claim_FightPage" : ""
            }`}
            onClick={() => setShowClaimModal(true)}
            aria-label="Открыть ежедневную награду"
          >
            <img src="/moneta.png" alt="coin" />

            {claimLoaded && lastClaimAt !== null && canClaim && (
              <div className="claim-alert_FightPage">!</div>
            )}
          </button>
          <span className="fight-utility-item__label" aria-hidden="true">
            РќР°РіСЂР°РґР°
          </span>
          </div>
          <div className="fight-utility-item fight-utility-item--bonus">
          <button
            type="button"
            className={`claim-widget_FightPage claim-widget_FightPage--purple ${
              showDailyBoxModal ? "hidden-claim_FightPage" : ""
            }`}
            onClick={() => setShowDailyBoxModal(true)}
            aria-label="Открыть ежедневный бонус"
          >
            <img src="/LUTBOX.png" alt="box" />

            {dailyBoxLoaded && (canDailyBoxClaim || dailyBoxReward) && (
              <div className="claim-alert_FightPage claim-alert_FightPage--purple">
                !
              </div>
            )}
          </button>
          <span className="fight-utility-item__label" aria-hidden="true">
            Р‘РѕРЅСѓСЃ
          </span>
          </div>
          <div className="fight-utility-item fight-utility-item--tasks">
          <button
            type="button"
            className={`claim-widget_FightPage claim-widget_FightPage--blue ${
              showDailyTasksModal ? "hidden-claim_FightPage" : ""
            }`}
            onClick={() => setShowDailyTasksModal(true)}
            aria-label="Открыть ежедневные задания"
          >
            <img src="/pngegg.png" alt="tasks" />
            {dailyTasksLoaded && hasDailyTaskClaim && (
              <div className="claim-alert_FightPage claim-alert_FightPage--blue">
                !
              </div>
            )}
          </button>
          <span className="fight-utility-item__label" aria-hidden="true">
            Р—Р°РґР°РЅРёСЏ
          </span>
          </div>
        </div>
        {showClaimModal && (
          <ViewportOverlayPortal>
            <div
              className="claim-overlay_FightPage"
              onClick={() => setShowClaimModal(false)}
            >
              <div
                className="claim-window_FightPage"
                onClick={(e) => e.stopPropagation()}
              >
              <h3 className="claim-title_FightPage">Выберите награду</h3>

              {/* Вариант: 100 монет */}
              <div
                className={`claim-reward_FightPage selectable_FightPage ${
                  selectedReward === "coins" ? "selected_FightPage" : ""
                }`}
                onClick={() => setSelectedReward("coins")}
              >
                <img
                  src="/moneta.png"
                  alt="coins"
                  className="claim-coin_FightPage"
                />
                <span className="claim-amount_FightPage">× 100</span>
              </div>

              <div className="claim-or_FightPage">ИЛИ</div>

              {/* Вариант: 10 рецептов */}
              <div
                className={`claim-reward_FightPage selectable_FightPage ${
                  selectedReward === "SecretRecipes" ? "selected_FightPage" : ""
                }`}
                onClick={() => setSelectedReward("SecretRecipes")}
              >
                <img
                  src="/666666.png"
                  alt="SecretRecipes"
                  className="claim-coin_FightPage"
                />
                <span className="claim-amount_FightPage">× 10</span>
              </div>

              <div className="claim-or_FightPage">ИЛИ</div>

              {/* Вариант: 5 билетов */}
              <div
                className={`claim-reward_FightPage selectable_FightPage ${
                  selectedReward === "tickets" ? "selected_FightPage" : ""
                }`}
                onClick={() => setSelectedReward("tickets")}
              >
                <img
                  src="/ticket.png"
                  alt="tickets"
                  className="claim-coin_FightPage"
                />
                <span className="claim-amount_FightPage">× 5</span>
              </div>

              {canClaim && (
                <button
                  disabled={!selectedReward}
                  className="claim-button_FightPage"
                  onClick={async () => {
                    await handleClaim(selectedReward);
                    setShowClaimModal(false);
                  }}
                >
                  Забрать
                </button>
              )}

              {!canClaim && (
                <div className="claim-timer_FightPage">
                  Доступно через:{" "}
                  <span className="claim-timer-value_FightPage">
                    {Math.floor(remaining / 60)}:
                    {(remaining % 60).toString().padStart(2, "0")}
                  </span>
                </div>
              )}
              </div>
            </div>
          </ViewportOverlayPortal>
        )}
        {showDailyBoxModal && (
          <ViewportOverlayPortal>
            <div
              className="claim-overlay_FightPage"
              onClick={() => {
                setShowDailyBoxModal(false);
                setSelectedDailyBox(null);
              }}
            >
              <div
                className="claim-window_FightPage"
                onClick={(e) => e.stopPropagation()}
              >
              <h3 className="claim-title_FightPage">Ежедневный бонус</h3>

              {dailyBoxReward ? (
                <>
                  <div className="claim-reward_FightPage">
                    <CachedImage
                      name={dailyBoxReward.name}
                      src={dailyBoxReward.image_url}
                      preferLocal={true}
                      assetType="lootbox"
                      alt={dailyBoxReward.name || "Лутбокс"}
                      className="claim-coin_FightPage"
                    />
                    <AutoFitRewardLabel text={dailyBoxReward.name || "Лутбокс"} />
                  </div>
                  <button
                    className="claim-button_FightPage"
                    onClick={() => navigate(`/shop?start=${uid}`)}
                  >
                    Открыть в магазине
                  </button>
                </>
              ) : (
                <>
                  {dailyBoxesLoading && <div>Загрузка...</div>}
                  {!dailyBoxesLoading && dailyBoxes.length === 0 && (
                    <div>Нет доступных боксов</div>
                  )}
                  {!dailyBoxesLoading &&
                    dailyBoxes.map((box) => (
                      <div
                        key={box.id}
                        className={`claim-reward_FightPage selectable_FightPage ${
                          selectedDailyBox?.id === box.id
                            ? "selected_FightPage"
                            : ""
                        }`}
                        onClick={() => setSelectedDailyBox(box)}
                      >
                        <CachedImage
                          name={box.name}
                          src={box.image_url}
                          preferLocal={true}
                          assetType="lootbox"
                          alt={box.name || "Лутбокс"}
                          className="claim-coin_FightPage"
                        />
                        <AutoFitRewardLabel text={box.name || "Лутбокс"} />
                      </div>
                    ))}

                  {canDailyBoxClaim && (
                    <button
                      disabled={!selectedDailyBox}
                      className="claim-button_FightPage"
                      onClick={handleDailyBoxClaim}
                    >
                      Забрать
                    </button>
                  )}

                  {!canDailyBoxClaim && (
                    <div className="claim-timer_FightPage">
                      Доступно через:{" "}
                      <span className="claim-timer-value_FightPage">
                        {Math.floor(dailyBoxRemaining / 3600)}:
                        {Math.floor((dailyBoxRemaining % 3600) / 60)
                          .toString()
                          .padStart(2, "0")}
                        :{(dailyBoxRemaining % 60).toString().padStart(2, "0")}
                      </span>
                    </div>
                  )}
                </>
              )}
              </div>
            </div>
          </ViewportOverlayPortal>
        )}
        {showDailyTasksModal && (
          <ViewportOverlayPortal>
            <div
              className="claim-overlay_FightPage"
              onClick={() => {
                setShowDailyTasksModal(false);
                setShowDailyBonusModal(false);
                setSelectedDailyBonus(null);
              }}
            >
              <div
                className="claim-window_FightPage daily-tasks-window_FightPage"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="daily-tasks-header_FightPage">
                  <div className="daily-tasks-header-copy_FightPage">
                    <h3 className="claim-title_FightPage daily-tasks-title_FightPage">
                      Ежедневные задания
                    </h3>
                    <p className="daily-tasks-subtitle_FightPage">
                      Выполняй задания и забирай награды в пару нажатий.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="daily-tasks-close_FightPage"
                    aria-label="Закрыть задания"
                    onClick={() => {
                      setShowDailyTasksModal(false);
                      setShowDailyBonusModal(false);
                      setSelectedDailyBonus(null);
                    }}
                  >
                    x
                  </button>
                </div>

                <div className="daily-tasks-progress_FightPage">
                  <div className="daily-tasks-progress-header_FightPage">
                    <span>Прогресс дня</span>
                    <span className="daily-tasks-progress-count_FightPage">
                      {completedDailyCount}/{dailyTasks.length}
                    </span>
                  </div>
                  <div className="daily-tasks-progress-bar_FightPage">
                    <div
                      className="daily-tasks-progress-fill_FightPage"
                      style={{ width: `${dailyProgressPercent}%` }}
                    />
                    {dailyTaskBonuses.map((bonus) => {
                      const isReached = completedDailyCount >= bonus.threshold;
                      const isClaimed = dailyBonusState?.[bonus.id]?.claimed;
                      const checkpointPercent = Math.min(
                        100,
                        Math.max(
                          0,
                          (bonus.threshold / totalDailyTasksForProgress) * 100
                        )
                      );
                      return (
                        <button
                          key={bonus.id}
                          type="button"
                          className={`daily-tasks-checkpoint_FightPage ${
                            isReached ? "is-ready" : ""
                          } ${isClaimed ? "is-claimed" : ""}`}
                          style={{ left: `calc(${checkpointPercent}% - 8px)` }}
                          aria-label={bonus.label}
                          disabled={!isReached}
                          onClick={() => {
                            if (!isReached) return;
                            setSelectedDailyBonus(bonus);
                            setShowDailyBonusModal(true);
                          }}
                        >
                          <span className="daily-tasks-checkpoint-label_FightPage">
                            {bonus.threshold}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="daily-tasks-reset_FightPage">
                    Сброс через{' '}
                    <span className="daily-tasks-reset-time_FightPage">
                      {Math.floor(dailyResetRemaining / 3600)}:
                      {Math.floor((dailyResetRemaining % 3600) / 60)
                        .toString()
                        .padStart(2, '0')}
                      :{(dailyResetRemaining % 60).toString().padStart(2, '0')}
                    </span>
                  </div>
                  {showDailyBonusModal && selectedDailyBonus && (
                    <div
                      className="daily-tasks-bonus-overlay_FightPage"
                      onClick={() => {
                        setShowDailyBonusModal(false);
                        setSelectedDailyBonus(null);
                      }}
                    >
                      <div
                        className="daily-tasks-bonus-modal_FightPage"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="daily-tasks-bonus-title_FightPage">
                          {selectedDailyBonus.label}
                        </div>
                        <div className="daily-tasks-bonus-reward_FightPage">
                          Награда:{' '}
                          {[
                            selectedDailyBonus.reward.coins
                              ? `${selectedDailyBonus.reward.coins} монет`
                              : null,
                            selectedDailyBonus.reward.SecretRecipes
                              ? `${selectedDailyBonus.reward.SecretRecipes} рецептов`
                              : null,
                            selectedDailyBonus.reward.tickets
                              ? `${selectedDailyBonus.reward.tickets} билетов`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                        <button
                          className="daily-task-claim-button_FightPage"
                          disabled={
                            dailyBonusState?.[selectedDailyBonus.id]?.claimed
                          }
                          onClick={() => {
                            handleDailyBonusClaim(selectedDailyBonus);
                            setShowDailyBonusModal(false);
                            setSelectedDailyBonus(null);
                          }}
                        >
                          Принять
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="daily-tasks-list_FightPage">
                  {dailyTasks.map((task) => {
                    const state = dailyTaskState?.[task.id];
                    const isCompleted = state?.completed;
                    const isClaimed = state?.claimed;
                    const taskFinished = Boolean(isCompleted || isClaimed);
                    const taskStatusLabel = taskFinished
                      ? 'Выполнено'
                      : 'В процессе';
                    const taskStatusClass = taskFinished
                      ? 'is-ready'
                      : 'is-progress';
                    const isCollapsed = Boolean(collapsedDailyTaskIds[task.id]);

                    return (
                      <div
                        key={task.id}
                        className={`daily-task-card_FightPage ${
                          isCollapsed ? "is-collapsed" : "is-expanded"
                        }`}
                      >
                        <button
                          type="button"
                          className="daily-task-toggle_FightPage"
                          onClick={() => toggleDailyTaskCollapse(task.id)}
                          aria-expanded={!isCollapsed}
                        >
                          <div className="daily-task-title_FightPage">
                            {task.title}
                          </div>
                          <div className="daily-task-top-meta_FightPage">
                            <span
                              className={`daily-task-status-badge_FightPage ${taskStatusClass}`}
                            >
                              {taskStatusLabel}
                            </span>
                            <span
                              className={`daily-task-chevron_FightPage ${
                                isCollapsed ? "" : "is-open"
                              }`}
                              aria-hidden="true"
                            >
                              v
                            </span>
                          </div>
                        </button>
                        {!isCollapsed && (
                          <>
                            <div className="daily-task-desc_FightPage">
                              {task.description}
                            </div>
                            <div className="daily-task-bottom_FightPage">
                              <div className="daily-task-reward_FightPage">
                                Награда: {task.rewardLabel}
                              </div>
                              {dailyTasksLoaded && (
                                <button
                                  className="daily-task-claim-button_FightPage"
                                  disabled={!isCompleted || isClaimed}
                                  onClick={() => handleDailyTaskClaim(task)}
                                >
                                  {isClaimed
                                    ? 'Получено'
                                    : isCompleted
                                      ? 'Забрать'
                                      : 'Не готово'}
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="daily-tasks-footer_FightPage">
                  <button
                    className="claim-button_FightPage daily-tasks-done_FightPage"
                    onClick={() => setShowDailyTasksModal(false)}
                  >
                    Понятно
                  </button>
                </div>
              </div>
            </div>
          </ViewportOverlayPortal>
        )}
        {showInfoModal && (
          <ViewportOverlayPortal>
            <div className="modal-overlay" onClick={() => setShowInfoModal(null)}>
            <div
              className="modal-window fight-info-modal"
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: 500 }}
            >
              <h3>{showInfoModal === "pvp" ? "Режим дуэли" : "Режим Рейд"}</h3>
              <p>
                {showInfoModal === "pvp"
                  ? "В режиме дуэли вы сражаетесь против других игроков. Победа приносит награды и повышает рейтинг, но исход матча чаще всего решают темп, энергия и порядок розыгрыша карт."
                  : "В режиме Рейд вы сражаетесь против могущественных боссов. Используйте особые стратегии, чтобы нанести как можно больше урона. Требуется минимум 7 карт в рейдовой колоде."}
              </p>
              {showInfoModal === "pvp" && (
                <div className="fight-info-section">
                  <h4>Как проходит бой</h4>
                  <div className="fight-info-flow">
                    {pvpBattleFlow.map((step, index) => (
                      <article className="fight-info-flow__card" key={step.title}>
                        <span className="fight-info-flow__step">{index + 1}</span>
                        <div className="fight-info-flow__content">
                          <strong>{step.title}</strong>
                          <p>{step.description}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="fight-info-tips">
                    <strong className="fight-info-tips__title">Что важно помнить</strong>
                    <ul className="fight-info-tips__list">
                      {pvpBattleTips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              {showInfoModal === "raid" && (
                <div className="fight-info-section">
                  <h4>Как проходит рейд</h4>
                  <div className="fight-info-flow">
                    {raidBattleFlow.map((step, index) => (
                      <article className="fight-info-flow__card" key={step.title}>
                        <span className="fight-info-flow__step">{index + 1}</span>
                        <div className="fight-info-flow__content">
                          <strong>{step.title}</strong>
                          <p>{step.description}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="fight-info-tips">
                    <strong className="fight-info-tips__title">Что важно помнить</strong>
                    <ul className="fight-info-tips__list">
                      {raidBattleTips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="fight-info-tips">
                    <strong className="fight-info-tips__title">
                      Где брать монеты и рецепты
                    </strong>
                    <ul className="fight-info-tips__list">
                      {raidEconomyTips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              {(showInfoModal === "raid" || showInfoModal === "pvp") && (
                <div className="boss-effect-info">
                  <h4>Эффекты карт</h4>
                  <div className="boss-effect-table-wrap">
                    <table className="boss-effect-table">
                      <thead>
                        <tr>
                          <th>Эффект</th>
                          <th>Что делает</th>
                          <th>Как применять</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Множитель урона</td>
                          <td>Применяется к обычному урону и DoT.</td>
                          <td>
                            Суммируется из бонусов карт и действует несколько
                            ходов.
                          </td>
                        </tr>
                        <tr>
                          <td>Поэтапный урон (DoT)</td>
                          <td>Наносит урон несколько ходов подряд.</td>
                          <td>Каждый тик усиливается текущим множителем урона.</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="boss-effect-note">
                    {showInfoModal === "raid"
                      ? "На странице босса отображается краткое название активного эффекта и его действие."
                      : "В дуэли активные эффекты отображаются рядом с картами."}
                  </p>
                </div>
              )}
              {showInfoModal === "raid" && (
                <div className="raid-events-info">
                  <h4>Недельные ивенты босса</h4>
                  <p className="boss-effect-note">
                    В рейде всегда активен один ивент. Он действует весь день и
                    меняется каждые 24 часа.
                  </p>
                  <div className="boss-effect-table-wrap">
                    <table className="boss-effect-table boss-effect-table--events">
                      <thead>
                        <tr>
                          <th>День</th>
                          <th>Ивент</th>
                          <th>Эффект</th>
                        </tr>
                      </thead>
                      <tbody>
                        {RAID_EVENTS.map((event, dayIndex) => {
                          const isCurrent = raidEvent?.id === event.id;
                          return (
                            <tr
                              key={`${event.id}-${dayIndex}`}
                              className={isCurrent ? "is-current-day" : ""}
                            >
                              <td className="raid-event-day">{RAID_EVENT_DAY_LABELS[dayIndex]}</td>
                              <td>{event.title}</td>
                              <td>{event.description}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            </div>
          </ViewportOverlayPortal>
        )}

        {/* --- Модальное окно полного лидерборда --- */}
        {showLeaderboardModal && (
          <ViewportOverlayPortal>
            <div className="modal-overlay" onClick={closeLeaderboardModal}>
            <div
              className="modal-content"
              onClick={(e) => e.stopPropagation()}
              style={{ maxHeight: "80vh", overflowY: "auto" }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                }}
              >
                <h3 style={{ margin: 0 }}>
                  {modalBoardType === "raid"
                    ? "Лидерборд Рейда"
                    : "Лидерборд Дуэли"}
                </h3>
                <ArrowForwardIosIcon
                  onClick={switchLeaderboard}
                  style={{ cursor: "pointer", fontSize: 26 }}
                />
              </div>

              {fullLeaderboard.length === 0 && <p>Загрузка...</p>}
              {fullLeaderboard.map((player, index) => (
                <div
                  key={player.userId}
                  className="player-row"
                  title={`${player.nickname} — ${
                    modalBoardType === "raid" ? "урон" : "RI"
                  }: ${player.value}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "6px 0",
                    borderBottom: "1px solid rgba(49, 247, 255, 0.25)",
                    cursor: "pointer",
                  }}
                  onClick={() => handleOpenProfile(player.userId)}
                >
                  <span style={{ fontWeight: "bold", width: 24 }}>
                    {index + 1}.
                  </span>
                  <CachedImage
                    src={player.avatar}
                    alt={player.nickname}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: "50%",
                      objectFit: "cover",
                    }}
                  />
                  <span
                    style={{
                      flexGrow: 1,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {player.nickname}
                  </span>
                  <span
                    style={{
                      fontWeight: "bold",
                      minWidth: 60,
                      textAlign: "right",
                    }}
                  >
                    {player.value.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
            </div>
          </ViewportOverlayPortal>
        )}
      </div>

      <CountdownTransitionOverlay
        visible={showCountdownOverlay}
        introStage={introStage}
        countdownValue={countdownValue}
        player1Name={player1Name}
        player2Name={player2Name}
        mode="pvp"
        onAnimationDone={handleCountdownOverlayAnimationDone}
      />

      {tip && (
        <ViewportOverlayPortal>
          <div className="fight-tip">{tip}</div>
        </ViewportOverlayPortal>
      )}

      {isSearching && playersInLobby < 2 && (
        <ViewportOverlayPortal>
          <div className="fight-overlay">
            <div className="fight-spinner"></div>
            <p className="fight-time">{matchmakingStatus}</p>
            <p className="fight-time">{formatTime(elapsed)}</p>
            <button
              className="fight-btn-cancel cp-button cp-button--secondary"
              onClick={handleCancelSearch}
            >
              Отменить поиск
            </button>
          </div>
        </ViewportOverlayPortal>
      )}

      <div
        className={`fight-container ${
          isSearching || playersInLobby === 2 ? "disabled" : ""
        }`}
      >
        {reconnectHintVisible && (
          <div className="fight-tip" style={{ maxWidth: 360 }}>
            Найден незавершённый поиск матча.
            <button
              className="fight-btn-cancel cp-button cp-button--secondary"
              onClick={() => {
                const raw = localStorage.getItem("pvp_last_search_state_v1");
                const persisted = raw ? JSON.parse(raw) : null;
                if (persisted?.lobbyId) {
                  setSearchState({
                    isSearching: true,
                    searchStartPath: `/fight?start=${uid}`,
                    startTimestamp: persisted.ts || Date.now(),
                    secondsElapsed: 0,
                    lobbyId: persisted.lobbyId,
                  });
                }
                setReconnectHintVisible(false);
              }}
            >
              Переподключиться
            </button>
          </div>
        )}
        {!isSearching && playersInLobby < 2 && (
          <>
            <div className="fight-action-card">
              <div className="fight-stage-panel">
                <div className="fight-stage-copy">
                  <div className="fight-stage-copy__headline">
                    <span className="fight-stage-kicker">Арена</span>
                    <h2 className="fight-stage-title">Выберите следующий бой</h2>
                    <p className="fight-stage-subtitle">
                      Дуэли двигают вас по пути званий, а рейд даёт вход к
                      текущему боссу и сезонному урону.
                    </p>
                  </div>
                  <div className="fight-stage-summary">
                    <div className="fight-stage-summary__pill">
                      <span className="fight-stage-summary__label">Ближайшая цель</span>
                      <strong className="fight-stage-summary__value">
                        {duelRankHint}
                      </strong>
                    </div>
                    <div className="fight-stage-summary__pill fight-stage-summary__pill--accent">
                      <span className="fight-stage-summary__label">Вход в рейд</span>
                      <strong className="fight-stage-summary__value">
                        {raidEntryLabel}
                      </strong>
                      <span className="fight-stage-summary__meta">{raidEntryHint}</span>
                    </div>
                  </div>
                  <div className="fight-mobile-brief">
                    <div className="fight-mobile-brief__stats">
                      <div className="fight-mobile-brief__stat">
                        <span className="fight-mobile-brief__label">Ранг</span>
                        <strong className="fight-mobile-brief__value">
                          {playerSeasonInfo.rank}
                        </strong>
                      </div>
                      <div className="fight-mobile-brief__stat">
                        <span className="fight-mobile-brief__label">RI</span>
                        <strong className="fight-mobile-brief__value">
                          {riValueLabel}
                        </strong>
                        <span
                          className={`fight-mobile-brief__delta ${
                            riDeltaValue >= 0 ? "is-positive" : "is-negative"
                          }`}
                        >
                          {riDeltaValue > 0 ? `+${riDeltaValue}` : riDeltaValue}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`fight-mobile-brief__toggle ${
                        isMobileBriefExpanded ? "is-open" : ""
                      }`}
                      onClick={() =>
                        setIsMobileBriefExpanded((previous) => !previous)
                      }
                      aria-expanded={isMobileBriefExpanded}
                      aria-controls="fight-mobile-brief-details"
                    >
                      <span className="fight-mobile-brief__toggle-copy">
                        <span className="fight-mobile-brief__label">Рейд</span>
                        <strong className="fight-mobile-brief__value">
                          {raidHeadline}
                        </strong>
                        <span className="fight-mobile-brief__meta">
                          {raidStatusLabel}
                        </span>
                      </span>
                      <span
                        className="fight-mobile-brief__toggle-icon"
                        aria-hidden="true"
                      >
                        {isMobileBriefExpanded ? "−" : "+"}
                      </span>
                    </button>
                    {isMobileBriefExpanded && (
                      <div
                        id="fight-mobile-brief-details"
                        className="fight-mobile-brief__details"
                      >
                        <div className="fight-mobile-brief__detail-card">
                          <span className="fight-mobile-brief__label">
                            Ближайшая цель
                          </span>
                          <strong className="fight-mobile-brief__detail-value">
                            {duelRankHint}
                          </strong>
                        </div>
                        <div className="fight-mobile-brief__detail-card fight-mobile-brief__detail-card--accent">
                          <span className="fight-mobile-brief__label">
                            Статус рейда
                          </span>
                          <strong className="fight-mobile-brief__detail-value">
                            {raidStatusLabel}
                          </strong>
                          <span className="fight-mobile-brief__meta">
                            {raidEventLabel}
                          </span>
                        </div>
                        <div className="fight-mobile-brief__leaderboards">
                          <button
                            type="button"
                            className="fight-mobile-brief__leaderboard-button"
                            onClick={() => openLeaderboardModal("raid")}
                          >
                            Топ рейда
                          </button>
                          <button
                            type="button"
                            className="fight-mobile-brief__leaderboard-button"
                            onClick={() => openLeaderboardModal("pvp")}
                          >
                            Топ дуэли
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className="fight-stage-chips">
                  <div className="fight-stage-chip">
                    <span className="fight-stage-chip__label">Ранг</span>
                    <strong className="fight-stage-chip__value">
                      {playerSeasonInfo.rank}
                    </strong>
                  </div>
                  <div className="fight-stage-chip">
                    <span className="fight-stage-chip__label">RI</span>
                    <strong className="fight-stage-chip__value">
                      {riValueLabel}
                    </strong>
                    <span
                      className={`fight-stage-chip__delta ${
                        riDeltaValue >= 0 ? "is-positive" : "is-negative"
                      }`}
                    >
                      {riDeltaValue > 0 ? `+${riDeltaValue}` : riDeltaValue}
                    </span>
                  </div>
                  <div className="fight-stage-chip fight-stage-chip--raid fight-stage-chip--wide">
                    <span className="fight-stage-chip__label">Рейд</span>
                    <strong className="fight-stage-chip__value">
                      {raidBoss?.name || "Загрузка"}
                    </strong>
                    <span className="fight-stage-chip__meta">
                      {raidStatusLabel}
                    </span>
                    <span className="fight-stage-chip__support">{raidEventLabel}</span>
                  </div>
                </div>
              </div>
              <div className="fight-mode-row">
              <div className="fight-mode-item">
                <button
                  className={`fight-btn-search cp-button cp-button--primary cp-glitch-btn${
                    duelGlitch.isGlitching ? " is-glitching" : ""
                  }`}
                  onClick={handleOpenDuelModeMenu}
                  onPointerDown={duelGlitch.triggerBurst}
                  style={duelGlitch.glitchStyle}
                >
                  <span className="cp-button__bg" aria-hidden="true"></span>
                  <span className="fight-mode-card">
                    <span className="fight-mode-card__content">
                      <span className="fight-mode-card__eyebrow">Дуэль</span>
                      <span className="fight-mode-card__title">Дуэль</span>
                      <span className="fight-mode-card__copy">
                        Рейтинговый поиск и своя комната для матча.
                      </span>
                    </span>
                    <span className="fight-mode-card__meta">{duelModeMeta}</span>
                  </span>
                  <span
                    className="cp-glitch-btn__rgb cp-glitch-btn__rgb--c"
                    aria-hidden="true"
                  ></span>
                  <span
                    className="cp-glitch-btn__rgb cp-glitch-btn__rgb--m"
                    aria-hidden="true"
                  ></span>
                  <span className="cp-glitch-btn__slices" aria-hidden="true"></span>
                  <span className="cp-glitch-btn__tear" aria-hidden="true"></span>
                </button>
                <button
                  className="info-button fight-mode-item__info"
                  title="О режиме дуэли"
                  onClick={() => setShowInfoModal("pvp")}
                >
                  i
                </button>
              </div>
              <div className="fight-mode-item">
                <button
                  className="cp-button cp-button--primary fight-btn-raid"
                  onClick={handleOpenRaidConfirm}
                >
                  <span className="cp-button__bg" aria-hidden="true"></span>
                  <span className="fight-mode-card">
                    <span className="fight-mode-card__content">
                      <span className="fight-mode-card__eyebrow">PvE</span>
                      <span className="fight-mode-card__title">Рейд</span>
                      <span className="fight-mode-card__copy">
                        Сражение с боссом за сезонный урон, билеты и награды.
                      </span>
                    </span>
                  </span>
                </button>
                <button
                  className="info-button fight-mode-item__info"
                  title="О режиме Рейд"
                  onClick={() => setShowInfoModal("raid")}
                >
                  i
                </button>
              </div>
            </div>
            </div>
            {showDuelModeMenu && (
              <ViewportOverlayPortal>
                <div
                  className="duel-mode-menu-overlay"
                  onClick={() => setShowDuelModeMenu(false)}
                >
                  <div
                    className="duel-mode-menu duel-mode-menu--modal"
                    role="dialog"
                    aria-label="Выбор режима дуэли"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!riProgress.isTopRank ? (
                      <div className="duel-mode-menu__stats">
                        <div className="duel-mode-menu__chip">
                          <span className="duel-mode-menu__label">Ранг</span>
                          <strong>{playerSeasonInfo.rank}</strong>
                        </div>
                        <div className="duel-mode-menu__chip">
                          <span className="duel-mode-menu__label">RI</span>
                          <div className="duel-mode-menu__ri-row">
                            <strong>{Number(playerSeasonInfo.ri || 0).toLocaleString()}</strong>
                            <span
                              className={`duel-mode-menu__ri-delta ${
                                Number(playerSeasonInfo.riDelta || 0) >= 0
                                  ? "is-positive"
                                  : "is-negative"
                              }`}
                            >
                              {Number(playerSeasonInfo.riDelta || 0) > 0
                                ? `+${Number(playerSeasonInfo.riDelta || 0)}`
                                : Number(playerSeasonInfo.riDelta || 0)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : null}
                    <div className="duel-mode-menu__progress">
                      {riProgress.isTopRank ? (
                        <div className="duel-mode-menu__top-rank-card">
                          <div className="duel-mode-menu__top-rank-header">
                            <span className="duel-mode-menu__top-rank-label">Ранг</span>
                            <span className="duel-mode-menu__top-rank-name">{playerSeasonInfo.rank}</span>
                          </div>
                          <div className="duel-mode-menu__top-rank-score">
                            <div className="duel-mode-menu__top-rank-rating">
                              {Number(riProgress.current || 0).toLocaleString()}
                            </div>
                            <span
                              className={`duel-mode-menu__ri-delta duel-mode-menu__ri-delta--top-rank ${
                                Number(playerSeasonInfo.riDelta || 0) >= 0
                                  ? "is-positive"
                                  : "is-negative"
                              }`}
                            >
                              {Number(playerSeasonInfo.riDelta || 0) > 0
                                ? `+${Number(playerSeasonInfo.riDelta || 0)}`
                                : Number(playerSeasonInfo.riDelta || 0)}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div
                            className="duel-mode-menu__progress-bar"
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={riProgress.total}
                            aria-valuenow={riProgress.current}
                          >
                            <span
                              className="duel-mode-menu__progress-fill"
                              style={{ width: `${riProgress.percent}%` }}
                            ></span>
                          </div>
                          <div className="duel-mode-menu__progress-text">
                            {riProgress.current}/{riProgress.total}
                          </div>
                        </>
                      )}
                    </div>
                    <div className="duel-mode-menu__ladder">
                      <div className="duel-mode-menu__ladder-header">
                        <div>
                          <strong>Путь званий</strong>
                          <span>Показываем ближайшие звания, полный путь можно раскрыть по запросу.</span>
                        </div>
                        <button
                          type="button"
                          className="duel-mode-menu__ladder-toggle"
                          onClick={() =>
                            setIsRankLadderExpanded((prevExpanded) => !prevExpanded)
                          }
                          aria-expanded={isRankLadderExpanded}
                          aria-label={
                            isRankLadderExpanded
                              ? "Свернуть список званий"
                              : "Развернуть список званий"
                          }
                          title={
                            isRankLadderExpanded
                              ? "Свернуть список званий"
                              : "Развернуть список званий"
                          }
                        >
                          <span
                            className={`duel-mode-menu__ladder-toggle-icon${
                              isRankLadderExpanded ? " is-open" : ""
                            }`}
                            aria-hidden="true"
                          >
                            ▾
                          </span>
                        </button>
                      </div>
                      {!isRankLadderExpanded ? (
                        <div className="duel-mode-menu__ladder-preview">
                          {rankLadderPreview.map((rank) => {
                            const isCurrentRank = playerSeasonInfo.rank === rank.title;
                            const isReached = currentRiValue >= rank.minRi;

                            return (
                              <div
                                key={`${rank.key}-preview`}
                                className={`duel-mode-menu__ladder-preview-card${
                                  isReached ? " is-reached" : ""
                                }${isCurrentRank ? " is-current" : ""}`}
                              >
                                <span className="duel-mode-menu__ladder-preview-label">
                                  {isCurrentRank
                                    ? "Текущий ранг"
                                    : isReached
                                      ? "Пройдено"
                                      : "Следующая ступень"}
                                </span>
                                <strong>{rank.title}</strong>
                                <span>{formatRankRange(rank)}</span>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                      {isRankLadderExpanded ? (
                        <div className="duel-mode-menu__ladder-list">
                          {rankLadder.map((rank) => {
                            const isCurrentRank = playerSeasonInfo.rank === rank.title;
                            const isReached = currentRiValue >= rank.minRi;

                            return (
                              <div
                                key={rank.key}
                                className={`duel-mode-menu__ladder-item${
                                  isReached ? " is-reached" : ""
                                }${isCurrentRank ? " is-current" : ""}`}
                              >
                                <div className="duel-mode-menu__ladder-rank">
                                  <strong>{rank.title}</strong>
                                  <span>{formatRankRange(rank)}</span>
                                </div>
                                <span className="duel-mode-menu__ladder-state">
                                  {isCurrentRank
                                    ? "Текущий"
                                    : isReached
                                      ? "Пройден"
                                      : "Впереди"}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                    <button
                      className="cp-button cp-button--danger duel-mode-menu__action"
                      onClick={handleStartRankedSearch}
                    >
                      Рейтинговый
                    </button>
                    <button
                      className="cp-button cp-button--secondary duel-mode-menu__action"
                      onClick={handleOpenFriendLobby}
                    >
                      Своя игра
                    </button>
                  </div>
                </div>
              </ViewportOverlayPortal>
            )}

          </>
        )}
      </div>
      {showRaidConfirm && (
        <ViewportOverlayPortal>
          <div
            className="raid-confirm-modal-overlay"
            onClick={() => setShowRaidConfirm(false)}
          >
          <div
            className="raid-confirm-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            {raidBoss?.finished ? (
              <>
                <h3 className="raid-finished-title">Все боссы повержены</h3>
                <p className="raid-finished-sub">
                  Ожидайте следующего рейд-сезона
                </p>
                <button
                  className="raid-btn-cancel"
                  onClick={() => setShowRaidConfirm(false)}
                >
                  Закрыть
                </button>
              </>
            ) : (
              <>
                <CachedImage
                  name={raidBoss.name}
                  src={raidBoss.image_url || "/boss-placeholder.png"}
                  preferLocal={true}
                  assetType="boss"
                  alt={raidBoss.name}
                  className="raid-confirm-modal-boss-image"
                />

                <h3 className="raid-confirm-modal-boss-name">
                  {raidBoss.name}
                </h3>

                {raidEvent && (
                  <div className="raid-event-banner">
                    <div className="raid-event-title">{raidEvent.title}</div>
                    <div className="raid-event-desc">
                      {raidEvent.description}
                    </div>
                    <div className="raid-event-timer">
                      Смена через {formatRaidCountdown(eventCountdown)}
                    </div>
                  </div>
                )}

                <div className="raid-confirm-modal-hp-bar">
                  <div
                    className="raid-confirm-modal-hp-fill"
                    style={{
                      width: `${
                        raidBoss.max_hp
                          ? Math.max(2, (raidBoss.hp / raidBoss.max_hp) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>

                <div className="raid-confirm-modal-hp-text">
                  {raidBoss.hp?.toLocaleString() ?? "—"} /{" "}
                  {raidBoss.max_hp?.toLocaleString() ?? "—"} HP
                </div>

                <p className="raid-confirm-modal-ticket">
                  Стоимость входа:
                  <img
                    src="/ticket.png"
                    alt="ticket"
                    className="raid-confirm-modal-ticket-icon"
                  />
                  <strong>1 билет</strong>
                </p>

                <div className="raid-confirm-modal-actions">
                  <button
                    className="raid-confirm-modal-btn-cancel"
                    onClick={() => setShowRaidConfirm(false)}
                  >
                    Отмена
                  </button>
                  {raidEnterError && (
                    <div className="raid-confirm-modal-error">
                      {raidEnterError}
                    </div>
                  )}

                  <button
                    className="raid-confirm-modal-btn-enter"
                    onClick={async () => {
                      if (userTickets < 1) {
                        setRaidEnterError(
                          "Недостаточно билетов для входа в рейд"
                        );
                        return;
                      }

                      await updateDoc(doc(db, "users", uid), {
                        tickets: userTickets - 1,
                      });

                      await completeDailyTask(
                        database,
                        uid,
                        dailyTaskIds,
                        "daily_raid"
                      );

                      setShowRaidConfirm(false);
                      navigate(`/raid?start=${uid}`);
                    }}
                  >
                    Войти в рейд
                  </button>
                </div>
              </>
            )}
          </div>
          </div>
        </ViewportOverlayPortal>
      )}
      <ViewportOverlayPortal>
        <FriendLobbyPanel
          uid={uid}
          open={showFriendLobby}
          onClose={() => setShowFriendLobby(false)}
          lobby={friendLobby}
          lobbyId={friendLobbyId}
          busy={friendLobbyBusy}
          error={friendLobbyError}
          setError={setFriendLobbyError}
          funModes={funModes}
          onCreate={async () => {
            setShowFriendLobby(true);
            await createLobby();
          }}
          onJoinByCode={joinLobbyByCode}
          onSetReady={setFriendReady}
          onSetMode={setFriendMode}
          onStart={async () => {
            const matchId = await startMatch();
            if (matchId) {
              navigate(`/game?start=${uid}&lobby=${matchId}`);
            }
          }}
          onLeave={async () => {
            await leaveLobby();
            setFriendLobbyId(null);
          }}
          onCloseLobby={closeLobby}
        />
      </ViewportOverlayPortal>
    </div>
  );
}

export default FightPage;

