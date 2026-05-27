export const BASE_RI = 1000;
export const STEP_SIZE = 100;

export const RANK_STEPS = [
  "Бронза III",
  "Бронза II",
  "Бронза I",
  "Серебро III",
  "Серебро II",
  "Серебро I",
  "Золото III",
  "Золото II",
  "Золото I",
  "Платина III",
  "Платина II",
  "Платина I",
  "Алмаз III",
  "Алмаз II",
  "Алмаз I",
];

export const TOP_RANK = "Мастер";
export const TOP_RANK_RI = BASE_RI + RANK_STEPS.length * STEP_SIZE;

const normalizeRi = (ri) => {
  const value = Number(ri);
  if (!Number.isFinite(value)) return BASE_RI;
  return Math.max(0, Math.floor(value));
};

export const isTopRank = (ri) => normalizeRi(ri) >= TOP_RANK_RI;

export const getRankTitle = (ri) => {
  const riValue = normalizeRi(ri);

  if (riValue >= TOP_RANK_RI) {
    return TOP_RANK;
  }

  const rawIndex = Math.floor((riValue - BASE_RI) / STEP_SIZE);
  const clampedIndex = Math.min(Math.max(rawIndex, 0), RANK_STEPS.length - 1);
  return RANK_STEPS[clampedIndex];
};

export const getRankProgress = (ri) => {
  const riValue = normalizeRi(ri);

  if (isTopRank(riValue)) {
    return {
      isTopRank: true,
      current: riValue,
      total: null,
      percent: null,
    };
  }

  const current = ((riValue - BASE_RI) % STEP_SIZE + STEP_SIZE) % STEP_SIZE;

  return {
    isTopRank: false,
    current,
    total: STEP_SIZE,
    percent: (current / STEP_SIZE) * 100,
  };
};

export const getRankLadder = () => [
  ...RANK_STEPS.map((title, index) => {
    const minRi = BASE_RI + index * STEP_SIZE;
    const maxRi = minRi + STEP_SIZE - 1;
    return {
      key: `${title}-${minRi}`,
      title,
      minRi,
      maxRi,
      isTopRank: false,
    };
  }),
  {
    key: `${TOP_RANK}-${TOP_RANK_RI}`,
    title: TOP_RANK,
    minRi: TOP_RANK_RI,
    maxRi: null,
    isTopRank: true,
  },
];
