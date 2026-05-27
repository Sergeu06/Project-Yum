import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  collection,
  getDocs,
  doc,
  getDoc,
  updateDoc,
  arrayUnion,
  database,
  databaseRef,
  set,
  db,
  onValue,
} from "./firebase";
import Market from "./Market";
import CardTooltip from "../utils/CardTooltip";
import FramedCard from "../utils/FramedCard";
import CardStatsPanel from "./CardStatsPanel";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import RarityIcon from "@mui/icons-material/Star";
import PriceIcon from "@mui/icons-material/AttachMoney";
import DamageIcon from "@mui/icons-material/FlashOn";
import { Select, MenuItem } from "@mui/material";

import "./ShopPage.css";
import { useNavigate } from "react-router-dom";
import { useSearchParams } from "react-router-dom";
import { getGlowColor } from "../utils/FramedCard";
import { DAILY_TASK_IDS, completeDailyTask } from "../utils/dailyTasks";
import { buildLootboxChances } from "../utils/lootboxChances";
import { calculateProfileLevelFromXp } from "../utils/profileXp";
import ViewportOverlayPortal from "./ViewportOverlayPortal";

const RARITY_ACCESS_LEVEL = Object.freeze({
  common: 1,
  rare: 3,
  epic: 5,
  legendary: 7,
  "\u043e\u0431\u044b\u0447\u043d\u0430\u044f": 1,
  "\u0440\u0435\u0434\u043a\u0430\u044f": 3,
  "\u044d\u043f\u0438\u0447\u0435\u0441\u043a\u0430\u044f": 5,
  "\u043b\u0435\u0433\u0435\u043d\u0434\u0430\u0440\u043d\u0430\u044f": 7,
});

function normalizeAccessRarity(rarity) {
  const value = String(rarity || "").trim().toLowerCase();

  if (value.includes("legend") || value.includes("\u043b\u0435\u0433\u0435\u043d\u0434")) {
    return "legendary";
  }
  if (value.includes("epic") || value.includes("\u044d\u043f\u0438\u0447")) {
    return "epic";
  }
  if (value.includes("rare") || value.includes("\u0440\u0435\u0434\u043a")) {
    return "rare";
  }
  return "common";
}

function getRequiredLevelForRarity(rarity) {
  return RARITY_ACCESS_LEVEL[normalizeAccessRarity(rarity)] || 1;
}

function getRequiredLevelMessage(requiredLevel) {
  return `\u0414\u043e\u0441\u0442\u0443\u043f\u043d\u043e \u0441 \u0443\u0440\u043e\u0432\u043d\u044f ${requiredLevel}`;
}

function ShopPage({ uid }) {
  const [activeTab, setActiveTab] = useState("shop");
  const [selectedCard, setSelectedCard] = useState(null);
  const [isConfirmingPurchase, setIsConfirmingPurchase] = useState(false);
  const [error, setError] = useState(null);
  const [allCards, setAllCards] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [purchaseAmount, setPurchaseAmount] = useState(1);
  const [tooltipCard, setTooltipCard] = useState(null);
  const [tooltipPosition, setTooltipPosition] = useState(null);
  const [lootboxes, setLootboxes] = useState([]);
  const [showBoxInfo, setShowBoxInfo] = useState(false);
  const [boxCardsDetails, setBoxCardsDetails] = useState([]);
  const [loadingBoxCards, setLoadingBoxCards] = useState(false);
  const [, setAnimationCardData] = useState(null);
  const [, setAnimationAmount] = useState(1);
  const boxContentsCache = useRef({});
  const [lockedTooltip, setLockedTooltip] = useState(null);
  const [dailyBoxReward, setDailyBoxReward] = useState(null);
  const getLootboxImageUrl = useCallback(
    (imageUrl) => imageUrl || "/LUTBOX.png",
    []
  );

  const ensureFirestoreReady = () => {
    if (!db || typeof db !== "object") {
      console.warn("Firestore недоступен.");
      return false;
    }
    return true;
  };

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const uidFromQuery = searchParams.get("start");
  const effectiveUid = uidFromQuery || uid;

  const rarityAccessLevel = RARITY_ACCESS_LEVEL;
  useEffect(() => {
    if (selectedCard) {
      const scrollY = window.scrollY;
      document.body.style.position = "fixed";
      document.body.style.top = `-${scrollY}px`;
      document.body.style.width = "100%";
      document.body.style.overflow = "hidden";
    } else {
      const scrollY = document.body.style.top;
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";
      document.body.style.overflow = "";
      if (scrollY) window.scrollTo(0, parseInt(scrollY || "0") * -1);
    }
  }, [selectedCard]);

  useEffect(() => {
    if (!uid) return;
    const rewardRef = databaseRef(
      database,
      `users/${uid}/settings/dailyBoxReward`
    );
    return onValue(rewardRef, (snap) => {
      setDailyBoxReward(snap.val() || null);
    });
  }, [uid]);

  useEffect(() => {
    const fetchLootboxes = async () => {
      if (!ensureFirestoreReady()) return;
      try {
        const snapshot = await getDocs(collection(db, "box"));
        const data = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        setLootboxes(data);
      } catch (err) {
        console.error("[fetchLootboxes] Не удалось загрузить Ланч-боксы:", err);
      }
    };
    fetchLootboxes();
  }, []);

  const sortOptions = [
    {
      value: "rarity",
      Icon: RarityIcon,
      label: "Редкость",
    },
    {
      value: "price",
      Icon: PriceIcon,
      label: "Цена",
    },
    {
      value: "characteristic",
      Icon: DamageIcon,
      label: "Характеристика",
    },
  ];
  const [sortCriterion, setSortCriterion] = useState("rarity");
  const [sortDirection, setSortDirection] = useState("desc");
  const holdTimer = useRef(null);
  const characteristicGroupsOrder = useMemo(
    () => ["damage", "heal", "damage_multiplier"],
    []
  );

  function getMainCharacteristic(card) {
    const characteristics = [
      ["damage", card.damage || 0],
      ["heal", card.heal || 0],
      ["damage_multiplier", card.damage_multiplier || 0],
    ];

    const filtered = characteristics.filter(([_, val]) => val > 0);
    if (filtered.length === 0) return { type: null, value: 0 };

    filtered.sort((a, b) => b[1] - a[1]);
    const [type, value] = filtered[0];
    return { type, value };
  }

  const handleTouchStart = (card, event) => {
    const touch = event.touches ? event.touches[0] : event;
    holdTimer.current = setTimeout(() => {
      setTooltipCard(card);
      setTooltipPosition({ x: touch.clientX, y: touch.clientY });
    }, 500);
  };
  const handleLockedCardClick = (card) => {
    setLockedTooltip(`Доступно с уровня ${card.requiredLevel}`);
    setTimeout(() => setLockedTooltip(null), 3500);
  };
  const handleTouchEnd = () => {
    clearTimeout(holdTimer.current);
    setTooltipCard(null);
    setTooltipPosition(null);
  };

  useEffect(() => {
    const cachedRaw = localStorage.getItem("lootboxChanceCache");
    if (!cachedRaw) return;
    try {
      const cached = JSON.parse(cachedRaw);
      if (cached && typeof cached === "object") {
        boxContentsCache.current = cached;
      }
    } catch (err) {
      console.warn("Не удалось прочитать кэш Ланч-боксов:", err);
    }
  }, []);

  const handleTabChange = (tab) => setActiveTab(tab);

  const handlePurchaseClick = () => {
    if (!selectedCard) return;

    if (selectedCard.rarity === "lootbox") {
      handleBuyLootbox();
      return;
    }

    if (selectedCard.rarity === "lootbox") {
      setAnimationCardData(selectedCard);
      setAnimationAmount(1);
      setIsConfirmingPurchase(false);
    } else {
      handleBuyCard();
    }
  };

  const fetchBoxCardsDetails = async (boxId, rarityChances) => {
    if (boxContentsCache.current[boxId]) {
      setBoxCardsDetails(boxContentsCache.current[boxId]);
      return;
    }
    if (!ensureFirestoreReady()) {
      setBoxCardsDetails([]);
      return;
    }

    setLoadingBoxCards(true);
    try {
      const boxDocRef = doc(db, "box", boxId);
      const boxDocSnap = await getDoc(boxDocRef);

      if (!boxDocSnap.exists()) {
        setBoxCardsDetails([]);
        setLoadingBoxCards(false);
        return;
      }

      const boxData = boxDocSnap.data();
      const cardIds = boxData.cards || [];

      if (cardIds.length === 0) {
        setBoxCardsDetails([]);
        setLoadingBoxCards(false);
        return;
      }

      const boxCards = [];

      for (const cardId of cardIds) {
        const cardSnap = await getDoc(doc(db, "cards", cardId));
        if (cardSnap.exists()) {
          const cardData = cardSnap.data();
          boxCards.push({
            card_id: cardId,
            name: cardData.name || "Неизвестная карта",
            rarity: (cardData.rarity || "обычная").toLowerCase(),
          });
        }
      }

      const rarityCountMap = {};
      boxCards.forEach((c) => {
        rarityCountMap[c.rarity] = (rarityCountMap[c.rarity] || 0) + 1;
      });

      const boxCardsWithChance = buildLootboxChances(
        boxCards,
        rarityChances,
        rarityCountMap
      );

      boxContentsCache.current[boxId] = boxCardsWithChance;
      try {
        const cachedRaw = localStorage.getItem("lootboxChanceCache");
        const cached = cachedRaw ? JSON.parse(cachedRaw) : {};
        localStorage.setItem(
          "lootboxChanceCache",
          JSON.stringify({
            ...cached,
            [boxId]: boxCardsWithChance,
          })
        );
      } catch (err) {
        console.warn("Не удалось сохранить кэш содержимого Ланч-бокса:", err);
      }
      setBoxCardsDetails(boxCardsWithChance);
    } catch (err) {
      console.error("Не удалось загрузить содержимое Ланч-бокса:", err);
      setBoxCardsDetails([]);
    } finally {
      setLoadingBoxCards(false);
    }
  };

  const fetchCards = useCallback(async () => {
    if (!ensureFirestoreReady()) {
      setError("Магазин временно недоступен.");
      setIsLoading(false);
      return;
    }
    try {
      setIsLoading(true);
      const shopSnapshot = await getDocs(collection(db, "shop"));
      if (shopSnapshot.empty) {
        setError("В магазине пока нет товаров.");
        setIsLoading(false);
        return;
      }

      const shopCardsMap = {};
      shopSnapshot.forEach((doc) => {
        const data = doc.data();
        shopCardsMap[doc.id] = {
          price: data.price || 0,
          quantity: data.quantity || 0,
          total_quantity: data.total_quantity || 0,
          increase: data.increase,
        };
      });

      const cardIds = Object.keys(shopCardsMap);
      const cardsSnapshot = await getDocs(collection(db, "cards"));
      const cardsMap = {};
      cardsSnapshot.forEach((doc) => {
        if (cardIds.includes(doc.id)) cardsMap[doc.id] = doc.data();
      });

      const userRef = doc(db, "users", uid);
      const userSnap = await getDoc(userRef);
      const userLevel = userSnap.exists()
        ? calculateProfileLevelFromXp(
            userSnap.data().stats?.xp ?? userSnap.data().xp ?? 0
          )
        : 1;

      const cardsData = cardIds.map((cardId) => {
        const card = cardsMap[cardId] || {};
        const shopItem = shopCardsMap[cardId] || {};
        const rarity = (card.rarity || "Обычная").trim();
        const requiredLevel = getRequiredLevelForRarity(rarity);
        const locked = userLevel < requiredLevel;

        return {
          card_id: cardId,
          name: card.name || "Неизвестная карта",
          image_url: card.image_url || "",
          description: card.description || "",
          price: shopItem.price,
          quantity: shopItem.quantity,
          total_quantity: shopItem.total_quantity,
          priority: card.priority,
          damage: card.damage,
          damage_multiplier: card.damage_multiplier,
          remove_multiplier: card.remove_multiplier,
          damage_over_time: card.damage_over_time || [],
          heal: card.heal,
          value: card.value,
          increase: card.increase,
          requiredLevel,
          rarity,
          locked,
        };
      });

      setAllCards(cardsData);
      setError(null);
    } catch (err) {
      console.error(err);
      setError("Не удалось загрузить товары магазина.");
    } finally {
      setIsLoading(false);
    }
  }, [setError, uid]);

  useEffect(() => {
    if (activeTab === "shop") fetchCards();
  }, [activeTab, fetchCards]);
  const groupCardsByCharacteristic = useCallback((cards) => {
    const groups = {
      damage: [],
      heal: [],
      damage_multiplier: [],
      damage_over_time: [],
      remove_multiplier: [],
      other: [],
    };

    for (const card of cards) {
      if (
        Array.isArray(card.damage_over_time) &&
        card.damage_over_time.length > 0
      ) {
        groups.damage_over_time.push(card);
        continue;
      }

      if (card.remove_multiplier === true) {
        groups.remove_multiplier.push(card);
        continue;
      }

      const { type } = getMainCharacteristic(card);
      if (type && groups[type]) {
        groups[type].push(card);
      } else {
        groups.other.push(card);
      }
    }

    return groups;
  }, []);

  const handleBuyCard = async () => {
    const requiredLevel =
      selectedCard?.requiredLevel ??
      getRequiredLevelForRarity(selectedCard?.rarity);
    if (!selectedCard || purchaseAmount <= 0 || selectedCard.quantity <= 0) {
      setError("Выберите доступный товар для покупки.");
      return;
    }
    if (selectedCard.locked) {
      setError("Этот товар откроется на более высоком уровне.");
      return;
    }

    try {
      const userRef = doc(db, "users", uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) throw new Error("Пользователь не найден.");
      const userData = userSnap.data();
      const userLevel = calculateProfileLevelFromXp(
        userData.stats?.xp ?? userData.xp ?? 0
      );

      if (userLevel < requiredLevel) {
        setError(getRequiredLevelMessage(requiredLevel));
        return;
      }

      const totalCost = selectedCard.price * purchaseAmount;

      if ((userData.balance || 0) < totalCost) {
        setError("Недостаточно монет для покупки.");
        return;
      }

      if (purchaseAmount > selectedCard.quantity) {
        setError("Недостаточно товара в наличии.");
        return;
      }

      const originalSnap = await getDoc(doc(db, "cards", selectedCard.card_id));
      if (!originalSnap.exists())
        throw new Error("Карточка товара не найдена.");
      const cardData = originalSnap.data();

      const newCardIds = [];
      for (let i = 0; i < purchaseAmount; i++) {
        const newId = crypto.randomUUID();
        await set(databaseRef(database, `cards/${newId}`), {
          ...cardData,
          lvl: 1,
          owner: uid,
          fleet: parseFloat(Math.random().toFixed(10)),
          sell: false,
          original_id: selectedCard.card_id,
          upgradeBonus: 0,
          increase: cardData.increase ?? 1,
        });
        newCardIds.push(newId);
      }

      await updateDoc(userRef, {
        balance: userData.balance - totalCost,
        cards: arrayUnion(...newCardIds),
        "stats.coins_spent": (userData.stats?.coins_spent ?? 0) + totalCost,
      });

      await updateDoc(doc(db, "shop", selectedCard.card_id), {
        quantity: selectedCard.quantity - purchaseAmount,
      });

      await completeDailyTask(database, uid, DAILY_TASK_IDS, "daily_shop");

      setAllCards((prev) =>
        prev.map((c) =>
          c.card_id === selectedCard.card_id
            ? { ...c, quantity: c.quantity - purchaseAmount }
            : c
        )
      );

      setSelectedCard(null);
      setIsConfirmingPurchase(false);
      setError(null);
      setPurchaseAmount(1);
    } catch (err) {
      console.error("[handleBuyCard] Не удалось выполнить покупку:", err);
      setError("Не удалось купить товар. Попробуйте ещё раз.");
    }
  };

  const handleBuyLootbox = async () => {
    if (!selectedCard) {
      setError("Выберите доступный Ланч-бокс для покупки.");
      return;
    }
    if (selectedCard.locked) {
      setError("Этот товар откроется на более высоком уровне.");
      return;
    }

    const availableQuantity = Number.isFinite(selectedCard.quantity)
      ? selectedCard.quantity
      : 1;

    if (availableQuantity <= 0) {
      setError("Этот Ланч-бокс закончился.");
      return;
    }

    if (selectedCard.price <= 0) {
      setError("Не удалось определить цену Ланч-бокса.");
      return;
    }

    try {
      const boxId = selectedCard.card_id;
      const userRef = doc(db, "users", uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) throw new Error("Пользователь не найден.");

      const userData = userSnap.data();
      if ((userData.balance || 0) < selectedCard.price) {
        setError("Недостаточно монет для покупки.");
        return;
      }

      const boxRef = doc(db, "box", boxId);
      const boxSnap = await getDoc(boxRef);
      if (!boxSnap.exists()) throw new Error("Ланч-бокс не найден.");

      const boxData = boxSnap.data();
      const boxQuantity = Number.isFinite(boxData.quantity)
        ? boxData.quantity
        : availableQuantity;
      if (boxQuantity <= 0) {
        setError("Этот Ланч-бокс закончился.");
        return;
      }

      const nextQuantity = Math.max(0, boxQuantity - 1);

      await updateDoc(userRef, {
        balance: userData.balance - selectedCard.price,
        "stats.coins_spent":
          (userData.stats?.coins_spent ?? 0) + selectedCard.price,
      });

      await updateDoc(boxRef, {
        quantity: nextQuantity,
      });

      await completeDailyTask(database, uid, DAILY_TASK_IDS, "daily_shop");

      setLootboxes((prev) =>
        prev.map((box) =>
          box.id === boxId ? { ...box, quantity: nextQuantity } : box
        )
      );
      setSelectedCard(null);
      setIsConfirmingPurchase(false);
      setError(null);
      setPurchaseAmount(1);

      navigate(`/open-box?start=${effectiveUid}`, {
        state: { boxId },
      });
    } catch (err) {
      console.error("[handleBuyLootbox] Не удалось купить Ланч-бокс:", err);
      setError("Не удалось купить и открыть Ланч-бокс. Попробуйте ещё раз.");
    }
  };

  const normalizeRarity = (rarity) =>
    (rarity || "\u043e\u0431\u044b\u0447\u043d\u0430\u044f")
      .toString()
      .trim()
      .toLowerCase();
  const rarityOrder = useMemo(() => ({
    common: 1,
    rare: 2,
    epic: 3,
    legendary: 4,
    "\u043e\u0431\u044b\u0447\u043d\u0430\u044f": 1,
    "\u0440\u0435\u0434\u043a\u0430\u044f": 2,
    "\u044d\u043f\u0438\u0447\u0435\u0441\u043a\u0430\u044f": 3,
    "\u043b\u0435\u0433\u0435\u043d\u0434\u0430\u0440\u043d\u0430\u044f": 4,
  }), []);

  const hasFreeBoxReward =
    !!dailyBoxReward &&
    selectedCard?.rarity === "lootbox" &&
    dailyBoxReward.boxId === selectedCard.card_id;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groupedCards = useMemo(
    () => {
      const sortedCards = [...allCards].sort((a, b) => {
        const directionFactor = sortDirection === "asc" ? -1 : 1;
        let result = 0;
        if (sortCriterion === "rarity") {
          const rarityA = normalizeRarity(a.rarity);
          const rarityB = normalizeRarity(b.rarity);
          result = (rarityOrder[rarityB] || 0) - (rarityOrder[rarityA] || 0);
        }
        if (sortCriterion === "price") {
          result = b.price - a.price;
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
        return result * directionFactor;
      });

      return groupCardsByCharacteristic(sortedCards);
    },
    [allCards, sortCriterion, sortDirection, characteristicGroupsOrder, groupCardsByCharacteristic, rarityOrder]
  );
  const categoryNames = {
    damage: "Урон",
    heal: "Лечение",
    damage_multiplier: "Множитель урона",
    damage_over_time: "Урон по ходам",
    remove_multiplier: "Удаление множителя",
    other: "Другое",
  };

  const activeSortLabel =
    sortOptions.find((option) => option.value === sortCriterion)?.label ||
    "Редкость";
  const activeSortOption =
    sortOptions.find((option) => option.value === sortCriterion) ||
    sortOptions[0];
  const totalCardStock = allCards.reduce(
    (sum, card) => sum + Math.max(0, Number(card.quantity) || 0),
    0
  );

  const handleCardClick = (card) => {
    setSelectedCard(card);
    setShowBoxInfo(false);
    setBoxCardsDetails([]);

    if (card.rarity === "lootbox") {
      const rarityChances = {
        "\u041e\u0431\u044b\u0447\u043d\u0430\u044f":
          card["\u041e\u0431\u044b\u0447\u043d\u0430\u044f"] ?? 0,
        "\u0420\u0435\u0434\u043a\u0430\u044f":
          card["\u0420\u0435\u0434\u043a\u0430\u044f"] ?? 0,
        "\u042d\u043f\u0438\u0447\u0435\u0441\u043a\u0430\u044f":
          card["\u042d\u043f\u0438\u0447\u0435\u0441\u043a\u0430\u044f"] ?? 0,
        "\u041b\u0435\u0433\u0435\u043d\u0434\u0430\u0440\u043d\u0430\u044f":
          card["\u041b\u0435\u0433\u0435\u043d\u0434\u0430\u0440\u043d\u0430\u044f"] ?? 0,
      };

      const cached = boxContentsCache.current[card.card_id];
      if (cached) {
        setBoxCardsDetails(cached);
      } else {
        fetchBoxCardsDetails(card.card_id, rarityChances);
      }
    }
  };

  return (
    <div className={`shop-page shop-page--${activeTab}`}>
      <div className="tabs shop-tabs page-top-tabs">
        <button
          className={`tab shop-tab ${activeTab === "shop" ? "active" : ""}`}
          onClick={() => handleTabChange("shop")}
        >
          {"Магазин"}
        </button>
        <button
          className={`tab shop-tab ${activeTab === "market" ? "active" : ""}`}
          onClick={() => handleTabChange("market")}
        >
          {"Рынок"}
        </button>
      </div>

      <div className="shop-shell">
        {false && activeTab === "shop" && (
          <section className="shop-overview cp-panel">
            <div className="shop-overview-header">
              <div className="shop-overview-title-group">
                <h1 className="shop-overview-title">Магазин</h1>
                <span className="shop-overview-subtitle">Карты и Ланч-боксы</span>
              </div>
              <span className="shop-overview-status">
                {isLoading ? "Загрузка" : "Готово"}
              </span>
            </div>

            <div className="shop-overview-metrics" aria-live="polite">
              <div className="shop-overview-card shop-overview-card--accent">
                <span className="shop-overview-label">Карты</span>
                <strong className="shop-overview-value">{allCards.length}</strong>
              </div>
              <div className="shop-overview-card">
                <span className="shop-overview-label">Запас</span>
                <strong className="shop-overview-value">
                  {totalCardStock}
                </strong>
              </div>
              <div className="shop-overview-card">
                <span className="shop-overview-label">Боксы</span>
                <strong className="shop-overview-value">
                  {lootboxes.length}
                </strong>
              </div>
              <div className="shop-overview-card">
                <span className="shop-overview-label">Сорт.</span>
                <strong className="shop-overview-value">
                  {activeSortLabel}
                </strong>
              </div>
            </div>
          </section>
        )}

        {activeTab === "shop" && (
          <div className="sort-refresh-container shop-toolbar cp-panel">
            <Select
              value={sortCriterion}
              onChange={(e) => setSortCriterion(e.target.value)}
              className="sort-select shop-sort-select"
              IconComponent={ArrowDropDownIcon}
              renderValue={(value) => {
                const selectedOption =
                  sortOptions.find((option) => option.value === value) ||
                  activeSortOption;
                const SelectedIcon = selectedOption?.Icon;

                return (
                  <span className="shop-sort-select__value">
                    {SelectedIcon ? (
                      <span
                        className="shop-sort-select__icon"
                        aria-hidden="true"
                      >
                        <SelectedIcon fontSize="small" />
                      </span>
                    ) : null}
                    <span className="shop-sort-select__label">
                      {selectedOption?.label || value}
                    </span>
                  </span>
                );
              }}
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
              {sortOptions.map((option) => {
                const OptionIcon = option.Icon;

                return (
                  <MenuItem
                    key={option.value}
                    value={option.value}
                    className="shop-sort-select__option"
                  >
                    {OptionIcon ? (
                      <span
                        className="shop-sort-select__icon"
                        aria-hidden="true"
                      >
                        <OptionIcon fontSize="small" />
                      </span>
                    ) : null}
                    <span className="shop-sort-select__label">
                      {option.label}
                    </span>
                  </MenuItem>
                );
              })}
            </Select>
            <button
              type="button"
              className={`sort-direction-button shop-sort-direction-button ${sortDirection}`}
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
        )}

        {error && <div className="error-message shop-error-banner">{error}</div>}

        {activeTab === "shop" && (
          <div className="shop-scroll-area">
            {isLoading ? (
              <div className="card-grid-panel shop-grid-panel cp-panel">
                <div className="grid">
                  {Array.from({ length: 8 }).map((_, index) => (
                    <div
                      key={`shop-skeleton-${index}`}
                      className="skeleton-card"
                    >
                      <div className="skeleton skeleton-image" />
                      <div className="skeleton skeleton-text" />
                      <div className="skeleton skeleton-price" />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {lootboxes.length > 0 && (
                  <div className="card-category">
                    <h2 className="category-title">{"Ланч-боксы"}</h2>
                    <div className="card-grid-panel shop-grid-panel cp-panel">
                      <div className="grid">
                        {lootboxes.map((box) => (
                          <FramedCard
                            key={box.id}
                            card={{
                              name: box.name || "Ланч-бокс",
                              image_url: getLootboxImageUrl(box.image_url),
                              rarity: "lootbox",
                              quantity: box.quantity ?? 1,
                            }}
                            className="card-grid-item"
                            onClick={() =>
                              handleCardClick({
                                ...box,
                                image_url: getLootboxImageUrl(box.image_url),
                                rarity: "lootbox",
                                card_id: box.id,
                                description:
                                  box.description ?? "Описание отсутствует.",
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {Object.entries(groupedCards).map(([key, cards]) =>
                  cards.length > 0 ? (
                    <div key={key} className="card-category">
                      <h2 className="category-title">{categoryNames[key]}</h2>
                      <div className="card-grid-panel shop-grid-panel cp-panel">
                        <div className="grid">
                          {cards.map((card, index) => (
                            <FramedCard
                              key={`${card.card_id}-${index}`}
                              card={card}
                              showQuantityBadge={true}
                              rarityAccessLevel={rarityAccessLevel}
                              glowColor={getGlowColor(card)}
                              onClick={() =>
                                card.locked
                                  ? handleLockedCardClick(card)
                                  : handleCardClick(card)
                              }
                              quantityBadge={
                                <div className="card-quantity-badge">
                                  {`${card.quantity}/${card.total_quantity}`}
                                </div>
                              }
                              className={`card-grid-item ${card.locked ? "locked-card" : ""} ${
                                card.quantity <= 0 ? "locked-card" : ""
                              }`}
                              title={
                                card.locked
                                  ? `Доступно с уровня ${
                                      rarityAccessLevel[card.rarity] || 1
                                    }`
                                  : ""
                              }
                              onTouchStart={(e) => handleTouchStart(card, e)}
                              onTouchEnd={handleTouchEnd}
                              onTouchCancel={handleTouchEnd}
                              onMouseDown={(e) => handleTouchStart(card, e)}
                              onMouseUp={handleTouchEnd}
                              onMouseLeave={handleTouchEnd}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null
                )}
              </>
            )}
          </div>
        )}

        {activeTab === "market" && (
          <div className="shop-scroll-area shop-scroll-area--market">
            <Market setError={setError} />
          </div>
        )}

        {selectedCard && (
          <ViewportOverlayPortal>
            <div className="overlay" onClick={() => setSelectedCard(null)}>
              <div
                className="overlay-content cp-modal cp-panel shop-modal__content"
                onClick={(e) => e.stopPropagation()}
              >
                <FramedCard
                  card={selectedCard}
                  rarityAccessLevel={rarityAccessLevel}
                  showLevel={true}
                  showQuantityBadge={false}
                  glowColor={getGlowColor(selectedCard)}
                />

                {selectedCard.description && (
                  <p className="shop-modal__description">
                    {selectedCard.description}
                  </p>
                )}

                {selectedCard.rarity !== "lootbox" ? (
                  <>
                    <div className="price-row shop-modal__price">
                      {"\u0426\u0435\u043d\u0430:"} {selectedCard.price}
                      <img src="/moneta.png" alt="coin" />
                    </div>

                    <CardStatsPanel
                      card={selectedCard}
                      options={{ includeFloat: true }}
                    />

                    <div className="shop-modal__purchase">
                      <label
                        className="shop-modal__quantity-label"
                        htmlFor="purchaseAmount"
                      >
                        {"\u041a\u043e\u043b-\u0432\u043e:"}
                      </label>
                      <input
                        className="cp-input shop-modal__quantity-input"
                        id="purchaseAmount"
                        type="number"
                        min="1"
                        max={selectedCard.quantity}
                        value={purchaseAmount}
                        onChange={(e) =>
                          setPurchaseAmount(
                            Math.max(
                              1,
                              Math.min(
                                Number(e.target.value) || 1,
                                selectedCard.quantity || 1
                              )
                            )
                          )
                        }
                      />

                      <div className="shop-modal__stock">
                        {"\u0414\u043e\u0441\u0442\u0443\u043f\u043d\u043e:"}{" "}
                        {selectedCard.quantity > 0
                          ? selectedCard.quantity
                          : "\u041d\u0435\u0442 \u0432 \u043d\u0430\u043b\u0438\u0447\u0438\u0438"}
                      </div>
                    </div>

                    <button
                      className="buy-btn cp-button cp-tap"
                      disabled={
                        selectedCard.locked ||
                        selectedCard.quantity <= 0 ||
                        purchaseAmount <= 0
                      }
                      onClick={handlePurchaseClick}
                    >
                      {isConfirmingPurchase ? (
                        <>
                          {"\u0418\u0442\u043e\u0433\u043e\u0432\u0430\u044f \u0446\u0435\u043d\u0430:"}{" "}
                          {selectedCard.price * purchaseAmount}{" "}
                          <img
                            src="/moneta.png"
                            alt="coin"
                            style={{
                              width: 16,
                              verticalAlign: "middle",
                              marginLeft: 4,
                            }}
                          />
                        </>
                      ) : (
                        "\u041a\u0443\u043f\u0438\u0442\u044c"
                      )}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="price-row">
                      {"\u0426\u0435\u043d\u0430:"} {selectedCard.price}
                      <img src="/moneta.png" alt="coin" />
                    </div>

                    <div className="card-description">
                      <div className="card-description__item card-description__item--meta">
                        <span className="card-description__label">
                          {"\u0422\u0438\u043f"}
                        </span>
                        <span className="card-description__value">
                          {"\u041b\u0443\u0442\u0431\u043e\u043a\u0441"}
                        </span>
                      </div>

                      <button
                        className="info-btn"
                        onClick={() => setShowBoxInfo(!showBoxInfo)}
                        disabled={loadingBoxCards}
                        aria-label={
                          showBoxInfo
                            ? "\u0421\u043a\u0440\u044b\u0442\u044c \u0441\u043e\u0434\u0435\u0440\u0436\u0438\u043c\u043e\u0435 \u043b\u0443\u0442\u0431\u043e\u043a\u0441\u0430"
                            : "\u041f\u043e\u043a\u0430\u0437\u0430\u0442\u044c \u0441\u043e\u0434\u0435\u0440\u0436\u0438\u043c\u043e\u0435 \u043b\u0443\u0442\u0431\u043e\u043a\u0441\u0430"
                        }
                      >
                        {showBoxInfo
                          ? "\u0421\u043a\u0440\u044b\u0442\u044c \u0441\u043e\u0441\u0442\u0430\u0432"
                          : "\u041f\u043e\u043a\u0430\u0437\u0430\u0442\u044c \u0441\u043e\u0441\u0442\u0430\u0432"}
                      </button>

                      {showBoxInfo && (
                        <>
                          {loadingBoxCards ? (
                            <div>{"\u0417\u0430\u0433\u0440\u0443\u0437\u043a\u0430 \u0441\u043e\u0434\u0435\u0440\u0436\u0438\u043c\u043e\u0433\u043e..."}</div>
                          ) : boxCardsDetails.length === 0 ? (
                            <div>{"\u0421\u043e\u0434\u0435\u0440\u0436\u0438\u043c\u043e\u0435 \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d\u043e."}</div>
                          ) : (
                            boxCardsDetails.map((card) => (
                              <div
                                key={card.card_id}
                                className="card-description__item card-description__item--meta"
                              >
                                <span className="card-description__label">
                                  {card.name}
                                </span>
                                <span className="card-description__value">
                                  {card.chance}%
                                </span>
                              </div>
                            ))
                          )}
                        </>
                      )}
                    </div>

                    {hasFreeBoxReward && (
                      <button
                        className="buy-btn free-box-btn"
                        onClick={async () => {
                          try {
                            await set(
                              databaseRef(
                                database,
                                `users/${uid}/settings/dailyBoxReward`
                              ),
                              null
                            );
                            navigate(`/open-box?start=${effectiveUid}`, {
                              state: { boxId: selectedCard.card_id },
                            });
                          } catch (err) {
                            console.error(
                              "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0430\u043a\u0442\u0438\u0432\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u0431\u0435\u0441\u043f\u043b\u0430\u0442\u043d\u0443\u044e \u043d\u0430\u0433\u0440\u0430\u0434\u0443:",
                              err
                            );
                            setError(
                              "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0442\u043a\u0440\u044b\u0442\u044c \u043d\u0430\u0433\u0440\u0430\u0434\u043d\u043e\u0439 \u043b\u0443\u0442\u0431\u043e\u043a\u0441. \u041f\u043e\u043f\u0440\u043e\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437."
                            );
                          }
                        }}
                        disabled={loadingBoxCards}
                        style={{ marginTop: "16px" }}
                      >
                        {"\u041e\u0442\u043a\u0440\u044b\u0442\u044c \u0431\u0435\u0441\u043f\u043b\u0430\u0442\u043d\u043e"}
                      </button>
                    )}

                    <button
                      className="buy-btn"
                      disabled={
                        selectedCard.price <= 0 ||
                        (selectedCard.quantity ?? 1) <= 0 ||
                        selectedCard.locked
                      }
                      style={{ marginTop: "16px" }}
                      onClick={handlePurchaseClick}
                    >
                      {"\u041a\u0443\u043f\u0438\u0442\u044c \u0437\u0430"}{" "}
                      {selectedCard.price}
                      <img
                        src="/moneta.png"
                        alt="coin"
                        style={{
                          width: 16,
                          verticalAlign: "middle",
                          marginLeft: 4,
                        }}
                      />
                    </button>
                  </>
                )}
              </div>
            </div>
          </ViewportOverlayPortal>
        )}
        {lockedTooltip && <div className="locked-tooltip">{lockedTooltip}</div>}
        <CardTooltip card={tooltipCard} position={tooltipPosition} />
      </div>
    </div>
  );
}
export default ShopPage;
