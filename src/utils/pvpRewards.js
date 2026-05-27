const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const toSafeNumber = (value, fallback = 0) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

export const calculateRiReward = ({ isWin, playerPower, opponentPower, roundsPlayed }) => {
  const safePlayerPower = Math.max(0, toSafeNumber(playerPower));
  const safeOpponentPower = Math.max(0, toSafeNumber(opponentPower));
  const safeRounds = Math.max(1, toSafeNumber(roundsPlayed, 1));
  const maxRounds = 15;
  const denominator = safePlayerPower + safeOpponentPower || 1;

  if (isWin) {
    const score =
      10 + 20 * (safeOpponentPower / denominator) + 10 * (safeRounds / maxRounds);
    return Math.round(clamp(score, 0, 30));
  }

  const score =
    10 + 10 * (safePlayerPower / denominator) + 5 * (safeRounds / maxRounds);
  return -Math.round(clamp(score, 10, 30));
};

export const buildPvpRewardBreakdown = ({
  isWin,
  isDisconnectLoss,
  isTechnicalResult = false,
  playerPower,
  opponentPower,
  roundsPlayed,
}) => {
  const isTechnicalWin = isWin && isTechnicalResult;
  const isTechnicalLoss = !isWin && (isTechnicalResult || isDisconnectLoss);
  const baseCoins = isTechnicalWin ? 75 : isWin ? 200 : 100;
  const baseXp = isTechnicalWin ? 20 : isWin ? 80 : 40;
  const bonusCoins = isTechnicalWin ? 0 : 50;
  const bonusXp = isTechnicalWin ? 0 : isWin ? 20 : 10;

  const totalCoins = isTechnicalLoss ? 0 : Math.max(0, baseCoins + bonusCoins);
  const totalXp = isTechnicalLoss ? 0 : Math.max(0, baseXp + bonusXp);

  const ri = isTechnicalLoss
    ? -25
    : calculateRiReward({ isWin, playerPower, opponentPower, roundsPlayed });

  return {
    coins: {
      base: isTechnicalLoss ? 0 : baseCoins,
      bonus: isTechnicalLoss ? 0 : bonusCoins,
      total: totalCoins,
    },
    xp: {
      base: isTechnicalLoss ? 0 : baseXp,
      bonus: isTechnicalLoss ? 0 : bonusXp,
      total: totalXp,
    },
    ri,
  };
};
