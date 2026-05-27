import {
  ref,
  runTransaction,
  onValue,
  onDisconnect,
  set,
  remove,
} from "firebase/database";

const DEVICE_ID_KEY = "tg_device_id";
const SESSION_INFO_STORAGE_KEY = "tg_current_session_info";
const SESSION_INFO_EVENT = "tg-current-session-info";

let cachedSessionInfo = null;

const generateUuid = () => {
  const cryptoProvider = window.crypto;
  if (cryptoProvider?.randomUUID) {
    return cryptoProvider.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (cryptoProvider?.getRandomValues) {
    cryptoProvider.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
};

const getOrCreateDeviceId = () => {
  try {
    const stored = window.localStorage.getItem(DEVICE_ID_KEY);
    if (stored) return stored;
    const created = generateUuid();
    window.localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch (error) {
    console.warn("Failed to access localStorage for deviceId", error);
    return generateUuid();
  }
};

const readStoredSessionInfo = () => {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_INFO_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (error) {
    console.warn("Failed to read session info from sessionStorage", error);
    return null;
  }
};

const publishSessionInfo = (sessionInfo) => {
  cachedSessionInfo = sessionInfo || null;
  if (typeof window === "undefined") return;

  try {
    if (sessionInfo) {
      window.sessionStorage.setItem(
        SESSION_INFO_STORAGE_KEY,
        JSON.stringify(sessionInfo)
      );
    } else {
      window.sessionStorage.removeItem(SESSION_INFO_STORAGE_KEY);
    }
  } catch (error) {
    console.warn("Failed to persist session info", error);
  }

  window.dispatchEvent(
    new CustomEvent(SESSION_INFO_EVENT, {
      detail: sessionInfo || null,
    })
  );
};

export const getCurrentSessionInfo = () => {
  if (cachedSessionInfo) return cachedSessionInfo;
  cachedSessionInfo = readStoredSessionInfo();
  return cachedSessionInfo;
};

export const subscribeToCurrentSessionInfo = (listener) => {
  if (typeof listener !== "function") return () => {};

  listener(getCurrentSessionInfo());

  if (typeof window === "undefined") return () => {};

  const handleSessionInfo = (event) => {
    listener(event.detail || null);
  };

  window.addEventListener(SESSION_INFO_EVENT, handleSessionInfo);
  return () => {
    window.removeEventListener(SESSION_INFO_EVENT, handleSessionInfo);
  };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isDisconnectError = (error) => {
  const message = String(error?.message || error || "").toLowerCase();
  return message.includes("disconnect");
};

const waitForConnected = (infoConnectedRef, timeoutMs = 4000) =>
  new Promise((resolve) => {
    let done = false;
    let unsubscribe = null;
    const cleanup = () => {
      if (typeof unsubscribe !== "function") return;
      const stop = unsubscribe;
      unsubscribe = null;
      stop();
    };
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cleanup();
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish(false);
    }, timeoutMs);

    unsubscribe = onValue(
      infoConnectedRef,
      (snapshot) => {
        if (done || snapshot.val() !== true) return;
        finish(true);
      },
      () => {
        finish(false);
      }
    );

    if (done) {
      cleanup();
    }
  });

const claimActiveSession = async (activeSessionRef, payload, infoConnectedRef) => {
  const connected = await waitForConnected(infoConnectedRef);
  if (!connected) {
    console.warn("singleSession: skipped activeSession transaction (offline/timeout)");
    return false;
  }

  const retryDelays = [0, 200, 600, 1500];
  for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
    if (retryDelays[attempt] > 0) {
      await sleep(retryDelays[attempt]);
    }

    try {
      await runTransaction(activeSessionRef, () => payload);
      return true;
    } catch (error) {
      if (!isDisconnectError(error) || attempt === retryDelays.length - 1) {
        console.warn("singleSession: failed to set activeSession", error);
        return false;
      }

      console.warn(
        `singleSession: activeSession transaction disconnected, retry ${attempt + 1}/${retryDelays.length - 1}`
      );
    }
  }

  return false;
};

export const initSingleSession = async ({ rtdb, tgUserId, onKicked }) => {
  if (!rtdb || !tgUserId) {
    return () => {};
  }

  const uid = String(tgUserId);
  const sessionId = generateUuid();
  const deviceId = getOrCreateDeviceId();
  const activeSessionRef = ref(rtdb, `users/${uid}/activeSession`);
  const presenceRef = ref(rtdb, `presence/${uid}/${sessionId}`);
  const infoConnectedRef = ref(rtdb, ".info/connected");

  const payload = {
    sessionId,
    deviceId,
    updatedAt: Date.now(),
    ua: navigator.userAgent,
    platform: navigator.platform || "unknown",
  };

  publishSessionInfo(payload);

  try {
    await claimActiveSession(activeSessionRef, payload, infoConnectedRef);
  } catch (error) {
    console.warn("singleSession: unexpected init error", error);
  }

  let kicked = false;
  const handleKicked = () => {
    if (kicked) return;
    kicked = true;
    if (typeof onKicked === "function") {
      onKicked({ sessionId, deviceId });
    }
  };

  const unsubscribeActiveSession = onValue(activeSessionRef, (snapshot) => {
    if (kicked) return;
    const data = snapshot.val();
    if (!data || !data.sessionId) return;
    if (data.sessionId !== sessionId) {
      handleKicked();
    }
  });

  const unsubscribePresence = onValue(infoConnectedRef, (snapshot) => {
    if (kicked) return;
    if (snapshot.val() === true) {
      set(presenceRef, {
        deviceId,
        connected: true,
        since: Date.now(),
      }).catch((error) => {
        console.warn("singleSession: failed to set presence", error);
      });
      onDisconnect(presenceRef)
        .remove()
        .catch((error) => {
          console.warn("singleSession: failed to register onDisconnect", error);
        });
    }
  });

  return () => {
    kicked = true;
    unsubscribeActiveSession();
    unsubscribePresence();
    remove(presenceRef).catch(() => {});
    const currentSession = getCurrentSessionInfo();
    if (currentSession?.sessionId === sessionId) {
      publishSessionInfo(null);
    }
  };
};
