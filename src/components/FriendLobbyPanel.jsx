import React, { useMemo, useState } from "react";
import { buildLobbyDeepLink, buildWebInviteLink } from "../utils/telegramDeepLink";

const MODE_LABELS = {
  CLASSIC: "\u041a\u043b\u0430\u0441\u0441\u0438\u043a\u0430",
  NO_COST: "\u0411\u0435\u0437 \u0441\u0442\u043e\u0438\u043c\u043e\u0441\u0442\u0438",
  DOUBLE_DOT: "\u0414\u0432\u043e\u0439\u043d\u043e\u0439 DoT",
  FAST_TIMER: "\u0411\u044b\u0441\u0442\u0440\u044b\u0439 \u0442\u0430\u0439\u043c\u0435\u0440",
  BIG_ENERGY: "\u0411\u043e\u043b\u044c\u0448\u0430\u044f \u044d\u043d\u0435\u0440\u0433\u0438\u044f",
};

const STATUS_LABELS = {
  open: "\u041e\u0442\u043a\u0440\u044b\u0442\u043e",
  waiting: "\u041e\u0436\u0438\u0434\u0430\u043d\u0438\u0435 \u0438\u0433\u0440\u043e\u043a\u043e\u0432",
  starting: "\u0417\u0430\u043f\u0443\u0441\u043a",
  in_game: "\u0412 \u0438\u0433\u0440\u0435",
  started: "\u0418\u0433\u0440\u0430 \u043d\u0430\u0447\u0430\u043b\u0430\u0441\u044c",
  Play: "\u0418\u0433\u0440\u0430",
};

const MODIFIER_LABELS = {
  noCost: "\u0421\u0442\u043e\u0438\u043c\u043e\u0441\u0442\u044c \u043a\u0430\u0440\u0442",
  dotMultiplier: "\u041c\u043d\u043e\u0436\u0438\u0442\u0435\u043b\u044c DoT",
  turnTimerSeconds: "\u0422\u0430\u0439\u043c\u0435\u0440 \u0445\u043e\u0434\u0430",
  baseEnergy: "\u0411\u0430\u0437\u043e\u0432\u0430\u044f \u044d\u043d\u0435\u0440\u0433\u0438\u044f",
};

const EMPTY_DASH = "\u2014";

function formatSessionLabel(sessionId) {
  if (!sessionId) return `\u0421\u0435\u0441\u0441\u0438\u044f: ${EMPTY_DASH}`;
  if (sessionId.length <= 16) return `\u0421\u0435\u0441\u0441\u0438\u044f: ${sessionId}`;
  return `\u0421\u0435\u0441\u0441\u0438\u044f: ${sessionId.slice(0, 6)}\u2026${sessionId.slice(-6)}`;
}

function formatModifierValue(key, value) {
  if (key === "noCost") {
    return value
      ? "\u0411\u0435\u0437 \u0441\u0442\u043e\u0438\u043c\u043e\u0441\u0442\u0438"
      : "\u0421\u0442\u0430\u043d\u0434\u0430\u0440\u0442\u043d\u0430\u044f";
  }
  if (key === "dotMultiplier") {
    return `x${value}`;
  }
  if (key === "turnTimerSeconds") {
    return `${value} \u0441\u0435\u043a`;
  }
  return String(value);
}

function FriendLobbyPanel({
  uid,
  open,
  onClose,
  lobby,
  lobbyId,
  busy,
  error,
  setError,
  funModes,
  onCreate,
  onJoinByCode,
  onSetReady,
  onSetMode,
  onStart,
  onLeave,
  onCloseLobby,
}) {
  const [joinCode, setJoinCode] = useState("");
  const [copyState, setCopyState] = useState("");

  const players = useMemo(() => lobby?.players || {}, [lobby]);
  const playerEntries = useMemo(
    () =>
      Object.entries(players).sort(
        (a, b) => (a[1]?.joinedAt || 0) - (b[1]?.joinedAt || 0)
      ),
    [players]
  );

  const isHost = lobby?.hostId === uid;
  const selfReady = players?.[uid]?.ready;
  const everyoneReady =
    playerEntries.length >= 2 &&
    playerEntries.every(([, player]) => player?.ready);

  const selectedMode = useMemo(
    () => funModes.find((mode) => mode.id === lobby?.mode) || funModes[0],
    [funModes, lobby?.mode]
  );

  const selectedModeLabel = useMemo(
    () => MODE_LABELS[selectedMode?.id] || selectedMode?.label || EMPTY_DASH,
    [selectedMode]
  );

  const lobbyStatusLabel = useMemo(
    () => STATUS_LABELS[lobby?.status] || lobby?.status || "\u041e\u0436\u0438\u0434\u0430\u043d\u0438\u0435",
    [lobby?.status]
  );

  const modeSettingsEntries = useMemo(() => {
    const modifiers = selectedMode?.modifiers || {};
    if (!modifiers || Object.keys(modifiers).length === 0) {
      return [[
        "\u0411\u0430\u0437\u043e\u0432\u044b\u0435 \u043f\u0440\u0430\u0432\u0438\u043b\u0430",
        "\u0421\u0442\u0430\u043d\u0434\u0430\u0440\u0442\u043d\u044b\u0435",
      ]];
    }

    return Object.entries(modifiers).map(([key, value]) => [
      MODIFIER_LABELS[key] || key,
      formatModifierValue(key, value),
    ]);
  }, [selectedMode]);

  if (!open) return null;

  const inviteCode = lobby?.inviteCode || "";
  const webInviteLink = buildWebInviteLink(uid, lobbyId);
  const deepLink = buildLobbyDeepLink(lobbyId);
  const inviteLink = deepLink || webInviteLink;

  const copyText = async (text, successMessage) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopyState(successMessage);
      setTimeout(() => setCopyState(""), 1800);
    } catch (e) {
      console.error("copy failed", e);
      setCopyState(
        "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c"
      );
    }
  };

  return (
    <div className="friend-lobby-overlay" onClick={onClose}>
      <div className="friend-lobby-panel" onClick={(e) => e.stopPropagation()}>
        <div className="friend-lobby-header">
          <h3>{"\u0421\u0432\u043e\u044f \u0438\u0433\u0440\u0430"}</h3>
          <button className="info-button" onClick={onClose}>
            {"\u00D7"}
          </button>
        </div>

        {!lobby && (
          <div className="friend-lobby-actions">
            <button
              className="cp-button cp-button--primary"
              disabled={busy}
              onClick={onCreate}
            >
              {"\u0421\u043e\u0437\u0434\u0430\u0442\u044c \u043b\u043e\u0431\u0431\u0438"}
            </button>
            <div className="friend-lobby-join-row">
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder={"\u0412\u043e\u0439\u0442\u0438 \u043f\u043e \u043a\u043e\u0434\u0443"}
              />
              <button
                className="cp-button cp-button--secondary"
                disabled={busy || !joinCode.trim()}
                onClick={() => onJoinByCode(joinCode.trim())}
              >
                {"\u0412\u043e\u0439\u0442\u0438"}
              </button>
            </div>
          </div>
        )}

        {lobby && (
          <>
            <div className="friend-lobby-info">
              <h4 className="friend-lobby-info__title">
                {"\u0418\u043d\u0444\u043e\u0440\u043c\u0430\u0446\u0438\u044f \u043b\u043e\u0431\u0431\u0438"}
              </h4>
              <div className="friend-lobby-info__line">
                <span>{"\u0420\u0435\u0436\u0438\u043c"}</span>
                <strong>{"\u0421\u0432\u043e\u044f \u0438\u0433\u0440\u0430"}</strong>
              </div>
              <div className="friend-lobby-info__line">
                <span>{"\u0412\u0430\u0440\u0438\u0430\u043d\u0442"}</span>
                <strong>{selectedModeLabel}</strong>
              </div>
              <div className="friend-lobby-info__line">
                <span>{"\u0421\u0442\u0430\u0442\u0443\u0441"}</span>
                <strong>{lobbyStatusLabel}</strong>
              </div>
              {modeSettingsEntries.map(([key, value]) => (
                <div key={key} className="friend-lobby-info__line">
                  <span>{key}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>

            <div className="friend-lobby-meta">
              <div>
                <strong>{"\u041a\u043e\u0434:"}</strong> {inviteCode || EMPTY_DASH}
              </div>
              <div className="friend-lobby-inline-buttons">
                <button
                  className="cp-button cp-button--secondary"
                  onClick={() =>
                    copyText(
                      inviteCode,
                      "\u041a\u043e\u0434 \u0441\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u043d"
                    )
                  }
                >
                  {"\u0421\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u043a\u043e\u0434"}
                </button>
                <button
                  className="cp-button cp-button--secondary"
                  onClick={() =>
                    copyText(
                      inviteLink,
                      "\u0421\u0441\u044b\u043b\u043a\u0430 \u0441\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u043d\u0430"
                    )
                  }
                >
                  {"\u0421\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u0441\u0441\u044b\u043b\u043a\u0443"}
                </button>
              </div>
              {copyState && <div className="friend-lobby-copy-state">{copyState}</div>}
            </div>

            <div className="friend-lobby-player-list">
              {playerEntries.length === 0 && (
                <div className="friend-lobby-empty">
                  {"\u0414\u0430\u043d\u043d\u044b\u0435 \u0438\u0433\u0440\u043e\u043a\u043e\u0432 \u0437\u0430\u0433\u0440\u0443\u0436\u0430\u044e\u0442\u0441\u044f\u2026"}
                </div>
              )}
              {playerEntries.map(([playerId, player]) => (
                <div key={playerId} className="friend-lobby-player-row">
                  <div className="friend-lobby-player-meta">
                    <span className="friend-lobby-player-name">
                      {player?.name || playerId}
                      {playerId === lobby.hostId ? " (\u0425\u041e\u0421\u0422)" : ""}
                    </span>
                    <span
                      className="friend-lobby-player-session"
                      title={player?.sessionId || ""}
                    >
                      {formatSessionLabel(player?.sessionId)}
                    </span>
                  </div>
                  <span>
                    {player?.ready
                      ? "\u0413\u043e\u0442\u043e\u0432"
                      : "\u041d\u0435 \u0433\u043e\u0442\u043e\u0432"}
                  </span>
                </div>
              ))}
            </div>

            <div className="friend-lobby-footer">
              <button
                className="cp-button cp-button--primary"
                onClick={() => onSetReady(!selfReady)}
              >
                {selfReady
                  ? "\u041d\u0435 \u0433\u043e\u0442\u043e\u0432"
                  : "\u0413\u043e\u0442\u043e\u0432"}
              </button>
              {isHost && (
                <>
                  <select
                    value={lobby.mode || "CLASSIC"}
                    onChange={(e) => onSetMode(e.target.value)}
                    className="friend-lobby-mode-select"
                  >
                    {funModes.map((mode) => (
                      <option key={mode.id} value={mode.id}>
                        {MODE_LABELS[mode.id] || mode.label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="cp-button cp-button--danger"
                    disabled={!everyoneReady || busy}
                    onClick={onStart}
                  >
                    {"\u041d\u0430\u0447\u0430\u0442\u044c"}
                  </button>
                  <button
                    className="cp-button cp-button--secondary"
                    onClick={onCloseLobby}
                  >
                    {"\u0417\u0430\u043a\u0440\u044b\u0442\u044c \u043b\u043e\u0431\u0431\u0438"}
                  </button>
                </>
              )}
              {!isHost && (
                <button className="cp-button cp-button--secondary" onClick={onLeave}>
                  {"\u041f\u043e\u043a\u0438\u043d\u0443\u0442\u044c \u043b\u043e\u0431\u0431\u0438"}
                </button>
              )}
            </div>
          </>
        )}

        {error && (
          <div className="friend-lobby-error" onClick={() => setError("")}>
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

export default FriendLobbyPanel;
