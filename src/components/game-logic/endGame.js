// game-logic/endGame.js
import { databaseRef, get, update } from "../firebase";

export async function checkEndGame({ database, lobbyId, uid, opponentUid }) {
  try {
    const playerHpSnap = await get(
      databaseRef(database, `lobbies/${lobbyId}/hp/${uid}`)
    );
    const opponentHpSnap = await get(
      databaseRef(database, `lobbies/${lobbyId}/hp/${opponentUid}`)
    );

    const playerHp = playerHpSnap.val() ?? 0;
    const opponentHp = opponentHpSnap.val() ?? 0;

    if (playerHp <= 0 || opponentHp <= 0) {
      const winner = playerHp > 0 ? uid : opponentUid;
      const loser = playerHp > 0 ? opponentUid : uid;

      await update(databaseRef(database, `lobbies/${lobbyId}`), {
        status: "end",
        winner,
        loser,
        endedAt: Date.now(),
      });
    }
  } catch (err) {
    console.error("[endGame] failed to check end-game state", err);
  }
}
