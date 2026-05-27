// components/OpponentHand.jsx
import React from "react";
import "./game.css";

function OpponentHand({ count, style, hidden = false }) {
  const backImage = "/CARDB.jpg";

  return (
    <div
      className={`opponent-hand${hidden ? " opponent-hand--hidden" : ""}`}
      style={style}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <img
          key={idx}
          src={backImage}
          alt="card back"
          className="opponent-card-back"
          draggable={false}
        />
      ))}
    </div>
  );
}

export default OpponentHand;
