import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import {
  arrayUnion,
  collection,
  database,
  databaseRef,
  db,
  doc,
  getDoc,
  getDocs,
  set as rtdbSet,
  updateDoc,
} from "../firebase";
import { useUser } from "../UserContext";
import CurrencyBalance from "../CurrencyBalance";
import CachedImage from "../../utils/CachedImage";
import FramedCard, { getGlowColor } from "../../utils/FramedCard";
import { preloadCardImage } from "../../utils/imageCache";
import { calculateProfileLevelFromXp } from "../../utils/profileXp";
import "./RaidEndScreen.css";

const ROULETTE_PHASES = {
  spinning: "spinning",
  reveal: "reveal",
  confirm: "confirm",
  results: "results",
};

const SPIN_STAGES = {
  kick: "kick",
  main: "main",
  settle: "settle",
  final: "final",
};

const ROULETTE_CONFIG = {
  spinDurationMs: 2600,
  kickDurationMs: 240,
  settleDurationMs: 360,
  revealMinMs: 500,
  revealMaxMs: 900,
  itemHeight: 64,
  visibleItems: 5,
  reelItemsMin: 28,
  reelItemsMax: 36,
  itemGap: 6,
  spinStartMinItems: 2.2,
  spinStartMaxItems: 3.8,
  overshootMinItems: 0.22,
  overshootMaxItems: 0.58,
  rewardTable: [
    {
      type: "coins",
      label: "Монеты",
      min: 10,
      max: 500,
      weight: 46,
    },
    {
      type: "recipes",
      label: "Рецепты",
      min: 1,
      max: 10,
      weight: 30,
    },
    {
      type: "tickets",
      label: "Билеты",
      min: 1,
      max: 5,
      weight: 25,
    },
    {
      type: "card",
      label: "Случайная карта",
      weight: 1,
    },
  ],
};

const pickWeightedReward = (table) => {
  const totalWeight = table.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const item of table) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return table[table.length - 1];
};

const randomInt = (min, max) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

const randomFloat = (min, max) => Math.random() * (max - min) + min;

const rewardIcons = {
  coins: "/moneta.png",
  recipes: "/666666.png",
  tickets: "/ticket.png",
};

const fallbackCardImage = "/CARDB.jpg";

const buildOverlayVariants = (prefersReducedMotion) => ({
  initial: {
    opacity: 0,
    scale: prefersReducedMotion ? 1 : 0.98,
    filter: prefersReducedMotion ? "none" : "blur(6px)",
  },
  animate: {
    opacity: 1,
    scale: 1,
    filter: "blur(0px)",
    transition: { duration: prefersReducedMotion ? 0.15 : 0.25 },
  },
  exit: {
    opacity: 0,
    scale: prefersReducedMotion ? 1 : 1.02,
    filter: prefersReducedMotion ? "none" : "blur(4px)",
    transition: { duration: prefersReducedMotion ? 0.15 : 0.2 },
  },
});

const buildResultsVariants = (prefersReducedMotion) => ({
  container: {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        duration: prefersReducedMotion ? 0.1 : 0.2,
        staggerChildren: prefersReducedMotion ? 0 : 0.08,
      },
    },
  },
  item: {
    hidden: { opacity: 0, y: prefersReducedMotion ? 0 : 6 },
    show: {
      opacity: 1,
      y: 0,
      transition: { duration: prefersReducedMotion ? 0.1 : 0.25 },
    },
  },
});

const RaidConfetti = ({ active }) => {
  const prefersReducedMotion = useReducedMotion();
  const pieces = useMemo(() => {
    return Array.from({ length: 16 }, (_, index) => ({
      id: `confetti-${index}-${Math.random().toString(16).slice(2)}`,
      x: randomInt(-120, 120),
      y: randomInt(-160, -60),
      delay: randomInt(0, 200),
      duration: randomInt(900, 1400),
      size: randomInt(6, 10),
      rotation: randomInt(-180, 180),
      hue: randomInt(40, 60),
    }));
  }, []);

  if (!active || prefersReducedMotion) return null;

  return (
    <div className="raid-confetti" aria-hidden="true">
      {pieces.map((piece) => (
        <span
          key={piece.id}
          className="raid-confetti-piece"
          style={{
            "--x": `${piece.x}px`,
            "--y": `${piece.y}px`,
            "--delay": `${piece.delay}ms`,
            "--duration": `${piece.duration}ms`,
            "--rotation": `${piece.rotation}deg`,
            "--hue": piece.hue,
            width: `${piece.size}px`,
            height: `${piece.size * 1.5}px`,
          }}
        />
      ))}
    </div>
  );
};

function RaidEndScreen({ totalDamage = 0, cardsUsed = 0 }) {
  const navigate = useNavigate();
  const { userData } = useUser();
  const uid = userData?.uid || null;
  const prefersReducedMotion = useReducedMotion();

  const moneyEarned = Math.floor(totalDamage * 0.23);
  const extraCurrency = Math.max(0, Math.floor(cardsUsed / 5) - 2);
  const xpGained = moneyEarned + extraCurrency * 10 + 50;

  const [animatedMoney, setAnimatedMoney] = useState(null);
  const [animatedSecret, setAnimatedSecret] = useState(null);
  const [rouletteItems, setRouletteItems] = useState([]);
  const [rouletteOffset, setRouletteOffset] = useState(0);
  const [roulettePhase, setRoulettePhase] = useState(ROULETTE_PHASES.spinning);
  const [rouletteSummary, setRouletteSummary] = useState(null);
  const [winningIndex, setWinningIndex] = useState(0);
  const [rewardPreview, setRewardPreview] = useState(null);
  const [spinStage, setSpinStage] = useState(SPIN_STAGES.main);
  const [showConfetti, setShowConfetti] = useState(false);
  const userSnapshotRef = useRef(null);

  const rouletteItemStep = useMemo(
    () => ROULETTE_CONFIG.itemHeight + ROULETTE_CONFIG.itemGap,
    []
  );
  const rouletteWindowHeight = useMemo(
    () =>
      ROULETTE_CONFIG.itemHeight * ROULETTE_CONFIG.visibleItems +
      ROULETTE_CONFIG.itemGap * (ROULETTE_CONFIG.visibleItems - 1),
    []
  );
  const rouletteCenterOffset = useMemo(
    () => (rouletteWindowHeight - ROULETTE_CONFIG.itemHeight) / 2,
    [rouletteWindowHeight]
  );

  useEffect(() => {
    if (!uid) return;
    let isActive = true;
    const userRef = doc(db, "users", uid);
    const timeouts = [];

    const buildDisplayItem = (reward, cardTemplates, isWinner = false) => {
      if (reward.type === "card") {
        const pickedTemplate = cardTemplates.length
          ? cardTemplates[Math.floor(Math.random() * cardTemplates.length)]
          : null;
        return {
          type: reward.type,
          label: reward.label,
          value: pickedTemplate?.data?.name || "Любая",
          imageUrl: pickedTemplate?.data?.image_url || fallbackCardImage,
          cardTemplate: pickedTemplate,
          isWinner,
        };
      }
      const amount =
        reward.min && reward.max ? randomInt(reward.min, reward.max) : null;
      return {
        type: reward.type,
        label: reward.label,
        value: amount,
        imageUrl: rewardIcons[reward.type] || null,
        isWinner,
      };
    };

    const spinRoulette = async () => {
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists() || !isActive) return;
      const data = userSnap.data();
      const oldBalance = data.balance || 0;
      const oldSecret = data.SecretRecipes || 0;
      const oldXp = data.stats?.xp || 0;
      const oldTickets = data.tickets ?? 0;

      const cardsSnapshot = await getDocs(collection(db, "cards"));
      const cardTemplates = cardsSnapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data(),
      }));

      userSnapshotRef.current = {
        oldBalance,
        oldSecret,
        oldXp,
        oldTickets,
        stats: data.stats || {},
      };
      setAnimatedMoney(oldBalance);
      setAnimatedSecret(oldSecret);

      const baseReward = pickWeightedReward(ROULETTE_CONFIG.rewardTable);
      const resultReward = buildDisplayItem(baseReward, cardTemplates, true);
      if (resultReward.type === "card" && resultReward.cardTemplate?.data) {
        await preloadCardImage(
          resultReward.cardTemplate.data.name || resultReward.value,
          resultReward.cardTemplate.data.image_url || resultReward.imageUrl
        );
      }

      const reelItemsCount = randomInt(
        ROULETTE_CONFIG.reelItemsMin,
        ROULETTE_CONFIG.reelItemsMax
      );
      const items = Array.from({ length: reelItemsCount }, () =>
        buildDisplayItem(
          pickWeightedReward(ROULETTE_CONFIG.rewardTable),
          cardTemplates
        )
      );
      const centerSafety = Math.ceil(ROULETTE_CONFIG.visibleItems / 2);
      const minTargetIndex = Math.max(
        centerSafety + 8,
        reelItemsCount - 14
      );
      const maxTargetIndex = Math.max(
        minTargetIndex,
        reelItemsCount - centerSafety - 1
      );
      const targetIndex = randomInt(minTargetIndex, maxTargetIndex);
      items[targetIndex] = resultReward;

      const targetOffset =
        targetIndex * rouletteItemStep - rouletteCenterOffset;
      const kickDistance = Math.min(
        targetOffset,
        rouletteItemStep *
          randomFloat(
            ROULETTE_CONFIG.spinStartMinItems,
            ROULETTE_CONFIG.spinStartMaxItems
          )
      );
      const settleOffset =
        targetOffset +
        rouletteItemStep *
          randomFloat(
            ROULETTE_CONFIG.overshootMinItems,
            ROULETTE_CONFIG.overshootMaxItems
          );

      setRouletteItems(items);
      setWinningIndex(targetIndex);
      setRouletteOffset(0);

      if (prefersReducedMotion) {
        setSpinStage(SPIN_STAGES.final);
        setRouletteOffset(targetOffset);
      } else {
        requestAnimationFrame(() => {
          setSpinStage(SPIN_STAGES.kick);
          setRouletteOffset(kickDistance);
        });

        timeouts.push(
          setTimeout(() => {
            if (!isActive) return;
            setSpinStage(SPIN_STAGES.main);
            setRouletteOffset(settleOffset);
          }, ROULETTE_CONFIG.kickDurationMs)
        );

        timeouts.push(
          setTimeout(() => {
            if (!isActive) return;
            setSpinStage(SPIN_STAGES.settle);
            setRouletteOffset(targetOffset);
          }, ROULETTE_CONFIG.kickDurationMs + ROULETTE_CONFIG.spinDurationMs)
        );

        timeouts.push(
          setTimeout(() => {
            if (!isActive) return;
            setSpinStage(SPIN_STAGES.final);
          },
          ROULETTE_CONFIG.kickDurationMs +
            ROULETTE_CONFIG.spinDurationMs +
            ROULETTE_CONFIG.settleDurationMs)
        );
      }

      const totalSpinDuration = prefersReducedMotion
        ? 0
        : ROULETTE_CONFIG.spinDurationMs +
          ROULETTE_CONFIG.kickDurationMs +
          ROULETTE_CONFIG.settleDurationMs;
      const revealDuration = randomInt(
        ROULETTE_CONFIG.revealMinMs,
        ROULETTE_CONFIG.revealMaxMs
      );

      timeouts.push(
        setTimeout(() => {
          if (!isActive) return;
          setRewardPreview(resultReward);
          setRoulettePhase(ROULETTE_PHASES.reveal);
        }, totalSpinDuration)
      );

      timeouts.push(
        setTimeout(() => {
          if (!isActive) return;
          setRoulettePhase(ROULETTE_PHASES.confirm);
        }, totalSpinDuration + revealDuration)
      );
    };

    spinRoulette();

    return () => {
      isActive = false;
      timeouts.forEach((timeoutId) => clearTimeout(timeoutId));
    };
  }, [
    uid,
    moneyEarned,
    extraCurrency,
    cardsUsed,
    totalDamage,
    xpGained,
    rouletteItemStep,
    rouletteCenterOffset,
    prefersReducedMotion,
  ]);

  function animateValue(setter, start, end, duration) {
    const startTime = performance.now();
    function update(time) {
      const elapsed = time - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const value = Math.floor(start + (end - start) * progress);
      setter(value);
      if (progress < 1) requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
  }

  function handleExit() {
    navigate(`/fight?start=${uid}`);
  }

  const handleConfirmReward = async () => {
    if (!uid || !rewardPreview) return;
    const snapshot = userSnapshotRef.current;
    if (!snapshot) return;

    const summary = {
      coins: 0,
      recipes: 0,
      tickets: 0,
      cardName: null,
    };
    let cardRewardTemplate = null;

    if (rewardPreview.type === "coins") {
      summary.coins = rewardPreview.value || 0;
    }
    if (rewardPreview.type === "recipes") {
      summary.recipes = rewardPreview.value || 0;
    }
    if (rewardPreview.type === "tickets") {
      summary.tickets = rewardPreview.value || 0;
    }
    if (rewardPreview.type === "card" && rewardPreview.cardTemplate) {
      cardRewardTemplate = rewardPreview.cardTemplate;
      summary.cardName = rewardPreview.value || "Без имени";
    }

    const totalCoins = moneyEarned + summary.coins;
    const totalRecipes = extraCurrency + summary.recipes;
    const totalTickets = summary.tickets;
    const newXp = snapshot.oldXp + xpGained;
    const newLvl = calculateProfileLevelFromXp(newXp);

    const updates = {
      balance: snapshot.oldBalance + totalCoins,
      SecretRecipes: snapshot.oldSecret + totalRecipes,
      tickets: snapshot.oldTickets + totalTickets,
      stats: {
        ...(snapshot.stats || {}),
        xp: newXp,
        lvl: newLvl,
        raid_count: (snapshot.stats?.raid_count || 0) + 1,
        total_damage_raid:
          (snapshot.stats?.total_damage_raid || 0) + totalDamage,
        total_cards_used: (snapshot.stats?.total_cards_used || 0) + cardsUsed,
      },
    };

    if (cardRewardTemplate) {
      const newId = crypto.randomUUID();
      await rtdbSet(databaseRef(database, `cards/${newId}`), {
        ...cardRewardTemplate.data,
        lvl: 1,
        owner: uid,
        fleet: parseFloat(Math.random().toFixed(10)),
        sell: false,
        original_id: cardRewardTemplate.id,
        upgradeBonus: 0,
        increase: cardRewardTemplate.data?.increase ?? 1,
      });
      updates.cards = arrayUnion(newId);
    }

    await updateDoc(doc(db, "users", uid), updates);

    animateValue(
      setAnimatedMoney,
      snapshot.oldBalance,
      snapshot.oldBalance + totalCoins,
      1000
    );
    animateValue(
      setAnimatedSecret,
      snapshot.oldSecret,
      snapshot.oldSecret + totalRecipes,
      1000
    );
    setRouletteSummary(summary);
    setRoulettePhase(ROULETTE_PHASES.results);
  };

  useEffect(() => {
    if (!rouletteSummary?.cardName || prefersReducedMotion) return;
    setShowConfetti(true);
    const confettiTimer = setTimeout(() => {
      setShowConfetti(false);
    }, 1200);
    return () => clearTimeout(confettiTimer);
  }, [rouletteSummary?.cardName, prefersReducedMotion]);

  const isRevealPhase = roulettePhase === ROULETTE_PHASES.reveal;
  const overlayVariants = useMemo(
    () => buildOverlayVariants(prefersReducedMotion),
    [prefersReducedMotion]
  );
  const resultsVariants = useMemo(
    () => buildResultsVariants(prefersReducedMotion),
    [prefersReducedMotion]
  );
  const confirmRewardCard = useMemo(() => {
    if (!rewardPreview || rewardPreview.type !== "card") return null;

    const template = rewardPreview.cardTemplate?.data || {};
    return {
      ...template,
      name:
        rewardPreview.value ||
        template.name ||
        "Случайная карта",
      image_url:
        rewardPreview.imageUrl ||
        template.image_url ||
        fallbackCardImage,
      lvl: template.lvl ?? 1,
    };
  }, [rewardPreview]);
  const totalCoinsReward = moneyEarned + (rouletteSummary?.coins || 0);
  const totalRecipesReward = extraCurrency + (rouletteSummary?.recipes || 0);
  const totalTicketsReward = rouletteSummary?.tickets || 0;
  const raidResultStats = [
    {
      key: "damage",
      label: "Нанесённый урон",
      value: totalDamage.toLocaleString("ru-RU"),
      tone: "damage",
    },
    {
      key: "cards",
      label: "Разыграно карт",
      value: cardsUsed.toLocaleString("ru-RU"),
      tone: "cards",
    },
    {
      key: "coins",
      label: "Золото",
      value: totalCoinsReward.toLocaleString("ru-RU"),
      tone: "coins",
    },
    {
      key: "recipes",
      label: "Рецепты",
      value: totalRecipesReward.toLocaleString("ru-RU"),
      tone: "recipes",
    },
    {
      key: "tickets",
      label: "Билеты",
      value: totalTicketsReward.toLocaleString("ru-RU"),
      tone: "tickets",
    },
    {
      key: "xp",
      label: "XP",
      value: xpGained.toLocaleString("ru-RU"),
      tone: "xp",
    },
  ];

  return (
    <>
      <CurrencyBalance
        forceShow
        balanceOverride={animatedMoney}
        secretOverride={animatedSecret}
      />

      <AnimatePresence mode="wait">
        {(roulettePhase === ROULETTE_PHASES.spinning ||
          roulettePhase === ROULETTE_PHASES.reveal) && (
          <motion.div
            key="roulette"
            className={`raid-roulette-overlay${
              isRevealPhase ? " raid-roulette-overlay--reveal" : ""
            }`}
            variants={overlayVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <h2 className="raid-roulette-title">Награда рейда</h2>
            <p className="raid-roulette-subtitle">
              Рулетка определяет бонусную награду
            </p>
            <div
              className="raid-roulette-window"
              style={{ height: rouletteWindowHeight }}
            >
              <div className="raid-roulette-highlight" />
              <div
                className="raid-roulette-reel"
                style={{
                  transform: `translateY(-${rouletteOffset}px)`,
                  gap: `${ROULETTE_CONFIG.itemGap}px`,
                  transition: `transform ${
                    spinStage === SPIN_STAGES.kick
                      ? ROULETTE_CONFIG.kickDurationMs
                      : spinStage === SPIN_STAGES.settle
                        ? ROULETTE_CONFIG.settleDurationMs
                        : ROULETTE_CONFIG.spinDurationMs
                  }ms cubic-bezier(0.17, 0.84, 0.44, 1)`,
                }}
              >
                {rouletteItems.map((item, index) => (
                  <div
                    className={`raid-roulette-item${
                      isRevealPhase && index === winningIndex ? " winner" : ""
                    }`}
                    key={`${item.type}-${index}`}
                    style={{ height: ROULETTE_CONFIG.itemHeight }}
                  >
                    <div className="raid-roulette-item-content">
                      {item.imageUrl && (
                        <img
                          src={item.imageUrl}
                          alt={item.label}
                          className="raid-roulette-item-icon"
                        />
                      )}
                      <div className="raid-roulette-item-text">
                        <span className="raid-roulette-item-label">
                          {item.label}
                        </span>
                        <span className="raid-roulette-item-value">
                          {item.value ?? "?"}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <p className="raid-roulette-note">
              Шансы можно настроить в ROULETTE_CONFIG в коде.
            </p>
          </motion.div>
        )}

        {roulettePhase === ROULETTE_PHASES.confirm && rewardPreview && (
          <motion.div
            key="confirm"
            className="raid-confirm-overlay"
            variants={overlayVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <motion.section
              className="raid-confirm-panel cp-panel"
              variants={resultsVariants.container}
              initial="hidden"
              animate="show"
            >
              <motion.div
                className="raid-confirm-header"
                variants={resultsVariants.item}
              >
                <span className="raid-confirm-kicker">Бонусная награда</span>
                <h2 className="raid-confirm-title">Ваша награда</h2>
                <p className="raid-confirm-subtitle">
                  Дополнительная награда за победу над рейдовым боссом.
                </p>
              </motion.div>

              <motion.div
                className={`raid-confirm-showcase${
                  confirmRewardCard
                    ? " raid-confirm-showcase--card"
                    : " raid-confirm-showcase--resource"
                }`}
                variants={resultsVariants.item}
              >
                {confirmRewardCard ? (
                  <>
                    <div className="raid-confirm-card-shell">
                      <FramedCard
                        card={confirmRewardCard}
                        size="large"
                        glowColor={getGlowColor(confirmRewardCard)}
                      />
                    </div>
                    <div className="raid-confirm-details">
                      <span className="raid-confirm-badge">
                        {rewardPreview.label}
                      </span>
                      <strong className="raid-confirm-value-main">
                        {confirmRewardCard.name}
                      </strong>
                      <span className="raid-confirm-meta">
                        Если изображение есть локально или в кэше, будет показана
                        сохранённая версия.
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    {rewardPreview.imageUrl && (
                      <div className="raid-confirm-icon-wrap">
                        <CachedImage
                          src={rewardPreview.imageUrl}
                          alt={rewardPreview.label}
                          className="raid-confirm-icon"
                        />
                      </div>
                    )}
                    <div className="raid-confirm-details">
                      <span className="raid-confirm-badge">
                        {rewardPreview.label}
                      </span>
                      <strong className="raid-confirm-value-main">
                        {rewardPreview.value || "—"}
                      </strong>
                      <span className="raid-confirm-meta">
                        Награда будет сразу зачислена на ваш аккаунт.
                      </span>
                    </div>
                  </>
                )}
              </motion.div>

              <motion.button
                className="raid-confirm-btn cp-button cp-button--primary cp-tap"
                onClick={handleConfirmReward}
                variants={resultsVariants.item}
              >
                <span className="cp-button__bg" />
                <span className="cp-button__label">Получить</span>
              </motion.button>
            </motion.section>
          </motion.div>
        )}

        {roulettePhase === ROULETTE_PHASES.results && (
          <motion.div
            key="results"
            className="raid-result-overlay"
            variants={overlayVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <RaidConfetti active={showConfetti} />
            <motion.section
              className="raid-result-panel cp-panel"
              variants={resultsVariants.container}
              initial="hidden"
              animate="show"
            >
              <motion.div
                className="raid-result-header"
                variants={resultsVariants.item}
              >
                <span className="raid-result-kicker">Результаты рейда</span>
                <h2 className="raid-result-title">Бой завершён</h2>
                <p className="raid-result-subtitle">
                  Итоги боя и бонусная награда из рулетки уже включены в расчёт.
                </p>
              </motion.div>

              <motion.div
                className="raid-result-stats"
                variants={resultsVariants.container}
              >
                {raidResultStats.map((stat) => (
                  <motion.div
                    key={stat.key}
                    className={`raid-result-stat raid-result-stat--${stat.tone}`}
                    variants={resultsVariants.item}
                  >
                    <span className="raid-result-stat-label">{stat.label}</span>
                    <strong className="raid-result-stat-value">{stat.value}</strong>
                  </motion.div>
                ))}
              </motion.div>

              {rouletteSummary?.cardName && (
                <motion.div
                  className="raid-result-bonus raid-result-bonus--card"
                  variants={resultsVariants.item}
                >
                  <span className="raid-result-bonus-label">Карта из рулетки</span>
                  <strong className="raid-result-bonus-value">
                    {rouletteSummary.cardName}
                  </strong>
                </motion.div>
              )}

              <motion.button
                onClick={handleExit}
                className="raid-result-exit cp-button cp-button--primary cp-tap"
                variants={resultsVariants.item}
              >
                <span className="cp-button__bg" />
                <span className="cp-button__label">Выйти</span>
              </motion.button>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export default RaidEndScreen;
