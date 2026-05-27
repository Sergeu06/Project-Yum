import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  doc,
  getDoc,
  updateDoc,
  deleteField,
  get as dbGet,
  databaseRef,
  retryRequest,
  db,
  database,
} from "./firebase";
import "./Collection.css";
import EditFloatingButton from "./EditFloatingButton";
import FramedCard from "../utils/FramedCard";
import CardModal from "./CardModal";
import { Select, MenuItem } from "@mui/material";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import StarIcon from "@mui/icons-material/Star";
import FlashOnIcon from "@mui/icons-material/FlashOn";
import { DAILY_TASK_IDS, completeDailyTask } from "../utils/dailyTasks";

function Collection({ uid }) {
  const [playerCards, setPlayerCards] = useState([]);
  const [sortCriterion, setSortCriterion] = useState("rarity");
  const [sortDirection, setSortDirection] = useState("desc");
  const [deck1, setDeck1] = useState([]);
  const [deck2, setDeck2] = useState([]);
  const [activeDeck, setActiveDeck] = useState(1);
  const [selectedCard, setSelectedCard] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);

  const isAddingToDeck = useRef(false);
  const isRemovingFromDeck = useRef(false);
  const [showDeckHint, setShowDeckHint] = useState(false);
  const deckRef = useRef(null);

  const MIN_PVP_DECK_SIZE = 10;
  const MIN_RAID_DECK_SIZE = 7;
  const MAX_DECK_SIZE = 20;

  const getMinDeckSize = () =>
    activeDeck === 1 ? MIN_PVP_DECK_SIZE : MIN_RAID_DECK_SIZE;

  useEffect(() => {
    const savedDeck = localStorage.getItem("collection_activeDeck");
    if (savedDeck === "1" || savedDeck === "2")
      setActiveDeck(Number(savedDeck));
  }, []);

  useEffect(() => {
    localStorage.setItem("collection_activeDeck", activeDeck.toString());
  }, [activeDeck]);

  useEffect(() => {
    if (!uid) return;
    const markTask = async () => {
      await completeDailyTask(database, uid, DAILY_TASK_IDS, "daily_collection");
    };
    markTask();
  }, [uid]);

  const addNotification = (message, type) => {
    const id = Date.now();
    setNotifications((prev) => [...prev, { id, message, type }]);
    setTimeout(
      () => setNotifications((prev) => prev.filter((n) => n.id !== id)),
      4000
    );
  };

  useEffect(() => {
    if (!showDeckHint) return;
    const hideHint = () => setShowDeckHint(false);

    document.addEventListener("click", hideHint, { once: true });
    document.addEventListener("touchstart", hideHint, { once: true });
    document.addEventListener("scroll", hideHint, { once: true });

    return () => {
      document.removeEventListener("click", hideHint);
      document.removeEventListener("touchstart", hideHint);
      document.removeEventListener("scroll", hideHint);
    };
  }, [showDeckHint]);

  useEffect(() => {
    const fetchPlayerData = async () => {
      try {
        setIsLoading(true);

        const userRef = doc(db, "users", uid);
        const userSnap = await getDoc(userRef);
        const userData = userSnap.exists() ? userSnap.data() : {};

        if (Array.isArray(userData.deck)) {
          await updateDoc(userRef, {
            deck: deleteField(),
            deck_pvp: [],
            deck_raid: [],
          });
        }

        const updatedSnap = await getDoc(userRef);
        const updatedData = updatedSnap.exists() ? updatedSnap.data() : {};

        const deckPvpIds = Array.isArray(updatedData.deck_pvp)
          ? updatedData.deck_pvp
          : [];
        const deckRaidIds = Array.isArray(updatedData.deck_raid)
          ? updatedData.deck_raid
          : [];
        const inventoryIds = Array.isArray(updatedData.cards)
          ? updatedData.cards
          : [];

        const loadCardsByIds = async (ids) => {
          const promises = ids.map(async (cardId) => {
            try {
              const snap = await retryRequest(() =>
                dbGet(databaseRef(database, `cards/${cardId}`))
              );
              return snap.exists ? { id: cardId, ...snap.val() } : null;
            } catch (error) {
              console.warn(`Не удалось загрузить карту ${cardId}:`, error);
              return null;
            }
          });
          return (await Promise.all(promises)).filter(Boolean);
        };

        const [deckPvpCards, deckRaidCards, inventoryCards] = await Promise.all(
          [
            loadCardsByIds(deckPvpIds),
            loadCardsByIds(deckRaidIds),
            loadCardsByIds(inventoryIds),
          ]
        );

        setDeck1(deckPvpCards);
        setDeck2(deckRaidCards);
        setPlayerCards(inventoryCards);
      } catch (error) {
        console.error("Ошибка при загрузке данных игрока:", error);
        addNotification("Не удалось загрузить данные игрока", "error");
      } finally {
        setIsLoading(false);
      }
    };

    fetchPlayerData();
  }, [uid]);
  const normalizeRarity = (rarity) =>
    (rarity || "обычная").toString().trim().toLowerCase();
  const rarityOrder = useMemo(() => ({
    обычная: 1,
    редкая: 2,
    эпическая: 3,
    легендарная: 4,
  }), []);

  const characteristicGroupsOrder = useMemo(
    () => ["damage", "heal", "damage_multiplier"],
    []
  );

  const getCardLevel = (card) => card.lvl ?? card.level ?? 0;

  function getMainCharacteristic(card) {
    const characteristics = [
      ["damage", card.damage || 0],
      ["heal", card.heal || 0],
      ["damage_multiplier", card.damage_multiplier || 0],
    ];

    const filtered = characteristics.filter(([_, v]) => v > 0);
    if (!filtered.length) return { type: null, value: 0 };

    filtered.sort((a, b) => b[1] - a[1]);
    const [type, value] = filtered[0];
    return { type, value };
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sortedPlayerCards = useMemo(
    () =>
      [...playerCards].sort((a, b) => {
      const directionFactor = sortDirection === "asc" ? -1 : 1;
      let result = 0;
      if (sortCriterion === "rarity") {
        const rarityA = normalizeRarity(a.rarity);
        const rarityB = normalizeRarity(b.rarity);
        result = (rarityOrder[rarityB] || 0) - (rarityOrder[rarityA] || 0);
      }

      if (sortCriterion === "characteristic") {
        const aChar = getMainCharacteristic(a);
        const bChar = getMainCharacteristic(b);

        if (!aChar.type && !bChar.type) return 0;
        if (!aChar.type) return 1 * directionFactor;
        if (!bChar.type) return -1 * directionFactor;

        const orderA = characteristicGroupsOrder.indexOf(aChar.type);
        const orderB = characteristicGroupsOrder.indexOf(bChar.type);

        if (orderA !== orderB) result = orderA - orderB;
        else result = bChar.value - aChar.value;
      }

      if (sortCriterion === "level") {
        result = getCardLevel(b) - getCardLevel(a);
      }

      return result * directionFactor;
      }),
    [playerCards, sortCriterion, sortDirection, characteristicGroupsOrder, rarityOrder]
  );

  const getCurrentDeck = () => (activeDeck === 1 ? deck1 : deck2);

  const saveDeckAndInventory = async (updatedDeck, updatedInventory) => {
    try {
      const deckPvpIds = (activeDeck === 1 ? updatedDeck : deck1).map(
        (c) => c.id
      );
      const deckRaidIds = (activeDeck === 2 ? updatedDeck : deck2).map(
        (c) => c.id
      );
      const inventoryIds = updatedInventory.map((c) => c.id);

      await updateDoc(doc(db, "users", uid), {
        deck_pvp: deckPvpIds,
        deck_raid: deckRaidIds,
        cards: inventoryIds,
      });

      setDeck1(activeDeck === 1 ? updatedDeck : deck1);
      setDeck2(activeDeck === 2 ? updatedDeck : deck2);
      setPlayerCards(updatedInventory);
      addNotification("Данные обновлены", "success");
    } catch (error) {
      console.error("Ошибка при сохранении данных:", error);
      addNotification("Не удалось обновить данные.", "error");
    }
  };

  const handleAddToDeck = async (event, card) => {
    event.stopPropagation();
    if (isAddingToDeck.current) return;
    isAddingToDeck.current = true;

    try {
      const currentDeck = getCurrentDeck();

      if (
        activeDeck === 2 &&
        card.damage === undefined &&
        card.damage_multiplier === undefined &&
        card.damage_over_time === undefined
      ) {
        addNotification(
          "В рейдовую колоду можно добавлять только боевые карты.",
          "error"
        );
        return;
      }

      if (currentDeck.length >= MAX_DECK_SIZE) {
        addNotification("Лимит колоды достигнут.", "error");
        return;
      }

      const sameCardCount = currentDeck.filter(
        (c) => c.original_id === card.original_id
      ).length;
      if (sameCardCount >= 3) {
        addNotification(
          "В колоду можно добавить не более 3 копий одной карты.",
          "error"
        );
        return;
      }

      const userRef = doc(db, "users", uid);
      const userSnap = await getDoc(userRef);
      const userData = userSnap.exists() ? userSnap.data() : {};

      const deckPvp = userData.deck_pvp || [];
      const deckRaid = userData.deck_raid || [];
      const cards = userData.cards || [];

      const allIds = new Set([...deckPvp, ...deckRaid, ...cards]);
      if (!allIds.has(card.id)) {
        addNotification("Карта уже была добавлена.", "error");
        return;
      }

      const updatedDeck = [...currentDeck, card];
      const updatedInventory = playerCards.filter((c) => c.id !== card.id);

      await saveDeckAndInventory(updatedDeck, updatedInventory);
    } catch (error) {
      console.error("Ошибка при добавлении карты в колоду:", error);
      addNotification("Не удалось добавить карту в колоду.", "error");
    } finally {
      isAddingToDeck.current = false;
    }
  };

  const handleRemoveFromDeck = async (card) => {
    if (isRemovingFromDeck.current) return;
    isRemovingFromDeck.current = true;

    try {
      const currentDeck = getCurrentDeck();
      const updatedDeck = currentDeck.filter((c) => c.id !== card.id);
      const updatedInventory = [...playerCards, card];
      await saveDeckAndInventory(updatedDeck, updatedInventory);
    } finally {
      isRemovingFromDeck.current = false;
    }
  };

  const handleCloseModal = () => setSelectedCard(null);

  return (
    <div className="collection-container">
      {/* Контент анимируемой страницы */}
      <div className="page-stack">
        <div className="notification-container">
          {notifications.map((note) => (
            <div key={note.id} className={`notification ${note.type}`}>
              {note.message}
            </div>
          ))}
        </div>

        <div className="tabs-container">
          <div className="tabs page-top-tabs collection-tabs">
            <button
              className={`tab ${activeDeck === 1 ? "active" : ""}`}
              onClick={() => setActiveDeck(1)}
            >
              Колода дуэли
            </button>
            <button
              className={`tab ${activeDeck === 2 ? "active" : ""}`}
              onClick={() => setActiveDeck(2)}
            >
              Колода Рейда
            </button>
          </div>
        </div>

        <div className="deck-info highlight-text">
          <span
            ref={deckRef}
            onClick={(e) => {
              e.stopPropagation();
              if (getCurrentDeck().length < getMinDeckSize())
                setShowDeckHint(true);
            }}
            style={{
              color:
                getCurrentDeck().length < getMinDeckSize() ? "red" : "inherit",
              fontWeight: "bold",
              cursor:
                getCurrentDeck().length < getMinDeckSize()
                  ? "pointer"
                  : "default",
            }}
          >
            {getCurrentDeck().length}
          </span>
          / {MAX_DECK_SIZE}
        </div>

        {showDeckHint && (
          <div
            style={{
              position: "fixed",
              top: 150,
              right: "5%",
              backgroundColor: "var(--surface-2)",
              color: "var(--text-primary)",
              padding: "12px 16px",
              borderRadius: "8px",
              border: "1px solid rgba(49, 247, 255, 0.4)",
              fontSize: "12px",
              zIndex: 10002,
              maxWidth: "260px",
              boxShadow: "0 10px 20px rgba(0, 0, 0, 0.35)",
            }}
          >
            ⚠️ Для начала {activeDeck === 1 ? "дуэли" : "рейда"} требуется
            минимум <strong>{getMinDeckSize()}</strong> карт. <br />У вас
            сейчас: <strong>{getCurrentDeck().length}</strong>.
          </div>
        )}

        <div className="card-grid-panel deck-grid-panel cp-panel">
          <div className="grid">
            {getCurrentDeck().map((card, index) => (
              <div
                key={`deck-${card.id}-${index}`}
                className="card-grid-item"
                onClick={() => {
                  if (isEditMode) handleRemoveFromDeck(card);
                  else setSelectedCard(card);
                }}
                style={{ cursor: "pointer" }}
              >
                <FramedCard card={card} showLevel={true} />
              </div>
            ))}
          </div>
        </div>
        <div className="sort-refresh-container">
          <Select
            value={sortCriterion}
            onChange={(e) => setSortCriterion(e.target.value)}
            className="sort-select"
            IconComponent={ArrowDropDownIcon}
            sx={{
              color: "var(--accent-yellow)",
              "& .MuiOutlinedInput-notchedOutline": {
                borderColor: "var(--accent-yellow)",
              },
              "&:hover .MuiOutlinedInput-notchedOutline": {
                borderColor: "var(--accent-yellow)",
              },
              "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                borderColor: "var(--accent-yellow)",
                boxShadow:
                  "0 0 5px color-mix(in oklab, var(--accent-yellow) 70%, transparent)",
              },
            }}
            MenuProps={{
              PaperProps: {
                sx: {
                  backgroundColor: "var(--surface-2)",
                  color: "var(--accent-yellow)",
                },
              },
            }}
          >
            <MenuItem value="rarity">
              <StarIcon sx={{ color: "var(--accent-yellow)", mr: 1 }} />
              Редкость
            </MenuItem>

            <MenuItem value="characteristic">
              <FlashOnIcon sx={{ color: "var(--accent-yellow)", mr: 1 }} />
              Характеристика
            </MenuItem>

            <MenuItem value="level">
              <StarIcon sx={{ color: "var(--accent-yellow)", mr: 1 }} />
              Уровень
            </MenuItem>
          </Select>
          <button
            type="button"
            className={`sort-direction-button ${sortDirection}`}
            onClick={() =>
              setSortDirection((prev) => (prev === "desc" ? "asc" : "desc"))
            }
            aria-label={
              sortDirection === "desc"
                ? "Сортировка по убыванию"
                : "Сортировка по возрастанию"
            }
            title={
              sortDirection === "desc"
                ? "Сортировка по убыванию"
                : "Сортировка по возрастанию"
            }
          >
            <span className="sort-direction-icon">
              <ArrowUpwardIcon fontSize="small" />
              <ArrowDownwardIcon fontSize="small" />
            </span>
          </button>
        </div>

        <h1>Хранилище</h1>
        {isLoading ? (
          <div className="grid">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="skeleton-card">
                <div className="skeleton skeleton-image" />
                <div className="skeleton skeleton-text" />
                <div className="skeleton skeleton-price" />
              </div>
            ))}
          </div>
        ) : playerCards.length === 0 ? (
          <div className="empty-inventory">Инвентарь пуст.</div>
        ) : (
          <div className="card-grid-panel inventory-grid-panel cp-panel">
            <div className="grid">
            {sortedPlayerCards.map((card, index) => (
              <div
                key={`inventory-${card.id}-${index}`}
                className="inventory-card-slot card-grid-item"
                onClick={() => {
                  if (isEditMode)
                    handleAddToDeck({ stopPropagation: () => {} }, card);
                  else setSelectedCard(card);
                }}
                style={{ cursor: "pointer" }}
              >
                <FramedCard card={card} showLevel={true} />
              </div>
            ))}
            </div>
          </div>
        )}

        {selectedCard && (
          <CardModal
            card={selectedCard}
            onClose={handleCloseModal}
            onAddToDeck={handleAddToDeck}
            addNotification={addNotification}
            playerCards={playerCards}
            setPlayerCards={setPlayerCards}
            deck1={deck1}
            setDeck1={setDeck1}
            deck2={deck2}
            setDeck2={setDeck2}
            activeDeck={activeDeck}
            uid={uid}
            db={db}
            database={database}
          />
        )}
      </div>

      {/* Кнопка вынесена наружу, фиксирована на экране */}
      {!selectedCard && (
        <EditFloatingButton
          isEditMode={isEditMode}
          onToggle={() => setIsEditMode((prev) => !prev)}
        />
      )}
    </div>
  );
}

export default Collection;
