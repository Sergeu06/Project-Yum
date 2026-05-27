/**
 * Этапы лобби/матчмейкинга до запуска предбоевой интро-последовательности.
 * Все значения — в SCREAMING_SNAKE_CASE для единообразия.
 */
export const LobbyStatus = Object.freeze({
  /** Ожидаем готовность/поиск от локального игрока. */
  WAITING_FOR_SELF_READY: "WAITING_FOR_SELF_READY",
  /** Матч найден и игрок помещён в лобби. */
  MATCH_FOUND: "MATCH_FOUND",
  /** Локальный игрок в лобби, ждём второго игрока. */
  WAITING_FOR_OPPONENT: "WAITING_FOR_OPPONENT",
  /** Оба игрока в лобби, можно запускать стартовый отсчёт. */
  BOTH_PRESENT: "BOTH_PRESENT",
  /** Идёт серверный countdown (3..2..1) перед intro-этапами. */
  COUNTDOWN_RUNNING: "COUNTDOWN_RUNNING",
});

/**
 * Этапы предбоевой intro-последовательности (после countdown=0, до начала боя).
 */
export const PreFightStatus = Object.freeze({
  /** Первый игрок подтверждён и показывается первым слайдом. */
  SHOW_PLAYER_ONE_READY: "SHOW_PLAYER_ONE_READY",
  /** Слайд с подтверждением завершения матчмейкинга. */
  SHOW_MATCHUP_CONFIRMED: "SHOW_MATCHUP_CONFIRMED",
  /** Второй игрок подтверждён и показывается третьим слайдом. */
  SHOW_PLAYER_TWO_READY: "SHOW_PLAYER_TWO_READY",
  /** Финальный слайд intro перед входом в бой. */
  SHOW_MATCH_STARTING: "SHOW_MATCH_STARTING",
});

/**
 * Этапы внутри боя.
 */
export const FightStatus = Object.freeze({
  /** Команда перед стартом раунда. */
  READY: "READY",
  /** Сигнал к началу боя. */
  FIGHT: "FIGHT",
});

export const LOBBY_COPY = Object.freeze({
  [LobbyStatus.WAITING_FOR_SELF_READY]: "Подготовка матча",
  [LobbyStatus.MATCH_FOUND]: "Соперник найден",
  [LobbyStatus.WAITING_FOR_OPPONENT]: "Ожидание соперника",
  [LobbyStatus.BOTH_PRESENT]: "Игроки готовы",
  [LobbyStatus.COUNTDOWN_RUNNING]: "Матч начинается",
});

export const PREFIGHT_COPY = Object.freeze({
  [PreFightStatus.SHOW_PLAYER_ONE_READY]: "Первый игрок готов",
  [PreFightStatus.SHOW_MATCHUP_CONFIRMED]: "Состав подтверждён",
  [PreFightStatus.SHOW_PLAYER_TWO_READY]: "Соперник на месте",
  [PreFightStatus.SHOW_MATCH_STARTING]: "Матч начинается",
});

export const FIGHT_COPY = Object.freeze({
  [FightStatus.READY]: "Готовьтесь",
  [FightStatus.FIGHT]: "Бой!",
});

/**
 * Карта совместимости со старыми ключами, чтобы не ломать текущие вызовы.
 */
const LEGACY_INTRO_TO_PREFIGHT = Object.freeze({
  player1: PreFightStatus.SHOW_PLAYER_ONE_READY,
  vs: PreFightStatus.SHOW_MATCHUP_CONFIRMED,
  player2: PreFightStatus.SHOW_PLAYER_TWO_READY,
  countdown: PreFightStatus.SHOW_MATCH_STARTING,
});

/**
 * @typedef {Object} IntroTextState
 * @property {string | null | undefined} [lobbyStatus]
 * @property {string | null | undefined} [preFightStatus]
 * @property {string | null | undefined} [fightStatus]
 * @property {string | null | undefined} [legacyIntroStage]
 * @property {"pvp" | "raid" | string} [mode]
 */

/**
 * Таблица приоритетов отображения статусов:
 * 1) FIGHT      — если идёт бой, показываем боевой статус.
 * 2) PREFIGHT   — если идёт intro-последовательность перед боем.
 * 3) LOBBY      — если матч ещё в лобби/матчмейкинге.
 * 4) FALLBACK   — если статусы не определены.
 *
 * @param {IntroTextState} state
 * @returns {string}
 */
export function getIntroText(state = {}) {
  const { fightStatus, preFightStatus, lobbyStatus, legacyIntroStage, mode = "pvp" } = state;

  if (fightStatus && FIGHT_COPY[fightStatus]) {
    return FIGHT_COPY[fightStatus];
  }

  const resolvedPreFightStatus =
    preFightStatus || (legacyIntroStage ? LEGACY_INTRO_TO_PREFIGHT[legacyIntroStage] : null);

  if (resolvedPreFightStatus && PREFIGHT_COPY[resolvedPreFightStatus]) {
    return PREFIGHT_COPY[resolvedPreFightStatus];
  }

  if (lobbyStatus && LOBBY_COPY[lobbyStatus]) {
    return LOBBY_COPY[lobbyStatus];
  }

  return mode === "raid" ? "Рейд начинается" : "Матч начинается";
}
