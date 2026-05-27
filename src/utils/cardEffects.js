import {
  getCardDamageOverTimeValues,
  getCardDotTickDamage,
  getCardTotalDamage,
  getCardTotalDamageMultiplier,
} from "./cardCombatStats";

const RAID_DAMAGE_MULTIPLIER_DURATION = 3;

export function generateId() {
  return Math.random().toString(36).substr(2, 9);
}

export function addDamageMultiplierEffect(
  damageMultiplierEffect,
  newMultiplierValue
) {
  if (damageMultiplierEffect) {
    return {
      ...damageMultiplierEffect,
      multiplier: damageMultiplierEffect.multiplier + newMultiplierValue,
      skipDecay: false,
    };
  }

  return {
    multiplier: newMultiplierValue,
    turnsLeft: RAID_DAMAGE_MULTIPLIER_DURATION,
    skipDecay: true,
    id: generateId(),
  };
}

export function applyDamageMultiplier(card, damageMultiplierEffect) {
  const total = getCardTotalDamageMultiplier(card);

  if (total > 0) {
    return addDamageMultiplierEffect(damageMultiplierEffect, total);
  }

  return damageMultiplierEffect;
}

export function applyDamageOverTime(
  card,
  bossHP,
  dotEffectsQueue,
  damageMultiplierEffect
) {
  const dotValues = getCardDamageOverTimeValues(card);
  if (dotValues.length === 0) {
    return { bossHP, newDotEffectsQueue: dotEffectsQueue };
  }

  const multiplier = damageMultiplierEffect
    ? damageMultiplierEffect.multiplier
    : 1;

  const immediateDamage = getCardDotTickDamage(card, 0);
  const effectiveImmediate = Math.max(
    1,
    Math.round(immediateDamage * multiplier)
  );
  const newBossHP = Math.max(0, bossHP - effectiveImmediate);

  const newDotEffectsQueue = [...dotEffectsQueue];
  const futureDotDamages = dotValues.slice(1);

  futureDotDamages.forEach((damage, i) => {
    if (typeof damage === "number" && damage > 0) {
      newDotEffectsQueue.push({
        damage,
        turnsLeft: i + 1,
        id: generateId(),
      });
    }
  });

  return { bossHP: newBossHP, newDotEffectsQueue };
}

export function applyDamage(card, bossHP, damageMultiplierEffect) {
  const totalDamage = getCardTotalDamage(card);
  if (totalDamage > 0) {
    const multiplier = damageMultiplierEffect
      ? damageMultiplierEffect.multiplier
      : 1;
    const effectiveDamage = Math.max(1, Math.floor(totalDamage * multiplier));
    return Math.max(0, bossHP - effectiveDamage);
  }
  return bossHP;
}

export function processDotEffects(
  bossHP,
  dotEffectsQueue,
  damageMultiplierEffect
) {
  const currentTurnDotDamage = dotEffectsQueue
    .filter((effect) => effect.turnsLeft === 1)
    .reduce((sum, effect) => sum + effect.damage, 0);

  const multiplier = damageMultiplierEffect
    ? damageMultiplierEffect.multiplier
    : 1;

  const effectiveDotDamage = Math.max(
    0,
    Math.round(currentTurnDotDamage * multiplier)
  );

  const newBossHP = Math.max(0, bossHP - effectiveDotDamage);

  const updatedDotEffectsQueue = dotEffectsQueue
    .map((effect) => ({
      ...effect,
      turnsLeft: effect.turnsLeft - 1,
    }))
    .filter((effect) => effect.turnsLeft > 0);

  const updatedDamageMultiplierEffect = damageMultiplierEffect
    ? damageMultiplierEffect.skipDecay
      ? {
          ...damageMultiplierEffect,
          skipDecay: false,
        }
      : damageMultiplierEffect.turnsLeft > 1
      ? {
          ...damageMultiplierEffect,
          turnsLeft: damageMultiplierEffect.turnsLeft - 1,
        }
      : null
    : null;

  return {
    bossHP: newBossHP,
    newDotEffectsQueue: updatedDotEffectsQueue,
    newDamageMultiplierEffect: updatedDamageMultiplierEffect,
    effectiveDotDamage,
    dotDamageThisTurn: effectiveDotDamage,
  };
}

export function drawNextCard(hand, deck) {
  if (deck.length === 0) return { hand, deck };
  const nextCard = deck[0];
  const newDeck = deck.slice(1);
  const newHand = [...hand, nextCard];
  return { hand: newHand, deck: newDeck };
}
