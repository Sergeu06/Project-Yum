import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FramedCard from "../utils/FramedCard";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  updateDoc,
  get as rtdbGet,
  databaseRef,
  remove as rtdbRemove,
  set as rtdbSet,
  update as rtdbUpdate,
  db,
  database,
} from "./firebase";
import { useUser } from "./UserContext";
import "./UpgradePage.css";
import { DAILY_TASK_IDS, completeDailyTask } from "../utils/dailyTasks";
import ViewportOverlayPortal from "./ViewportOverlayPortal";

const RARITY_ORDER = ["обычная", "редкая", "эпическая", "легендарная"];
const UPGRADE_FAIL_BONUS_STEP = 0.0025;

function UpgradePage() {
  const { userData } = useUser();
  const uid = userData?.uid;

  const [upgradeResult, setUpgradeResult] = useState(null);
  const [animating, setAnimating] = useState(false);
  const [animationSuccess, setAnimationSuccess] = useState(null);
  const [showInfo, setShowInfo] = useState(false);

  const [playerCards, setPlayerCards] = useState([]);
  const [selectedCard, setSelectedCard] = useState(null);
  const [showCardModal, setShowCardModal] = useState(false);
  const [loadingUpgrade, setLoadingUpgrade] = useState(false);
  const [loadingCards, setLoadingCards] = useState(true);
  const [activeTab, setActiveTab] = useState("upgrade");
  const upgradeCardRef = useRef(null);

  const [fusionSlots, setFusionSlots] = useState(Array(5).fill(null));
  const [fusionSlotIndex, setFusionSlotIndex] = useState(null);
  const [showFusionModal, setShowFusionModal] = useState(false);
  const [fusionBonus, setFusionBonus] = useState(0);
  const [fusionResult, setFusionResult] = useState(null);
  const [fusionError, setFusionError] = useState("");
  const [fusionInProgress, setFusionInProgress] = useState(false);
  const [showFusionWarning, setShowFusionWarning] = useState(false);
  const [fusionPossibleCards, setFusionPossibleCards] = useState([]);
  const [fusionRewardCard, setFusionRewardCard] = useState(null);
  const [fusionAvailabilityMap, setFusionAvailabilityMap] = useState(new Set());
  const [fusionAvailabilityLoading, setFusionAvailabilityLoading] =
    useState(false);
  const [fusionAvailabilityLoaded, setFusionAvailabilityLoaded] =
    useState(false);
  const [showFusionRewardModal, setShowFusionRewardModal] = useState(false);
  const [fusionTemplatesLoading, setFusionTemplatesLoading] = useState(false);
  const [upgradeAttemptPreviewCard, setUpgradeAttemptPreviewCard] =
    useState(null);
  const [upgradeAttemptBaseCard, setUpgradeAttemptBaseCard] = useState(null);
  const [coinBalance, setCoinBalance] = useState(userData?.balance ?? 0);
  const [secretBalance, setSecretBalance] = useState(
    userData?.SecretRecipes ?? 0
  );

  const handleChaosMove = useCallback(
    (event) => {
      if (!animating || !upgradeCardRef.current) return;
      const rect = upgradeCardRef.current.getBoundingClientRect();
      const offsetX = event.clientX - rect.left - rect.width / 2;
      const offsetY = event.clientY - rect.top - rect.height / 2;
      const x = Math.min(
        100,
        Math.max(0, ((event.clientX - rect.left) / rect.width) * 100)
      );
      const y = Math.min(
        100,
        Math.max(0, ((event.clientY - rect.top) / rect.height) * 100)
      );
      const tiltX = (offsetX / rect.width) * 40;
      const tiltY = (offsetY / rect.height) * 40;
      upgradeCardRef.current.style.setProperty("--chaos-x", `${x.toFixed(2)}%`);
      upgradeCardRef.current.style.setProperty("--chaos-y", `${y.toFixed(2)}%`);
      upgradeCardRef.current.style.setProperty(
        "--chaos-tilt-x",
        `${tiltX.toFixed(2)}px`
      );
      upgradeCardRef.current.style.setProperty(
        "--chaos-tilt-y",
        `${tiltY.toFixed(2)}px`
      );
      upgradeCardRef.current.style.setProperty(
        "--chaos-rot",
        `${(tiltX * 0.4).toFixed(2)}deg`
      );
    },
    [animating]
  );

  const handleChaosLeave = useCallback(() => {
    if (!upgradeCardRef.current) return;
    upgradeCardRef.current.style.setProperty("--chaos-x", "50%");
    upgradeCardRef.current.style.setProperty("--chaos-y", "50%");
    upgradeCardRef.current.style.setProperty("--chaos-tilt-x", "0px");
    upgradeCardRef.current.style.setProperty("--chaos-tilt-y", "0px");
    upgradeCardRef.current.style.setProperty("--chaos-rot", "0deg");
  }, []);

  useEffect(() => {
    if (!animating || !upgradeCardRef.current) return;
    upgradeCardRef.current.style.setProperty("--chaos-x", "50%");
    upgradeCardRef.current.style.setProperty("--chaos-y", "50%");
    upgradeCardRef.current.style.setProperty("--chaos-tilt-x", "0px");
    upgradeCardRef.current.style.setProperty("--chaos-tilt-y", "0px");
    upgradeCardRef.current.style.setProperty("--chaos-rot", "0deg");
  }, [animating]);

  useEffect(() => {
    setCoinBalance(userData?.balance ?? 0);
    setSecretBalance(userData?.SecretRecipes ?? 0);
  }, [userData]);

  useEffect(() => {
    const shouldLockPageScroll =
      showInfo ||
      showCardModal ||
      showFusionModal ||
      showFusionRewardModal ||
      showFusionWarning;

    if (!shouldLockPageScroll) {
      return undefined;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [
    showCardModal,
    showFusionModal,
    showFusionRewardModal,
    showFusionWarning,
    showInfo,
  ]);

  useEffect(() => {
    if (!uid) return;
    const fetchCards = async () => {
      setLoadingCards(true);
      try {
        const userRef = doc(db, "users", uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) return;

        const userData = userSnap.data();
        const allIds = new Set([
          ...(userData.cards || []),
          ...(userData.deck_raid || []),
          ...(userData.deck_pvp || []),
        ]);
        const cardIds = Array.from(allIds);

        const deckRaid = new Set(userData.deck_raid || []);
        const deckPvp = new Set(userData.deck_pvp || []);

        const cardPromises = cardIds.map(async (cardId) => {
          const cardSnap = await rtdbGet(
            databaseRef(database, `cards/${cardId}`)
          );
          if (!cardSnap.exists()) return null;
          const cardData = cardSnap.val();
          const inRaid = deckRaid.has(cardId);
          const inPvp = deckPvp.has(cardId);
          return {
            ...cardData,
            card_id: cardId,
            inRaid,
            inPvp,
          };
        });

        const allCards = await Promise.all(cardPromises);
        const validCards = allCards.filter(Boolean);
        const imageIds = [
          ...new Set(
            validCards
              .map((card) => card.original_id || card.card_id || card.id)
              .filter(Boolean)
          ),
        ];
        const imageEntries = await Promise.all(
          imageIds.map(async (cardId) => {
            try {
              const snap = await getDoc(doc(db, "cards", cardId));
              return snap.exists()
                ? [cardId, snap.data()?.image_url || ""]
                : null;
            } catch (error) {
              console.warn("Не удалось загрузить изображение карты:", error);
              return null;
            }
          })
        );
        const imageMap = new Map(imageEntries.filter(Boolean));
        const hydratedCards = validCards.map((card) => ({
          ...card,
          image_url:
            card.image_url ||
            imageMap.get(card.original_id || card.card_id || card.id) ||
            "",
        }));
        setPlayerCards(hydratedCards);
      } finally {
        setLoadingCards(false);
      }
    };

    fetchCards();
  }, [uid]);

  const renderCardSkeletons = (count = 8) => (
    <div className="card-list">
      {Array.from({ length: count }).map((_, index) => (
        <div key={`upgrade-skeleton-${index}`} className="skeleton-card">
          <div className="skeleton skeleton-image" />
          <div className="skeleton skeleton-text" />
          <div className="skeleton skeleton-price" />
        </div>
      ))}
    </div>
  );

  const normalizeRarity = (rarity) => {
    if (!rarity) return "обычная";
    const lower = rarity.toLowerCase();
    if (lower.includes("легенд")) return "легендарная";
    if (lower.includes("эпич")) return "эпическая";
    if (lower.includes("редк")) return "редкая";
    if (lower.includes("comm") || lower.includes("обыч")) return "обычная";
    return lower;
  };

  const getCardCharacteristicType = (card) => {
    if (
      Array.isArray(card.damage_over_time) &&
      card.damage_over_time.length > 0
    ) {
      return "damage_over_time";
    }
    if (card.remove_multiplier) return "remove_multiplier";
    if (card.damage) return "damage";
    if (card.heal) return "heal";
    if (card.damage_multiplier) return "damage_multiplier";
    return "other";
  };

  const characteristicLabels = {
    damage: "Урон",
    heal: "Лечение",
    damage_multiplier: "Множитель урона",
    damage_over_time: "Поэтапный урон",
    remove_multiplier: "Снятие эффекта",
    other: "Прочее",
  };

  const fusionProtectionNote =
    "Стартовые карты и карты с блоком торговли нельзя использовать в слиянии.";
  const isEvolutionLockedCard = (card) => Boolean(card?.tradeLocked);

  const upgradeNote = "Для прокачки можно использовать любые ваши карты.";
  const fusionUpgradeWarningText =
    "В слиянии участвует уже прокачанная карта. Её уровни и вложенные ресурсы будут потеряны.";
  const hasUpgradeProgress = (card) =>
    (Number(card?.lvl) || 1) > 1 || Number(card?.upgradeBonus || 0) > 0;

  const handleCardSelect = async (card) => {
    if (!card.original_id) {
      setSelectedCard(card);
      setShowCardModal(false);
      return;
    }

    try {
      const templateRef = doc(db, "cards", card.original_id);
      const templateSnap = await getDoc(templateRef);
      const templateData = templateSnap.exists() ? templateSnap.data() : {};

      setSelectedCard({
        ...card,
        templateDot: Array.isArray(templateData.damage_over_time)
          ? templateData.damage_over_time
          : [],
      });
    } catch (error) {
      console.error("Ошибка загрузки шаблона карты:", error);
      setSelectedCard(card); // fallback
    }

    setShowCardModal(false);
  };

  const infoContent = (
    <div style={{ lineHeight: "1.5", fontSize: "15px" }}>
      <h3 style={{ marginBottom: "8px", color: "var(--accent-yellow)" }}>
        Повышение ранга карты
      </h3>
      <p style={{ marginBottom: "16px" }}>
        <span style={{ color: "var(--accent-yellow)", fontWeight: "bold" }}>
          Повышение ранга
        </span>{" "}
        — ключ к раскрытию полного потенциала карты.
      </p>

      <h4 style={{ marginBottom: "8px", color: "var(--accent-yellow)" }}>
        Что нужно для улучшения
      </h4>
      <ul style={{ marginBottom: "16px", paddingLeft: "20px" }}>
        <li>
          <span style={{ color: "var(--accent-yellow)", fontWeight: "bold" }}>
            Монеты:
          </span>{" "}
          стоимость = уровень × 100
        </li>
        <li>
          <span style={{ color: "var(--accent-yellow)", fontWeight: "bold" }}>
            Secret Recipes:
          </span>{" "}
          требуются с 2 уровня (уровень - 1)
        </li>
      </ul>

      <h4 style={{ marginBottom: "8px", color: "var(--accent-yellow)" }}>
        Шанс успеха
      </h4>
      <ul style={{ marginBottom: "16px", paddingLeft: "20px" }}>
        <li>Начинается с высоких значений, но падает с каждым уровнем.</li>
        <li>Чем выше уровень — тем больше решает удача или стратегия.</li>
      </ul>

      <h4 style={{ marginBottom: "8px", color: "var(--accent-yellow)" }}>
        Неудача — не всегда плохо
      </h4>
      <ul style={{ marginBottom: "16px", paddingLeft: "20px" }}>
        <li>
          При провале шанс на успех в следующий раз{" "}
          <span style={{ color: "var(--accent-yellow)" }}>увеличивается</span>.
        </li>
        <li>Терпение и подготовка иногда важнее спешки.</li>
      </ul>

      <h4 style={{ marginBottom: "8px", color: "var(--accent-yellow)" }}>
        Предпросмотр
      </h4>
      <ul style={{ marginBottom: "16px", paddingLeft: "20px" }}>
        <li>
          Показывает, как изменятся характеристики карты на следующем уровне.
        </li>
        <li>
          Некоторые эффекты растут{" "}
          <span style={{ color: "var(--accent-yellow)" }}>неравномерно</span>.
        </li>
        <li>
          Есть характеристики, которые можно усиливать бесконечно, если знать, в
          какую карту вкладываться.
        </li>
      </ul>

      <h4 style={{ marginBottom: "8px", color: "var(--accent-yellow)" }}>
        Подсказка
      </h4>
      <ul style={{ marginBottom: "16px", paddingLeft: "20px" }}>
        <li>
          Не все бонусы заметны сразу. Некоторые начинают работать только при
          определённом уровне или в связке с другими картами.
        </li>
        <li>
          Иногда стоит оставить карту на текущем уровне, чтобы использовать
          ресурсы более эффективно.
        </li>
      </ul>

      <h4 style={{ marginBottom: "8px", color: "var(--accent-yellow)" }}>
        Совет
      </h4>
      <p>
        Если вероятность успеха слишком мала, подумайте, готовы ли вы рискнуть.
        Иногда{" "}
        <span style={{ color: "var(--accent-yellow)", fontWeight: "bold" }}>
          провал
        </span>{" "}
        —
        это шаг к большой победе.
      </p>
    </div>
  );

  const getBaseSuccessRate = (level) => {
    const lvl = Math.max(1, Number(level));
    if (lvl === 1) return 1;
    if (lvl === 2) return 0.75;
    if (lvl === 3) return 0.6;
    if (lvl === 4) return 0.5;
    if (lvl === 5) return 0.4;
    if (lvl === 6) return 0.3;
    if (lvl === 7) return 0.25;
    if (lvl === 8) return 0.2;
    if (lvl === 9) return 0.15;
    if (lvl === 10) return 0.1;
    if (lvl === 11) return 0.05;
    const rate = 0.05 - 0.01 * (lvl - 11);
    return rate > 0.01 ? rate : 0.01;
  };

  const getSuccessRate = (level, bonus) => {
    const baseRate = getBaseSuccessRate(level);
    const total = baseRate + (bonus || 0);
    return total > 1 ? 1 : total;
  };

  const cloneUpgradeCardSnapshot = (card) => {
    if (!card) return null;

    return {
      ...card,
      bonus: card.bonus ? { ...card.bonus } : card.bonus,
      damage_over_time: Array.isArray(card.damage_over_time)
        ? [...card.damage_over_time]
        : card.damage_over_time,
      damage_delayed: Array.isArray(card.damage_delayed)
        ? [...card.damage_delayed]
        : card.damage_delayed,
      templateDot: Array.isArray(card.templateDot)
        ? [...card.templateDot]
        : card.templateDot,
    };
  };

  const selectedCardLevel = selectedCard ? Number(selectedCard.lvl) || 1 : 0;
  const selectedCardUpgradeCost = selectedCard ? selectedCardLevel * 100 : 0;
  const selectedCardSecretCost = selectedCard
    ? Math.max(0, selectedCardLevel - 1)
    : 0;
  const selectedCardSuccessPercent = selectedCard
    ? Math.round(
        getSuccessRate(selectedCardLevel, selectedCard.upgradeBonus || 0) * 100
      )
    : 0;
  const selectedCardBaseChancePercent = selectedCard
    ? Math.round(getBaseSuccessRate(selectedCardLevel) * 100)
    : 0;
  const selectedCardBonusPercent = selectedCard
    ? ((selectedCard.upgradeBonus || 0) * 100).toFixed(2)
    : "0.00";
  const selectedCardEffectLabel = selectedCard
    ? characteristicLabels[getCardCharacteristicType(selectedCard)] ||
      characteristicLabels.other
    : "—";
  const hasEnoughCoins = coinBalance >= selectedCardUpgradeCost;
  const hasEnoughSecrets = secretBalance >= selectedCardSecretCost;
  const canUpgradeSelectedCard =
    Boolean(selectedCard) && hasEnoughCoins && hasEnoughSecrets;
  const upgradeMissingCoins = Math.max(0, selectedCardUpgradeCost - coinBalance);
  const upgradeMissingSecrets = Math.max(
    0,
    selectedCardSecretCost - secretBalance
  );
  const upgradeResourceHint = !selectedCard
    ? "Сначала выберите карту для прокачки."
    : canUpgradeSelectedCard
      ? "Монет и рецептов хватает для попытки."
      : [
          upgradeMissingCoins ? `${upgradeMissingCoins} монет` : null,
          upgradeMissingSecrets
            ? `${upgradeMissingSecrets} SecretRecipes`
            : null,
        ]
          .filter(Boolean)
          .join(" · ");
  const upgradeActionSubtitle = !selectedCard
    ? "Нажмите на карту, чтобы выбрать её для прокачки."
    : !canUpgradeSelectedCard
      ? "Недостающие валюты подсвечены ниже, после пополнения можно сразу запускать попытку."
      : selectedCardBonusPercent !== "0.00"
        ? `После неудач накоплен бонус шанса +${selectedCardBonusPercent}%.`
        : "Следующий уровень усилит параметры, показанные в сравнении ниже.";
  const upgradeCoinStatusLabel = !selectedCard
    ? "Стоимость откроется после выбора карты."
    : hasEnoughCoins
      ? `${selectedCardUpgradeCost} монет на попытку`
      : `Не хватает ${upgradeMissingCoins} монет`;
  const upgradeSecretStatusLabel = !selectedCard
    ? "SecretRecipes понадобятся только со 2 уровня."
    : selectedCardSecretCost === 0
      ? "На этом уровне рецепты не нужны."
      : hasEnoughSecrets
        ? `${selectedCardSecretCost} ${
            selectedCardSecretCost === 1 ? "рецепт" : "рецепта"
          } на попытку`
        : `Не хватает ${upgradeMissingSecrets} SecretRecipes`;
  const upgradeStatusLabel = !selectedCard
    ? "Выберите карту"
    : canUpgradeSelectedCard
      ? "Можно прокачать"
      : "Не хватает валюты";
  const upgradeStatusToneClass = !selectedCard
    ? "fusion-chip-value--muted"
    : canUpgradeSelectedCard
      ? "fusion-chip-value--ready"
      : "fusion-chip-value--warning";
  const upgradeFlowState = animating
    ? "upgrading"
    : upgradeResult === "success"
      ? "success"
      : upgradeResult === "fail"
        ? "failure"
        : "idle";
  const upgradeMotionClass =
    upgradeFlowState !== "idle" ? `upgrade-flow--${upgradeFlowState}` : "";
  const isUpgradeMotionLocked = animating || Boolean(upgradeResult);
  const upgradeDisplayStatusLabel = !selectedCard
    ? "Выберите карту"
    : upgradeFlowState === "upgrading"
      ? "Прокачка"
      : upgradeFlowState === "success"
        ? "Успех"
        : upgradeFlowState === "failure"
          ? "Сбой"
          : canUpgradeSelectedCard
            ? "Можно прокачать"
            : "Не хватает валюты";
  const upgradeDisplayStatusToneClass = !selectedCard
    ? "fusion-chip-value--muted"
    : upgradeFlowState === "upgrading"
      ? "fusion-chip-value--charging"
      : upgradeFlowState === "success"
        ? "fusion-chip-value--success"
        : upgradeFlowState === "failure"
          ? "fusion-chip-value--failure"
          : canUpgradeSelectedCard
            ? "fusion-chip-value--ready"
            : "fusion-chip-value--warning";
  void upgradeStatusLabel;
  void upgradeStatusToneClass;
  const upgradeStageBaseCard =
    upgradeAttemptBaseCard && (animating || upgradeResult)
      ? upgradeAttemptBaseCard
      : selectedCard;
  const upgradeStageTargetCard =
    upgradeAttemptBaseCard && (animating || upgradeResult === "success")
      ? upgradeResult === "success"
        ? selectedCard
        : upgradeAttemptPreviewCard
      : null;
  const showUpgradeStageTarget =
    Boolean(upgradeStageBaseCard) && Boolean(upgradeStageTargetCard);
  const upgradeStageFromLevel = upgradeStageBaseCard
    ? Number(upgradeStageBaseCard.lvl) || 1
    : 0;
  const upgradeStageToLevel = upgradeStageTargetCard
    ? Number(upgradeStageTargetCard.lvl) || upgradeStageFromLevel + 1
    : 0;

  const upgradeSelectedCard = async () => {
    if (!selectedCard || !uid || !userData) return;

    setLoadingUpgrade(true);
    setUpgradeResult(null);
    setAnimationSuccess(null);
    setUpgradeAttemptBaseCard(cloneUpgradeCardSnapshot(selectedCard));
    setUpgradeAttemptPreviewCard(getUpgradePreviewCard(selectedCard));
    setAnimating(true);

    const currentLevel = selectedCard.lvl || 1;
    const upgradeCost = currentLevel * 100;
    const secretCost = Math.max(0, currentLevel - 1);

    if ((userData.balance ?? 0) < upgradeCost) {
      alert(`Недостаточно монет: требуется ${upgradeCost}`);
      setLoadingUpgrade(false);
      setAnimating(false);
      setUpgradeAttemptBaseCard(null);
      setUpgradeAttemptPreviewCard(null);
      return;
    }

    if ((userData.SecretRecipes ?? 0) < secretCost) {
      alert(`Недостаточно SecretRecipes: требуется ${secretCost}`);
      setLoadingUpgrade(false);
      setAnimating(false);
      setUpgradeAttemptBaseCard(null);
      setUpgradeAttemptPreviewCard(null);
      return;
    }

    const currentBonus = selectedCard.upgradeBonus || 0;
    const successRate = getSuccessRate(currentLevel, currentBonus);
    const success = Math.random() < successRate;
    const upgradeChargeDurationMs = success ? 2200 : 3200;
    const upgradeResultDurationMs = success ? 1400 : 2000;

    try {
      // 1. Получаем пользователя
      const userRef = doc(db, "users", uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) throw new Error("Пользователь не найден");
      const userDoc = userSnap.data();

      // 2. Получаем данные карты из RTDB
      const cardRef = databaseRef(database, `cards/${selectedCard.card_id}`);
      const cardSnap = await rtdbGet(cardRef);
      if (!cardSnap.exists()) throw new Error("Карта не найдена");
      const cardData = cardSnap.val();

      const updatedCard = { ...cardData };

      // 3. Загружаем шаблон карты из Firestore по original_id
      if (!updatedCard.original_id)
        throw new Error("original_id карты отсутствует");
      const templateRef = doc(db, "cards", updatedCard.original_id);
      const templateSnap = await getDoc(templateRef);
      if (!templateSnap.exists()) throw new Error("Шаблон карты не найден");
      const templateData = templateSnap.data();

      // Определяем изначальную длину damage_over_time из шаблона
      const originalDot = Array.isArray(templateData.damage_over_time)
        ? templateData.damage_over_time
        : null;
      const originalDotLength = originalDot ? originalDot.length : 0;

      if (success) {
        updatedCard.lvl = (updatedCard.lvl || 1) + 1;
        updatedCard.bonus = updatedCard.bonus || {};

        const inc = Number(updatedCard.increase ?? 1);

        if ("damage" in updatedCard) {
          updatedCard.bonus.damage = (updatedCard.bonus.damage || 0) + inc;
        }
        if ("heal" in updatedCard) {
          updatedCard.bonus.heal = (updatedCard.bonus.heal || 0) + inc;
        }
        if ("damage_multiplier" in updatedCard) {
          updatedCard.bonus.damage_multiplier = parseFloat(
            ((updatedCard.bonus.damage_multiplier || 0) + inc).toFixed(3)
          );
        }
        if (Array.isArray(updatedCard.damage_over_time)) {
          const dot = [...updatedCard.damage_over_time];
          const dynamicInc = inc;

          if (dot.length < originalDotLength + 1) {
            dot.push(dynamicInc);
          } else {
            dot[originalDotLength] += dynamicInc;
          }

          updatedCard.damage_over_time = dot;
        }

        if (Array.isArray(updatedCard.damage_delayed)) {
          const base = updatedCard.damage_delayed[2] || 0;
          const incDelayed = Number(
            updatedCard.bonus?.damage_delayed_percent_increase ?? 0.1
          );
          updatedCard.damage_delayed[2] = +(base + incDelayed).toFixed(3);
          updatedCard.bonus.damage_delayed_percent =
            updatedCard.damage_delayed[2];
        }

        updatedCard.upgradeBonus = 0;
      } else {
        updatedCard.upgradeBonus =
          (updatedCard.upgradeBonus || 0) + UPGRADE_FAIL_BONUS_STEP;
      }

      // Сохраняем обновления
      await rtdbUpdate(cardRef, updatedCard);
      await updateDoc(userRef, {
        balance: (userDoc.balance ?? 0) - upgradeCost,
        SecretRecipes: (userDoc.SecretRecipes ?? 0) - secretCost,
        "stats.coins_spent":
          (userDoc.stats?.coins_spent ?? 0) + upgradeCost,
      });
      await completeDailyTask(database, uid, DAILY_TASK_IDS, "daily_upgrade");

      setTimeout(() => {
        const resolvedCard = { ...updatedCard, card_id: selectedCard.card_id };

        setSelectedCard(resolvedCard);
        setPlayerCards((prev) =>
          prev.map((c) =>
            c.card_id === selectedCard.card_id
              ? resolvedCard
              : c
          )
        );
        setCoinBalance((prev) => Math.max(0, prev - upgradeCost));
        setSecretBalance((prev) => Math.max(0, prev - secretCost));
        if (success) {
          setUpgradeAttemptPreviewCard(resolvedCard);
        }

        setAnimating(false);
        setAnimationSuccess(success);
        setUpgradeResult(success ? "success" : "fail");
        setLoadingUpgrade(false);
        setTimeout(() => {
          setUpgradeResult(null);
          setAnimationSuccess(null);
          setUpgradeAttemptBaseCard(null);
          setUpgradeAttemptPreviewCard(null);
        }, upgradeResultDurationMs);
      }, upgradeChargeDurationMs);
    } catch (e) {
      console.error("Ошибка улучшения:", e);
      alert("Произошла ошибка при улучшении.");
      setLoadingUpgrade(false);
      setAnimating(false);
      setAnimationSuccess(null);
      setUpgradeAttemptBaseCard(null);
      setUpgradeAttemptPreviewCard(null);
    }
  };

  const fusionCards = fusionSlots.filter(Boolean);
  const fusionBaseChance = fusionCards.length * 20;
  const fusionCharacteristic = fusionCards.length
    ? getCardCharacteristicType(fusionCards[0])
    : null;
  const fusionRarity = fusionCards.length
    ? normalizeRarity(fusionCards[0].rarity)
    : null;
  const fusionRarityIndex = fusionRarity
    ? RARITY_ORDER.indexOf(fusionRarity)
    : -1;
  const fusionNextRarity =
    fusionRarityIndex >= 0 && fusionRarityIndex < RARITY_ORDER.length - 1
      ? RARITY_ORDER[fusionRarityIndex + 1]
      : null;
  const fusionCostPerPercent =
    fusionNextRarity === "легендарная"
      ? 3
      : fusionNextRarity === "эпическая"
        ? 2
        : 1;
  const fusionMaxBonus = Math.max(
    0,
    Math.min(
      100 - fusionBaseChance,
      Math.floor(secretBalance / fusionCostPerPercent)
    )
  );
  const fusionTotalChance = Math.min(100, fusionBaseChance + fusionBonus);
  const fusionFilledCount = fusionCards.length;
  const fusionRemainingSlots = Math.max(0, fusionSlots.length - fusionFilledCount);
  const fusionSpentRecipes = fusionBonus * fusionCostPerPercent;
  const fusionTypeCompactLabel = fusionCharacteristic
    ? (
        {
          damage: "Урон",
          heal: "Хил",
          damage_multiplier: "Множ.",
          damage_over_time: "DoT",
          remove_multiplier: "Снятие",
          other: "Прочее",
        }[fusionCharacteristic] || characteristicLabels[fusionCharacteristic]
      )
    : "—";
  const fusionCurrentRarityLabel = fusionRarity || "не выбрана";
  const fusionTargetRarityLabel = fusionNextRarity || "—";
  const fusionCurrentRarityCompactLabel = (
    {
      обычная: "Обыч.",
      редкая: "Редк.",
      эпическая: "Эпик",
      легендарная: "Легенд.",
    }[fusionRarity] || fusionCurrentRarityLabel
  );
  const fusionTargetRarityCompactLabel = (
    {
      обычная: "Обыч.",
      редкая: "Редк.",
      эпическая: "Эпик",
      легендарная: "Легенд.",
    }[fusionNextRarity] || fusionTargetRarityLabel
  );
  const fusionModalTitle = fusionCharacteristic
    ? `Тип: ${characteristicLabels[fusionCharacteristic]}`
    : "Выберите первую карту";
  const fusionCompactStatus = !fusionFilledCount
    ? "Нужна 1 карта"
    : fusionRemainingSlots > 0
      ? `Ещё ${fusionRemainingSlots}`
      : "Готово";

  const fusionHasUpgradedCards = fusionCards.some(hasUpgradeProgress);
  const fusionGuideCards = !fusionFilledCount
    ? [
        {
          label: "Старт",
          value: "Добавьте первую карту, чтобы зафиксировать тип и редкость.",
          accent: true,
        },
        {
          label: "Правило",
          value: "Для слияния нужны 5 карт одного эффекта и одной редкости.",
        },
        {
          label: "Бонус",
          value: "SecretRecipes докупают шанс после выбора первой карты.",
        },
      ]
    : [
        {
          label: "Правило",
          value: "Все 5 слотов заполняются картами одного эффекта и одной редкости.",
          accent: true,
        },
        fusionHasUpgradedCards
          ? {
              label: "Риск",
              value:
                "У выбранных карт есть прогресс: уровень и бонус после неудач сгорят.",
            }
          : {
              label: "Безопасность",
              value:
                "Обычные карты без вложенного прогресса безопаснее для слияния.",
            },
        {
          label: "Пул награды",
          value: fusionTemplatesLoading
            ? "Подбираем возможные награды для текущего сочетания."
            : fusionPossibleCards.length
              ? `${fusionPossibleCards.length} карт доступно в целевой редкости.`
              : "Пул награды станет доступен после подбора подходящих карт.",
        },
      ];

  const fetchFusionTemplates = useCallback(
    async (targetRarity, targetCharacteristic) => {
      setFusionTemplatesLoading(true);
      try {
        const shopSnapshot = await getDocs(collection(db, "shop"));
        if (shopSnapshot.empty) {
          setFusionPossibleCards([]);
          return [];
        }

        const shopCardsMap = {};
        shopSnapshot.forEach((docSnap) => {
          const data = docSnap.data();
          shopCardsMap[docSnap.id] = {
            increase: data.increase,
          };
        });

        const cardIds = new Set(Object.keys(shopCardsMap));
        const templatesSnap = await getDocs(collection(db, "cards"));
        const availableTemplates = [];
        templatesSnap.forEach((docSnap) => {
          const templateData = docSnap.data();
          if (!cardIds.has(docSnap.id)) return;
          const templateRarity = normalizeRarity(templateData.rarity);
          const templateType = getCardCharacteristicType(templateData);
          if (
            templateRarity === targetRarity &&
            templateType === targetCharacteristic
          ) {
            availableTemplates.push({
              id: docSnap.id,
              data: {
                ...templateData,
                increase:
                  shopCardsMap[docSnap.id]?.increase ?? templateData.increase,
              },
            });
          }
        });

        setFusionPossibleCards(availableTemplates);
        return availableTemplates;
      } catch (error) {
        console.error("Ошибка загрузки вариантов слияния:", error);
        setFusionPossibleCards([]);
        return [];
      } finally {
        setFusionTemplatesLoading(false);
      }
    },
    []
  );

  const fetchFusionAvailability = useCallback(async () => {
    setFusionAvailabilityLoading(true);
    try {
      const shopSnapshot = await getDocs(collection(db, "shop"));
      if (shopSnapshot.empty) {
        setFusionAvailabilityMap(new Set());
        return;
      }

      const shopCardsMap = {};
      shopSnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        shopCardsMap[docSnap.id] = {
          increase: data.increase,
        };
      });

      const cardIds = new Set(Object.keys(shopCardsMap));
      const templatesSnap = await getDocs(collection(db, "cards"));
      const availablePairs = new Set();
      templatesSnap.forEach((docSnap) => {
        if (!cardIds.has(docSnap.id)) return;
        const templateData = docSnap.data();
        const templateRarity = normalizeRarity(templateData.rarity);
        const templateType = getCardCharacteristicType(templateData);
        if (!templateRarity || !templateType) return;
        availablePairs.add(`${templateRarity}:${templateType}`);
      });

      setFusionAvailabilityMap(availablePairs);
    } catch (error) {
      console.error("Ошибка загрузки доступных карт для слияния:", error);
      setFusionAvailabilityMap(new Set());
    } finally {
      setFusionAvailabilityLoading(false);
      setFusionAvailabilityLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!fusionCharacteristic || !fusionNextRarity || fusionCards.length === 0) {
      setFusionPossibleCards([]);
      return;
    }

    fetchFusionTemplates(fusionNextRarity, fusionCharacteristic);
  }, [
    fetchFusionTemplates,
    fusionCards.length,
    fusionCharacteristic,
    fusionNextRarity,
  ]);

  useEffect(() => {
    if (activeTab !== "fusion") return;
    if (fusionAvailabilityLoaded || fusionAvailabilityLoading) return;
    fetchFusionAvailability();
  }, [
    activeTab,
    fetchFusionAvailability,
    fusionAvailabilityLoaded,
    fusionAvailabilityLoading,
  ]);

  useEffect(() => {
    if (fusionBonus > fusionMaxBonus) {
      setFusionBonus(fusionMaxBonus);
    }
  }, [fusionBonus, fusionMaxBonus]);

  useEffect(() => {
    if (!fusionHasUpgradedCards && showFusionWarning) {
      setShowFusionWarning(false);
    }
  }, [fusionHasUpgradedCards, showFusionWarning]);

  const handleOpenFusionModal = (index) => {
    setFusionError("");
    setFusionSlotIndex(index);
    setShowFusionModal(true);
    if (!fusionAvailabilityLoaded && !fusionAvailabilityLoading) {
      fetchFusionAvailability();
    }
  };

  const handleRemoveFusionCard = (index) => {
    setFusionSlots((prev) => {
      const next = [...prev];
      next[index] = null;
      return next;
    });
  };

  const handleFusionCardSelect = async (card) => {
    if (fusionSlotIndex === null) return;
    if (isEvolutionLockedCard(card)) {
      setFusionError(fusionProtectionNote);
      return;
    }
    const cardType = getCardCharacteristicType(card);
    if (fusionCharacteristic && cardType !== fusionCharacteristic) {
      setFusionError("Можно выбирать карты только с одним типом эффекта.");
      return;
    }
    const cardRarity = normalizeRarity(card.rarity);
    const cardRarityIndex = RARITY_ORDER.indexOf(cardRarity);
    const nextRarity =
      cardRarityIndex >= 0 && cardRarityIndex < RARITY_ORDER.length - 1
        ? RARITY_ORDER[cardRarityIndex + 1]
        : null;
    if (!nextRarity) {
      setFusionError("Для слияния нужна карта не выше эпической редкости.");
      return;
    }
    if (fusionRarity && cardRarity !== fusionRarity) {
      setFusionError("Можно выбирать карты только одной редкости.");
      return;
    }
    if (fusionSlots.some((slot) => slot?.card_id === card.card_id)) {
      setFusionError("Эта карта уже выбрана.");
      return;
    }

    if (fusionCharacteristic && fusionPossibleCards.length === 0) {
      setFusionError("Для выбранного типа нет доступных карт для слияния.");
      return;
    }

    if (!fusionCharacteristic) {
      const availableTemplates = await fetchFusionTemplates(
        nextRarity,
        cardType
      );
      if (!availableTemplates.length) {
        setFusionError("Для выбранного типа нет доступных карт для слияния.");
        return;
      }
    }

    setFusionError("");
    setFusionSlots((prev) => {
      const next = [...prev];
      next[fusionSlotIndex] = card;
      return next;
    });
    setShowFusionModal(false);
  };

  const handleFusionAttempt = async () => {
    if (!uid || fusionCards.length === 0 || fusionInProgress) return;

    if (fusionCards.some((card) => isEvolutionLockedCard(card))) {
      setFusionError(fusionProtectionNote);
      return;
    }

    setFusionError("");
    setFusionResult(null);
    setFusionRewardCard(null);
    setShowFusionRewardModal(false);
    setFusionInProgress(true);

    const baseChance = fusionCards.length * 20;
    const totalChance = Math.min(100, baseChance + fusionBonus);
    const nextRarity = fusionNextRarity;
    const totalCost = fusionBonus * fusionCostPerPercent;

    if (!nextRarity) {
      setFusionError("Для слияния нужна карта не выше эпической редкости.");
      setFusionInProgress(false);
      return;
    }

    try {
      const userRef = doc(db, "users", uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) throw new Error("Пользователь не найден.");
      const userDoc = userSnap.data();

      if ((userDoc.SecretRecipes ?? 0) < totalCost) {
        setFusionError(
          "Недостаточно SecretRecipes для выбранного бонуса."
        );
        setFusionInProgress(false);
        return;
      }

      const success = Math.random() * 100 < totalChance;
      let newCardPayload = null;

      if (success) {
        const availableTemplates =
          fusionPossibleCards.length > 0
            ? fusionPossibleCards
            : await fetchFusionTemplates(nextRarity, fusionCharacteristic);

        if (!availableTemplates.length) {
          throw new Error("Не найдено подходящих карт для слияния.");
        }

        const selectedTemplate =
          availableTemplates[
            Math.floor(Math.random() * availableTemplates.length)
          ];
        const newId = crypto.randomUUID();
        newCardPayload = {
          id: newId,
          data: selectedTemplate.data,
          templateId: selectedTemplate.id,
        };
        setFusionRewardCard({
          ...selectedTemplate.data,
          card_id: newId,
          original_id: selectedTemplate.id,
          lvl: 1,
        });
        setShowFusionRewardModal(true);
      }

      const consumedIds = fusionCards.map((card) => card.card_id);
      const updatedCards = (userDoc.cards || []).filter(
        (id) => !consumedIds.includes(id)
      );
      const updatedRaid = (userDoc.deck_raid || []).filter(
        (id) => !consumedIds.includes(id)
      );
      const updatedPvp = (userDoc.deck_pvp || []).filter(
        (id) => !consumedIds.includes(id)
      );

      if (newCardPayload) {
        const { data, templateId, id } = newCardPayload;
        await rtdbSet(databaseRef(database, `cards/${id}`), {
          ...data,
          lvl: 1,
          owner: uid,
          fleet: parseFloat(Math.random().toFixed(10)),
          sell: false,
          original_id: templateId,
          upgradeBonus: 0,
          increase: data.increase ?? 1,
        });
        updatedCards.push(id);
      }

      await updateDoc(userRef, {
        cards: updatedCards,
        deck_raid: updatedRaid,
        deck_pvp: updatedPvp,
        SecretRecipes: (userDoc.SecretRecipes ?? 0) - totalCost,
      });

      await Promise.all(
        consumedIds.map((cardId) =>
          rtdbRemove(databaseRef(database, `cards/${cardId}`))
        )
      );

      setSecretBalance((prev) => Math.max(0, prev - totalCost));
      setPlayerCards((prev) => {
        const remaining = prev.filter(
          (card) => !consumedIds.includes(card.card_id)
        );
        if (newCardPayload) {
          const { data, id, templateId } = newCardPayload;
          remaining.push({
            ...data,
            card_id: id,
            original_id: templateId,
            lvl: 1,
            owner: uid,
            inRaid: false,
            inPvp: false,
            upgradeBonus: 0,
            increase: data.increase ?? 1,
          });
        }
        return remaining;
      });

      if (selectedCard && consumedIds.includes(selectedCard.card_id)) {
        setSelectedCard(null);
      }

      setFusionSlots(Array(5).fill(null));
      setFusionBonus(0);
      setFusionResult(success ? "success" : "fail");
    } catch (error) {
      console.error("Ошибка слияния:", error);
      setFusionError("Не удалось выполнить слияние.");
    } finally {
      setFusionInProgress(false);
      setTimeout(() => setFusionResult(null), 2000);
    }
  };

  const availableUpgradeCards = useMemo(() => playerCards, [playerCards]);

  const availableFusionCards = useMemo(
    () =>
      playerCards.filter((card) => {
        if (isEvolutionLockedCard(card)) {
          return false;
        }
        if (fusionSlots.some((slot) => slot?.card_id === card.card_id)) {
          return false;
        }
        const cardRarity = normalizeRarity(card.rarity);
        const cardRarityIndex = RARITY_ORDER.indexOf(cardRarity);
        if (
          cardRarityIndex === -1 ||
          cardRarityIndex >= RARITY_ORDER.length - 1
        ) {
          return false;
        }
        const nextRarity =
          cardRarityIndex >= 0 && cardRarityIndex < RARITY_ORDER.length - 1
            ? RARITY_ORDER[cardRarityIndex + 1]
            : null;
        if (!nextRarity) {
          return false;
        }
        const cardType = getCardCharacteristicType(card);
        if (
          fusionAvailabilityLoaded &&
          !fusionAvailabilityLoading &&
          (!cardType ||
            !fusionAvailabilityMap.has(`${nextRarity}:${cardType}`))
        ) {
          return false;
        }
        const matchesCharacteristic = fusionCharacteristic
          ? cardType === fusionCharacteristic
          : true;
        const matchesRarity = fusionRarity
          ? normalizeRarity(card.rarity) === fusionRarity
          : true;
        return matchesCharacteristic && matchesRarity;
      }),
    [
      fusionAvailabilityLoaded,
      fusionAvailabilityLoading,
      fusionAvailabilityMap,
      fusionCharacteristic,
      fusionRarity,
      fusionSlots,
      playerCards,
    ]
  );

  const renderCardDetails = (card) => {
    const details = [];

    if (card.random_value !== undefined)
      details.push(`Случайное значение: ${card.random_value}`);
    const bonus = card.bonus || {};
    if (card.damage !== undefined) {
      const total = card.damage + (bonus.damage || 0);
      details.push(`Урон: ${total} `);
    }

    if (card.heal !== undefined) {
      const total = card.heal + (bonus.heal || 0);
      details.push(`Лечение: ${total} `);
    }

    if (card.damage_multiplier !== undefined) {
      const total = card.damage_multiplier + (bonus.damage_multiplier || 0);
      details.push(`Множитель урона: x${total.toFixed(2)} `);
    }

    if (
      Array.isArray(card.damage_over_time) &&
      card.damage_over_time.length > 0
    ) {
      const dotString = card.damage_over_time.join("-");
      details.push(`Урон по ходам: ${dotString}`);
    }

    // Добавим отображение damage_delayed, если есть
    if (Array.isArray(card.damage_delayed)) {
      const delayedPercent = card.damage_delayed[2] || 0;
      details.push(`Задержанный урон: ${delayedPercent.toFixed(3)}`);
    }

    if (card.remove_multiplier) details.push(`Удаляет множитель`);

    return (
      <div className="card-details">
        {details.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
    );
  };

  const formatUpgradeProgressValue = (type, value) => {
    if (value === undefined || value === null) return "—";

    switch (type) {
      case "damage_multiplier":
        return `x${Number(value).toFixed(2)}`;
      case "damage_over_time":
        return Array.isArray(value) && value.length ? value.join("-") : "—";
      case "damage_delayed":
        return Number(value).toFixed(3);
      default:
        return String(value);
    }
  };

  const getUpgradePreviewCard = (card) => {
    if (!card) return null;
    const preview = {
      ...card,
      bonus: { ...(card.bonus || {}) },
      lvl: (card.lvl || 1) + 1,
    };

    const inc = Number(preview.increase) || 1;

    if ("damage" in preview) {
      preview.bonus.damage = (preview.bonus.damage || 0) + inc;
    }
    if ("heal" in preview) {
      preview.bonus.heal = (preview.bonus.heal || 0) + inc;
    }
    if ("damage_multiplier" in preview) {
      preview.bonus.damage_multiplier =
        (preview.bonus.damage_multiplier || 0) + inc;
    }

    if (Array.isArray(card.damage_over_time) && card.damage_over_time.length > 0) {
      const dot = [...card.damage_over_time];
      const templateDot = Array.isArray(card.templateDot) ? card.templateDot : [];
      const templateLength = templateDot.length;

      if (dot.length < templateLength + 1) {
        dot.push(inc);
      } else {
        dot[templateLength] += inc;
      }

      preview.damage_over_time = dot;
    } else {
      delete preview.damage_over_time;
    }

    if (Array.isArray(card.damage_delayed)) {
      const nextDelayed = [...card.damage_delayed];
      const currentPercent = nextDelayed[2] || 0;
      const increase = preview.bonus?.damage_delayed_percent_increase || 0.1;
      nextDelayed[2] = +(currentPercent + increase).toFixed(3);
      preview.damage_delayed = nextDelayed;
    }

    return preview;
  };

  const getUpgradeProgressItems = (card) => {
    if (!card) return [];
    const preview = getUpgradePreviewCard(card);

    const currentBonus = card.bonus || {};
    const previewBonus = preview.bonus || {};
    const items = [];

    if (card.damage !== undefined) {
      items.push({
        label: characteristicLabels.damage,
        current: formatUpgradeProgressValue(
          "damage",
          card.damage + (currentBonus.damage || 0)
        ),
        next: formatUpgradeProgressValue(
          "damage",
          preview.damage + (previewBonus.damage || 0)
        ),
      });
    }

    if (card.heal !== undefined) {
      items.push({
        label: characteristicLabels.heal,
        current: formatUpgradeProgressValue(
          "heal",
          card.heal + (currentBonus.heal || 0)
        ),
        next: formatUpgradeProgressValue(
          "heal",
          preview.heal + (previewBonus.heal || 0)
        ),
      });
    }

    if (card.damage_multiplier !== undefined) {
      items.push({
        label: characteristicLabels.damage_multiplier,
        current: formatUpgradeProgressValue(
          "damage_multiplier",
          card.damage_multiplier + (currentBonus.damage_multiplier || 0)
        ),
        next: formatUpgradeProgressValue(
          "damage_multiplier",
          preview.damage_multiplier + (previewBonus.damage_multiplier || 0)
        ),
      });
    }

    if (Array.isArray(card.damage_over_time) && card.damage_over_time.length > 0) {
      items.push({
        label: characteristicLabels.damage_over_time,
        current: formatUpgradeProgressValue(
          "damage_over_time",
          card.damage_over_time
        ),
        next: formatUpgradeProgressValue(
          "damage_over_time",
          preview.damage_over_time
        ),
      });
    }

    if (Array.isArray(card.damage_delayed)) {
      items.push({
        label: "Задержанный урон",
        current: formatUpgradeProgressValue(
          "damage_delayed",
          card.damage_delayed[2] || 0
        ),
        next: formatUpgradeProgressValue(
          "damage_delayed",
          preview.damage_delayed?.[2] || 0
        ),
      });
    }

    return items.filter((item) => item.current !== item.next);
  };

  const renderPreviewCard = () => {
    const previewCard =
      upgradeAttemptPreviewCard && (animating || upgradeResult)
        ? upgradeAttemptPreviewCard
        : getUpgradePreviewCard(selectedCard);

    if (!previewCard) {
      return (
        <div className="empty-card">
          <div className="card-name">Предпросмотр</div>
        </div>
      );
    }

    return <FramedCard card={previewCard} showLevel={false} />;
  };

  const upgradeProgressItems = selectedCard
    ? getUpgradeProgressItems(selectedCard)
    : [];

  /* legacy upgrade layout retained only as reference during the mobile UX rewrite
    <div className="upgrade-shell">
      <section className="upgrade-topbar cp-panel">
        <div className="upgrade-metric upgrade-metric--accent">
          <span className="upgrade-metric-label">Шанс</span>
          <strong className="upgrade-metric-value">
            {selectedCard ? `${selectedCardSuccessPercent}%` : "—"}
          </strong>
        </div>
        <div className="upgrade-metric">
          <span className="upgrade-metric-label">Монеты</span>
          <strong className="upgrade-metric-value">
            {selectedCard ? selectedCardUpgradeCost : "—"}
          </strong>
        </div>
        <div className="upgrade-metric">
          <span className="upgrade-metric-label">SecretRecipes</span>
          <strong className="upgrade-metric-value">
            {selectedCard ? selectedCardSecretCost : "—"}
          </strong>
        </div>
        <button
          className="info-buttonU upgrade-help-chip"
          onClick={() => setShowInfo(true)}
          type="button"
          title="Правила прокачки"
        >
          i
        </button>
      </section>

      <section
        className="upgrade-compare cp-panel"
        onPointerMove={handleChaosMove}
        onPointerLeave={handleChaosLeave}
      >
        <div className="upgrade-column upgrade-column--preview">
          <span className="upgrade-stage-label">После</span>
          <div className="card-style upgrade-card-shell upgrade-card-shell--preview">
            {renderPreviewCard()}
          </div>
        </div>

        <div className="upgrade-arrow-area">
          <div className="upgrade-arrow-stack">
            <div className="arrow-up">↑</div>
            <div className="success-rate upgrade-rate-pill">
              {selectedCard ? `${selectedCardSuccessPercent}%` : "Выберите карту"}
            </div>
          </div>
        </div>

        <div className="upgrade-column upgrade-column--current">
          <span className="upgrade-stage-label">
            {selectedCard ? "Сейчас" : "Карта"}
          </span>
          <div
            className={`card-style clickable upgrade-card-shell upgrade-card-shell--current
              ${animating ? "upgrade-glow-pulse upgrade-chaos-active" : ""}
              ${
                animationSuccess === null && animating
                  ? "upgrade-glow-flicker"
                  : ""
              }
              ${animationSuccess === true ? "upgrade-success-glow" : ""}
              ${animationSuccess === false ? "upgrade-fail-shake-glow" : ""}`}
            style={{ position: "relative" }}
            ref={upgradeCardRef}
            onMouseMove={handleChaosMove}
            onMouseLeave={handleChaosLeave}
            onClick={() => setShowCardModal(true)}
          >
            {animating && (
              <>
                <div className="upgrade-chaos-field" />
                <div className="upgrade-chaos-shards" />
                <div className="upgrade-chaos-sparks" />
                <div className="upgrade-chaos-orbs" />
                <div className="upgrade-chaos-parallax" />
              </>
            )}
            {selectedCard ? (
              <>
                <FramedCard card={selectedCard} showLevel={true} />
                {renderCardDetails(selectedCard)}
              </>
            ) : (
              <div className="empty-card">
                <div className="card-name">Выберите карту</div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="upgrade-action-panel cp-panel">
        <div className="upgrade-action-copy">
          <span className="upgrade-action-eyebrow">
            {selectedCard ? selectedCard.name || "Карта выбрана" : "Прокачка"}
          </span>
          <strong className="upgrade-action-title">
            {selectedCard
              ? `Ур. ${selectedCardLevel} → ${selectedCardLevel + 1}`
              : "Выберите карту"}
          </strong>
          <span className="upgrade-action-subtitle">
            {selectedCard
              ? selectedCard.upgradeBonus
                ? `Бонус шанса после неудач: +${selectedCardBonusPercent}%`
                : "Следующий уровень усилит карту."
              : "Нажмите на карту, чтобы выбрать её для прокачки."}
          </span>
        </div>

        <button
          className="upgrade-button upgrade-button--wide"
          onClick={upgradeSelectedCard}
          disabled={!selectedCard || loadingUpgrade || animating}
        >
          {loadingUpgrade ? (
            "Улучшение..."
          ) : selectedCard ? (
            <span className="upgrade-button-cost">
              <span className="upgrade-button-cost-item">
                <span>{selectedCardUpgradeCost}</span>
                <img src="moneta.png" alt="coin" />
              </span>
              <span className="upgrade-button-cost-divider">+</span>
              <span className="upgrade-button-cost-item">
                <span>{selectedCardSecretCost}</span>
                <img src="666666.png" alt="secret" />
              </span>
            </span>
          ) : (
            "Выберите карту"
          )}
        </button>

        {upgradeResult === "success" && (
          <div className="upgrade-result upgrade-success"></div>
        )}
        {upgradeResult === "fail" && (
          <div className="upgrade-result upgrade-failure"></div>
        )}
      </section>
    </div>
  );
  */

  const renderUpgradePanel = () => (
    <div className="upgrade-shell upgrade-shell--fusionized">
      <section
        className={`fusion-topbar upgrade-panel-topbar cp-panel ${upgradeMotionClass}`}
      >
        <div className="fusion-topbar-main upgrade-topbar-main">
          <div className="fusion-chip fusion-chip--accent">
            <span className="fusion-chip-label">Состояние</span>
            <strong
              className={`fusion-chip-value ${upgradeDisplayStatusToneClass}`}
            >
              {upgradeDisplayStatusLabel}
            </strong>
          </div>
          <div className="fusion-chip">
            <span className="fusion-chip-label">Эффект</span>
            <strong className="fusion-chip-value">{selectedCardEffectLabel}</strong>
          </div>
        </div>
        <div className="fusion-chance-pill upgrade-chance-pill">
          <span className="fusion-chance-label">Шанс</span>
          <strong>{selectedCard ? `${selectedCardSuccessPercent}%` : "0%"}</strong>
        </div>
      </section>

      <section
        className={`fusion-stage upgrade-stage upgrade-stage--single cp-panel ${upgradeMotionClass}`}
      >
        <div className="upgrade-stage-grid upgrade-stage-grid--single">
          <div className="upgrade-stage-card upgrade-stage-card--selected">
            <span className="upgrade-stage-card-label">
              {selectedCard ? "Карта для прокачки" : "Выберите карту"}
            </span>
            <div
              className={`card-style clickable upgrade-card-shell upgrade-card-shell--current upgrade-card-shell--selected ${upgradeMotionClass}`}
              style={{ position: "relative" }}
              ref={upgradeCardRef}
              onClick={() => {
                if (!isUpgradeMotionLocked) {
                  setShowCardModal(true);
                }
              }}
            >
              {selectedCard ? (
                <div className="upgrade-card-visual">
                  {showUpgradeStageTarget && (
                    <div className="upgrade-stage-level-track" aria-hidden="true">
                      <span className="upgrade-stage-level-chip upgrade-stage-level-chip--from">
                        {upgradeStageFromLevel}
                      </span>
                      <span className="upgrade-stage-level-connector" />
                      <span className="upgrade-stage-level-chip upgrade-stage-level-chip--to">
                        {upgradeStageToLevel}
                      </span>
                    </div>
                  )}
                  <div className="upgrade-card-layer upgrade-card-layer--base">
                    <FramedCard card={upgradeStageBaseCard} showLevel={false} />
                  </div>
                  {showUpgradeStageTarget && (
                    <div
                      className="upgrade-card-layer upgrade-card-layer--target"
                      aria-hidden="true"
                    >
                      <FramedCard card={upgradeStageTargetCard} showLevel={false} />
                    </div>
                  )}
                  {upgradeFlowState === "success" && (
                    <div
                      className="upgrade-stage-outcome upgrade-stage-outcome--success"
                      aria-hidden="true"
                    >
                      <span className="upgrade-stage-outcome-icon" />
                    </div>
                  )}
                  {upgradeFlowState === "failure" && (
                    <div
                      className="upgrade-stage-outcome upgrade-stage-outcome--failure"
                      aria-hidden="true"
                    >
                      <span className="upgrade-stage-outcome-icon" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="empty-card">
                  <div className="card-name">Выберите карту</div>
                </div>
              )}
            </div>
          </div>
          <div className="upgrade-stage-summary" aria-hidden="true">
            {selectedCard ? (
              <>
                <div className="upgrade-stage-summary-card upgrade-stage-summary-card--accent">
                  <span className="upgrade-stage-summary-label">База</span>
                  <strong className="upgrade-stage-summary-value">
                    {`Шанс без бонуса ${selectedCardBaseChancePercent}%`}
                  </strong>
                </div>
                <div className="upgrade-stage-summary-card">
                  <span className="upgrade-stage-summary-label">Бонус</span>
                  <strong className="upgrade-stage-summary-value">
                    {selectedCardBonusPercent !== "0.00"
                      ? `Накоплено +${selectedCardBonusPercent}% после неудач`
                      : "Дополнительный шанс пока не накоплен"}
                  </strong>
                </div>
                <div className="upgrade-stage-summary-card">
                  <span className="upgrade-stage-summary-label">Ресурсы</span>
                  <strong className="upgrade-stage-summary-value">
                    {upgradeResourceHint}
                  </strong>
                </div>
              </>
            ) : (
              <>
                <div className="upgrade-stage-summary-card upgrade-stage-summary-card--accent">
                  <span className="upgrade-stage-summary-label">Шаг 1</span>
                  <strong className="upgrade-stage-summary-value">
                    Выберите карту для прокачки
                  </strong>
                </div>
                <div className="upgrade-stage-summary-card">
                  <span className="upgrade-stage-summary-label">Шаг 2</span>
                  <strong className="upgrade-stage-summary-value">
                    Проверьте шанс, эффект и стоимость
                  </strong>
                </div>
                <div className="upgrade-stage-summary-card">
                  <span className="upgrade-stage-summary-label">Шаг 3</span>
                  <strong className="upgrade-stage-summary-value">
                    Запустите попытку улучшения
                  </strong>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      <section
        className={`fusion-action-card upgrade-action-card-compact cp-panel ${upgradeMotionClass}`}
      >
        <div className="fusion-action-top">
          <span className="fusion-action-label">Прокачка</span>
          <div className="upgrade-action-top-side">
            {selectedCardBonusPercent !== "0.00" && selectedCard ? (
              <span className="upgrade-action-pill">
                {`Бонус +${selectedCardBonusPercent}%`}
              </span>
            ) : !selectedCard ? (
              <span className="upgrade-action-pill upgrade-action-pill--muted">
                Шаг 1
              </span>
            ) : !canUpgradeSelectedCard ? (
              <span className="upgrade-action-pill upgrade-action-pill--warning">
                Нужны ресурсы
              </span>
            ) : null}
            <button
              className="upgrade-help-inline"
              onClick={() => setShowInfo(true)}
              type="button"
              title="Правила прокачки"
              aria-label="Правила прокачки"
            >
              i
            </button>
          </div>
        </div>

        <div className={`upgrade-action-body${selectedCard ? "" : " is-empty"}`}>
          <div className="upgrade-action-copy">
            <span className="upgrade-action-eyebrow">
              {selectedCard ? selectedCard.name || "Карта выбрана" : "Прокачка"}
            </span>
            <strong className="upgrade-action-title">
              {selectedCard
                ? `Ур. ${selectedCardLevel} → ${selectedCardLevel + 1}`
                : "Выберите карту"}
            </strong>
            <span className="upgrade-action-subtitle">{upgradeActionSubtitle}</span>
          </div>

          {selectedCard ? (
            <div className="upgrade-action-preview">
              <span className="upgrade-action-section-label">
                {upgradeProgressItems.length > 0
                  ? "Следующий прирост"
                  : "Следующий шаг"}
              </span>
              {upgradeProgressItems.length > 0 ? (
                <div className="upgrade-progress-list">
                  {upgradeProgressItems.map((item) => (
                    <div key={item.label} className="upgrade-progress-item">
                      <span className="upgrade-progress-label">{item.label}</span>
                      <strong className="upgrade-progress-values">
                        <span>{item.current}</span>
                        <span className="upgrade-progress-arrow">→</span>
                        <span>{item.next}</span>
                      </strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="upgrade-action-empty-panel">
                  <strong>Следующий уровень готов</strong>
                  <span>Ниже уже показаны ресурсы и кнопка для запуска попытки.</span>
                </div>
              )}
            </div>
          ) : (
            <div className="upgrade-action-empty-state">
              <div className="upgrade-action-empty-panel upgrade-action-empty-panel--slot">
                <div className="upgrade-action-empty-copy">
                  <span className="upgrade-action-section-label">Подготовка</span>
                  <strong>Сначала выберите карту</strong>
                  <span>
                    После выбора здесь останутся только прирост, ресурсы и
                    запуск попытки.
                  </span>
                </div>
                <div className="upgrade-action-empty-slot" aria-hidden="true">
                  <span className="upgrade-action-empty-slot-core">+</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="upgrade-action-footer">
          <div className="upgrade-action-meta">
            <div
              className={`upgrade-resource-card${
                !hasEnoughCoins && selectedCard ? " is-warning" : ""
              }`}
            >
              <small>Монеты на балансе</small>
              <strong>
                <img src="moneta.png" alt="" aria-hidden="true" />
                <span>{coinBalance}</span>
              </strong>
              <em className="upgrade-resource-card-note">{upgradeCoinStatusLabel}</em>
            </div>
            <div
              className={`upgrade-resource-card${
                !hasEnoughSecrets && selectedCard ? " is-warning" : ""
              }`}
            >
              <small>SecretRecipes</small>
              <strong>
                <img src="666666.png" alt="" aria-hidden="true" />
                <span>{secretBalance}</span>
              </strong>
              <em className="upgrade-resource-card-note">{upgradeSecretStatusLabel}</em>
            </div>
          </div>

          <button
            className="upgrade-button fusion-button upgrade-button--wide"
            onClick={upgradeSelectedCard}
            disabled={
              !canUpgradeSelectedCard || loadingUpgrade || isUpgradeMotionLocked
            }
          >
            {loadingUpgrade ? (
              <span className="upgrade-button-stack">
                <span className="upgrade-button-loader" aria-hidden="true">
                  <span className="upgrade-button-loader-ring" />
                  <span className="upgrade-button-loader-dot upgrade-button-loader-dot--left" />
                  <span className="upgrade-button-loader-dot upgrade-button-loader-dot--center" />
                  <span className="upgrade-button-loader-dot upgrade-button-loader-dot--right" />
                </span>
              </span>
            ) : selectedCard ? (
              <span className="upgrade-button-stack">
                <span className="upgrade-button-main">Прокачать карту</span>
                <span className="upgrade-button-cost" aria-label="Стоимость улучшения">
                  <span className="upgrade-button-cost-item">
                    <img src="moneta.png" alt="" aria-hidden="true" />
                    <span>{selectedCardUpgradeCost}</span>
                  </span>
                  <span className="upgrade-button-cost-divider">+</span>
                  <span className="upgrade-button-cost-item">
                    <img src="666666.png" alt="" aria-hidden="true" />
                    <span>{selectedCardSecretCost}</span>
                  </span>
                </span>
              </span>
            ) : (
              "Выберите карту"
            )}
          </button>
        </div>
      </section>
    </div>
  );

  const renderFusionPanel = () => (
    <div className="fusion-panel fusion-panel--compact">
      <section className="fusion-topbar cp-panel">
        <div className="fusion-topbar-main">
          <div className="fusion-chip fusion-chip--accent">
            <span className="fusion-chip-label">Карты</span>
            <strong className="fusion-chip-value">{fusionFilledCount}/5</strong>
          </div>
          <div className="fusion-chip">
            <span className="fusion-chip-label">Тип</span>
            <strong className="fusion-chip-value">
              {fusionTypeCompactLabel}
            </strong>
          </div>
          <div className="fusion-chip">
            <span className="fusion-chip-label">Апгрейд</span>
            <strong className="fusion-chip-value">
              {fusionFilledCount
                ? `${fusionCurrentRarityCompactLabel} → ${fusionTargetRarityCompactLabel}`
                : "—"}
            </strong>
          </div>
        </div>
        <div className="fusion-chance-pill">
          <span className="fusion-chance-label">Шанс</span>
          <strong>{fusionTotalChance}%</strong>
        </div>
      </section>

      <section className="fusion-stage cp-panel">
        <div className="fusion-stage-main">
          <span
            className={`fusion-state-badge${
              fusionFilledCount ? " is-active" : ""
            }`}
          >
            {fusionCompactStatus}
          </span>
          <div className="fusion-inline-meta">
            <span>
              {fusionFilledCount
                ? fusionRemainingSlots > 0
                  ? `Осталось добавить ещё ${fusionRemainingSlots} карт.`
                  : "Слоты заполнены, можно запускать попытку."
                : "Первая карта зафиксирует тип эффекта и редкость."}
            </span>
            <span>
              {fusionFilledCount
                ? "SecretRecipes повышают только шанс и не меняют пул награды."
                : "Шанс можно докупить рецептами после выбора первой карты."}
            </span>
          </div>
        </div>

        <div className="fusion-slots fusion-slots--compact">
          {fusionSlots.map((slot, index) => (
            <div
              key={index}
              className={`fusion-slot${slot ? " is-filled" : ""}`}
            >
              {slot ? (
                <>
                  <span className="fusion-slot-index">{index + 1}</span>
                  <FramedCard card={slot} showLevel={true} showName={false} />
                  <button
                    className="fusion-slot-remove"
                    onClick={() => handleRemoveFusionCard(index)}
                    type="button"
                    title="Убрать карту"
                    aria-label="Убрать карту"
                  />
                </>
              ) : (
                <button
                  className="fusion-slot-add"
                  onClick={() => handleOpenFusionModal(index)}
                  type="button"
                  title={`Выбрать карту ${index + 1}`}
                >
                  <span className="fusion-slot-plus">+</span>
                  <span className="fusion-slot-text">{index + 1}</span>
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="fusion-quick-grid">
          <div className="fusion-quick-chip">
            <span className="fusion-quick-label">База</span>
            <strong className="fusion-quick-value">{fusionBaseChance}%</strong>
          </div>
          <div className="fusion-quick-chip">
            <span className="fusion-quick-label">Бонус</span>
            <strong className="fusion-quick-value">+{fusionBonus}%</strong>
          </div>
          <div className="fusion-quick-chip">
            <span className="fusion-quick-label">Риск</span>
            <strong className="fusion-quick-value">
              {fusionFilledCount
                ? fusionHasUpgradedCards
                  ? "Прогресс сгорит"
                  : "Без потери"
                : "—"}
            </strong>
          </div>
        </div>
        <div className="fusion-desktop-guide" aria-hidden="true">
          {fusionGuideCards.map((item) => (
            <div
              key={item.label}
              className={`fusion-desktop-guide-card${
                item.accent ? " fusion-desktop-guide-card--accent" : ""
              }`}
            >
              <span className="fusion-desktop-guide-label">{item.label}</span>
              <strong className="fusion-desktop-guide-value">{item.value}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="fusion-reward-strip cp-panel">
        <div className="fusion-strip-header">
          <span className="fusion-strip-title">Награда</span>
          <span className="fusion-strip-count">
            {fusionPossibleCards.length || "—"}
          </span>
        </div>
        {fusionTemplatesLoading ? (
          <div className="fusion-possible-empty">Загрузка...</div>
        ) : fusionPossibleCards.length > 0 ? (
          <div className="fusion-possible-list fusion-possible-list--compact">
            {fusionPossibleCards.map((template) => {
              const displayCard = {
                ...template.data,
                card_id: template.id,
                original_id: template.id,
                lvl: 1,
              };
              return (
                <div key={template.id} className="fusion-possible-card">
                  <FramedCard
                    card={displayCard}
                    showLevel={true}
                    showName={false}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="fusion-possible-empty">
            {fusionFilledCount ? "Нет вариантов" : "Выберите карту"}
          </div>
        )}
      </section>

      <section className="fusion-action-card cp-panel">
        <div className="fusion-action-top">
          <span className="fusion-action-label">SecretRecipes</span>
          <div className="fusion-action-top-side">
            {fusionHasUpgradedCards && (
              <button
                className="fusion-warning-trigger"
                onClick={() => setShowFusionWarning(true)}
                type="button"
                title="Показать предупреждение о потере прогресса"
                aria-label="Показать предупреждение о потере прогресса"
              >
                Есть риск
              </button>
            )}
          </div>
        </div>
        <div className="fusion-slider fusion-slider--compact">
          <input
            type="range"
            min="0"
            max={fusionMaxBonus}
            value={fusionBonus}
            disabled={!fusionFilledCount || fusionMaxBonus === 0}
            onChange={(event) => setFusionBonus(Number(event.target.value))}
          />
          <div className="fusion-slider-meta fusion-slider-meta--compact">
            <span>{secretBalance}</span>
            <span>{fusionFilledCount ? fusionCostPerPercent : "—"}/%</span>
            <span>{fusionFilledCount ? fusionSpentRecipes : 0}</span>
          </div>
        </div>

        {fusionError && <div className="fusion-error">{fusionError}</div>}
        {fusionResult === "success" && (
          <div className="fusion-result success">Успех</div>
        )}
        {fusionResult === "fail" && (
          <div className="fusion-result fail">Неудача</div>
        )}

        <button
          className="upgrade-button fusion-button"
          onClick={handleFusionAttempt}
          disabled={fusionCards.length === 0 || fusionInProgress}
        >
          {fusionInProgress ? "Попытка..." : "Слить карты"}
        </button>
      </section>
    </div>
  );

  const renderFusionPickerModal = () => (
    <div className="modal-overlay" onClick={() => setShowFusionModal(false)}>
      <div
        className="card-modal-content-upgrade"
        onClick={(event) => event.stopPropagation()}
        style={{ maxHeight: "80dvh" }}
      >
        <div className="fusion-modal-header">
          <span>{fusionModalTitle}</span>
          <button
            className="fusion-modal-close"
            onClick={() => setShowFusionModal(false)}
            type="button"
            aria-label="Закрыть"
          >
            ×
          </button>
        </div>
        <div className="upgrade-lock-note upgrade-lock-note--modal">
          {fusionProtectionNote}
        </div>
        {loadingCards || fusionAvailabilityLoading ? (
          loadingCards ? (
            renderCardSkeletons()
          ) : (
            <div className="fusion-empty">Загрузка...</div>
          )
        ) : (
          <div className="card-list fusion-picker-list">
            {availableFusionCards.map((card) => (
              <div
                className="card-style clickable fusion-picker-card"
                key={card.card_id}
                onClick={() => handleFusionCardSelect(card)}
              >
                <FramedCard card={card} showLevel={true} />
                {renderCardDetails(card)}
                {hasUpgradeProgress(card) && (
                  <div className="fusion-picker-warning">Уже прокачана</div>
                )}

                {(card.inRaid || card.inPvp) && (
                  <div className="fusion-picker-decks">
                    В колоде {card.inRaid ? "(Рейд)" : ""}{" "}
                    {card.inPvp ? "(Дуэль)" : ""}
                  </div>
                )}
              </div>
            ))}
            {availableFusionCards.length === 0 && (
              <div className="fusion-empty">
                Нет подходящих карт для слияния.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`upgrade-container ${
        activeTab === "upgrade" ? "upgrade-mode" : ""
      } ${
        activeTab === "fusion" ? "fusion-mode" : ""
      }`}
    >
      <div className="tabs upgrade-tabs page-top-tabs">
        <button
          className={`tab ${activeTab === "upgrade" ? "active" : ""}`}
          onClick={() => setActiveTab("upgrade")}
        >
          Прокачка
        </button>
        <button
          className={`tab ${activeTab === "fusion" ? "active" : ""}`}
          onClick={() => setActiveTab("fusion")}
        >
          Слияние
        </button>
      </div>

      {activeTab === "upgrade" && renderUpgradePanel()}

      {false && activeTab === "upgrade" && (
        <>
          <div
            className="upgrade-panel"
            style={{ display: "flex", alignItems: "center" }}
            onPointerMove={handleChaosMove}
            onPointerLeave={handleChaosLeave}
          >
            <div className="card-style">{renderPreviewCard()}</div>

            <div className="upgrade-arrow-area">
              {activeTab === "upgrade" && (
                <button className="info-buttonU" onClick={() => setShowInfo(true)}>
                  i
                </button>
              )}
              <div
                className="arrow-up"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  margin: "0 12px",
                  position: "relative",
                  fontSize: "40px",
                  fontWeight: "bold",
                  color: "var(--accent-yellow)",
                  WebkitTextStroke: "1px rgba(6, 10, 20, 0.9)",
                  textShadow: `
                  -1px -1px 0 rgba(6, 10, 20, 0.9),
                   1px -1px 0 rgba(6, 10, 20, 0.9),
                  -1px  1px 0 rgba(6, 10, 20, 0.9),
                   1px  1px 0 rgba(6, 10, 20, 0.9)
                `,
                }}
              >
                ↑
                <div
                  className="success-rate"
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: "100%",
                    transform: "translate(10px, -50%)",
                    fontWeight: "bold",
                    fontSize: "28px",
                    whiteSpace: "nowrap",
                    color: "var(--accent-yellow)",
                    WebkitTextStroke: "1px rgba(6, 10, 20, 0.9)",
                    textShadow: `
          -1px -1px 0 rgba(6, 10, 20, 0.9),
          1px -1px 0 rgba(6, 10, 20, 0.9),
          -1px 1px 0 rgba(6, 10, 20, 0.9),
          1px 1px 0 rgba(6, 10, 20, 0.9)
        `,
                  }}
                >
                  {selectedCard
                    ? Math.round(
                        getSuccessRate(
                          Number(selectedCard.lvl) || 1,
                          selectedCard.upgradeBonus || 0
                        ) * 100
                      ) + "%"
                    : ""}
                </div>
              </div>
            </div>

            <div
              className={`card-style clickable
                  ${animating ? "upgrade-glow-pulse upgrade-chaos-active" : ""}
                  ${
                    animationSuccess === null && animating
                      ? "upgrade-glow-flicker"
                      : ""
                  }
                  ${animationSuccess === true ? "upgrade-success-glow" : ""}
                  ${animationSuccess === false ? "upgrade-fail-shake-glow" : ""}
                `}
              style={{ position: "relative" }}
              ref={upgradeCardRef}
              onMouseMove={handleChaosMove}
              onMouseLeave={handleChaosLeave}
              onClick={() => setShowCardModal(true)}
            >
              {animating && (
                <>
                  <div className="upgrade-chaos-field" />
                  <div className="upgrade-chaos-shards" />
                  <div className="upgrade-chaos-sparks" />
                  <div className="upgrade-chaos-orbs" />
                  <div className="upgrade-chaos-parallax" />
                </>
              )}
              {selectedCard ? (
                <>
              <FramedCard card={selectedCard} showLevel={true} />
              {renderCardDetails(selectedCard)}
                </>
              ) : (
                <div className="empty-card">
                  <div className="card-name">Выберите карту</div>
                </div>
              )}
            </div>
          </div>

          <button
            className="upgrade-button"
            onClick={upgradeSelectedCard}
            disabled={!selectedCard || loadingUpgrade || animating}
          >
            {loadingUpgrade ? (
              "Улучшение..."
            ) : selectedCard ? (
              <span
                style={{ display: "flex", alignItems: "center", gap: "6px" }}
              >
                <span>{(selectedCard.lvl || 1) * 100}</span>
                <img
                  src="moneta.png"
                  alt="coin"
                  style={{ width: 20, height: 20 }}
                />
                <span>+</span>
                <span>{Math.max(0, (selectedCard.lvl || 1) - 1)}</span>
                <img
                  src="666666.png"
                  alt="secret"
                  style={{ width: 20, height: 20 }}
                />
              </span>
            ) : (
              "Улучшить"
            )}
          </button>

          {upgradeResult === "success" && (
            <div className="upgrade-result upgrade-success"></div>
          )}
          {upgradeResult === "fail" && (
            <div className="upgrade-result upgrade-failure"></div>
          )}
        </>
      )}

      {activeTab === "fusion" && renderFusionPanel()}

      {false && activeTab === "fusion" && (
        <div className="fusion-panel">
          <p className="fusion-hint">
            Выберите до 5 карт с одинаковым типом эффекта, чтобы попытаться
            повысить редкость.
          </p>
          <div className="fusion-slots">
            {fusionSlots.map((slot, index) => (
              <div key={index} className="fusion-slot">
                {slot ? (
                  <>
                    <FramedCard card={slot} showLevel={true} showName={false} />
                    <button
                      className="fusion-slot-remove"
                      onClick={() => handleRemoveFusionCard(index)}
                      type="button"
                    >
                      ✕
                    </button>
                  </>
                ) : (
                  <button
                    className="fusion-slot-add"
                    onClick={() => handleOpenFusionModal(index)}
                    type="button"
                  >
                    +
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="fusion-stats">
            <div>
              Тип эффекта:{" "}
              <strong>
                {fusionCharacteristic
                  ? characteristicLabels[fusionCharacteristic]
                  : "не выбран"}
              </strong>
            </div>
            <div>
              Базовый шанс: <strong>{fusionBaseChance}%</strong>
            </div>
            <div>
              Итоговый шанс: <strong>{fusionTotalChance}%</strong>
            </div>
          </div>

          <div className="fusion-possible">
            <div className="fusion-possible-title">Возможные карты</div>
            {fusionTemplatesLoading ? (
              <div className="fusion-possible-empty">Загрузка...</div>
            ) : fusionPossibleCards.length > 0 ? (
              <div className="fusion-possible-list">
                {fusionPossibleCards.map((template) => {
                  const displayCard = {
                    ...template.data,
                    card_id: template.id,
                    original_id: template.id,
                    lvl: 1,
                  };
                  return (
                    <div
                      key={template.id}
                      className="fusion-possible-card"
                    >
                      <FramedCard
                        card={displayCard}
                        showLevel={true}
                        showName={false}
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="fusion-possible-empty">
                {fusionCharacteristic && fusionNextRarity
                  ? "Нет подходящих карт для выбранного типа."
                  : "Выберите карты для слияния."}
              </div>
            )}
          </div>

          <div className="fusion-slider">
            <div className="fusion-slider-label">
              Бонус SecretRecipes: <strong>{fusionBonus}%</strong>
            </div>
            <input
              type="range"
              min="0"
              max={fusionMaxBonus}
              value={fusionBonus}
              onChange={(event) =>
                setFusionBonus(Number(event.target.value))
              }
            />
            <div className="fusion-slider-meta">
              Доступно: {secretBalance} | Цена 1%: {fusionCostPerPercent} |{" "}
              Потратится: {fusionBonus * fusionCostPerPercent}
            </div>
          </div>

          {fusionError && <div className="fusion-error">{fusionError}</div>}
          {fusionResult === "success" && (
            <div className="fusion-result success">
              <div className="fusion-result-text">
                Слияние успешно! Карта стала более редкой.
              </div>
            </div>
          )}
          {fusionResult === "fail" && (
            <div className="fusion-result fail">
              Неудача. Карты исчезли без результата.
            </div>
          )}

          <button
            className="upgrade-button fusion-button"
            onClick={handleFusionAttempt}
            disabled={fusionCards.length === 0 || fusionInProgress}
          >
            {fusionInProgress ? "Попытка..." : "Попытать удачу"}
          </button>
        </div>
      )}

      {showFusionRewardModal && fusionRewardCard && (
        <ViewportOverlayPortal>
          <div
            className="fusion-reward-modal"
            onClick={() => setShowFusionRewardModal(false)}
          >
          <div
            className="fusion-reward-modal-content"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="fusion-reward-modal-title">Поздравляем!</div>
            <p className="fusion-reward-modal-subtitle">
              Вы получили новую карту за успешное слияние.
            </p>
            <div className="fusion-reward-modal-card">
              <FramedCard card={fusionRewardCard} showLevel={true} />
            </div>
            <button
              className="fusion-reward-modal-button"
              onClick={() => setShowFusionRewardModal(false)}
              type="button"
            >
              Добавить в коллекцию
            </button>
          </div>
          </div>
        </ViewportOverlayPortal>
      )}
      {showFusionWarning && fusionHasUpgradedCards && (
        <ViewportOverlayPortal>
          <div
            className="modal-overlay fusion-warning-overlay"
            onClick={() => setShowFusionWarning(false)}
          >
          <div
            className="fusion-warning-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="fusion-warning-dialog-title">
              Есть риск потери прогресса
            </div>
            <p className="fusion-warning-dialog-copy">
              {fusionUpgradeWarningText}
            </p>
            <button
              className="upgrade-button fusion-warning-dialog-button"
              onClick={() => setShowFusionWarning(false)}
              type="button"
            >
              Понятно
            </button>
          </div>
          </div>
        </ViewportOverlayPortal>
      )}
      {showInfo && (
        <ViewportOverlayPortal>
          <div className="modal-overlay" onClick={() => setShowInfo(false)}>
            {/* legacy inline overlay offset removed after portal migration
            alignItems: "flex-start", // чтобы окно можно было сместить
            paddingTop: "24vh", // регулируешь смещение вниз/вверх
            */}
          <div
            className="modal-window info-modalU"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "var(--modal-card-bg)",
              padding: "10px",
              borderRadius: "8px",
              maxWidth: "500px",
              width: "96%", // ширина окна
              height: "67vh", // 70% высоты экрана
              overflowY: "auto", // прокрутка при переполнении
              color: "var(--modal-card-text)",
            }}
          >
            <div>{infoContent}</div>
          </div>
          </div>
        </ViewportOverlayPortal>
      )}

      {showCardModal && (
        <ViewportOverlayPortal>
          <div
            className="modal-overlay"
            onClick={() => setShowCardModal(false)}
          >
            <div
              className="card-modal-content-upgrade"
              onClick={(e) => e.stopPropagation()}
              style={{
                maxHeight: "80dvh",
              }}
            >
            <div className="fusion-modal-header upgrade-picker-header">
              <div className="upgrade-picker-copy">
                <small className="upgrade-picker-copy-note">{upgradeNote}</small>
                <span>Карты для прокачки</span>
                <small>Стартовые и заблокированные для торговли карты скрыты из списка.</small>
              </div>
              <button
                className="fusion-modal-close"
                onClick={() => setShowCardModal(false)}
                type="button"
                aria-label="Закрыть"
              >
                ×
              </button>
            </div>
            <div className="upgrade-lock-note upgrade-lock-note--modal">
              {upgradeNote}
            </div>
            {loadingCards ? (
              renderCardSkeletons()
            ) : (
              <div className="card-list">
                {availableUpgradeCards.map((card) => (
                  <div
                    className="card-style clickable"
                    key={card.card_id}
                    onClick={() => handleCardSelect(card)}
                  >
                    <FramedCard card={card} showLevel={true} />
                    {renderCardDetails(card)}

                    {(card.inRaid || card.inPvp) && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: "14px",
                          color: "var(--accent-yellow)",
                          fontStyle: "italic",
                        }}
                      >
                        В колоде {card.inRaid ? "(Рейд)" : ""}{" "}
                        {card.inPvp ? "(Дуэль)" : ""}
                      </div>
                    )}
                  </div>
                ))}
                {availableUpgradeCards.length === 0 && (
                  <div className="fusion-empty">
                    Нет карт, которые можно использовать для прокачки.
                  </div>
                )}
              </div>
            )}
            </div>
          </div>
        </ViewportOverlayPortal>
      )}

      {showFusionModal && (
        <ViewportOverlayPortal>{renderFusionPickerModal()}</ViewportOverlayPortal>
      )}

      {false && showFusionModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowFusionModal(false)}
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            zIndex: 1000,
          }}
        >
          <div
            className="card-modal-content-upgrade"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxHeight: "80vh",
            }}
          >
            <div className="fusion-modal-header">
              <span>
                {fusionCharacteristic
                  ? `Тип: ${characteristicLabels[fusionCharacteristic]}`
                  : "Выберите первую карту"}
              </span>
              <button
                className="fusion-modal-close"
                onClick={() => setShowFusionModal(false)}
                type="button"
              >
                ✕
              </button>
            </div>
            {loadingCards || fusionAvailabilityLoading ? (
              loadingCards ? (
                renderCardSkeletons()
              ) : (
                <div className="fusion-empty">Загрузка...</div>
              )
            ) : (
              <div className="card-list">
                {availableFusionCards.map((card) => (
                  <div
                    className="card-style clickable"
                    key={card.card_id}
                    onClick={() => handleFusionCardSelect(card)}
                  >
                    <FramedCard card={card} showLevel={true} />
                    {renderCardDetails(card)}

                    {(card.inRaid || card.inPvp) && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: "14px",
                          color: "var(--accent-yellow)",
                          fontStyle: "italic",
                        }}
                      >
                        В колоде {card.inRaid ? "(Рейд)" : ""}{" "}
                        {card.inPvp ? "(Дуэль)" : ""}
                      </div>
                    )}
                  </div>
                ))}
                {availableFusionCards.length === 0 && (
                  <div className="fusion-empty">
                    Нет подходящих карт для слияния.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {false && showFusionModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowFusionModal(false)}
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            zIndex: 1000,
          }}
        >
          <div
            className="card-modal-content-upgrade"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxHeight: "80vh",
            }}
          >
            <div className="fusion-modal-header">
              <span>
                {fusionCharacteristic
                  ? `Тип: ${characteristicLabels[fusionCharacteristic]}`
                  : "Выберите первую карту"}
              </span>
              <button
                className="fusion-modal-close"
                onClick={() => setShowFusionModal(false)}
                type="button"
              >
                ✕
              </button>
            </div>
            {loadingCards || fusionAvailabilityLoading ? (
              loadingCards ? (
                renderCardSkeletons()
              ) : (
                <div className="fusion-empty">Загрузка...</div>
              )
            ) : (
              <div className="card-list">
                {availableFusionCards.map((card) => (
                  <div
                    className="card-style clickable"
                    key={card.card_id}
                    onClick={() => handleFusionCardSelect(card)}
                  >
                    <FramedCard card={card} showLevel={true} />
                    {renderCardDetails(card)}

                    {(card.inRaid || card.inPvp) && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: "14px",
                          color: "var(--accent-yellow)",
                          fontStyle: "italic",
                        }}
                      >
                        В колоде {card.inRaid ? "(Рейд)" : ""}{" "}
                        {card.inPvp ? "(Дуэль)" : ""}
                      </div>
                    )}
                  </div>
                ))}
                {availableFusionCards.length === 0 && (
                  <div className="fusion-empty">
                    Нет подходящих карт для слияния.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {false && showFusionModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowFusionModal(false)}
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            zIndex: 1000,
          }}
        >
          <div
            className="card-modal-content-upgrade"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxHeight: "80vh",
            }}
          >
            <div className="fusion-modal-header">
              <span>
                {fusionCharacteristic
                  ? `Тип: ${characteristicLabels[fusionCharacteristic]}`
                  : "Выберите первую карту"}
              </span>
              <button
                className="fusion-modal-close"
                onClick={() => setShowFusionModal(false)}
                type="button"
              >
                ✕
              </button>
            </div>
            {loadingCards || fusionAvailabilityLoading ? (
              loadingCards ? (
                renderCardSkeletons()
              ) : (
                <div className="fusion-empty">Загрузка...</div>
              )
            ) : (
              <div className="card-list">
                {availableFusionCards.map((card) => (
                  <div
                    className="card-style clickable"
                    key={card.card_id}
                    onClick={() => handleFusionCardSelect(card)}
                  >
                    <FramedCard card={card} showLevel={true} />
                    {renderCardDetails(card)}

                    {(card.inRaid || card.inPvp) && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: "14px",
                          color: "var(--accent-yellow)",
                          fontStyle: "italic",
                        }}
                      >
                        В колоде {card.inRaid ? "(Рейд)" : ""}{" "}
                        {card.inPvp ? "(Дуэль)" : ""}
                      </div>
                    )}
                  </div>
                ))}
                {availableFusionCards.length === 0 && (
                  <div className="fusion-empty">
                    Нет подходящих карт для слияния.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default UpgradePage;

