import React from "react";

const LABELS = {
  float: "Float",
  energy: "\u042d\u043d\u0435\u0440\u0433\u0438\u044f",
  upgrade: "\u0428\u0430\u0433 \u043f\u0440\u043e\u043a\u0430\u0447\u043a\u0438",
  priority: "\u041f\u0440\u0438\u043e\u0440\u0438\u0442\u0435\u0442",
  rarity: "\u0420\u0435\u0434\u043a\u043e\u0441\u0442\u044c",
  level: "\u0423\u0440\u043e\u0432\u0435\u043d\u044c",
  damage: "\u0423\u0440\u043e\u043d",
  damageOverTime: "\u0423\u0440\u043e\u043d \u043f\u043e \u0445\u043e\u0434\u0430\u043c",
  heal: "\u041b\u0435\u0447\u0435\u043d\u0438\u0435",
  multiplier: "\u041c\u043d\u043e\u0436\u0438\u0442\u0435\u043b\u044c",
  removeMultiplier: "\u0423\u0434\u0430\u043b\u044f\u0435\u0442 \u043c\u043d\u043e\u0436\u0438\u0442\u0435\u043b\u044c",
  yes: "\u0414\u0430",
};

const RARITY_LABELS = {
  common: "\u041e\u0431\u044b\u0447\u043d\u0430\u044f",
  rare: "\u0420\u0435\u0434\u043a\u0430\u044f",
  epic: "\u042d\u043f\u0438\u0447\u0435\u0441\u043a\u0430\u044f",
  legendary: "\u041b\u0435\u0433\u0435\u043d\u0434\u0430\u0440\u043d\u0430\u044f",
};

const isDefined = (value) => value !== undefined && value !== null && value !== "";

const pickFirstDefined = (...values) => values.find(isDefined);

const toNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const sumWithBonus = (baseValue, bonusValue = 0) => {
  const base = toNumber(baseValue);
  if (base === null) return baseValue;

  const bonus = toNumber(bonusValue);
  return base + (bonus ?? 0);
};

const formatMultiplier = (baseValue, bonusValue = 0) => {
  const total = sumWithBonus(baseValue, bonusValue);
  const numeric = toNumber(total);

  if (numeric === null) {
    return isDefined(total) ? `x${total}` : undefined;
  }

  return `x${numeric.toFixed(2)}`;
};

const formatTitleCase = (value) => {
  const normalized = `${value}`.trim();
  if (!normalized) return undefined;

  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
};

const formatRarity = (value) => {
  if (!isDefined(value)) return undefined;

  const normalized = `${value}`.trim();
  const mapped = RARITY_LABELS[normalized.toLowerCase()];
  return mapped || formatTitleCase(normalized);
};

export const buildCardStatRows = (card, options = {}) => {
  if (!card) return [];

  const {
    includeFloat = false,
    includeEnergy = true,
    includeUpgrade = true,
    includePriority = true,
    includeRarity = false,
    includeLevel = false,
  } = options;

  const rows = [];
  const bonus = card.bonus || {};

  if (includeFloat) {
    rows.push({
      label: LABELS.float,
      value: card.fleet,
      modifier: "meta",
    });
  }

  if (includeEnergy) {
    rows.push({
      label: LABELS.energy,
      value: pickFirstDefined(card.value, card.energy),
      modifier: "energy",
    });
  }

  if (includeUpgrade) {
    rows.push({
      label: LABELS.upgrade,
      value: pickFirstDefined(card.increase, card.upgrade_step),
      modifier: "upgrade",
    });
  }

  if (includePriority) {
    rows.push({
      label: LABELS.priority,
      value: card.priority,
      modifier: "priority",
    });
  }

  if (includeRarity) {
    rows.push({
      label: LABELS.rarity,
      value: formatRarity(card.rarity),
      modifier: "meta",
    });
  }

  if (includeLevel) {
    rows.push({
      label: LABELS.level,
      value: pickFirstDefined(card.lvl, card.level),
      modifier: "meta",
    });
  }

  if (card.damage !== undefined) {
    rows.push({
      label: LABELS.damage,
      value: sumWithBonus(card.damage, bonus.damage),
      modifier: "damage",
    });
  }

  if (
    Array.isArray(card.damage_over_time) &&
    card.damage_over_time.length > 0
  ) {
    rows.push({
      label: LABELS.damageOverTime,
      value: `(${card.damage_over_time.join("-")})`,
      modifier: "damage_over_time",
    });
  }

  if (card.heal !== undefined) {
    rows.push({
      label: LABELS.heal,
      value: sumWithBonus(card.heal, bonus.heal),
      modifier: "heal",
    });
  }

  if (card.damage_multiplier !== undefined) {
    rows.push({
      label: LABELS.multiplier,
      value: formatMultiplier(card.damage_multiplier, bonus.damage_multiplier),
      modifier: "damage_multiplier",
    });
  }

  if (card.remove_multiplier) {
    rows.push({
      label: LABELS.removeMultiplier,
      value: LABELS.yes,
      modifier: "remove_multiplier",
    });
  }

  return rows;
};

function CardStatsPanel({ card, options }) {
  const rows = buildCardStatRows(card, options);

  if (rows.length === 0) return null;

  return (
    <div className="card-description">
      {rows.map((row) => (
        <div
          className={`card-description__item card-description__item--${row.modifier}`}
          key={`${row.label}-${String(row.value ?? "empty")}`}
        >
          <span className="card-description__label">{row.label}</span>
          <strong className="card-description__value">{row.value ?? "\u2014"}</strong>
        </div>
      ))}
    </div>
  );
}

export default CardStatsPanel;
