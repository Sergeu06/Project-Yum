import React, { useEffect, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  databaseRef,
  get,
  doc,
  getDoc,
  updateDoc,
  database,
  db,
  update,
  set as rtdbSet,
  runDatabaseTransaction,
} from "./firebase";
import { useUser } from "./UserContext";
import "./ResultPage.css";
import { buildPvpRewardBreakdown } from "../utils/pvpRewards";
import { debugLog } from "../perf/debugLog";
import { calculateProfileLevelFromXp } from "../utils/profileXp";

const TECHNICAL_END_REASONS = ["disconnect", "timeout", "afk"];
const RESULT_PROCESSING_WATCHDOG_MS = 6500;

function withTimeout(promise, timeoutMs) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      window.setTimeout(() => {
        reject(new Error(`Timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }),
  ]);
}

function serializeError(error) {
  if (!error) return null;
  return {
    message: error.message || String(error),
    code: error.code || null,
    stack: error.stack || null,
  };
}

function buildRewardsFallback({
  isWin,
  isDisconnectLoss,
  isTechnicalResult,
  roundsPlayed,
}) {
  return buildPvpRewardBreakdown({
    isWin,
    isDisconnectLoss,
    isTechnicalResult,
    playerPower: 0,
    opponentPower: 0,
    roundsPlayed,
  });
}

function readRecentOpponents(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("[ResultPage] failed to read recent opponents", error);
    return [];
  }
}

function writeRecentOpponents(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error("[ResultPage] failed to write recent opponents", error);
  }
}

function buildRouteResultFallback({ winnerParam, loserParam, endReasonParam }) {
  if (!winnerParam && !loserParam) return null;
  return {
    winner: winnerParam || null,
    loser: loserParam || null,
    endReason: endReasonParam || null,
    roundsPlayed: 1,
    players: {},
  };
}

export default function ResultPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { userData } = useUser();

  const lobbyId = searchParams.get("lobby");
  const start = searchParams.get("start");
  const winnerParam = searchParams.get("winner");
  const loserParam = searchParams.get("loser");
  const endReasonParam = searchParams.get("endReason");
  const playerUid = start || userData?.uid || null;
  const [result, setResult] = useState(null);
  const [resultLoadError, setResultLoadError] = useState(null);

  const [animatedCoins, setAnimatedCoins] = useState(0);
  const [animatedExp, setAnimatedExp] = useState(0);
  const [animatedRi, setAnimatedRi] = useState(0);
  const [rewardBreakdown, setRewardBreakdown] = useState(null);
  const processedRef = useRef(false);
  const [isResultProcessing, setIsResultProcessing] = useState(true);
  const [resultProcessingError, setResultProcessingError] = useState(null);

  useEffect(() => {
    debugLog("[ResultPage] route params updated", {
      lobbyId,
      start,
      playerUid,
      userUidFromContext: userData?.uid || null,
    });
  }, [lobbyId, start, playerUid, userData]);

  useEffect(() => {
    debugLog("[ResultPage] ui state updated", {
      isResultProcessing,
      hasResult: Boolean(result),
      hasRewardBreakdown: Boolean(rewardBreakdown),
      resultProcessingError,
    });
  }, [isResultProcessing, result, rewardBreakdown, resultProcessingError]);

  useEffect(() => {
    if (!lobbyId) {
      debugLog("[ResultPage] lobby load skipped: missing lobbyId");
      return;
    }

    const routeResultFallback = buildRouteResultFallback({
      winnerParam,
      loserParam,
      endReasonParam,
    });
    setResultLoadError(null);

    (async () => {
      try {
        debugLog("[ResultPage] loading lobby result", { lobbyId });
        const snap = await get(databaseRef(database, `lobbies/${lobbyId}`));
        if (!snap.exists()) {
          debugLog("[ResultPage] lobby result snapshot missing", { lobbyId });
          if (routeResultFallback) {
            console.warn("[ResultPage] lobby snapshot missing, using route fallback", {
              lobbyId,
              winnerParam,
              loserParam,
            });
            setResult(routeResultFallback);
            return;
          }
          setResultLoadError("Не удалось загрузить результат матча.");
          return;
        }

        const lobbyData = snap.val();
        const resolvedWinner = lobbyData.winner || winnerParam || null;
        const resolvedLoser = lobbyData.loser || loserParam || null;
        const resolvedEndReason = lobbyData.endReason || endReasonParam || null;
        debugLog("[ResultPage] lobby result loaded", {
          lobbyId,
          winner: resolvedWinner,
          loser: resolvedLoser,
          endReason: resolvedEndReason,
          round: lobbyData.round || 1,
          playersKeys: Object.keys(lobbyData.players || {}),
          status: lobbyData.status || null,
        });
        setResult({
          winner: resolvedWinner,
          loser: resolvedLoser,
          endReason: resolvedEndReason,
          roundsPlayed: lobbyData.round || 1,
          players: lobbyData.players || {},
        });
      } catch (err) {
        console.error("[ResultPage] failed to load result", err);
        debugLog("[ResultPage] failed to load lobby result", {
          lobbyId,
          error: serializeError(err),
        });
        if (routeResultFallback) {
          console.warn("[ResultPage] lobby load failed, using route fallback", {
            lobbyId,
            error: serializeError(err),
          });
          setResult(routeResultFallback);
          return;
        }
        setResultLoadError("Не удалось загрузить результат матча.");
      }
    })();
  }, [endReasonParam, lobbyId, loserParam, winnerParam]);

  useEffect(() => {
    processedRef.current = false;
  }, [lobbyId, playerUid]);

  useEffect(() => {
    const missingPrerequisites = [];
    if (!playerUid) missingPrerequisites.push("playerUid");
    if (!result) missingPrerequisites.push("result");
    if (!lobbyId) missingPrerequisites.push("lobbyId");
    if (!start) missingPrerequisites.push("start");

    if (missingPrerequisites.length > 0) {
      debugLog("[ResultPage] reward processing waiting for prerequisites", {
        missingPrerequisites,
        lobbyId,
        start,
        playerUid,
        hasResult: Boolean(result),
      });
      return;
    }

    if (processedRef.current) {
      debugLog("[ResultPage] reward processing skipped: already processed", {
        lobbyId,
        playerUid,
      });
      return;
    }

    let cancelled = false;
    const processingStartedAt = Date.now();
    setIsResultProcessing(true);
    setResultProcessingError(null);

    const isWin = result.winner === start;
    const isTechnicalResult = TECHNICAL_END_REASONS.includes(result.endReason);
    const isDisconnectLoss = !isWin && result.endReason === "disconnect";
    const fallbackRewards = buildRewardsFallback({
      isWin,
      isDisconnectLoss,
      isTechnicalResult,
      roundsPlayed: result.roundsPlayed,
    });
    const opponentId = isWin ? result.loser : result.winner;
    const recentKey = `recent_opponents_${start}`;
    let processingWatchdogId = null;

    const fetchDeckFromFirestore = async (userId) => {
      if (!userId) return [];
      debugLog("[ResultPage] loading deck from Firestore", { userId });
      const docSnap = await getDoc(doc(db, "users", userId));
      if (!docSnap.exists()) {
        debugLog("[ResultPage] user doc missing while loading deck", { userId });
        return [];
      }
      const deck = docSnap.data().deck_pvp || [];
      debugLog("[ResultPage] deck loaded from Firestore", {
        userId,
        deckSize: deck.length,
      });
      return deck;
    };

    const fetchCardsFromRTDB = async (keys) => {
      debugLog("[ResultPage] loading cards from RTDB", {
        requestedKeys: keys?.length || 0,
        keys: keys || [],
      });
      const cards = [];
      for (const key of keys || []) {
        const snap = await get(databaseRef(database, `cards/${key}`));
        if (snap.exists()) cards.push(snap.val());
      }
      debugLog("[ResultPage] cards loaded from RTDB", {
        requestedKeys: keys?.length || 0,
        loadedCards: cards.length,
      });
      return cards;
    };

    const applyRewardsToUi = (rewards) => {
      debugLog("[ResultPage] applying rewards to UI", {
        coins: rewards.coins,
        xp: rewards.xp,
        ri: rewards.ri,
      });
      processedRef.current = true;
      setRewardBreakdown(rewards);
      animateValue(setAnimatedCoins, 0, rewards.coins.total, 1000);
      animateValue(setAnimatedExp, 0, rewards.xp.total, 1000);
      setAnimatedRi(rewards.ri);
      setIsResultProcessing(false);
    };

    const applyFallbackAndStop = (reason, error = null) => {
      if (cancelled || processedRef.current) return;
      console.error("[ResultPage] forced fallback before rewards UI", {
        reason,
        lobbyId,
        playerUid,
        processingTimeMs: Date.now() - processingStartedAt,
        error: serializeError(error),
      });
      debugLog("[ResultPage] forced fallback before rewards UI", {
        reason,
        lobbyId,
        playerUid,
        processingTimeMs: Date.now() - processingStartedAt,
        error: serializeError(error),
      });
      applyRewardsToUi(fallbackRewards);
      setResultProcessingError(
        "Не удалось получить полные данные результата. Показаны базовые награды."
      );
    };

    try {
      const existingRecent = readRecentOpponents(recentKey);
      const nextRecent = [
        {
          id: opponentId,
          nickname: result.players?.[opponentId]?.nickname || opponentId,
          at: Date.now(),
        },
        ...existingRecent,
      ]
        .filter((item, index, arr) => arr.findIndex((x) => x.id === item.id) === index)
        .slice(0, 12);
      writeRecentOpponents(recentKey, nextRecent);
      debugLog("[ResultPage] reward processing started", {
        lobbyId,
        playerUid,
        start,
        opponentId,
        isWin,
        isTechnicalResult,
        isDisconnectLoss,
        roundsPlayed: result.roundsPlayed,
        endReason: result.endReason || null,
      });
    } catch (error) {
      applyFallbackAndStop("sync_setup_failed", error);
      return () => {
        cancelled = true;
      };
    }

    processingWatchdogId = window.setTimeout(() => {
      applyFallbackAndStop("watchdog_timeout");
    }, RESULT_PROCESSING_WATCHDOG_MS);

    (async () => {
      let rewards = null;
      try {
        debugLog("[ResultPage] loading decks for reward calculation", {
          playerId: start,
          opponentId,
        });
        const [playerCardKeys, opponentCardKeys] = await withTimeout(
          Promise.all([fetchDeckFromFirestore(start), fetchDeckFromFirestore(opponentId)]),
          4000
        );
        debugLog("[ResultPage] deck keys loaded", {
          playerCardKeys,
          opponentCardKeys,
        });

        const [playerDeck, opponentDeck] = await withTimeout(
          Promise.all([fetchCardsFromRTDB(playerCardKeys), fetchCardsFromRTDB(opponentCardKeys)]),
          4000
        );

        const playerPower = playerDeck.reduce((sum, c) => sum + (c.lvl || 0), 0);
        const opponentPower = opponentDeck.reduce((sum, c) => sum + (c.lvl || 0), 0);
        debugLog("[ResultPage] reward inputs resolved", {
          playerDeckSize: playerDeck.length,
          opponentDeckSize: opponentDeck.length,
          playerPower,
          opponentPower,
          roundsPlayed: result.roundsPlayed,
        });

        rewards = buildPvpRewardBreakdown({
          isWin,
          isDisconnectLoss,
          isTechnicalResult,
          playerPower,
          opponentPower,
          roundsPlayed: result.roundsPlayed,
        });
        debugLog("[ResultPage] rewards calculated", {
          coins: rewards.coins,
          xp: rewards.xp,
          ri: rewards.ri,
        });
      } catch (error) {
        console.warn("[ResultPage] failed to load decks, fallback rewards will be used", error);
        debugLog("[ResultPage] reward calculation fallback triggered", {
          lobbyId,
          playerUid,
          error: serializeError(error),
        });
        rewards = fallbackRewards;
        debugLog("[ResultPage] fallback rewards calculated", {
          coins: rewards.coins,
          xp: rewards.xp,
          ri: rewards.ri,
        });
      }

      if (cancelled || !rewards) {
        debugLog("[ResultPage] reward processing aborted before UI update", {
          cancelled,
          hasRewards: Boolean(rewards),
          lobbyId,
          playerUid,
        });
        return;
      }
      applyRewardsToUi(rewards);

      try {
        const coinsTotal = rewards.coins.total;
        const xpTotal = rewards.xp.total;
        const riEarned = rewards.ri;

        const claimRef = databaseRef(database, `lobbies/${lobbyId}/resultClaims/${playerUid}`);
        debugLog("[ResultPage] attempting reward claim", {
          lobbyId,
          playerUid,
          claimPath: `lobbies/${lobbyId}/resultClaims/${playerUid}`,
          coinsTotal,
          xpTotal,
          riEarned,
          technical: isTechnicalResult,
        });
        const claimResult = await runDatabaseTransaction(claimRef, (current) => {
          if (current?.claimed) return current;
          return {
            claimed: true,
            claimedAt: Date.now(),
            coins: coinsTotal,
            xp: xpTotal,
            ri: riEarned,
            technical: isTechnicalResult,
          };
        });

        debugLog("[ResultPage] reward claim completed", {
          lobbyId,
          playerUid,
          committed: claimResult.committed,
          snapshot: claimResult.snapshot?.val?.() || null,
        });

        if (!claimResult.committed) {
          debugLog("[ResultPage] reward persistence skipped: claim already exists", {
            lobbyId,
            playerUid,
          });
          return;
        }

        const userRef = doc(db, "users", playerUid);
        debugLog("[ResultPage] loading latest user profile before persist", {
          playerUid,
        });
        const userSnap = await getDoc(userRef);
        const latestUserData = userSnap.exists() ? userSnap.data() : {};
        const nextXp = (latestUserData?.stats?.xp || 0) + xpTotal;
        debugLog("[ResultPage] persisting rewards to Firestore", {
          playerUid,
          currentBalance: latestUserData?.balance || 0,
          currentXp: latestUserData?.stats?.xp || 0,
          nextXp,
          nextLevel: calculateProfileLevelFromXp(nextXp),
          coinsTotal,
          xpTotal,
          riEarned,
        });

        await updateDoc(userRef, {
          balance: (latestUserData?.balance || 0) + coinsTotal,
          stats: {
            ...(latestUserData?.stats || {}),
            xp: nextXp,
            lvl: calculateProfileLevelFromXp(nextXp),
            wins: (latestUserData?.stats?.wins || 0) + (isWin ? 1 : 0),
            losses: (latestUserData?.stats?.losses || 0) + (!isWin ? 1 : 0),
            RI: (latestUserData?.stats?.RI ?? 1000) + riEarned,
            rating: (latestUserData?.stats?.rating || 0) + riEarned,
            last_ri_delta: riEarned,
          },
        });
        debugLog("[ResultPage] reward persistence completed", {
          playerUid,
          lobbyId,
        });
      } catch (error) {
        console.error("[ResultPage] failed to persist rewards", error);
        debugLog("[ResultPage] failed to persist rewards", {
          lobbyId,
          playerUid,
          error: serializeError(error),
        });
        if (!cancelled) {
          setResultProcessingError("Результаты показаны, но запись награды временно не удалась.");
        }
      }
    })();

    return () => {
      cancelled = true;
      if (processingWatchdogId) {
        window.clearTimeout(processingWatchdogId);
      }
      debugLog("[ResultPage] reward processing effect cleanup", {
        lobbyId,
        playerUid,
      });
    };
  }, [lobbyId, playerUid, result, start]);

  function animateValue(setter, startValue, endValue, duration) {
    const startTime = performance.now();
    function updateAnimation(time) {
      const elapsed = time - startTime;
      const progress = Math.min(elapsed / duration, 1);
      setter(Math.floor(startValue + (endValue - startValue) * progress));
      if (progress < 1) requestAnimationFrame(updateAnimation);
    }
    requestAnimationFrame(updateAnimation);
  }

  if (resultLoadError) {
    return <div className="loading">{resultLoadError}</div>;
  }

  if (!result) return <div className="loading">Загрузка результата...</div>;

  const isWin = result.winner === start;
  const isTechnicalResult = TECHNICAL_END_REASONS.includes(result.endReason);
  const resultTitle = isTechnicalResult
    ? isWin
      ? "ТЕХНИЧЕСКАЯ ПОБЕДА"
      : "ТЕХНИЧЕСКОЕ ПОРАЖЕНИЕ"
    : isWin
      ? "ПОБЕДА"
      : "ПОРАЖЕНИЕ";
  const timeoutMessage =
    result.endReason === "timeout" || result.endReason === "afk"
      ? "Матч завершен по таймауту/AFK."
      : null;

  const headerTextLength = resultTitle.replace(/\s+/g, "").length;
  const headerScale = Math.max(0.34, Math.min(1, 12 / Math.max(headerTextLength, 12)));
  const headerLineHeight =
    headerTextLength > 20 ? 0.8 : headerTextLength > 14 ? 0.84 : 0.95;
  const headerLetterSpacing = headerTextLength > 20 ? "0.012em" : "0.018em";
  const headerFontSize = isTechnicalResult && !isWin
    ? `clamp(0.88rem, ${Math.max(3.6, 5.2 - Math.max(0, headerTextLength - 18) * 0.16).toFixed(2)}vw, ${Math.max(1.2, 1.8 - Math.max(0, headerTextLength - 18) * 0.05).toFixed(2)}rem)`
    : isTechnicalResult
      ? `clamp(1rem, ${Math.max(4.2, 6.2 - Math.max(0, headerTextLength - 14) * 0.14).toFixed(2)}vw, ${Math.max(1.5, 2.35 * headerScale).toFixed(2)}rem)`
      : `clamp(1.3rem, ${Math.max(5.4, 8 * headerScale).toFixed(2)}vw, ${Math.max(2, 3 * headerScale).toFixed(2)}rem)`;

  const handleBackToMenu = async () => {
    if (isResultProcessing) return;

    try {
      if (lobbyId && start) {
        const lobbyRef = databaseRef(database, `lobbies/${lobbyId}`);
        const snap = await get(lobbyRef);
        const lobby = snap.val();

        if (lobby?.players?.length) {
          const updatedPlayers = lobby.players.filter((p) => p !== start);

          if (updatedPlayers.length === 0) {
            await rtdbSet(lobbyRef, null);
          } else {
            await update(lobbyRef, { players: updatedPlayers });
          }
        }
      }
    } catch (e) {
      console.warn("[ResultPage] lobby cleanup failed:", e);
    }

    navigate(`/fight?start=${start}&resetSearch=1`);
  };

  return (
    <div className="result-page-new">
      <div className="result-card">
        <h1
          className={`result-header ${isWin ? "win" : "lose"} ${isTechnicalResult ? "technical" : ""}`}
          style={{
            fontSize: headerFontSize,
            lineHeight: headerLineHeight,
            letterSpacing: headerLetterSpacing,
          }}
        >
          {resultTitle}
        </h1>
        {isResultProcessing && <p className="loading">Результаты рассчитываются или загружаются...</p>}
        {resultProcessingError && <p className="loading">{resultProcessingError}</p>}
        {timeoutMessage && <p className="loading">{timeoutMessage}</p>}

        <div className="rewards">
          <div className="reward-item">
            <span className="reward-label">Монеты</span>
            <span className="reward-value coins">{isResultProcessing ? "-" : animatedCoins}</span>
            {!isResultProcessing && rewardBreakdown && (
              <span className="reward-breakdown">{`${rewardBreakdown.coins.base} + ${rewardBreakdown.coins.bonus}`}</span>
            )}
          </div>
          <div className="reward-item">
            <span className="reward-label">Опыт</span>
            <span className="reward-value exp">{isResultProcessing ? "-" : animatedExp}</span>
            {!isResultProcessing && rewardBreakdown && (
              <span className="reward-breakdown">{`${rewardBreakdown.xp.base} + ${rewardBreakdown.xp.bonus}`}</span>
            )}
          </div>
          <div className="reward-item">
            <span className="reward-label">РИ</span>
            <span className={`reward-value rating ${animatedRi >= 0 ? "positive" : "negative"}`}>
              {isResultProcessing ? "-" : animatedRi > 0 ? `+${animatedRi}` : animatedRi}
            </span>
          </div>
        </div>

        <button className="back-button" onClick={handleBackToMenu} disabled={isResultProcessing}>
          Вернуться в меню
        </button>
      </div>
    </div>
  );
}
