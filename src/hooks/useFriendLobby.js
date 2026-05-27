import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  database,
  databaseRef,
  get,
  onValue,
  off,
  push,
  remove,
  set,
  update,
  serverTimestamp,
} from "../components/firebase";
import {
  getCurrentSessionInfo,
  subscribeToCurrentSessionInfo,
} from "../session/singleSession";

const FRIEND_LOBBY_BASE = "friendLobbies";

const FUN_MODES = [
  { id: "CLASSIC", label: "Classic", modifiers: {} },
  { id: "NO_COST", label: "No Cost", modifiers: { noCost: true } },
  { id: "DOUBLE_DOT", label: "Double DoT", modifiers: { dotMultiplier: 2 } },
  { id: "FAST_TIMER", label: "Fast Timer", modifiers: { turnTimerSeconds: 15 } },
  { id: "BIG_ENERGY", label: "Big Energy", modifiers: { baseEnergy: 5 } },
];

const randomCode = (length = 6) => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";
  for (let i = 0; i < length; i += 1) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
};

const normalizeMode = (modeId) => FUN_MODES.find((mode) => mode.id === modeId) || FUN_MODES[0];

const buildPlayerSessionFields = (sessionInfo) => ({
  sessionId: sessionInfo?.sessionId || null,
  deviceId: sessionInfo?.deviceId || null,
  sessionUpdatedAt: sessionInfo?.updatedAt || Date.now(),
});

export default function useFriendLobby({ uid, nickname }) {
  const [friendLobbyId, setFriendLobbyId] = useState(null);
  const [friendLobby, setFriendLobby] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sessionInfo, setSessionInfo] = useState(() => getCurrentSessionInfo());
  const unsubscribeRef = useRef(null);

  const lobbyRef = useMemo(() => {
    if (!friendLobbyId) return null;
    return databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}`);
  }, [friendLobbyId]);

  useEffect(() => {
    return subscribeToCurrentSessionInfo((nextSessionInfo) => {
      setSessionInfo(nextSessionInfo);
    });
  }, []);

  useEffect(() => {
    if (!lobbyRef) {
      setFriendLobby(null);
      return;
    }

    const handler = (snapshot) => {
      setFriendLobby(snapshot.val());
    };

    onValue(lobbyRef, handler);
    unsubscribeRef.current = () => off(lobbyRef, "value", handler);

    return () => {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
    };
  }, [lobbyRef]);

  useEffect(() => {
    if (!uid || !friendLobbyId || !sessionInfo?.sessionId) return;

    const currentPlayer = friendLobby?.players?.[uid];
    if (!currentPlayer) return;

    if (
      currentPlayer.sessionId === sessionInfo.sessionId &&
      currentPlayer.deviceId === (sessionInfo.deviceId || null)
    ) {
      return;
    }

    update(
      databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}/players/${uid}`),
      buildPlayerSessionFields(sessionInfo)
    ).catch((syncError) => {
      console.error("[FriendLobby] failed to sync session info", syncError);
    });
  }, [friendLobby?.players, friendLobbyId, sessionInfo, uid]);

  const ensureUniqueCode = useCallback(async () => {
    let code = randomCode();
    for (let i = 0; i < 5; i += 1) {
      const indexRef = databaseRef(database, `${FRIEND_LOBBY_BASE}_codes/${code}`);
      const snap = await get(indexRef);
      if (!snap.exists()) return code;
      code = randomCode();
    }
    return `${randomCode(4)}${Date.now().toString(36).slice(-2).toUpperCase()}`;
  }, []);

  const createLobby = useCallback(async () => {
    if (!uid) return null;
    setBusy(true);
    setError("");
    try {
      const lobbyRootRef = databaseRef(database, FRIEND_LOBBY_BASE);
      const newLobbyRef = push(lobbyRootRef);
      const mode = FUN_MODES[0].id;
      const inviteCode = await ensureUniqueCode();

      const payload = {
        inviteCode,
        hostId: uid,
        createdAt: serverTimestamp(),
        mode,
        status: "open",
        matchId: null,
        players: {
          [uid]: {
            name: nickname || "Player",
            ready: false,
            joinedAt: Date.now(),
            ...buildPlayerSessionFields(sessionInfo),
          },
        },
      };

      await set(newLobbyRef, payload);
      await set(databaseRef(database, `${FRIEND_LOBBY_BASE}_codes/${inviteCode}`), newLobbyRef.key);
      setFriendLobbyId(newLobbyRef.key);
      return newLobbyRef.key;
    } catch (e) {
      console.error("[FriendLobby] createLobby error", e);
      setError("Не удалось создать лобби");
      return null;
    } finally {
      setBusy(false);
    }
  }, [ensureUniqueCode, nickname, sessionInfo, uid]);

  const joinLobbyById = useCallback(async (lobbyIdToJoin) => {
    if (!uid || !lobbyIdToJoin) return false;
    setBusy(true);
    setError("");
    try {
      const targetRef = databaseRef(database, `${FRIEND_LOBBY_BASE}/${lobbyIdToJoin}`);
      const snap = await get(targetRef);
      if (!snap.exists()) {
        setError("Лобби не найдено");
        return false;
      }
      const lobby = snap.val();
      if (lobby.status !== "open") {
        setError("Лобби уже закрыто или матч запущен");
        return false;
      }

      await update(targetRef, {
        [`players/${uid}`]: {
          name: nickname || "Player",
          ready: false,
          joinedAt: Date.now(),
          ...buildPlayerSessionFields(sessionInfo),
        },
      });

      setFriendLobbyId(lobbyIdToJoin);
      return true;
    } catch (e) {
      console.error("[FriendLobby] joinLobbyById error", e);
      setError("Не удалось подключиться к лобби");
      return false;
    } finally {
      setBusy(false);
    }
  }, [nickname, sessionInfo, uid]);

  const joinLobbyByCode = useCallback(async (inviteCode) => {
    const normalizedCode = String(inviteCode || "").trim().toUpperCase();
    if (!normalizedCode) return false;

    setBusy(true);
    setError("");
    try {
      const codeRef = databaseRef(database, `${FRIEND_LOBBY_BASE}_codes/${normalizedCode}`);
      const codeSnap = await get(codeRef);
      if (!codeSnap.exists()) {
        setError("Код приглашения не найден");
        return false;
      }
      const foundLobbyId = codeSnap.val();
      return joinLobbyById(foundLobbyId);
    } catch (e) {
      console.error("[FriendLobby] joinLobbyByCode error", e);
      setError("Не удалось подключиться по коду");
      return false;
    } finally {
      setBusy(false);
    }
  }, [joinLobbyById]);

  const setReady = useCallback(async (ready) => {
    if (!uid || !friendLobbyId) return;
    try {
      await update(databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}/players/${uid}`), {
        ready: !!ready,
      });
    } catch (e) {
      console.error("[FriendLobby] setReady error", e);
      setError("Не удалось обновить готовность");
    }
  }, [friendLobbyId, uid]);

  const setMode = useCallback(async (modeId) => {
    if (!friendLobbyId || !friendLobby || friendLobby.hostId !== uid) return;
    try {
      const mode = normalizeMode(modeId).id;
      await update(databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}`), { mode });
    } catch (e) {
      console.error("[FriendLobby] setMode error", e);
      setError("Не удалось сменить режим");
    }
  }, [friendLobby, friendLobbyId, uid]);

  const leaveLobby = useCallback(async () => {
    if (!friendLobbyId || !uid) return;
    try {
      const currentRef = databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}`);
      const snap = await get(currentRef);
      if (!snap.exists()) {
        setFriendLobbyId(null);
        return;
      }
      const lobby = snap.val();
      const players = lobby.players || {};
      const isHost = lobby.hostId === uid;
      const remainingIds = Object.keys(players).filter((playerId) => playerId !== uid);

      if (isHost) {
        await update(currentRef, { status: "closed" });
      }

      await remove(databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}/players/${uid}`));

      if (remainingIds.length === 0 || isHost) {
        if (lobby.inviteCode) {
          await remove(databaseRef(database, `${FRIEND_LOBBY_BASE}_codes/${lobby.inviteCode}`));
        }
      }

      setFriendLobbyId(null);
      setFriendLobby(null);
    } catch (e) {
      console.error("[FriendLobby] leaveLobby error", e);
      setError("Не удалось выйти из лобби");
    }
  }, [friendLobbyId, uid]);

  const closeLobby = useCallback(async () => {
    if (!friendLobbyId || !friendLobby || friendLobby.hostId !== uid) return;
    try {
      const code = friendLobby.inviteCode;
      await update(databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}`), {
        status: "closed",
      });
      if (code) {
        await remove(databaseRef(database, `${FRIEND_LOBBY_BASE}_codes/${code}`));
      }
      setFriendLobbyId(null);
      setFriendLobby(null);
    } catch (e) {
      console.error("[FriendLobby] closeLobby error", e);
      setError("Не удалось закрыть лобби");
    }
  }, [friendLobby, friendLobbyId, uid]);

  const startMatch = useCallback(async () => {
    if (!uid || !friendLobbyId || !friendLobby || friendLobby.hostId !== uid) return null;
    const players = friendLobby.players || {};
    const playerIds = Object.keys(players);
    const allReady = playerIds.length >= 2 && playerIds.every((playerId) => players[playerId]?.ready);
    if (!allReady) {
      setError("Все игроки должны быть готовы");
      return null;
    }

    setBusy(true);
    setError("");
    try {
      const mode = normalizeMode(friendLobby.mode);
      const mainLobbyRef = push(databaseRef(database, "lobbies"));
      const matchLobbyId = mainLobbyRef.key;

      const sharedPayload = {
        players: playerIds,
        playerSessions: playerIds.reduce((acc, playerId) => {
          const player = players[playerId] || {};
          acc[playerId] = {
            sessionId: player.sessionId || null,
            deviceId: player.deviceId || null,
            sessionUpdatedAt: player.sessionUpdatedAt || null,
          };
          return acc;
        }, {}),
        status: "waiting",
        countdown: null,
        privateMatch: {
          source: "friend_lobby",
          friendLobbyId,
          mode: mode.id,
          modifiers: mode.modifiers || {},
        },
      };

      await update(databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}`), {
        status: "starting",
      });

      await set(mainLobbyRef, sharedPayload);

      await update(databaseRef(database, `${FRIEND_LOBBY_BASE}/${friendLobbyId}`), {
        status: "in_game",
        matchId: matchLobbyId,
      });

      return matchLobbyId;
    } catch (e) {
      console.error("[FriendLobby] startMatch error", e);
      setError("Не удалось запустить матч");
      return null;
    } finally {
      setBusy(false);
    }
  }, [friendLobby, friendLobbyId, uid]);

  return {
    funModes: FUN_MODES,
    friendLobbyId,
    friendLobby,
    busy,
    error,
    setError,
    setFriendLobbyId,
    createLobby,
    joinLobbyById,
    joinLobbyByCode,
    setReady,
    setMode,
    leaveLobby,
    closeLobby,
    startMatch,
  };
}
