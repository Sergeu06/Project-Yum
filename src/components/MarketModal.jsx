import React, { useEffect, useState } from "react";
import FramedCard from "../utils/FramedCard";
import CardStatsPanel from "./CardStatsPanel";
import ViewportOverlayPortal from "./ViewportOverlayPortal";

function MarketModal({
  card,
  onClose,
  onPurchase,
  onRemove,
  onUpdatePrice,
  actionInProgress,
  currentUid,
}) {
  const [isEditingPrice, setIsEditingPrice] = useState(false);
  const [priceDraft, setPriceDraft] = useState("");

  const { cardDetails, price, sellerName, sellerUid } = card || {};
  const isOwnListing =
    Boolean(card && currentUid) &&
    (sellerUid === currentUid || cardDetails?.owner === currentUid);

  useEffect(() => {
    setIsEditingPrice(false);
    setPriceDraft(price != null ? String(price) : "");
  }, [card, price]);

  if (!card) return null;

  const handleSavePrice = async () => {
    const wasUpdated = await onUpdatePrice?.(priceDraft);
    if (wasUpdated) {
      setIsEditingPrice(false);
    }
  };

  return (
    <ViewportOverlayPortal>
      <div className="modal" onClick={onClose}>
        <div
          className="overlay-content cp-modal cp-panel market-modal__content"
          onClick={(event) => event.stopPropagation()}
        >
          <FramedCard card={cardDetails} size="large" showLevel={true} />

          <CardStatsPanel
            card={cardDetails}
            options={{
              includeFloat: true,
              includeRarity: true,
              includeLevel: true,
            }}
          />

          <div className="market-modal__summary">
            <div className="price-row market-modal__price">
              <span>
                {"\u0426\u0435\u043d\u0430:"} {price}
              </span>
              <img src="/moneta.png" alt="coin" />
            </div>
            <div className="market-modal__seller">
              {"\u041f\u0440\u043e\u0434\u0430\u0432\u0435\u0446:"}{" "}
              {sellerName || "\u041d\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043d\u044b\u0439"}
            </div>
          </div>

          <div className="market-modal__actions">
            {isOwnListing ? (
              <>
                {isEditingPrice ? (
                  <>
                    <label className="market-modal__price-editor">
                      <span className="market-modal__price-editor-label">
                        Новая цена
                      </span>
                      <input
                        className="market-modal__price-input allow-native-selection"
                        type="text"
                        inputMode="decimal"
                        value={priceDraft}
                        onChange={(event) => setPriceDraft(event.target.value)}
                        placeholder="0"
                      />
                    </label>

                    <div className="market-modal__action-row">
                      <button
                        className="cp-button cp-tap"
                        onClick={handleSavePrice}
                        disabled={actionInProgress}
                      >
                        {actionInProgress
                          ? "Сохранение..."
                          : "Сохранить цену"}
                      </button>
                      <button
                        className="cp-button cp-button--secondary cp-tap"
                        onClick={() => {
                          setIsEditingPrice(false);
                          setPriceDraft(price != null ? String(price) : "");
                        }}
                        disabled={actionInProgress}
                      >
                        Отмена
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      className="cp-button cp-tap"
                      onClick={() => setIsEditingPrice(true)}
                      disabled={actionInProgress}
                    >
                      Изменить цену
                    </button>
                    <button
                      className="cp-button cp-tap"
                      onClick={onRemove}
                      disabled={actionInProgress}
                    >
                      {actionInProgress
                        ? "\u0421\u043d\u044f\u0442\u0438\u0435..."
                        : "\u0421\u043d\u044f\u0442\u044c \u0441 \u043f\u0440\u043e\u0434\u0430\u0436\u0438"}
                    </button>
                  </>
                )}
              </>
            ) : (
              <button
                className="cp-button cp-tap"
                onClick={onPurchase}
                disabled={actionInProgress}
              >
                {actionInProgress
                  ? "\u041f\u043e\u043a\u0443\u043f\u043a\u0430..."
                  : "\u041a\u0443\u043f\u0438\u0442\u044c"}
              </button>
            )}

            <button
              className="cp-button cp-button--secondary cp-tap"
              onClick={onClose}
            >
              {"\u0417\u0430\u043a\u0440\u044b\u0442\u044c"}
            </button>
          </div>
        </div>
      </div>
    </ViewportOverlayPortal>
  );
}

export default MarketModal;
