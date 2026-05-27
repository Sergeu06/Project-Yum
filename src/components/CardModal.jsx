import React, { useEffect, useRef, useState } from "react";
import { doc, getDoc, updateDoc, databaseRef, set, update } from "./firebase";
import FramedCard from "../utils/FramedCard";
import ViewportOverlayPortal from "./ViewportOverlayPortal";

const coinInlineWrapStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  verticalAlign: "middle",
};

const coinIconStyle = {
  width: "18px",
  height: "18px",
  objectFit: "contain",
  flexShrink: 0,
};

function CoinAmount({ value, strong = false }) {
  const ContentTag = strong ? "strong" : "span";

  return (
    <ContentTag style={coinInlineWrapStyle}>
      <img
        src="/moneta.png"
        alt=""
        aria-hidden="true"
        style={coinIconStyle}
      />
      <span>{value}</span>
    </ContentTag>
  );
}

function CardModal({
  card,
  onClose,
  addNotification,
  playerCards,
  setPlayerCards,
  deck1,
  setDeck1,
  deck2,
  setDeck2,
  uid,
  db,
  database,
}) {
  const [price, setPrice] = useState("");
  const [finalPrice, setFinalPrice] = useState("");
  const [sellerAmount, setSellerAmount] = useState("");
  const [isSellingMode, setIsSellingMode] = useState(false);
  const isListing = useRef(false);
  const isTradeLocked = card?.tradeLocked === true;

  useEffect(() => {
    const normalized = price.replace(",", ".");
    const numeric = parseFloat(normalized);
    if (!Number.isNaN(numeric) && numeric > 0) {
      setFinalPrice(numeric.toFixed(2));
      setSellerAmount((numeric * 0.92).toFixed(2));
    } else {
      setFinalPrice("");
      setSellerAmount("");
    }
  }, [price]);

  const handlePriceChange = (e) => {
    const value = e.target.value.replace(",", ".");
    if (value === "" || /^\d+(\.\d{0,2})?$/.test(value)) {
      setPrice(value);
    }
  };

  const removeCardFromAll = (cardId) => {
    setPlayerCards((prev) => prev.filter((item) => item.id !== cardId));
    setDeck1((prev) => prev.filter((item) => item.id !== cardId));
    setDeck2((prev) => prev.filter((item) => item.id !== cardId));
  };

  const handleConfirmListing = async () => {
    if (isListing.current) return;

    if (!price || Number.isNaN(Number(price)) || parseFloat(price) <= 0) {
      addNotification("Введите корректную цену.", "error");
      return;
    }

    if (!card) {
      addNotification("Карта не выбрана.", "error");
      return;
    }

    if (card.tradeLocked) {
      addNotification("Эту карту нельзя продать или выставить на рынок.", "error");
      return;
    }

    isListing.current = true;

    try {
      const userSnap = await getDoc(doc(db, "users", uid));
      const userData = userSnap.exists() ? userSnap.data() : {};
      const nickname = userData.nickname || "Без имени";

      const marketRef = databaseRef(database, `market/${card.id}`);
      await set(marketRef, {
        price: parseFloat(price),
        sellerName: nickname,
        id: card.id,
        owner: uid,
        name: card.name,
        image_url: card.image_url,
        rarity: card.rarity,
        timestamp: Date.now(),
      });

      const cardRef = databaseRef(database, `cards/${card.id}`);
      await update(cardRef, { sell: true });

      const updatedCards = (userData.cards || []).filter((id) => id !== card.id);
      const updatedPvp = (userData.deck_pvp || []).filter((id) => id !== card.id);
      const updatedRaid = (userData.deck_raid || []).filter((id) => id !== card.id);

      await updateDoc(doc(db, "users", uid), {
        cards: updatedCards,
        deck_pvp: updatedPvp,
        deck_raid: updatedRaid,
      });

      removeCardFromAll(card.id);

      addNotification("Карта выставлена на продажу!", "success");
      setIsSellingMode(false);
      setPrice("");
      setFinalPrice("");
      setSellerAmount("");
      onClose();
    } catch (error) {
      console.error("Ошибка при выставлении карты:", error);
      addNotification("Не удалось выставить карту.", "error");
    } finally {
      isListing.current = false;
    }
  };

  const handleSell = async () => {
    if (card.tradeLocked) {
      addNotification("Эту карту нельзя продать или выставить на рынок.", "error");
      return;
    }

    const shopRef = doc(db, "shop", card.original_id);
    const shopSnap = await getDoc(shopRef);
    if (!shopSnap.exists()) {
      addNotification("Цена для этой карты не найдена.", "error");
      return;
    }

    const originalPrice = shopSnap.data().price;
    const sellPrice = parseFloat((originalPrice * 0.3).toFixed(2));
    const confirmed = window.confirm(
      `\u041f\u0440\u043e\u0434\u0430\u0442\u044c \u043a\u0430\u0440\u0442\u0443 \u0437\u0430 ${sellPrice} \u043c\u043e\u043d\u0435\u0442?`
    );
    if (!confirmed) return;

    try {
      const cardRef = databaseRef(database, `cards/${card.id}`);
      await update(cardRef, { sold: true });

      const userRef = doc(db, "users", uid);
      const userSnap = await getDoc(userRef);
      const userData = userSnap.exists() ? userSnap.data() : {};

      const updatedCards = (userData.cards || []).filter((id) => id !== card.id);
      const updatedPvp = (userData.deck_pvp || []).filter((id) => id !== card.id);
      const updatedRaid = (userData.deck_raid || []).filter((id) => id !== card.id);

      await updateDoc(userRef, {
        cards: updatedCards,
        deck_pvp: updatedPvp,
        deck_raid: updatedRaid,
        balance: parseFloat((userData.balance || 0) + sellPrice),
      });

      removeCardFromAll(card.id);
      addNotification(
        `\u041a\u0430\u0440\u0442\u0430 \u043f\u0440\u043e\u0434\u0430\u043d\u0430 \u0437\u0430 ${sellPrice} \u043c\u043e\u043d\u0435\u0442`,
        "success"
      );
      onClose();
    } catch (error) {
      console.error("Ошибка при продаже карты:", error);
      addNotification("Не удалось продать карту.", "error");
    }
  };

  const renderCardStats = (currentCard) => {
    const stats = [];
    const bonus = currentCard.bonus || {};

    if (currentCard.damage !== undefined) {
      stats.push({
        label: "Урон",
        value: currentCard.damage + (bonus.damage || 0),
        modifier: "damage",
      });
    }

    if (
      Array.isArray(currentCard.damage_over_time) &&
      currentCard.damage_over_time.length > 0
    ) {
      stats.push({
        label: "Урон по ходам",
        value: `(${currentCard.damage_over_time.join("-")})`,
        modifier: "damage_over_time",
      });
    }

    if (currentCard.heal !== undefined) {
      stats.push({
        label: "Лечение",
        value: currentCard.heal + (bonus.heal || 0),
        modifier: "heal",
      });
    }

    if (currentCard.damage_multiplier !== undefined) {
      const total = (
        currentCard.damage_multiplier + (bonus.damage_multiplier || 0)
      ).toFixed(2);
      stats.push({
        label: "Множитель",
        value: `x${total}`,
        modifier: "damage_multiplier",
      });
    }

    if (currentCard.remove_multiplier) {
      stats.push({
        label: "Удаляет множитель",
        value: "Да",
        modifier: "remove_multiplier",
      });
    }

    return stats;
  };

  const renderStatRow = (label, value, modifier = "meta") => (
    <div
      className={`card-description__item card-description__item--${modifier}`}
      key={label}
    >
      <span className="card-description__label">{label}</span>
      <strong className="card-description__value">{value ?? "—"}</strong>
    </div>
  );

  return (
    <ViewportOverlayPortal>
      <div className="overlay" onClick={onClose}>
        <div
          className="overlay-content cp-modal cp-panel"
          onClick={(e) => e.stopPropagation()}
        >
          <FramedCard card={card} size="large" showLevel={true} />

          <div className="card-description">
            {renderStatRow("Float", card.fleet, "meta")}
            {renderStatRow("Энергия", card.value, "energy")}
            {renderStatRow("Шаг прокачки", card.increase, "upgrade")}
            {renderStatRow("Приоритет", card.priority, "priority")}
            {renderCardStats(card).map((stat) => (
              <React.Fragment key={`${stat.label}-${stat.value}`}>
                {renderStatRow(stat.label, stat.value, stat.modifier)}
              </React.Fragment>
            ))}
          </div>

          {!isSellingMode ? (
            <>
              <button
                className="cp-button cp-tap"
                onClick={handleSell}
                disabled={isTradeLocked}
              >
                Продать за 30%
              </button>
              <button
                className="cp-button cp-tap"
                onClick={() => setIsSellingMode(true)}
                disabled={isTradeLocked}
              >
                Выставить на рынок
              </button>
              {isTradeLocked && (
                <div style={{ marginTop: "6px", opacity: 0.9 }}>
                  Эту карту нельзя продать или выставить на рынок.
                </div>
              )}
            </>
          ) : (
            <>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <span style={coinInlineWrapStyle}>
                  <span>{"\u0426\u0435\u043d\u0430"}</span>
                  <img
                    src="/moneta.png"
                    alt=""
                    aria-hidden="true"
                    style={coinIconStyle}
                  />
                </span>
                <input
                  className="cp-input"
                  type="number"
                  value={price}
                  onChange={handlePriceChange}
                  style={{ width: "80px" }}
                  placeholder="0.00"
                />
              </label>

              {finalPrice && (
                <div style={{ marginTop: "6px" }}>
                  {"\u041f\u043e\u0441\u043b\u0435 \u043a\u043e\u043c\u0438\u0441\u0441\u0438\u0438:"}{" "}
                  <CoinAmount value={sellerAmount} strong /> (8%)
                </div>
              )}

              <button
                className="cp-button cp-tap"
                onClick={handleConfirmListing}
                disabled={isListing.current}
              >
                Подтвердить продажу
              </button>

              <button className="cp-button cp-tap" onClick={onClose}>
                Отмена
              </button>
            </>
          )}
        </div>
      </div>
    </ViewportOverlayPortal>
  );
}

export default CardModal;
