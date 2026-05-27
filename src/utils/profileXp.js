export const PROFILE_LEVEL_XP_STEP = 100;

export function normalizeProfileXp(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return Math.floor(numeric);
}

export function getProfileXpForNextLevel(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  return (safeLevel + 1) * PROFILE_LEVEL_XP_STEP;
}

export function getProfileLevelStartXp(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  let total = 0;

  for (let currentLevel = 1; currentLevel < safeLevel; currentLevel += 1) {
    total += getProfileXpForNextLevel(currentLevel);
  }

  return total;
}

export function calculateProfileLevelFromXp(totalXp) {
  let remainingXp = normalizeProfileXp(totalXp);
  let level = 1;
  let nextLevelXp = getProfileXpForNextLevel(level);

  while (remainingXp >= nextLevelXp) {
    remainingXp -= nextLevelXp;
    level += 1;
    nextLevelXp = getProfileXpForNextLevel(level);
  }

  return level;
}

export function getProfileLevelProgress(totalXp) {
  const normalizedXp = normalizeProfileXp(totalXp);
  let xpIntoLevel = normalizedXp;
  let level = 1;
  let currentLevelStartXp = 0;
  let nextLevelXp = getProfileXpForNextLevel(level);

  while (xpIntoLevel >= nextLevelXp) {
    xpIntoLevel -= nextLevelXp;
    currentLevelStartXp += nextLevelXp;
    level += 1;
    nextLevelXp = getProfileXpForNextLevel(level);
  }

  const progress = nextLevelXp > 0 ? xpIntoLevel / nextLevelXp : 0;

  return {
    level,
    totalXp: normalizedXp,
    currentLevelStartXp,
    currentLevelXp: xpIntoLevel,
    xpForNextLevel: nextLevelXp,
    nextLevelTotalXp: currentLevelStartXp + nextLevelXp,
    progress,
    progressPercent: Math.max(0, Math.min(100, progress * 100)),
  };
}

export function getNormalizedProfileStats(stats = {}, fallbackXp = 0) {
  const xp = normalizeProfileXp(stats?.xp ?? fallbackXp);
  return {
    ...(stats || {}),
    xp,
    lvl: calculateProfileLevelFromXp(xp),
  };
}

export function normalizeUserProfileData(userData = {}) {
  const xpSource = userData?.stats?.xp ?? userData?.xp ?? 0;
  return {
    ...(userData || {}),
    stats: getNormalizedProfileStats(userData?.stats || {}, xpSource),
  };
}
