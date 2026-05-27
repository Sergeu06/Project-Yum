import { buildPvpRewardBreakdown, calculateRiReward } from "./pvpRewards";

describe("pvp reward calculations", () => {
  test("win includes positive rewards and ri", () => {
    const rewards = buildPvpRewardBreakdown({
      isWin: true,
      isDisconnectLoss: false,
      isTechnicalResult: false,
      playerPower: 100,
      opponentPower: 120,
      roundsPlayed: 9,
    });

    expect(rewards.coins.total).toBe(250);
    expect(rewards.xp.total).toBe(100);
    expect(rewards.ri).toBeGreaterThan(0);
  });

  test("technical win uses reduced rewards", () => {
    const rewards = buildPvpRewardBreakdown({
      isWin: true,
      isDisconnectLoss: false,
      isTechnicalResult: true,
      playerPower: 100,
      opponentPower: 120,
      roundsPlayed: 3,
    });

    expect(rewards.coins.total).toBe(75);
    expect(rewards.xp.total).toBe(20);
    expect(rewards.ri).toBeGreaterThan(0);
  });

  test("technical loss returns zero rewards and negative ri", () => {
    const rewards = buildPvpRewardBreakdown({
      isWin: false,
      isDisconnectLoss: true,
      isTechnicalResult: true,
      playerPower: 100,
      opponentPower: 200,
      roundsPlayed: 2,
    });

    expect(rewards.coins.total).toBe(0);
    expect(rewards.xp.total).toBe(0);
    expect(rewards.ri).toBe(-25);
  });

  test("ri calculation never returns NaN for bad input", () => {
    const ri = calculateRiReward({
      isWin: false,
      playerPower: undefined,
      opponentPower: null,
      roundsPlayed: "oops",
    });

    expect(Number.isFinite(ri)).toBe(true);
  });
});
