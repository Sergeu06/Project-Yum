export const sanitizeForRtdb = (value) => {
  if (value === undefined) {
    return undefined;
  }

  if (Array.isArray(value)) {
    const sanitizedArray = value
      .map((item) => sanitizeForRtdb(item))
      .filter((item) => item !== undefined);
    return sanitizedArray;
  }

  if (value && typeof value === "object") {
    const sanitizedObject = Object.entries(value).reduce((acc, [key, nestedValue]) => {
      const sanitizedValue = sanitizeForRtdb(nestedValue);
      if (sanitizedValue !== undefined) {
        acc[key] = sanitizedValue;
      }
      return acc;
    }, {});

    return sanitizedObject;
  }

  return value;
};

export const safeSet = async (setFn, ref, value) => {
  const sanitizedValue = sanitizeForRtdb(value);
  const payload = sanitizedValue === undefined ? null : sanitizedValue;
  return setFn(ref, payload);
};

export const safeUpdate = async (updateFn, ref, patch) => {
  const sanitizedPatch = sanitizeForRtdb(patch);
  if (!sanitizedPatch || typeof sanitizedPatch !== "object") {
    return null;
  }

  const entries = Object.entries(sanitizedPatch);
  if (entries.length === 0) {
    return null;
  }

  return updateFn(ref, sanitizedPatch);
};

export const startCountdownTransaction = (currentLobby) => {
  if (currentLobby == null) {
    return currentLobby ?? null;
  }

  if (typeof currentLobby.countdown === "number" || currentLobby.status === "started") {
    return currentLobby;
  }

  return {
    ...currentLobby,
    status: "Play",
    countdown: 3,
  };
};

export const tickCountdownTransaction = (currentLobby) => {
  if (currentLobby == null) {
    return currentLobby ?? null;
  }

  if (typeof currentLobby.countdown !== "number") {
    return currentLobby;
  }

  const nextCountdown = Math.max(0, currentLobby.countdown - 1);
  return {
    ...currentLobby,
    countdown: nextCountdown,
  };
};

export const markLobbyStartedTransaction = (currentLobby) => {
  if (currentLobby == null) {
    return currentLobby ?? null;
  }

  if (currentLobby.status === "started") {
    return currentLobby;
  }

  return {
    ...currentLobby,
    status: "started",
  };
};
