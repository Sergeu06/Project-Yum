import { calculateProfileLevelFromXp } from "./profileXp";

export const ACHIEVEMENTS = [
  {
    id: "arena_wins",
    title: "Победитель арены",
    description: "Побеждайте в дуэлях.",
    getValue: (data) => data.stats?.wins ?? 0,
    levels: [
      { value: 10, label: "10 побед" },
      { value: 50, label: "50 побед" },
      { value: 150, label: "150 побед" },
    ],
  },
  {
    id: "arena_matches",
    title: "Заядлый боец",
    description: "Сыграйте больше дуэлей.",
    getValue: (data) => (data.stats?.wins ?? 0) + (data.stats?.losses ?? 0),
    levels: [
      { value: 20, label: "20 матчей" },
      { value: 100, label: "100 матчей" },
      { value: 300, label: "300 матчей" },
    ],
  },
  {
    id: "raid_veteran",
    title: "Ветеран рейдов",
    description: "Участвуйте в рейдах против боссов.",
    getValue: (data) => data.stats?.raid_count ?? 0,
    levels: [
      { value: 5, label: "5 рейдов" },
      { value: 25, label: "25 рейдов" },
      { value: 80, label: "80 рейдов" },
    ],
  },
  {
    id: "raid_damage",
    title: "Сокрушитель титанов",
    description: "Наносите урон боссам в рейдах.",
    getValue: (data) => data.stats?.total_damage_raid ?? 0,
    levels: [
      { value: 5000, label: "5 000 урона" },
      { value: 25000, label: "25 000 урона" },
      { value: 100000, label: "100 000 урона" },
    ],
  },
  {
    id: "collector",
    title: "Коллекционер",
    description: "Собирайте карты в инвентаре.",
    getValue: (data) => data.cards?.length ?? 0,
    levels: [
      { value: 10, label: "10 карт" },
      { value: 50, label: "50 карт" },
      { value: 120, label: "120 карт" },
    ],
  },
  {
    id: "level_master",
    title: "Мастер уровня",
    description: "Повышайте уровень профиля.",
    getValue: (data) =>
      calculateProfileLevelFromXp(data.stats?.xp ?? data?.xp ?? 0),
    levels: [
      { value: 10, label: "10 уровень" },
      { value: 30, label: "30 уровень" },
      { value: 60, label: "60 уровень" },
    ],
  },
  {
    id: "rich",
    title: "Богач",
    description: "Накопите золото.",
    getValue: (data) => Math.floor(data.balance ?? 0),
    levels: [
      { value: 500, label: "500 золота" },
      { value: 2500, label: "2 500 золота" },
      { value: 10000, label: "10 000 золота" },
    ],
  },
  {
    id: "recipes",
    title: "Алхимик рецептов",
    description: "Собирайте SecretRecipes.",
    getValue: (data) => data.SecretRecipes ?? 0,
    levels: [
      { value: 10, label: "10 рецептов" },
      { value: 50, label: "50 рецептов" },
      { value: 150, label: "150 рецептов" },
    ],
  },
  {
    id: "rating",
    title: "Признанный герой",
    description: "Повышайте рейтинг RI.",
    getValue: (data) => data.stats?.RI ?? 1000,
    levels: [
      { value: 1100, label: "RI 1100" },
      { value: 1250, label: "RI 1250" },
      { value: 1500, label: "RI 1500" },
    ],
  },
  {
    id: "xp_master",
    title: "Опытный стратег",
    description: "Набирайте опыт в боях.",
    getValue: (data) => data.stats?.xp ?? 0,
    levels: [
      { value: 500, label: "500 XP" },
      { value: 2000, label: "2 000 XP" },
      { value: 8000, label: "8 000 XP" },
    ],
  },
];

const getAchievementMaxValue = (achievement, data) => {
  const persisted =
    data?.achievements_max?.[achievement.id] ??
    data?.achievementsMax?.[achievement.id];
  if (persisted !== undefined && persisted !== null) {
    return Number(persisted) || 0;
  }
  return achievement.getValue(data);
};

export const getAchievementProgress = (achievement, data) => {
  const value = achievement.getValue(data || {});
  const maxValue = getAchievementMaxValue(achievement, data || {});
  const achievedLevels = achievement.levels.filter(
    (level) => maxValue >= level.value
  ).length;
  const currentLevels = achievement.levels.filter(
    (level) => value >= level.value
  ).length;
  const nextLevel = achievement.levels[currentLevels] || null;

  return {
    value,
    maxValue,
    achievedLevels,
    maxLevel: achievement.levels.length,
    nextLevel,
  };
};
