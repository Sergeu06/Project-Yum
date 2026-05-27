import {
  getCardDamageOverTimeValues,
  getCardTotalDamage,
  getCardTotalDamageMultiplier,
  getCardTotalHeal,
} from "./cardCombatStats";

export function renderCardStats(card) {
  if (!card) return [];

  const stats = [];
  const dotValues = getCardDamageOverTimeValues(card);

  if (card.damage !== undefined) {
    stats.push({
      label: "Урон:",
      value: getCardTotalDamage(card),
      type: "damage",
    });
  }

  if (dotValues.length > 0) {
    stats.push({
      label: "Урон по ходам:",
      value: `(${dotValues.join("-")})`,
      type: "damage_over_time",
    });
  }

  if (card.heal !== undefined) {
    stats.push({
      label: "Лечение:",
      value: getCardTotalHeal(card),
      type: "heal",
    });
  }

  if (card.damage_multiplier !== undefined) {
    const total = getCardTotalDamageMultiplier(card).toFixed(2);
    stats.push({
      label: "Множитель урона:",
      value: `x${total}`,
      type: "damage_multiplier",
    });
  }

  if (card.remove_multiplier) {
    stats.push({
      label: "Удаляет множитель",
      type: "remove_multiplier",
    });
  }

  return stats;
}
