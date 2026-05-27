import { sanitizeForRtdb } from "./rtdb";

function toFiniteNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function normalizeDotValues(values) {
  if (!Array.isArray(values)) return [];
  return values.map((value) => toFiniteNumber(value));
}

function normalizeBonusPayload(bonus) {
  if (!bonus || typeof bonus !== "object") return {};

  const normalizedBonus = { ...bonus };

  if ("damage" in normalizedBonus) {
    normalizedBonus.damage = toFiniteNumber(normalizedBonus.damage);
  }
  if ("heal" in normalizedBonus) {
    normalizedBonus.heal = toFiniteNumber(normalizedBonus.heal);
  }
  if ("damage_multiplier" in normalizedBonus) {
    normalizedBonus.damage_multiplier = toFiniteNumber(
      normalizedBonus.damage_multiplier
    );
  }
  if ("damage_over_time" in normalizedBonus) {
    normalizedBonus.damage_over_time = Array.isArray(normalizedBonus.damage_over_time)
      ? normalizeDotValues(normalizedBonus.damage_over_time)
      : toFiniteNumber(normalizedBonus.damage_over_time);
  }

  return normalizedBonus;
}

function getDotBonusValue(dotBonus, turnIndex) {
  if (Array.isArray(dotBonus)) {
    return toFiniteNumber(dotBonus[turnIndex]);
  }
  return toFiniteNumber(dotBonus);
}

export function getCardBonusNumber(card, key) {
  if (!card || typeof card !== "object") return 0;
  if (!card.bonus || typeof card.bonus !== "object") return 0;
  return toFiniteNumber(card.bonus[key]);
}

export function getCardTotalDamage(card) {
  const baseDamage =
    card && card.damage !== undefined
      ? card.damage
      : card && card.attack !== undefined
      ? card.attack
      : 0;
  return toFiniteNumber(baseDamage) + getCardBonusNumber(card, "damage");
}

export function getCardTotalHeal(card) {
  return toFiniteNumber(card?.heal) + getCardBonusNumber(card, "heal");
}

export function getCardTotalDamageMultiplier(card) {
  return (
    toFiniteNumber(card?.damage_multiplier) +
    getCardBonusNumber(card, "damage_multiplier")
  );
}

export function getCardDotTickDamage(card, turnIndex = 0) {
  if (!Array.isArray(card?.damage_over_time)) return 0;
  const baseTick = toFiniteNumber(card.damage_over_time[turnIndex]);
  const dotBonus = getDotBonusValue(card?.bonus?.damage_over_time, turnIndex);
  return baseTick + dotBonus;
}

export function getCardDamageOverTimeValues(card) {
  if (!Array.isArray(card?.damage_over_time)) return [];
  return card.damage_over_time.map((_, index) =>
    getCardDotTickDamage(card, index)
  );
}

export function normalizeCombatCardRuntime(card, fallbackId = null) {
  const normalized = card && typeof card === "object" ? { ...card } : {};
  const id = normalized.id ?? fallbackId;
  return sanitizeForRtdb({
    ...normalized,
    id,
    damage:
      normalized.damage !== undefined
        ? toFiniteNumber(normalized.damage)
        : normalized.damage,
    attack:
      normalized.attack !== undefined
        ? toFiniteNumber(normalized.attack)
        : normalized.attack,
    heal:
      normalized.heal !== undefined ? toFiniteNumber(normalized.heal) : normalized.heal,
    damage_multiplier:
      normalized.damage_multiplier !== undefined
        ? toFiniteNumber(normalized.damage_multiplier)
        : normalized.damage_multiplier,
    damage_over_time: Array.isArray(normalized.damage_over_time)
      ? normalizeDotValues(normalized.damage_over_time)
      : normalized.damage_over_time,
    lvl: toFiniteNumber(normalized.lvl) || 1,
    bonus: normalizeBonusPayload(normalized.bonus),
  });
}
