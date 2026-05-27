const BOT_USERNAME = (process.env.REACT_APP_TG_BOT_USERNAME || "").trim().replace(/^@/, "");
const APP_SHORT_NAME = (process.env.REACT_APP_TG_APP_SHORT_NAME || "").trim();

export function buildLobbyDeepLink(lobbyId) {
  const normalizedLobbyId = (lobbyId || "").toString().trim();
  if (!normalizedLobbyId || !BOT_USERNAME) return "";

  const payload = encodeURIComponent(normalizedLobbyId);
  if (APP_SHORT_NAME) {
    return `https://t.me/${BOT_USERNAME}/${APP_SHORT_NAME}?startapp=${payload}`;
  }

  return `https://t.me/${BOT_USERNAME}?startapp=${payload}`;
}

export function buildWebInviteLink(uid, lobbyId) {
  if (!lobbyId) return "";
  return `${window.location.origin}/fight?start=${uid}&invite=${encodeURIComponent(lobbyId)}`;
}
