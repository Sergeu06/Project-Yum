import {
  FightStatus,
  LobbyStatus,
  PreFightStatus,
  getIntroText,
} from "./introStatus";

describe("getIntroText", () => {
  it("returns fight text with highest priority", () => {
    expect(
      getIntroText({
        fightStatus: FightStatus.FIGHT,
        preFightStatus: PreFightStatus.SHOW_PLAYER_ONE_READY,
        lobbyStatus: LobbyStatus.COUNTDOWN_RUNNING,
      })
    ).toBe("Бой!");
  });

  it("returns pre-fight text over lobby text", () => {
    expect(
      getIntroText({
        preFightStatus: PreFightStatus.SHOW_PLAYER_TWO_READY,
        lobbyStatus: LobbyStatus.COUNTDOWN_RUNNING,
      })
    ).toBe("Соперник на месте");
  });

  it("supports legacy intro keys for backward compatibility", () => {
    expect(getIntroText({ legacyIntroStage: "player1" })).toBe("Первый игрок готов");
  });

  it("returns lobby countdown copy for lobby domain", () => {
    expect(getIntroText({ lobbyStatus: LobbyStatus.COUNTDOWN_RUNNING })).toBe(
      "Матч начинается"
    );
  });

  it("uses non-final copy during match preparation", () => {
    expect(getIntroText({ lobbyStatus: LobbyStatus.MATCH_FOUND })).toBe(
      "Соперник найден"
    );
    expect(
      getIntroText({
        preFightStatus: PreFightStatus.SHOW_MATCHUP_CONFIRMED,
      })
    ).toBe("Состав подтверждён");
  });

  it("uses raid fallback when no statuses are provided", () => {
    expect(getIntroText({ mode: "raid" })).toBe("Рейд начинается");
  });
});
