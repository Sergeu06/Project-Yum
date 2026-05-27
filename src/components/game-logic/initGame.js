// game-logic/initGame.js
import { doc, getDoc, db, database } from "../firebase";
import { setEnergy } from "./energyManager";
import { calculateProfileLevelFromXp } from "../../utils/profileXp";

export default async function initGame(
  uid,
  opponentUid,
  lobbyId,
  privateMatch = null
) {
  try {
    const [snap1, snap2] = await Promise.all([
      getDoc(doc(db, "users", uid)),
      getDoc(doc(db, "users", opponentUid)),
    ]);

    const p1 = snap1.exists() ? snap1.data() : {};
    const p2 = snap2.exists() ? snap2.data() : {};

    const p1Xp = Number(p1.stats?.xp ?? p1.xp) || 0;
    const p2Xp = Number(p2.stats?.xp ?? p2.xp) || 0;
    const p1Lvl = calculateProfileLevelFromXp(p1Xp);
    const p2Lvl = calculateProfileLevelFromXp(p2Xp);

    const calcMaxHp = (lvl) => Math.round(50 + 5 * lvl);

    const player = {
      nickname: p1.nickname || "Игрок 1",
      avatar_url: p1.avatar_url || null,
      lvl: p1Lvl,
      xp: p1Xp,
      hp: calcMaxHp(p1Lvl),
      maxHp: calcMaxHp(p1Lvl),
      hand: [],
      deck: [],
      recipes: 3,
    };

    const opponent = {
      nickname: p2.nickname || "Игрок 2",
      avatar_url: p2.avatar_url || null,
      lvl: p2Lvl,
      xp: p2Xp,
      hp: calcMaxHp(p2Lvl),
      maxHp: calcMaxHp(p2Lvl),
      hand: new Array(4).fill("hidden"),
      deck: [],
      recipes: 3,
    };

    const baseEnergy = Number(privateMatch?.modifiers?.baseEnergy) || 3;

    await Promise.all([
      setEnergy(database, lobbyId, uid, baseEnergy),
      setEnergy(database, lobbyId, opponentUid, baseEnergy),
    ]);

    return { players: { [uid]: player, [opponentUid]: opponent } };
  } catch (e) {
    console.error("[InitGame] failed, fallback to defaults", e);
    const fallback = (lvl = 1) => Math.round(100 * (1.3 * lvl));

    return {
      players: {
        [uid]: {
          nickname: "Игрок 1",
          lvl: 1,
          xp: 0,
          hp: fallback(1),
          maxHp: fallback(1),
          hand: [],
          deck: [],
          recipes: 3,
        },
        [opponentUid]: {
          nickname: "Игрок 2",
          lvl: 1,
          xp: 0,
          hp: fallback(1),
          maxHp: fallback(1),
          hand: [],
          deck: [],
          recipes: 3,
        },
      },
    };
  }
}
