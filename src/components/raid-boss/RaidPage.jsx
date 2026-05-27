import React, { useEffect, useState, useRef } from "react";
import CardImage from "../../utils/CardImage";
import { useSearchParams } from "react-router-dom";
import {
  doc,
  getDoc,
  databaseRef,
  onValue,
  get,
  off,
  runDatabaseTransaction,
  db,
  database,
} from "../firebase";
import RaidEndScreen from "./RaidEndScreen";
import "./PlayerBottomBar.css";
import "./player-hand.css";
import "./boss-container.css";
import { renderCardStats } from "../../utils/renderCardStats";
import FramedCard from "../../utils/FramedCard";
import {
  processDotEffects,
  applyDamageMultiplier,
  generateId,
} from "../../utils/cardEffects";
import {
  getCardDamageOverTimeValues,
  getCardTotalDamage,
  normalizeCombatCardRuntime,
} from "../../utils/cardCombatStats";
import {
  applyRaidModifiers,
  getRaidEventInfo,
} from "../../utils/raidEvents";
import { showDamageNumber } from "../game/strikeAnimations";

const RAID_TUTORIAL_STORAGE_KEY = "raid_tutorial_seen_v1";
const MOBILE_VIEWPORT_BREAKPOINT = 768;
const RAID_BACKGROUND_DESKTOP_NAME = "bgboss16-9";
const RAID_BACKGROUND_MOBILE_NAME = "bgboss9-16";
const STAT_HINTS = {
  cost: "Стоимость карты: сколько энергии будет потрачено.",
  dot: "DoT: урон по времени, тикает в следующих ходах.",
  multiplier: "Множитель увеличивает урон и DoT.",
  priority: "Приоритет влияет на порядок разрешения.",
};
const RAID_TUTORIAL_STEPS = [
  {
    id: "basics",
    title: "Базовые действия",
    points: [
      "Разыгрывайте карты из руки и тратьте энергию на их стоимость.",
      "Чтобы сыграть карту, перетащите её на область босса.",
      "Если энергии не хватает, карта не сыграет.",
    ],
  },
  {
    id: "ui",
    title: "Навигация по интерфейсу",
    points: [
      "Верхняя полоса показывает текущее HP босса.",
      "Блок эффекта босса и строка «Следующий тик DoT» помогают планировать ход.",
      "Кнопка «?» открывает краткую памятку во время боя.",
    ],
  },
  {
    id: "combat",
    title: "Урон и эффекты",
    points: [
      "Прямой урон наносится сразу при розыгрыше карты.",
      "DoT срабатывает тиками в следующих ходах.",
      "Множитель усиливает следующий прямой урон и DoT.",
    ],
  },
];
function RaidPage() {
  const [searchParams] = useSearchParams();
  const uid = searchParams.get("start");
  const baseEnergy = 50;
  const [damageMultiplierEffect, setDamageMultiplierEffect] = useState(null);
  const [allBosses, setAllBosses] = useState({});
  const [currentBossKey, setCurrentBossKey] = useState(null);
  const [bossHP, setBossHP] = useState(1000);
  const [maxHP, setMaxHP] = useState(1000);
  const [bossName, setBossName] = useState("Рейд-Босс");
  const [bossImageUrl, setBossImageUrl] = useState("/images/raidboss.png");
  const [flyingCard, setFlyingCard] = useState(null);
  const [isBossShaking, setIsBossShaking] = useState(false);
  const [isBossDamaged, setIsBossDamaged] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth <= MOBILE_VIEWPORT_BREAKPOINT;
  });
  const [notEnoughEnergyMessage, setNotEnoughEnergyMessage] = useState(null);
  const [raidEvent, setRaidEvent] = useState(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialStepIndex, setTutorialStepIndex] = useState(0);
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);
  useEffect(() => {
    const handleResize = () => {
      setIsMobileViewport(window.innerWidth <= MOBILE_VIEWPORT_BREAKPOINT);
    };

    handleResize();
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);
  const [gameStarted, setGameStarted] = useState(false);
  const [showEndScreen, setShowEndScreen] = useState(false);
  const bossHpRef = useRef(null);
  const hpFillRef = useRef(null);
  const hpDamageRef = useRef(null);
  const previousHpPercentRef = useRef(100);
  const bossDropRef = useRef(null);
  const handSafeZoneRef = useRef(null);
  const bossDamageAnchorRef = useRef(null);
  const previousBossHpForDamageRef = useRef(null);
  const bossShakeTimeoutRef = useRef(null);
  const bossDamageFlashTimeoutRef = useRef(null);
  const bossHitFrameRef = useRef(null);
  const dragStateRef = useRef({
    pointerId: null,
    card: null,
    startX: 0,
    startY: 0,
    offsetX: 0,
    offsetY: 0,
    isDragging: false,
    canDrag: false,
  });
  const [totalDamageDealt, setTotalDamageDealt] = useState(0);
  const [totalCardsPlayed, setTotalCardsPlayed] = useState(0);
  const [draggingCard, setDraggingCard] = useState(null);
  const [dragPosition, setDragPosition] = useState(null);
  const [dragOverBoss, setDragOverBoss] = useState(false);
  const [dragOverSafeZone, setDragOverSafeZone] = useState(false);
  const [dotEffectsQueue, setDotEffectsQueue] = useState([]);
  const [hand, setHand] = useState([]);
  const [deck, setDeck] = useState([]);
  const [selectedCardId, setSelectedCardId] = useState(null);
  const [playingCard, setPlayingCard] = useState(null);
  const [energy, setEnergy] = useState(baseEnergy);
  const [turn, setTurn] = useState(0);
  const maxHandSize = 4;
  const handRef = useRef(hand);
  const deckRef = useRef(deck);
  const energyRef = useRef(energy);
  const tutorialStepCount = RAID_TUTORIAL_STEPS.length;
  const safeTutorialStepIndex = Math.min(tutorialStepIndex, tutorialStepCount - 1);
  const currentTutorialStep = RAID_TUTORIAL_STEPS[safeTutorialStepIndex];
  const isLastTutorialStep = safeTutorialStepIndex === tutorialStepCount - 1;
  const effectiveDamageMultipliers = damageMultiplierEffect
    ? [damageMultiplierEffect]
    : [];
  const nextTurnDotDamage = dotEffectsQueue
    .filter((effect) => effect.turnsLeft === 1)
    .reduce((sum, effect) => sum + effect.damage, 0);
  const totalMultiplier =
    effectiveDamageMultipliers.length > 0
      ? effectiveDamageMultipliers.reduce((acc, eff) => acc * eff.multiplier, 1)
      : 1;
  const nextTurnDotDamageWithMultiplier = Math.round(
    nextTurnDotDamage * totalMultiplier
  );
  const baseModifiers = {
    energyMultiplier: 1,
    costMultiplier: 1,
    damageMultiplier: 1,
    extraPlayChance: 0,
    burnBonus: 0,
  };
  const raidModifiers = applyRaidModifiers(raidEvent, baseModifiers);
  useEffect(() => {
    if (gameStarted) return;
    setEnergy(Math.round(baseEnergy * raidModifiers.energyMultiplier));
  }, [baseEnergy, gameStarted, raidModifiers.energyMultiplier]);
  useEffect(() => {
    handRef.current = hand;
  }, [hand]);
  useEffect(() => {
    deckRef.current = deck;
  }, [deck]);
  useEffect(() => {
    energyRef.current = energy;
  }, [energy]);
  useEffect(() => {
    const updateEvent = () => {
      const { event } = getRaidEventInfo();
      setRaidEvent(event);
    };
    updateEvent();
    const timer = setInterval(updateEvent, 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (localStorage.getItem(RAID_TUTORIAL_STORAGE_KEY) === "1") return;
    setTutorialStepIndex(0);
    setShowTutorial(true);
  }, []);
  useEffect(() => {
    if (!showTutorial) return;
    setShowHelp(false);
  }, [showTutorial]);
  useEffect(() => {
    if (!gameStarted) return;
    const {
      bossHP: newBossHP,
      newDotEffectsQueue,
      newDamageMultiplierEffect,
      dotDamageThisTurn,
    } = processDotEffects(bossHP, dotEffectsQueue, damageMultiplierEffect);
    setBossHP(newBossHP);
    setDotEffectsQueue(newDotEffectsQueue);
    setDamageMultiplierEffect(newDamageMultiplierEffect);
    if (dotDamageThisTurn && dotDamageThisTurn > 0) {
      setTotalDamageDealt((prev) => prev + dotDamageThisTurn);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);
  useEffect(() => {
    const bossesRef = databaseRef(database, "Raid_BOSS");
    get(bossesRef)
      .then((snapshot) => {
        if (!snapshot.exists()) {
          console.warn("Raid_BOSS пустой");
          return;
        }
        const bosses = snapshot.val();
        setAllBosses(bosses);
        const keysSorted = Object.keys(bosses).sort(
          (a, b) => Number(a) - Number(b)
        );
        const firstAliveKey =
          keysSorted.find((key) => (bosses[key].hp ?? 0) > 0) || keysSorted[0];
        setCurrentBossKey(firstAliveKey);
      })
      .catch(console.error);
  }, []);
  useEffect(() => {
    if (!currentBossKey || !allBosses[currentBossKey]) return;
    if (bossHpRef.current) {
      off(bossHpRef.current);
    }
    const bossData = allBosses[currentBossKey];
    setBossName(bossData.name || "Рейд-Босс");
    setBossHP(bossData.hp ?? bossData.max_hp ?? 1000);
    setMaxHP(bossData.max_hp ?? 1000);
    setBossImageUrl(bossData.image_url || "/images/raidboss.png");
    const hpRef = databaseRef(database, `Raid_BOSS/${currentBossKey}/hp`);
    bossHpRef.current = hpRef;
    const listener = (snapshot) => {
      const hp = snapshot.val();
      if (hp !== null && hp !== undefined) {
        setBossHP(hp);
        if (hp === 0) setShowEndScreen(true);
      }
    };
    onValue(hpRef, listener);
    return () => {
      off(hpRef, "value", listener);
    };
  }, [currentBossKey, allBosses]);
  useEffect(() => {
    previousBossHpForDamageRef.current = null;
  }, [currentBossKey]);
  useEffect(() => {
    return () => {
      if (bossHitFrameRef.current) {
        cancelAnimationFrame(bossHitFrameRef.current);
      }
      clearTimeout(bossShakeTimeoutRef.current);
      clearTimeout(bossDamageFlashTimeoutRef.current);
    };
  }, []);
  useEffect(() => {
    if (!Number.isFinite(bossHP)) return;
    if (previousBossHpForDamageRef.current === null) {
      previousBossHpForDamageRef.current = bossHP;
      return;
    }
    const delta = Math.round(previousBossHpForDamageRef.current - bossHP);
    previousBossHpForDamageRef.current = bossHP;
    if (delta <= 0 || !bossDamageAnchorRef.current) return;
    showDamageNumber(bossDamageAnchorRef.current, delta, {
      direction: "top",
      isHeal: false,
    });
    if (bossHitFrameRef.current) {
      cancelAnimationFrame(bossHitFrameRef.current);
    }
    clearTimeout(bossShakeTimeoutRef.current);
    clearTimeout(bossDamageFlashTimeoutRef.current);
    setIsBossShaking(false);
    setIsBossDamaged(false);
    bossHitFrameRef.current = requestAnimationFrame(() => {
      setIsBossShaking(true);
      setIsBossDamaged(true);
      bossHitFrameRef.current = null;
    });
    bossDamageFlashTimeoutRef.current = setTimeout(() => {
      setIsBossDamaged(false);
    }, 220);
    bossShakeTimeoutRef.current = setTimeout(() => {
      setIsBossShaking(false);
    }, 420);
  }, [bossHP]);
  useEffect(() => {
    if (!uid) return;
    async function fetchDeckAndHand() {
      try {
        const userDoc = await getDoc(doc(db, "users", uid));
        if (!userDoc.exists()) return;
        const userData = userDoc.data();
        const deckRaid = userData.deck_raid || [];
        const shuffledIds = [...deckRaid].sort(() => 0.5 - Math.random());
        const cardPromises = shuffledIds.map(async (cardId) => {
          const snapshot = await get(
            databaseRef(database, `cards/${cardId}`)
          );
          if (!snapshot.exists()) return null;
          return normalizeCombatCardRuntime(snapshot.val(), cardId);
        });
        const cards = (await Promise.all(cardPromises)).filter(Boolean);
        setHand(cards.slice(0, 4));
        setDeck(cards.slice(4));
        setGameStarted(true);
      } catch (error) {
        console.error("Ошибка загрузки колоды рейда:", error);
      }
    }
    fetchDeckAndHand();
  }, [uid]);
  const currentHpPercent = Math.max(0, Math.min(100, (bossHP / maxHP) * 100));
  const raidBackgroundName = isMobileViewport
    ? RAID_BACKGROUND_MOBILE_NAME
    : RAID_BACKGROUND_DESKTOP_NAME;
  const raidBackgroundFallback = isMobileViewport
    ? "/bgboss/bgboss9-16.png"
    : "/bgboss/bgboss16-9.png";
  useEffect(() => {
    if (hpFillRef.current) {
      hpFillRef.current.style.width = `${currentHpPercent}%`;
    }
    if (hpDamageRef.current) {
      const previousHpPercent = previousHpPercentRef.current;
      if (currentHpPercent < previousHpPercent) {
        hpDamageRef.current.style.width = `${previousHpPercent}%`;
        requestAnimationFrame(() => {
          if (hpDamageRef.current) {
            hpDamageRef.current.style.width = `${currentHpPercent}%`;
          }
        });
      } else {
        hpDamageRef.current.style.width = `${currentHpPercent}%`;
      }
      previousHpPercentRef.current = currentHpPercent;
    }
  }, [currentHpPercent]);
  if (showEndScreen) {
    return (
      <RaidEndScreen
        totalDamage={totalDamageDealt}
        cardsUsed={totalCardsPlayed}
      />
    );
  }
  function handleCardClick(cardId) {
    setSelectedCardId((prev) => (prev === cardId ? null : cardId));
  }
  async function applyDamageToBossInDatabase(bossKey, damage) {
    if (!bossKey || damage <= 0) {
      return {
        bossKey,
        requestedDamage: damage,
        hpBefore: null,
        hpAfter: null,
      };
    }
    const bossHpRef = databaseRef(database, `Raid_BOSS/${bossKey}/hp`);
    let hpBefore = null;
    let hpAfter = null;
    try {
      await runDatabaseTransaction(bossHpRef, (currentHp) => {
        hpBefore = currentHp;
        if (currentHp === null) {
          hpAfter = 0;
          return 0;
        }
        const newHp = currentHp - damage;
        hpAfter = newHp < 0 ? 0 : newHp;
        return hpAfter;
      });
      return {
        bossKey,
        requestedDamage: damage,
        hpBefore,
        hpAfter,
      };
    } catch (error) {
      console.error("Ошибка при обновлении HP босса:", error);
      return {
        bossKey,
        requestedDamage: damage,
        hpBefore,
        hpAfter,
        error: error?.message || String(error),
      };
    }
  }
  function playCard(card, availableEnergy = energyRef.current) {
    if (flyingCard) return;
    const baseCost = card.value ?? 0;
    const cardCost = Math.max(
      0,
      Math.ceil(baseCost * raidModifiers.costMultiplier)
    );
    if (availableEnergy < cardCost) {
      setNotEnoughEnergyMessage(
        `Недостаточно энергии (${availableEnergy}/${cardCost})`
      );
      setTimeout(() => setNotEnoughEnergyMessage(null), 2000);
      return;
    }
    const energyAfterPlay = Math.max(0, availableEnergy - cardCost);
    setEnergy(energyAfterPlay);
    setFlyingCard(card);
    setSelectedCardId(null);
    setPlayingCard(card);
    setTimeout(async () => {
      const isRemoveMultiplierCard = card.remove_multiplier === true;
      const dotValues = getCardDamageOverTimeValues(card);
      const multiplier = damageMultiplierEffect
        ? damageMultiplierEffect.multiplier
        : 1;
      const eventMultiplier = raidModifiers.damageMultiplier;
      let immediateDamage = 0;
      let baseDirectDamage = 0;
      let scaledDirectDamage = 0;
      let baseImmediateDotDamage = 0;
      let scaledImmediateDotDamage = 0;
      let burnBonusDamage = 0;
      let queuedDotEffects = [];
      setTotalCardsPlayed((prev) => prev + 1);
      if (!isRemoveMultiplierCard) {
        const totalDirectDamage = getCardTotalDamage(card);
        if (totalDirectDamage > 0) {
          baseDirectDamage = totalDirectDamage;
          scaledDirectDamage = Math.floor(
            baseDirectDamage * multiplier * eventMultiplier
          );
          immediateDamage = scaledDirectDamage;
        }
        if (dotValues.length > 0) {
          baseImmediateDotDamage = Math.max(0, Number(dotValues[0]) || 0);
          scaledImmediateDotDamage = Math.floor(
            baseImmediateDotDamage * multiplier * eventMultiplier
          );
          immediateDamage += scaledImmediateDotDamage;
        }
      }
      if (raidModifiers.burnBonus > 0 && immediateDamage > 0) {
        burnBonusDamage = Math.floor(immediateDamage * raidModifiers.burnBonus);
        immediateDamage += burnBonusDamage;
      }
      await applyDamageToBossInDatabase(currentBossKey, immediateDamage);
      setTotalDamageDealt((prev) => prev + immediateDamage);
      if (!isRemoveMultiplierCard) {
        if (dotValues.length > 1) {
          const futureDotDamages = dotValues.slice(1);
          queuedDotEffects = futureDotDamages
            .filter((d) => d > 0)
            .map((damage, i) => ({
              damage,
              turnsLeft: i + 2,
              id: generateId(),
            }));
          setDotEffectsQueue((prevQueue) => [...prevQueue, ...queuedDotEffects]);
        }
      }
      let multiplierAfter = null;
      if (isRemoveMultiplierCard) {
        setDamageMultiplierEffect(null);
      } else {
        multiplierAfter = applyDamageMultiplier(
          card,
          damageMultiplierEffect
        );
        setDamageMultiplierEffect(multiplierAfter);
      }
      setHand((prevHand) => prevHand.filter((c) => c.id !== card.id));
      const handSizeAfterPlay = Math.max(0, handRef.current.length - 1);
      setDeck((prevDeck) => {
        const newDeck = [...prevDeck, card];
        if (newDeck.length === 0) return newDeck;
        if (handSizeAfterPlay >= maxHandSize) {
          return newDeck;
        }
        const [nextCard, ...restDeck] = newDeck;
        setHand((prevHand) =>
          prevHand.length >= maxHandSize ? prevHand : [...prevHand, nextCard]
        );
        return restDeck;
      });
      setPlayingCard(null);
      setFlyingCard(null);
      const updatedHand = handRef.current.filter((c) => c.id !== card.id);
      const deckTopCard =
        deckRef.current.length > 0 &&
        updatedHand.length < maxHandSize
          ? deckRef.current[0]
          : null;
      const totalNewHand = deckTopCard
        ? [...updatedHand, deckTopCard]
        : updatedHand;
      const canPlayAny = totalNewHand.some(
        (c) =>
          Math.ceil((c.value ?? 0) * raidModifiers.costMultiplier) <=
          energyAfterPlay
      );
      if (!canPlayAny) {
        setShowEndScreen(true);
        return;
      }
      if (immediateDamage > 0) {
        setTimeout(() => {
          setTurn((prevTurn) => prevTurn + 1);
        }, 420);
      } else {
        setTurn((prevTurn) => prevTurn + 1);
      }
      if (
        raidModifiers.extraPlayChance > 0 &&
        Math.random() < raidModifiers.extraPlayChance
      ) {
        const remainingHand = totalNewHand.filter((c) => c.id !== card.id);
        if (remainingHand.length > 0) {
          const extraCard =
            remainingHand[Math.floor(Math.random() * remainingHand.length)];
          const extraCost = Math.ceil(
            (extraCard.value ?? 0) * raidModifiers.costMultiplier
          );
          if (energyAfterPlay >= extraCost) {
            playCard(extraCard, energyAfterPlay);
          }
        }
      }
    }, 350);
  }
  const isPointInsideZone = (zoneRef, x, y) => {
    const rect = zoneRef.current?.getBoundingClientRect();
    if (!rect) return false;
    return (
      x >= rect.left &&
      x <= rect.right &&
      y >= rect.top &&
      y <= rect.bottom
    );
  };
  const isPointInsideBoss = (x, y) => {
    return isPointInsideZone(bossDropRef, x, y);
  };
  const isPointInsideSafeZone = (x, y) => {
    return isPointInsideZone(handSafeZoneRef, x, y);
  };
  const resetDragState = () => {
    setDraggingCard(null);
    setDragPosition(null);
    setDragOverBoss(false);
    setDragOverSafeZone(false);
    dragStateRef.current = {
      pointerId: null,
      card: null,
      startX: 0,
      startY: 0,
      offsetX: 0,
      offsetY: 0,
      isDragging: false,
      canDrag: false,
    };
  };
  const handlePointerStart = (event, card, canDrag) => {
    if (!event.currentTarget) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: event.pointerId,
      card,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      isDragging: false,
      canDrag,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handlePointerMove = (event) => {
    const dragState = dragStateRef.current;
    if (!dragState.card || dragState.pointerId !== event.pointerId) return;
    if (!dragState.canDrag) return;
    const deltaX = event.clientX - dragState.startX;
    const deltaY = event.clientY - dragState.startY;
    const distance = Math.hypot(deltaX, deltaY);
    if (!dragState.isDragging && distance > 6) {
      dragState.isDragging = true;
      setDraggingCard(dragState.card);
    }
    if (!dragState.isDragging) return;
    setDragPosition({ x: event.clientX, y: event.clientY });
    const isOverBoss = isPointInsideBoss(event.clientX, event.clientY);
    const isOverSafeZone =
      !isOverBoss && isPointInsideSafeZone(event.clientX, event.clientY);
    setDragOverBoss(isOverBoss);
    setDragOverSafeZone(isOverSafeZone);
  };
  const handlePointerEnd = (event) => {
    const dragState = dragStateRef.current;
    if (!dragState.card || dragState.pointerId !== event.pointerId) return;
    if (event.currentTarget?.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (dragState.isDragging && dragState.canDrag) {
      const droppedOnBoss =
        !playingCard &&
        !flyingCard &&
        isPointInsideBoss(event.clientX, event.clientY);
      const droppedOnSafeZone = isPointInsideSafeZone(
        event.clientX,
        event.clientY
      );

      if (droppedOnSafeZone) {
        setSelectedCardId(dragState.card.id);
      }

      if (droppedOnBoss) {
        playCard(dragState.card);
      }
    } else if (dragState.card) {
      setSelectedCardId((prev) =>
        prev === dragState.card.id ? null : dragState.card.id
      );
    }
    resetDragState();
  };
  const openTutorial = () => {
    setTutorialStepIndex(0);
    setShowTutorial(true);
  };
  const closeTutorial = ({ markSeen = false } = {}) => {
    if (markSeen) {
      localStorage.setItem(RAID_TUTORIAL_STORAGE_KEY, "1");
    }
    setShowTutorial(false);
    setTutorialStepIndex(0);
  };
  const handleTutorialNext = () => {
    if (!isLastTutorialStep) {
      setTutorialStepIndex((prev) => Math.min(prev + 1, tutorialStepCount - 1));
      return;
    }
    closeTutorial({ markSeen: true });
  };
  const handleTutorialSkip = () => {
    closeTutorial({ markSeen: true });
  };
  return (
    <div className="raid-page">
      <div className="boss-container">
        <div className="raid-scene-backdrop" aria-hidden="true">
          <CardImage
            name={raidBackgroundName}
            fallbackSrc={raidBackgroundFallback}
            assetType="raidBackground"
            alt=""
            className="raid-background-image"
            draggable={false}
          />
          <div className="raid-background-scrim" />
        </div>
        <div
          ref={bossDropRef}
          className={`boss-stage${isBossShaking ? " boss-stage--shake" : ""}${
            isBossDamaged ? " boss-stage--damaged" : ""
          }${dragOverBoss ? " boss-stage--targeted" : ""}`}
        >
          <div className="boss-stage__aura" aria-hidden="true" />
          <CardImage
            name={bossName}
            fallbackSrc={bossImageUrl}
            assetType="boss"
            alt={bossName}
            className="boss-image"
            draggable={false}
          />
          <div
            className={`boss-drop-zone${
              draggingCard ? " boss-drop-zone--visible" : ""
            }${dragOverBoss ? " boss-drop-zone--active" : ""}`}
            aria-hidden="true"
          >
            <span className="boss-drop-zone__label">
              {dragOverBoss
                ? "\u041e\u0442\u043f\u0443\u0441\u0442\u0438\u0442\u0435 \u043a\u0430\u0440\u0442\u0443 \u0434\u043b\u044f \u0430\u0442\u0430\u043a\u0438"
                : "\u041f\u0435\u0440\u0435\u0442\u0430\u0449\u0438\u0442\u0435 \u043a\u0430\u0440\u0442\u0443 \u043d\u0430 \u0431\u043e\u0441\u0441\u0430"}
            </span>
          </div>
        </div>
        <div className="boss-info-overlay">
          <button type="button" className="raid-help-button" onClick={() => setShowHelp((prev) => !prev)}>
            ?
          </button>
          {showHelp && (
            <div className="raid-help-panel">
              <strong>Памятка рейда</strong>
              <p>Энергия тратится по стоимости карты.</p>
              <p>DoT наносит урон в следующих тиках.</p>
              <p>Множитель усиливает прямой и периодический урон.</p>
              <button
                type="button"
                onClick={() => {
                  setShowHelp(false);
                  openTutorial();
                }}
              >
                Открыть туториал
              </button>
            </div>
          )}
          <div className="boss-name">{bossName}</div>
          <div className="boss-hp-wrap">
            <div
              className="boss-hp-bar"
              aria-label={`HP босса: ${bossHP} из ${maxHP}`}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={maxHP}
              aria-valuenow={bossHP}
            >
              <div className="hp-bar-damage" ref={hpDamageRef} />
              <div className="hp-bar-fill" ref={hpFillRef} />
              <div className="hp-label">
                {Math.max(0, Math.floor(bossHP)).toLocaleString()} /{" "}
                {Math.floor(maxHP).toLocaleString()} HP
              </div>
            </div>
            <div className="boss-damage-origin boss-damage-origin-from-hp" aria-hidden="true">
              <span
                className="boss-damage-anchor boss-damage-anchor-right"
                ref={bossDamageAnchorRef}
              />
            </div>
          </div>
          <div className="boss-effect-summary">
            <div className="boss-effect-title">Эффект босса</div>
            {effectiveDamageMultipliers.length > 0 ? (
              <div className="boss-effect-content">
                <div className="boss-effect-name">
                  Множитель урона +{effectiveDamageMultipliers[0].multiplier.toFixed(2)}x
                </div>
                <div className="boss-effect-functions">
                  Усиливает весь урон и урон по времени. Ходов:{" "}
                  {effectiveDamageMultipliers[0].turnsLeft}
                </div>
              </div>
            ) : (
              <div className="boss-effect-empty">Эффекты неактивны</div>
            )}
          </div>
          {raidEvent && (
            <div className="raid-event-title">{raidEvent.title}</div>
          )}
          <div className="raid-next-dot" title="Прогноз следующего тика DoT с учетом множителя">
            Следующий тик DoT: {nextTurnDotDamageWithMultiplier}
          </div>
          </div>
        {playingCard && !flyingCard && (
          <FramedCard
            card={playingCard}
            onClick={() => handleCardClick(playingCard.id)}
            showLevel={true}
            showName={false}
          />
        )}
        <div className="player-bottom-bar">
          <div
            className="player-hand-platform"
            onClick={() => setSelectedCardId(null)}
            tabIndex={-1}
          >
            <div
              ref={handSafeZoneRef}
              className={`raid-safe-zone${
                draggingCard ? " raid-safe-zone--visible" : ""
              }${dragOverSafeZone ? " raid-safe-zone--active" : ""}`}
              aria-hidden="true"
            >
              <span>
                {dragOverSafeZone
                  ? "\u0412\u0435\u0440\u043d\u0443\u0442\u044c \u043a\u0430\u0440\u0442\u0443"
                  : "\u0417\u043e\u043d\u0430 \u0432\u043e\u0437\u0432\u0440\u0430\u0442\u0430"}
              </span>
            </div>
            <div className="energy-indicator" aria-label={`Энергия: ${energy}`}>
              {energy}
            </div>
            <div
              className="player-hand"
              aria-label={`Рука игрока: ${hand.length} карт`}
            >
              {hand.map((card) => {
                const isSelected = selectedCardId === card.id;
                const cardCost = Math.max(
                  0,
                  Math.ceil((card.value ?? 0) * raidModifiers.costMultiplier)
                );
                const canPlayCard =
                  !playingCard && !flyingCard && energy >= cardCost;
                return (
                  <div
                    key={card.id}
                    className={`card-in-hand-wrapper raid-card-draggable${
                      isSelected ? " selected" : ""
                    }${draggingCard?.id === card.id ? " dragging" : ""}`}
                    title={card.name}
                    draggable={false}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      handlePointerStart(event, card, canPlayCard);
                    }}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerEnd}
                    data-playable={playingCard ? "false" : "true"}
                  >
                    <FramedCard card={card} showLevel={true} showName={false} />
                    {card.value !== undefined && (
                      <div
                        className="card-corner cost"
                        aria-label={`Стоимость: ${card.value}`}
                      >
                        {cardCost}
                      </div>
                    )}
                    {renderCardStats(card).map((stat, index) => (
                      <div
                        key={stat.label + index}
                        className={`card-corner ${stat.type} stat-${index}`}
                        title={STAT_HINTS[stat.type] || stat.label}
                        aria-label={stat.label}
                      >
                        {stat.value !== null ? stat.value : "×"}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {flyingCard && (
        <CardImage
          name={flyingCard.name}
          fallbackSrc={flyingCard.image_url}
          alt={flyingCard.name}
          className="playing-card-fly"
          draggable={false}
        />
      )}
      {notEnoughEnergyMessage && (
        <div className="energy-warning">{notEnoughEnergyMessage}</div>
      )}
      {draggingCard && dragPosition && (
        <div
          className="raid-drag-preview"
          style={{
            left: dragPosition.x,
            top: dragPosition.y,
          }}
          aria-hidden="true"
        >
          <FramedCard
            card={draggingCard}
            showLevel={true}
            showName={false}
          />
          {draggingCard.value !== undefined && (
            <div className="card-corner cost">
              {Math.max(
                0,
                Math.ceil(
                  (draggingCard.value ?? 0) * raidModifiers.costMultiplier
                )
              )}
            </div>
          )}
          {renderCardStats(draggingCard).map((stat, index) => (
            <div
              key={`${stat.label}-${index}`}
              className={`card-corner ${stat.type} stat-${index}`}
              title={STAT_HINTS[stat.type] || stat.label}
              aria-label={stat.label}
            >
              {stat.value !== null ? stat.value : "×"}
            </div>
          ))}
        </div>
      )}
      {showTutorial && (
        <div className="battle-tutorial-overlay" role="dialog" aria-modal="true">
          <div className="battle-tutorial-card">
            <div className="tutorial-step-label">
              Шаг {safeTutorialStepIndex + 1} из {tutorialStepCount}
            </div>
            <h3>{currentTutorialStep.title}</h3>
            <ol>
              {currentTutorialStep.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ol>
            <div className="battle-tutorial-actions">
              <button type="button" onClick={handleTutorialNext}>Понятно</button>
              <button type="button" onClick={handleTutorialSkip}>Пропустить</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default RaidPage;
