// game-logic/endTurn.js
import { databaseRef, set, database } from "../firebase";

export default async function endTurn(uid, lobbyId) {
  const path = `lobbies/${lobbyId}/turns/${uid}`;

  try {
    await set(databaseRef(database, path), true);
  } catch (e) {
    console.error("[endTurn] failed:", path, e);
    throw e;
  }
}
