import React, { useEffect, useState } from "react";
import "./playerinfo.css";

function PlayerInfo({
  uid,
  avatarUrl: externalAvatar,
  nickname,
  lvl,
  position,
  fallbackDataUri,
  multiplierLabel,
}) {
  const initials = (nickname || "U").trim().slice(0, 1).toUpperCase();
  const fallbackSvg =
    fallbackDataUri ||
    `data:image/svg+xml;utf8,${encodeURIComponent(`
      <svg xmlns='http://www.w3.org/2000/svg' width='128' height='128'>
        <rect width='100%' height='100%' fill='var(--surface-2)'/>
        <circle cx='64' cy='64' r='62' fill='var(--surface-3)'/>
        <text x='50%' y='54%' dominant-baseline='middle' text-anchor='middle'
              font-family='Inter, Manrope, Rubik, Segoe UI, Roboto, Helvetica Neue, sans-serif' font-size='56' fill='var(--accent-yellow)'>${initials}</text>
      </svg>
    `)}`;

  const [avatarUrl, setAvatarUrl] = useState(externalAvatar || fallbackSvg);

  useEffect(() => {
    if (externalAvatar) {
      setAvatarUrl(externalAvatar);
    } else {
      setAvatarUrl(fallbackSvg);
    }
  }, [externalAvatar, fallbackSvg]);

  return (
    <div className={`info-container ${position}`}>
      <div className={`player-identity player-identity--${position}`}>
        <div className="avatar-wrapper">
          <img
            src={avatarUrl}
            alt="avatar"
            className="player-avatar"
            onError={() => setAvatarUrl(fallbackSvg)}
            draggable={false}
            data-position={position}
          />
          {multiplierLabel && (
            <div
              className={`avatar-multiplier-label avatar-multiplier-${position}`}
            >
              {multiplierLabel}
            </div>
          )}
        </div>
        <div className="player-identity-copy">
          <strong className="player-identity-name">
            {nickname || "Unknown"}
          </strong>
          <span className="player-identity-level">
            LVL {Number(lvl) || 1}
          </span>
        </div>
      </div>
    </div>
  );
}

export default PlayerInfo;
