import { useCallback, useEffect, useRef, useState } from "react";
import {
  databaseRef,
  onValue,
  off,
  set,
  update,
  onDisconnect,
  runDatabaseTransaction,
} from "../firebase";
import {
  getCurrentSessionInfo,
  subscribeToCurrentSessionInfo,
} from "../../session/singleSession";

const createSessionId = () =>
  `${Date.now()}_${Math.random().toString(16).slice(2)}`;

const DEFAULT_GRACE_MS = 10000;
const DEFAULT_HEARTBEAT_MS = 4000;

const isOpponentOffline = ({ presence, now, graceMs }) => {
  if (!presence || presence.state !== "online") return true;
  if (!presence.lastSeen) return true;
  return now - presence.lastSeen > graceMs;
};

const endMatchByDisconnect = async ({ lobbyRef, winner, loser }) => {
  await runDatabaseTransaction(lobbyRef, (current) => {
    if (!current) return current;
    if (current.status === "end") return current;

    return {
      ...current,
      status: "end",
      winner,
      loser,
      endedAt: Date.now(),
      endReason: "disconnect",
    };
  });
};

const useLobbyPresence = ({
  database,
  lobbyId,
  uid,
  opponentUid,
  graceMs = DEFAULT_GRACE_MS,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
}) => {
  const [sessionId, setSessionId] = useState(
    () => getCurrentSessionInfo()?.sessionId || createSessionId()
  );
  const opponentPresenceRef = useRef(null);
  const opponentPresenceSeenRef = useRef(false);
  const opponentActiveSessionIdRef = useRef(null);
  const judgeCooldownRef = useRef(false);

  const triggerDisconnectLoss = useCallback(
    ({ lobbyRef, winner, loser, source }) => {
      if (judgeCooldownRef.current) return;
      judgeCooldownRef.current = true;

      endMatchByDisconnect({ lobbyRef, winner, loser })
        .catch((error) => {
          console.error(`[PresenceJudge] end match failed (${source})`, error);
        })
        .finally(() => {
          setTimeout(() => {
            judgeCooldownRef.current = false;
          }, graceMs);
        });
    },
    [graceMs]
  );

  useEffect(() => {
    return subscribeToCurrentSessionInfo((nextSessionInfo) => {
      if (!nextSessionInfo?.sessionId) return;
      setSessionId((currentSessionId) =>
        currentSessionId === nextSessionInfo.sessionId
          ? currentSessionId
          : nextSessionInfo.sessionId
      );
    });
  }, []);

  useEffect(() => {
    if (!database || !lobbyId || !uid) return;

    const presenceRef = databaseRef(
      database,
      `lobbies/${lobbyId}/presence/${uid}`
    );
    const infoConnectedRef = databaseRef(database, ".info/connected");

    const setOnline = () =>
      set(presenceRef, {
        sessionId,
        state: "online",
        lastSeen: Date.now(),
      });

    const markOffline = () =>
      update(presenceRef, {
        state: "offline",
        lastSeen: Date.now(),
      });

    const handleConnected = (snapshot) => {
      if (snapshot.val() === true) {
        setOnline();
        onDisconnect(presenceRef).update({
          state: "offline",
          lastSeen: Date.now(),
        });
      }
    };

    onValue(infoConnectedRef, handleConnected);

    const heartbeatId = setInterval(() => {
      update(presenceRef, {
        sessionId,
        state: "online",
        lastSeen: Date.now(),
      });
    }, heartbeatMs);

    const handlePageHide = () => {
      markOffline();
    };

    window.addEventListener("beforeunload", handlePageHide);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      off(infoConnectedRef, "value", handleConnected);
      clearInterval(heartbeatId);
      window.removeEventListener("beforeunload", handlePageHide);
      window.removeEventListener("pagehide", handlePageHide);
      markOffline();
    };
  }, [database, heartbeatMs, lobbyId, sessionId, uid]);

  useEffect(() => {
    if (!database || !lobbyId || !uid || !opponentUid) return;

    opponentPresenceSeenRef.current = false;

    const presenceListRef = databaseRef(database, `lobbies/${lobbyId}/presence`);
    const lobbyRef = databaseRef(database, `lobbies/${lobbyId}`);

    const handlePresenceUpdate = (snapshot) => {
      const allPresence = snapshot.val() || {};
      opponentPresenceSeenRef.current = Object.prototype.hasOwnProperty.call(
        allPresence,
        opponentUid
      );
      opponentPresenceRef.current = allPresence[opponentUid] || null;
    };

    onValue(presenceListRef, handlePresenceUpdate);

    const judgeInterval = setInterval(() => {
      if (judgeCooldownRef.current) return;
      if (!opponentPresenceSeenRef.current) return;

      const now = Date.now();
      const opponentPresence = opponentPresenceRef.current;
      if (!isOpponentOffline({ presence: opponentPresence, now, graceMs })) {
        return;
      }
      triggerDisconnectLoss({
        lobbyRef,
        winner: uid,
        loser: opponentUid,
        source: "offline",
      });
    }, Math.max(1000, Math.floor(graceMs / 2)));

    return () => {
      off(presenceListRef, "value", handlePresenceUpdate);
      clearInterval(judgeInterval);
    };
  }, [database, graceMs, lobbyId, opponentUid, triggerDisconnectLoss, uid]);

  useEffect(() => {
    if (!database || !lobbyId || !uid || !opponentUid) return;

    opponentActiveSessionIdRef.current = null;

    const lobbyRef = databaseRef(database, `lobbies/${lobbyId}`);
    const opponentSessionRef = databaseRef(
      database,
      `users/${opponentUid}/activeSession`
    );

    const handleOpponentSession = (snapshot) => {
      const nextSessionId = snapshot.val()?.sessionId || null;
      if (!nextSessionId) return;

      if (!opponentActiveSessionIdRef.current) {
        opponentActiveSessionIdRef.current = nextSessionId;
        return;
      }

      if (opponentActiveSessionIdRef.current === nextSessionId) {
        return;
      }

      opponentActiveSessionIdRef.current = nextSessionId;
      console.warn("[PresenceJudge] opponent session changed", {
        lobbyId,
        opponentUid,
        nextSessionId,
      });
      triggerDisconnectLoss({
        lobbyRef,
        winner: uid,
        loser: opponentUid,
        source: "session_changed",
      });
    };

    onValue(opponentSessionRef, handleOpponentSession);

    return () => {
      off(opponentSessionRef, "value", handleOpponentSession);
      opponentActiveSessionIdRef.current = null;
    };
  }, [database, graceMs, lobbyId, opponentUid, triggerDisconnectLoss, uid]);
};

export default useLobbyPresence;
