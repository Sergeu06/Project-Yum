import React, {
  useEffect,
  useState,
  useRef,
} from "react";
import { Navigate } from "react-router-dom";
import {
  Routes,
  Route,
  useLocation,
  useSearchParams,
  useNavigate,
} from "react-router-dom";
import { BottomNavigation, BottomNavigationAction } from "@mui/material";
import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import CollectionsIcon from "@mui/icons-material/Collections";
import StoreIcon from "@mui/icons-material/Store";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import UpgradeIcon from "@mui/icons-material/ArrowCircleUpRounded";
import CryptoJS from "crypto-js";
import {
  db,
  collection,
  getDocs,
  query,
  orderBy,
  limit,
  startAfter,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  database,
  databaseRef,
  get,
  update,
  onValue,
} from "./components/firebase";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { TouchBackend } from "react-dnd-touch-backend";
import { MultiBackend, TouchTransition } from "react-dnd-multi-backend";
import { useSwipeable } from "react-swipeable";
import NavTimer from "./utils/NavTimer"; // путь к вашему файлу
import { motion, useReducedMotion } from "framer-motion";

import "./App.css";

import CurrencyBalance from "./components/CurrencyBalance";
import Shop from "./components/ShopPage";
import OpenBoxPage from "./components/OpenBoxPage";
import Collection from "./components/CollectionPage";
import Profile from "./components/ProfilePage";
import FightPage from "./components/FightPage";
import Game from "./components/game/GamePage";
import UpgradePage from "./components/UpgradePage";
import Raid from "./components/raid-boss/RaidPage";
import ResultPage from "./components/ResultPage";
import GlobalLoader from "./components/GlobalLoader";

import { UserProvider } from "./components/UserContext";
import { preloadCardImage, preloadImageToCache } from "./utils/imageCache";
import { buildLootboxChances } from "./utils/lootboxChances";
import { initSingleSession } from "./session/singleSession";
import { detectLowEndDevice } from "./perf/detectLowEndDevice";
import { setLowEndMode } from "./perf/perfFlags";
import { PerformanceProvider } from "./perf/PerformanceContext";
import { debugLog } from "./perf/debugLog";

const CountdownOverlaySandbox = React.lazy(() =>
  import("./dev/CountdownOverlaySandbox")
);

const BOT_TOKEN = process.env.REACT_APP_TG_BOT_TOKEN || "";

const STARTER_TEMPLATE_IDS = [
  "0ISL09j0ubthLzec0boG", // Огурец
  "Geb1lP0skxEL1Kx6DjLB", // Сосиска
  "TJx3RhjjcPiFIFdgcIWj", // Кукуруза
  "XHbCas2WtF7gEba3tCIx", // Ананас
  "dkUf7ujZwn9HR2W2LmZV", // Перец
  "zFrO8hTWUmQL1TYzFrEc", // Зефир
  "KqmTfe6gvMTqQel7qUqb", // Яйцо
  "QDwiId5mNfdO2aQ5kc7o", // Тыква
  "dtsaASdM23DRodzYW3jU", // Картошка
  "8vIQc8CyU4gEROhRt8jF", // Фисташка
  "pj66vQEzv8LRqdQZe4f7", // Помидор
  "SvN915jr79Fl1OWlvhfU", // Лимон
  "bmqeWDv558ebCOMGaKBQ", // Апельсин
  "g8jcnm3eyq7jRb1R3KL3", // Персик
];

const STARTER_TEMPLATE_ID_SET = new Set(STARTER_TEMPLATE_IDS);

async function loadStarterTemplate(templateId) {
  const realtimeTemplateSnap = await get(databaseRef(database, `cards/${templateId}`));

  if (realtimeTemplateSnap.exists()) {
    return realtimeTemplateSnap.val();
  }

  const firestoreTemplateSnap = await getDoc(doc(db, "cards", templateId));
  if (!firestoreTemplateSnap.exists()) {
    return null;
  }

  return firestoreTemplateSnap.data();
}

async function createStarterCardsByTemplates(uid, templateIds, onProgress) {
  const totalCount = templateIds.length;
  const starterCards = [];
  const updates = {};
  let doneCount = 0;

  try {
    const templates = await Promise.all(templateIds.map((templateId) => loadStarterTemplate(templateId)));

    templates.forEach((cardData, index) => {
      const templateId = templateIds[index];

      try {
        if (!cardData) {
          console.warn(`[Starter cards] Шаблон ${templateId} не найден.`);
          return;
        }

        const newId = crypto.randomUUID();
        starterCards.push({ templateId, cardId: newId });

        updates[`cards/${newId}`] = {
          ...cardData,
          lvl: 1,
          owner: uid,
          fleet: parseFloat(Math.random().toFixed(10)),
          sell: false,
          original_id: templateId,
          upgradeBonus: 0,
          increase: cardData.increase ?? 1,
          tradeLocked: true,
        };
      } catch (error) {
        console.error(
          `[Starter cards] Ошибка обработки шаблона ${templateId}:`,
          error
        );
      } finally {
        doneCount += 1;
        if (onProgress) onProgress(doneCount, totalCount);
      }
    });

    if (!Object.keys(updates).length) {
      return [];
    }

    await update(databaseRef(database, "/"), updates);
    return starterCards;
  } catch (error) {
    console.error("[Starter cards] Ошибка при массовом создании карт:", error);
    return [];
  }
}

async function getOwnedStarterCardsByTemplate(uid, cardIds) {
  const starterCardsByTemplate = new Map();
  const ownedStarterCardIds = new Set();

  await Promise.all(
    Array.from(new Set(cardIds)).map(async (cardId) => {
      try {
        const cardSnap = await get(databaseRef(database, `cards/${cardId}`));

        if (!cardSnap.exists()) {
          return;
        }

        const cardData = cardSnap.val();
        if (String(cardData.owner) !== uid) {
          return;
        }

        if (!STARTER_TEMPLATE_ID_SET.has(cardData.original_id)) {
          return;
        }

        ownedStarterCardIds.add(cardId);
        const cardsForTemplate = starterCardsByTemplate.get(cardData.original_id) || [];
        cardsForTemplate.push(cardId);
        starterCardsByTemplate.set(cardData.original_id, cardsForTemplate);
      } catch (error) {
        console.warn(`[Starter cards] Не удалось проверить карту ${cardId}:`, error);
      }
    })
  );

  return { starterCardsByTemplate, ownedStarterCardIds };
}

async function ensureStarterInventory(uid, userRef, setAccountSetup) {
  const userSnapshot = await getDoc(userRef);
  const userData = userSnapshot.data() || {};
  const userCards = userData.cards || [];
  const trackedStarterCardIds = userData.starter_card_ids || [];
  const candidateStarterCardIds = Array.from(new Set([...userCards, ...trackedStarterCardIds]));
  const { starterCardsByTemplate, ownedStarterCardIds } =
    await getOwnedStarterCardsByTemplate(uid, candidateStarterCardIds);

  const existingStarterByTemplate = new Map();
  STARTER_TEMPLATE_IDS.forEach((templateId) => {
    const [firstCardId] = starterCardsByTemplate.get(templateId) || [];
    if (firstCardId) {
      existingStarterByTemplate.set(templateId, firstCardId);
    }
  });

  const ownedStarterTemplateIds = new Set(existingStarterByTemplate.keys());
  const missingTemplateIds = STARTER_TEMPLATE_IDS.filter(
    (templateId) => !ownedStarterTemplateIds.has(templateId)
  );

  const createdStarterByTemplate = new Map();

  if (missingTemplateIds.length) {
    setAccountSetup({
      active: true,
      phase: "creating_cards",
      loaded: 0,
      total: missingTemplateIds.length,
    });

    const addedStarterCards = await createStarterCardsByTemplates(
      uid,
      missingTemplateIds,
      (loaded, total) => {
        setAccountSetup((prev) => ({
          ...prev,
          loaded,
          total,
        }));
      }
    );

    addedStarterCards.forEach(({ templateId, cardId }) => {
      createdStarterByTemplate.set(templateId, cardId);
    });

    if (addedStarterCards.length !== missingTemplateIds.length) {
      throw new Error(
        `[Starter cards] Создано ${addedStarterCards.length} из ${missingTemplateIds.length} недостающих стартовых карт`
      );
    }
  }

  setAccountSetup({
    active: true,
    phase: "adding_to_inventory",
    loaded: 0,
    total: STARTER_TEMPLATE_IDS.length,
  });

  const canonicalStarterCardIds = STARTER_TEMPLATE_IDS.map(
    (templateId) => existingStarterByTemplate.get(templateId) || createdStarterByTemplate.get(templateId)
  ).filter(Boolean);

  if (canonicalStarterCardIds.length !== STARTER_TEMPLATE_IDS.length) {
    throw new Error("[Starter cards] Не удалось собрать полный набор стартовых карт для инвентаря");
  }

  const nonStarterInventoryIds = userCards.filter((cardId) => !ownedStarterCardIds.has(cardId));
  const finalCardIds = Array.from(new Set([...nonStarterInventoryIds, ...canonicalStarterCardIds]));
  await updateDoc(userRef, {
    cards: finalCardIds,
    starter_card_ids: canonicalStarterCardIds,
  });

  for (;;) {
    const syncedUserSnapshot = await getDoc(userRef);
    const syncedUserData = syncedUserSnapshot.data() || {};
    const syncedUserCards = syncedUserData.cards || [];
    const syncedTrackedStarterCardIds = syncedUserData.starter_card_ids || [];
    const syncedCandidateStarterCardIds = Array.from(
      new Set([...syncedUserCards, ...syncedTrackedStarterCardIds])
    );
    const { starterCardsByTemplate: syncedStarterCardsByTemplate } =
      await getOwnedStarterCardsByTemplate(uid, syncedCandidateStarterCardIds);
    const syncedStarterTemplateIds = new Set(syncedStarterCardsByTemplate.keys());

    setAccountSetup((prev) => ({
      ...prev,
      loaded: syncedStarterTemplateIds.size,
      total: STARTER_TEMPLATE_IDS.length,
    }));

    if (syncedStarterTemplateIds.size >= STARTER_TEMPLATE_IDS.length) {
      return;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
  }
}

const dndBackendOptions = {
  backends: [
    {
      id: "html5",
      backend: HTML5Backend,
    },
    {
      id: "touch",
      backend: TouchBackend,
      preview: true,
      transition: TouchTransition,
      options: {
        enableMouseEvents: true,
        delayTouchStart: 0,
        delayMouseStart: 0,
        touchSlop: 0,
      },
    },
  ],
};

function checkTelegramAuth(initData, botToken) {
  const params = {};
  initData.split("&").forEach((pair) => {
    const [key, value] = pair.split("=");
    params[key] = decodeURIComponent(value);
  });

  const hash = params.hash;
  delete params.hash;

  const dataCheckString = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("\n");

  const secretKey = CryptoJS.HmacSHA256(botToken, "WebAppData");

  const computedHash = CryptoJS.HmacSHA256(dataCheckString, secretKey).toString(
    CryptoJS.enc.Hex
  );

  return computedHash === hash;
}

async function createOrUpdateUserProfile(user, setAccountSetup) {
  const uid = String(user.id);
  const userRef = doc(db, "users", uid);
  const userSnapshot = await getDoc(userRef);

  if (!userSnapshot.exists()) {
    const profile = {
      uid: uid,
      nickname: user.username || "Без имени",
      avatar_url: user.photo_url || "",
      balance: 3500,
      cards: [],
      starter_card_ids: [],
      stats: { wins: 0, losses: 0, xp: 0, lvl: 1 },
    };
    await setDoc(userRef, profile);
  }

  try {
    await ensureStarterInventory(uid, userRef, setAccountSetup);
  } catch (error) {
    console.error("[Starter cards] Ошибка при выдаче стартового набора:", error);
    throw error;
  } finally {
    setAccountSetup((prev) => ({ ...prev, active: false }));
  }
}

 

function getBackgroundClass(pathname) {
  if (pathname.includes("/fight")) return "bg-fight";
  if (pathname.includes("/shop")) return "bg-shop";
  if (pathname.includes("/collection")) return "bg-collection";
  if (pathname.includes("/upgrade")) return "bg-upgrade";
  if (pathname.includes("/profile")) return "bg-profile";
  if (pathname.includes("/raid")) return "bg-raid";
  if (pathname.includes("/game")) return "bg-game";
  if (pathname.includes("/open-box")) return "bg-open-box";
  if (pathname.includes("/result")) return "bg-result";
  return null;
}

function collectDeviceInfo() {
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    timestamp: Date.now(),
    connectionType: navigator.connection?.effectiveType || "unknown",
    downlink: navigator.connection?.downlink || null,
    rtt: navigator.connection?.rtt || null,
    saveData: navigator.connection?.saveData || false,
    performanceTiming: window.performance?.timing || null,
    memory: window.performance?.memory || null,
    telegramWebAppVersion: window.Telegram?.WebApp?.version || null,
    initDataUnsafe: window.Telegram?.WebApp?.initDataUnsafe || null,
  };
}

const getPreloadConcurrency = () => {
  const connection = navigator.connection;
  if (!connection) return 6;
  if (connection.saveData) return 3;
  switch (connection.effectiveType) {
    case "slow-2g":
      return 2;
    case "2g":
      return 3;
    case "3g":
      return 4;
    default:
      return 6;
  }
};

const runWithConcurrency = async (items, limit, task) => {
  if (!items.length) return;
  const queue = [...items];
  const workers = Array.from(
    { length: Math.min(limit, queue.length) },
    async () => {
      while (queue.length) {
        const item = queue.shift();
        if (item === undefined) return;
        await task(item);
      }
    }
  );
  await Promise.all(workers);
};

const PAGE_TRANSITION_CURVE = [0.22, 1, 0.36, 1]; // easeOutQuart-like curve
const PAGE_TRANSITION_DURATION = 0.34;
const OVERLAY_EXIT_MS = 300;
const OVERLAY_ENTER_MS = 340;
const APP_BREAKPOINTS = {
  tablet: 768,
  desktop: 1024,
  wide: 1440,
};

const buildPageMotionConfig = ({
  direction,
  shouldReduceMotion,
  isFullBleed,
}) => {
  if (shouldReduceMotion) {
    return {
      initial: false,
      animate: { opacity: 1 },
      transition: { duration: 0 },
    };
  }

  if (isFullBleed) {
    return {
      initial: {
        opacity: 0,
      },
      animate: {
        opacity: 1,
      },
      transition: {
        duration: PAGE_TRANSITION_DURATION,
        ease: PAGE_TRANSITION_CURVE,
      },
    };
  }

  return {
    // Keep the existing direction/opacity behavior, but move to pure
    // transform + opacity so transitions stay on the compositor (GPU).
    initial: {
      opacity: 0,
      x: direction === 0 ? 0 : direction > 0 ? 20 : -20,
      scale: 0.992,
    },
    animate: {
      opacity: 1,
      x: 0,
      scale: 1,
    },
    transition: {
      duration: PAGE_TRANSITION_DURATION,
      ease: PAGE_TRANSITION_CURVE,
    },
  };
};

const AnimatedPageWrapper = React.memo(function AnimatedPageWrapper({
  children,
  direction,
  shouldReduceMotion,
  isFullBleed,
  allowScroll = false,
}) {
  const motionConfig = buildPageMotionConfig({
    direction,
    shouldReduceMotion,
    isFullBleed,
  });

  return (
    <motion.div
      className={`page-shell${isFullBleed ? " page-shell--full-bleed" : ""}${
        allowScroll ? " page-shell--scrollable" : ""
      }`}
      initial={motionConfig.initial}
      animate={motionConfig.animate}
      transition={motionConfig.transition}
    >
      {children}
    </motion.div>
  );
});

function App() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const startParam = searchParams.get("start");
  const [uid, setUid] = useState(startParam || "dev-user");
  const [direction, setDirection] = useState(0);
  const backgroundRef = useRef(null);
  const [uiLocked, setUiLocked] = useState(false);
  const [, setTelegramUser] = useState(null);
  const [isVerified, setIsVerified] = useState(false);
  const [isKicked, setIsKicked] = useState(false);
  const [accountSetup, setAccountSetup] = useState({
    active: false,
    phase: "creating_cards",
    loaded: 0,
    total: 0,
  });
  const [error, setError] = useState(null);
  const [lowEndMode] = useState(() => detectLowEndDevice());
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const prefersReducedMotion = useReducedMotion();
  const isTransitioning = false;
  const [assetsReady, setAssetsReady] = useState(false);
  const [assetsProgress, setAssetsProgress] = useState({
    loaded: 0,
    total: 0,
  });
  const [activeBackgroundClass, setActiveBackgroundClass] = useState(() =>
    getBackgroundClass(location.pathname.toLowerCase())
  );
  const [previousBackgroundClass, setPreviousBackgroundClass] = useState(null);
  const [isBackgroundTransitioning, setIsBackgroundTransitioning] =
    useState(false);
  const [displayLocation, setDisplayLocation] = useState(location);
  const pageFadeTimeoutRef = useRef(null);
  const transitionTimeoutsRef = useRef([]);
  const [transitionPhase, setTransitionPhase] = useState(null);
  const [transitionKey, setTransitionKey] = useState(0);
  const [overlayStyle, setOverlayStyle] = useState({
    "--cp-transition-shift-x": "0px",
  });
  const [searchState, setSearchState] = useState({
    isSearching: false,
    searchStartPath: null,
    secondsElapsed: 0,
    lobbyId: null,
  });
  const [isMatchNavigationLocked, setIsMatchNavigationLocked] = useState(false);
  const [tabIndex, setTabIndex] = useState(() => {
    const path = location.pathname.toLowerCase();
    if (path.includes("/shop")) return 0;
    if (path.includes("/collection")) return 1;
    if (path.includes("/fight")) return 2;
    if (path.includes("/upgrade")) return 3;
    if (path.includes("/profile")) return 4;
    return -1;
  });
  const prevTabIndexRef = useRef(tabIndex);

  const navigate = useNavigate();

  useEffect(() => {
    setLowEndMode(lowEndMode);
  }, [lowEndMode]);

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
    };

    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  useEffect(() => {
    document.body.classList.add("cp-root");
    document.body.classList.toggle("cp-low", lowEndMode);
    document.body.setAttribute("data-ambient", "1");
    if (lowEndMode) {
      document.body.setAttribute("data-effects", "low");
    } else {
      document.body.removeAttribute("data-effects");
    }
    return () => {
      document.body.classList.remove("cp-root", "cp-low");
      document.body.removeAttribute("data-effects");
      document.body.removeAttribute("data-ambient");
      document.body.removeAttribute("data-app-nav");
      document.body.removeAttribute("data-app-viewport");
      document.body.removeAttribute("data-app-scroll");
    };
  }, [lowEndMode]);

  useEffect(() => {
    const tapTimeouts = new WeakMap();

    const clearTap = (target) => {
      if (!target) return;
      const existingTimeout = tapTimeouts.get(target);
      if (existingTimeout) {
        window.clearTimeout(existingTimeout);
      }
      const timeoutId = window.setTimeout(() => {
        target.classList.remove("is-tapped", "cp-glitch-burst");
        if (target.classList.contains("cp-glitch")) {
          target.classList.remove("is-active");
        }
      }, 520);
      tapTimeouts.set(target, timeoutId);
    };

    const handlePointerDown = (event) => {
      const target = event.target.closest(
        '[data-tap], .cp-tap, .cp-card, .cp-button, .cp-tab, .cp-nav-item, button, [role="button"], .card, .card-style, .card-reveal, .result-card, .card-modal-content, .card-modal-content-upgrade, .inventory-card-slot, .stat-card, .achievement-card, .raid-result-card, .raid-confirm-card'
      );
      if (!target) return;
      target.classList.add("is-tapped");

      if (target.classList.contains("cp-glitch")) {
        target.classList.add("is-active");
      }

      clearTap(target);
    };

    const handlePointerUp = (event) => {
      const target = event.target.closest(
        '[data-tap], .cp-tap, .cp-card, .cp-button, .cp-tab, .cp-nav-item, button, [role="button"], .card, .card-style, .card-reveal, .result-card, .card-modal-content, .card-modal-content-upgrade, .inventory-card-slot, .stat-card, .achievement-card, .raid-result-card, .raid-confirm-card'
      );
      if (!target) return;
      clearTap(target);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("pointerup", handlePointerUp);
    document.addEventListener("pointercancel", handlePointerUp);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointercancel", handlePointerUp);
    };
  }, []);

  useEffect(() => {
    const editableSelector =
      'input, textarea, select, option, [contenteditable="true"], [contenteditable="plaintext-only"], .allow-native-selection';
    const nativeDragSelector = '[data-allow-native-drag], .allow-native-drag';

    const resolveElement = (target) => {
      if (target instanceof Element) return target;
      if (target && target.parentElement instanceof Element) {
        return target.parentElement;
      }
      return null;
    };

    const shouldAllowNativeInteraction = (target) => {
      const element = resolveElement(target);
      if (!element) return true;
      if (!element.closest("#root")) return true;
      return Boolean(element.closest(editableSelector));
    };

    const shouldAllowNativeDrag = (target) => {
      const element = resolveElement(target);
      if (!element) return true;
      if (!element.closest("#root")) return true;
      return (
        shouldAllowNativeInteraction(target) ||
        Boolean(element.closest(nativeDragSelector))
      );
    };

    const handleContextMenu = (event) => {
      if (shouldAllowNativeInteraction(event.target)) return;
      event.preventDefault();
    };

    const handleSelectStart = (event) => {
      if (shouldAllowNativeInteraction(event.target)) return;
      event.preventDefault();
    };

    const handleDragStart = (event) => {
      if (shouldAllowNativeDrag(event.target)) return;
      event.preventDefault();
    };

    document.addEventListener("contextmenu", handleContextMenu, {
      capture: true,
    });
    document.addEventListener("selectstart", handleSelectStart, {
      capture: true,
    });
    document.addEventListener("dragstart", handleDragStart, {
      capture: true,
    });

    return () => {
      document.removeEventListener("contextmenu", handleContextMenu, {
        capture: true,
      });
      document.removeEventListener("selectstart", handleSelectStart, {
        capture: true,
      });
      document.removeEventListener("dragstart", handleDragStart, {
        capture: true,
      });
    };
  }, []);

  useEffect(() => {
    const headings = document.querySelectorAll("h1, h2");
    headings.forEach((heading) => {
      const text = heading.textContent?.trim();
      if (!text) return;
      heading.classList.add("cp-glitch-text--soft");
      heading.setAttribute("data-text", text);
      heading.classList.add("is-active");
      window.setTimeout(() => {
        heading.classList.remove("is-active");
      }, 520);
    });

    const cards = document.querySelectorAll(
      ".card, .card-style, .card-reveal, .result-card, .card-modal-content, .card-modal-content-upgrade, .inventory-card-slot, .stat-card, .achievement-card, .raid-result-card, .raid-confirm-card, .card-grid-panel, .profile-identity-card"
    );
    cards.forEach((card) => {
      card.classList.add("cp-card", "cp-tap");
      const existingLayer = card.querySelector(":scope > .cp-glitch-layer");
      if (existingLayer) {
        existingLayer.remove();
      }
    });

    const buttons = document.querySelectorAll("button");
    buttons.forEach((button) => {
      button.classList.add("cp-button", "cp-tap");
    });

    const tabs = document.querySelectorAll(".tabs .tab, .tab");
    tabs.forEach((tab) => {
      tab.classList.add("cp-tab", "cp-tap");
    });

    const tabContainers = document.querySelectorAll(".tabs");
    tabContainers.forEach((container) => {
      container.classList.add("cp-tabs");
    });

    const inputs = document.querySelectorAll("input, select, textarea");
    inputs.forEach((input) => {
      input.classList.add("cp-input");
    });

    const panels = document.querySelectorAll(
      ".card-grid-panel, .market-grid-panel, .overlay-content, .modal-window, .raid-confirm-modal-card, .fusion-reward-modal-card"
    );
    panels.forEach((panel) => {
      panel.classList.add("cp-panel");
    });
  }, [location.pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timers = new Map();

    const randomBetween = (min, max) =>
      Math.floor(Math.random() * (max - min + 1)) + min;

    const getLowEffects = () =>
      document.body.classList.contains("cp-low") ||
      document.body.getAttribute("data-effects") === "low";

    const clearButtonTimers = (button) => {
      const entries = timers.get(button);
      if (entries) {
        entries.forEach((id) => clearTimeout(id));
        timers.delete(button);
      }
    };

    const setButtonVars = (button, vars) => {
      Object.entries(vars).forEach(([key, value]) => {
        button.style.setProperty(key, value);
      });
    };

    const resetButtonVars = (button) => {
      setButtonVars(button, {
        "--btn-g-rgb-x": "0px",
        "--btn-g-rgb-y": "0px",
        "--btn-g-slice-x-1": "0px",
        "--btn-g-slice-x-2": "0px",
        "--btn-g-slice-x-3": "0px",
        "--btn-g-tear-y": "40%",
        "--btn-g-tear-h": "0px",
        "--btn-g-tear-x": "0px",
      });
    };

    const ensureGlitchLayers = (button) => {
      if (!button.classList.contains("cp-glitch-btn")) return;
      const layers = [
        "cp-glitch-btn__rgb cp-glitch-btn__rgb--c",
        "cp-glitch-btn__rgb cp-glitch-btn__rgb--m",
        "cp-glitch-btn__slices",
        "cp-glitch-btn__tear",
      ];
      layers.forEach((className) => {
        if (button.querySelector(`:scope > .${className.split(" ")[0]}`)) return;
        const layer = document.createElement("span");
        layer.className = className;
        layer.setAttribute("aria-hidden", "true");
        button.appendChild(layer);
      });
    };

    const scheduleGlitch = (button) => {
      if (!document.body.contains(button)) {
        clearButtonTimers(button);
        return;
      }
      const prefersReducedMotion = motionQuery.matches;
      if (prefersReducedMotion) {
        button.classList.remove("is-glitching");
        resetButtonVars(button);
        return;
      }
      const lowEffects = getLowEffects();
      const delay = lowEffects
        ? randomBetween(18000, 32000)
        : randomBetween(12000, 24000);
      const timeoutId = window.setTimeout(() => {
        if (!document.body.contains(button)) return;
        const duration = randomBetween(900, 1800);
        const impulses = randomBetween(lowEffects ? 2 : 3, lowEffects ? 4 : 6);
        const amp = lowEffects ? 2 : 4;
        const rgbAmp = lowEffects ? 2 : 3;
        const sliceAmp = lowEffects ? 3 : 6;
        const timersForButton = [];
        let elapsed = 0;

        button.classList.add("is-glitching");

        for (let i = 0; i < impulses; i += 1) {
          const gap = randomBetween(90, 240);
          elapsed += gap;
          const impulseId = window.setTimeout(() => {
            setButtonVars(button, {
              "--btn-g-rgb-x": `${randomBetween(-rgbAmp, rgbAmp)}px`,
              "--btn-g-rgb-y": `${randomBetween(-rgbAmp, rgbAmp)}px`,
              "--btn-g-slice-x-1": `${randomBetween(-sliceAmp, sliceAmp)}px`,
              "--btn-g-slice-x-2": `${randomBetween(-sliceAmp, sliceAmp)}px`,
              "--btn-g-slice-x-3": `${randomBetween(-sliceAmp, sliceAmp)}px`,
              "--btn-g-tear-y": `${randomBetween(20, 75)}%`,
              "--btn-g-tear-h": `${lowEffects ? 0 : randomBetween(4, 8)}px`,
              "--btn-g-tear-x": `${randomBetween(-amp, amp)}px`,
            });
          }, elapsed);
          timersForButton.push(impulseId);
        }

        const endId = window.setTimeout(() => {
          button.classList.remove("is-glitching");
          resetButtonVars(button);
          scheduleGlitch(button);
        }, duration);

        timersForButton.push(endId);
        timers.set(button, timersForButton);
      }, delay);
      timers.set(button, [timeoutId]);
    };

    const prepareButton = (button) => {
      if (!button.classList.contains("cp-glitch-btn")) return;
      ensureGlitchLayers(button);
      resetButtonVars(button);
      scheduleGlitch(button);
    };

    const buttons = document.querySelectorAll("button");
    buttons.forEach(prepareButton);

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (node.matches?.("button")) {
            prepareButton(node);
          } else {
            node.querySelectorAll?.("button").forEach(prepareButton);
          }
        });
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const handleMotionChange = () => {
      const buttonsNow = document.querySelectorAll("button");
      buttonsNow.forEach((button) => {
        clearButtonTimers(button);
        if (motionQuery.matches) {
          button.classList.remove("is-glitching");
          resetButtonVars(button);
        } else {
          scheduleGlitch(button);
        }
      });
    };
    motionQuery.addEventListener("change", handleMotionChange);

    return () => {
      observer.disconnect();
      motionQuery.removeEventListener("change", handleMotionChange);
      const buttonsNow = document.querySelectorAll("button");
      buttonsNow.forEach((button) => {
        clearButtonTimers(button);
        button.classList.remove("is-glitching");
        resetButtonVars(button);
      });
    };
  }, [location.pathname]);

  const path = location.pathname.toLowerCase();
  const isVerticalScrollRoute =
    path.startsWith("/shop") ||
    path.startsWith("/collection") ||
    path.startsWith("/profile");
  const isTabletViewport = viewportWidth >= APP_BREAKPOINTS.tablet;
  const isDesktopViewport = viewportWidth >= APP_BREAKPOINTS.desktop;
  const isWideViewport = viewportWidth >= APP_BREAKPOINTS.wide;
  const viewportMode = isWideViewport
    ? "wide"
    : isDesktopViewport
      ? "desktop"
      : isTabletViewport
        ? "tablet"
        : "mobile";
  const navMode = ["/game", "/raid", "/open-box"].includes(path)
    ? "none"
    : isMatchNavigationLocked
      ? "locked"
      : isDesktopViewport
        ? "sidebar"
        : "bottom";
  const backgroundClass = getBackgroundClass(path);
  const progressRatio =
    assetsProgress.total > 0 ? assetsProgress.loaded / assetsProgress.total : 0;
  const isSkeletonPage =
    path.includes("/shop") ||
    path.includes("/collection") ||
    path.includes("/profile");
  const shouldShowSkeleton = isSkeletonPage && progressRatio < 0.85;
  const contentReady = !shouldShowSkeleton;
  const shouldUseNaturalRouteScroll =
    !isDesktopViewport && isVerticalScrollRoute;
  const allowShellScrollForRoute = isDesktopViewport && isVerticalScrollRoute;

  useEffect(() => {
    document.body.setAttribute("data-app-viewport", viewportMode);
    document.body.setAttribute("data-app-nav", navMode);
    document.body.setAttribute(
      "data-app-scroll",
      shouldUseNaturalRouteScroll ? "natural" : "contained"
    );
  }, [navMode, shouldUseNaturalRouteScroll, viewportMode]);

  useEffect(() => {
    if (backgroundClass === activeBackgroundClass) return;
    setPreviousBackgroundClass(activeBackgroundClass);
    setActiveBackgroundClass(backgroundClass);
    setIsBackgroundTransitioning(true);
    const timeoutId = setTimeout(() => {
      setPreviousBackgroundClass(null);
      setIsBackgroundTransitioning(false);
    }, 320);
    return () => clearTimeout(timeoutId);
  }, [activeBackgroundClass, backgroundClass]);

  const lowEffects = lowEndMode || prefersReducedMotion;

  const clearTransitionTimeouts = () => {
    transitionTimeoutsRef.current.forEach((timeoutId) =>
      clearTimeout(timeoutId)
    );
    transitionTimeoutsRef.current = [];
  };

  useEffect(() => {
    if (location.pathname === displayLocation.pathname) {
      setDisplayLocation(location);
      return;
    }
    clearTransitionTimeouts();
    setTransitionPhase("exit");
    setTransitionKey((prev) => prev + 1);
    setOverlayStyle({
      "--cp-transition-shift-x": `${Math.round(Math.random() * 8 - 4)}px`,
    });
    if (pageFadeTimeoutRef.current) {
      clearTimeout(pageFadeTimeoutRef.current);
    }
    const exitDuration = lowEffects ? 150 : OVERLAY_EXIT_MS;
    const enterDuration = lowEffects ? 180 : OVERLAY_ENTER_MS;
    pageFadeTimeoutRef.current = setTimeout(() => {
      setDisplayLocation(location);
      setTransitionPhase("enter");
      const endTimeout = setTimeout(() => {
        setTransitionPhase(null);
      }, enterDuration);
      transitionTimeoutsRef.current.push(endTimeout);
    }, exitDuration);

    return () => {
      if (pageFadeTimeoutRef.current) {
        clearTimeout(pageFadeTimeoutRef.current);
      }
      clearTransitionTimeouts();
    };
  }, [
    displayLocation.pathname,
    location,
    lowEffects,
  ]);

  useEffect(() => {
    if (!isVerified) return;
    let isActive = true;
    const staticAssets = [
      "/666666.png",
      "/CARDB.jpg",
      "/favicon.ico",
      "/logo192.png",
      "/logo512.png",
      "/moneta.png",
      "/pngegg.png",
      "/sperm-1.png",
      "/sperm-2.png",
      "/ticket.png",
      "/озеро2.png",
      "/озеро3.png",
      "/Secret Recipes.png",
      "/frames/common.png",
      "/frames/epic.png",
      "/frames/legend.png",
      "/frames/lootbox.png",
      "/frames/rare.png",
      "/images/lid.png",
      "/images/plate.png",
      "/images/QR.png",
      "/images/raidboss.png",
    ];

    const CARD_BATCH_SIZE = 20;

    const incrementAssetsProgress = (loadedDelta = 0, totalDelta = 0) => {
      if (!isActive) return;
      setAssetsProgress((prev) => {
        const total = prev.total + totalDelta;
        const loaded = Math.min(prev.loaded + loadedDelta, total);
        return { loaded, total };
      });
    };

    const fetchRemoteImages = async () => {
      const urls = new Set();
      const boxEntries = [];
      try {
        const boxesSnapshot = await getDocs(collection(db, "box"));

        boxesSnapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data?.image_url) urls.add(data.image_url);
          boxEntries.push({ id: docSnap.id, data });
        });
      } catch (err) {
        console.warn("[GlobalLoader] remote image fetch failed", err);
      }

      return { urls: Array.from(urls), boxEntries };
    };

    const fetchCardBatch = async (lastDoc) => {
      const constraints = [orderBy("__name__"), limit(CARD_BATCH_SIZE)];
      if (lastDoc) constraints.push(startAfter(lastDoc));
      const cardsSnapshot = await getDocs(
        query(collection(db, "cards"), ...constraints)
      );

      const cardEntries = [];
      const fallbackUrls = [];

      cardsSnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data?.name) {
          cardEntries.push({
            name: data.name,
            image_url: data.image_url || "",
          });
        } else if (data?.image_url) {
          fallbackUrls.push(data.image_url);
        }
      });

      return {
        cardEntries,
        fallbackUrls,
        lastDoc: cardsSnapshot.docs[cardsSnapshot.docs.length - 1] || null,
        isLastBatch: cardsSnapshot.size < CARD_BATCH_SIZE,
      };
    };

    const waitForIdle = () =>
      new Promise((resolve) => {
        if (typeof window !== "undefined" && "requestIdleCallback" in window) {
          window.requestIdleCallback(() => resolve());
        } else {
          setTimeout(resolve, 0);
        }
      });

    const preloadCardBatches = async () => {
      if (lowEndMode) return;
      let lastDoc = null;
      let reachedEnd = false;
      const preloadConcurrency = getPreloadConcurrency();

      while (!reachedEnd) {
        const { cardEntries, fallbackUrls, lastDoc: nextDoc, isLastBatch } =
          await fetchCardBatch(lastDoc);
        const batchTotal = cardEntries.length + fallbackUrls.length;
        if (batchTotal === 0) break;

        incrementAssetsProgress(0, batchTotal);

        const tasks = [
          ...cardEntries.map((card) => ({
            type: "card",
            payload: card,
          })),
          ...fallbackUrls.map((url) => ({
            type: "fallback",
            payload: url,
          })),
        ];

        await runWithConcurrency(tasks, preloadConcurrency, async (task) => {
          if (task.type === "card") {
            const result = await preloadCardImage(
              task.payload.name,
              task.payload.image_url
            );
            debugLog("[GlobalLoader] card image cached", {
              name: task.payload.name,
              fallbackUrl: task.payload.image_url,
              ...result,
            });
          } else {
            const result = await preloadCardImage(null, task.payload);
            debugLog("[GlobalLoader] asset cached", {
              src: task.payload,
              cached: result.success,
              source: result.source,
              url: result.url,
            });
          }
          incrementAssetsProgress(1, 0);
        });

        lastDoc = nextDoc;
        reachedEnd = isLastBatch;
        await waitForIdle();
      }
    };

    const preloadAssets = async () => {
      const { urls: remoteAssets, boxEntries } = lowEndMode
        ? { urls: [], boxEntries: [] }
        : await fetchRemoteImages();
      const allAssets = lowEndMode ? staticAssets : [...staticAssets, ...remoteAssets];
      const lootboxCache = {};
      const preloadConcurrency = lowEndMode ? 2 : getPreloadConcurrency();
      const boxConcurrency = Math.max(2, Math.floor(preloadConcurrency / 2));

      if (isActive) {
        setAssetsProgress({
          loaded: 0,
          total: allAssets.length + boxEntries.length,
        });
      }

      await Promise.all([
        runWithConcurrency(allAssets, preloadConcurrency, async (src) => {
          const cached = await preloadImageToCache(src);
          debugLog("[GlobalLoader] asset cached", { src, cached });
          incrementAssetsProgress(1, 0);
        }),
        runWithConcurrency(boxEntries, boxConcurrency, async (box) => {
          if (lowEndMode) return;
          const cardIds = box.data?.cards || [];
          const rarityChances = {
            Обычная: box.data?.Обычная ?? 0,
            Редкая: box.data?.Редкая ?? 0,
            Эпическая: box.data?.Эпическая ?? 0,
            Легендарная: box.data?.Легендарная ?? 0,
          };

          const cardSnaps = await Promise.all(
            cardIds.map((cardId) => getDoc(doc(db, "cards", cardId)))
          );

          const boxCards = cardSnaps
            .map((snap, index) => {
              if (!snap.exists()) return null;
              const cardData = snap.data();
              return {
                card_id: cardIds[index],
                name: cardData.name || "Без имени",
                rarity: (cardData.rarity || "обычная").toLowerCase(),
              };
            })
            .filter(Boolean);

          const rarityCountMap = {};
          boxCards.forEach((card) => {
            rarityCountMap[card.rarity] =
              (rarityCountMap[card.rarity] || 0) + 1;
          });

          lootboxCache[box.id] = buildLootboxChances(
            boxCards,
            rarityChances,
            rarityCountMap
          );

          incrementAssetsProgress(1, 0);
        }),
      ]);

      if (!lowEndMode) {
        await waitForIdle();
        await preloadCardBatches();
      }

      if (lowEndMode) return;
      try {
        const cachedRaw = localStorage.getItem("lootboxChanceCache");
        const cached = cachedRaw ? JSON.parse(cachedRaw) : {};
        localStorage.setItem(
          "lootboxChanceCache",
          JSON.stringify({ ...cached, ...lootboxCache })
        );
      } catch (err) {
        console.warn("[GlobalLoader] lootbox cache save failed", err);
      }
    };

    preloadAssets()
      .catch((err) => console.warn("[GlobalLoader] preload failed", err))
      .finally(() => {
        if (!isActive) return;
        setAssetsReady(true);
      });

    return () => {
      isActive = false;
    };
  }, [isVerified, lowEndMode]);

  const tabRoutes = [
    `/shop?start=${uid}`,
    `/collection?start=${uid}`,
    `/fight?start=${uid}`,
    `/upgrade?start=${uid}`,
    `/profile?start=${uid}`,
  ];
  const skeletonVariant = (() => {
    if (path.includes("/shop")) return "shop";
    if (path.includes("/collection")) return "collection";
    if (path.includes("/upgrade")) return "upgrade";
    if (path.includes("/profile")) return "profile";
    if (path.includes("/raid")) return "raid";
    if (path.includes("/game")) return "game";
    if (path.includes("/open-box")) return "open-box";
    if (path.includes("/result")) return "result";
    if (path.includes("/fight")) return "fight";
    return "default";
  })();

  const renderSkeletonContent = () => {
    if (skeletonVariant === "profile") {
      return (
        <>
          <div className="skeleton-circle" />
          <div className="skeleton-line short" />
          <div className="skeleton-line long" />
        </>
      );
    }

    if (
      skeletonVariant === "shop" ||
      skeletonVariant === "collection" ||
      skeletonVariant === "upgrade"
    ) {
      return (
        <div className="page-skeleton__grid">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={`card-skeleton-${index}`} className="skeleton-card">
              <div className="skeleton-block skeleton-block--image" />
              <div className="skeleton-block skeleton-block--text" />
              <div className="skeleton-block skeleton-block--price" />
            </div>
          ))}
        </div>
      );
    }

    if (skeletonVariant === "fight") {
      return (
        <>
          <div className="skeleton-block skeleton-block--title" />
          <div className="skeleton-block skeleton-block--hero" />
          <div className="page-skeleton__row">
            <div className="skeleton-block skeleton-block--chip" />
            <div className="skeleton-block skeleton-block--chip" />
            <div className="skeleton-block skeleton-block--chip" />
          </div>
          <div className="skeleton-block skeleton-block--wide" />
        </>
      );
    }

    if (skeletonVariant === "raid") {
      return (
        <>
          <div className="skeleton-block skeleton-block--title" />
          <div className="skeleton-block skeleton-block--hero" />
          <div className="page-skeleton__row">
            <div className="skeleton-block skeleton-block--stat" />
            <div className="skeleton-block skeleton-block--stat" />
          </div>
          <div className="skeleton-block skeleton-block--wide" />
        </>
      );
    }

    if (skeletonVariant === "game") {
      return (
        <>
          <div className="skeleton-block skeleton-block--title" />
          <div className="skeleton-block skeleton-block--hero" />
          <div className="page-skeleton__row">
            <div className="skeleton-block skeleton-block--chip" />
            <div className="skeleton-block skeleton-block--chip" />
            <div className="skeleton-block skeleton-block--chip" />
          </div>
          <div className="page-skeleton__row">
            <div className="skeleton-block skeleton-block--stat" />
            <div className="skeleton-block skeleton-block--stat" />
            <div className="skeleton-block skeleton-block--stat" />
          </div>
        </>
      );
    }

    if (skeletonVariant === "open-box") {
      return (
        <>
          <div className="skeleton-block skeleton-block--title" />
          <div className="skeleton-block skeleton-block--hero" />
          <div className="skeleton-block skeleton-block--wide" />
          <div className="page-skeleton__row">
            <div className="skeleton-block skeleton-block--chip" />
            <div className="skeleton-block skeleton-block--chip" />
          </div>
        </>
      );
    }

    if (skeletonVariant === "result") {
      return (
        <>
          <div className="skeleton-block skeleton-block--title" />
          <div className="skeleton-block skeleton-block--hero" />
          <div className="page-skeleton__row">
            <div className="skeleton-block skeleton-block--stat" />
            <div className="skeleton-block skeleton-block--stat" />
          </div>
          <div className="skeleton-block skeleton-block--wide" />
        </>
      );
    }

    return (
      <>
        <div className="skeleton-block skeleton-block--title" />
        <div className="skeleton-block skeleton-block--hero" />
        <div className="skeleton-block skeleton-block--wide" />
        <div className="page-skeleton__row">
          <div className="skeleton-block skeleton-block--chip" />
          <div className="skeleton-block skeleton-block--chip" />
        </div>
      </>
    );
  };
  const updateTab = (newIndex, dir = null) => {
    if (isMatchNavigationLocked) return;
    const newDirection = dir !== null ? dir : newIndex > tabIndex ? 1 : -1;

    setDirection(newDirection);
    setTabIndex(newIndex);
    navigate(tabRoutes[newIndex]);
  };
  const canUseShellSwipeNavigation =
    !path.includes("/raid") && !path.includes("/game");

  // обновляем prevTabIndexRef только после смены tabIndex
  useEffect(() => {
    prevTabIndexRef.current = tabIndex;
  }, [tabIndex]);

  const handlers = useSwipeable({
    onSwipedLeft: (eventData) => {
      if (isMatchNavigationLocked || !canUseShellSwipeNavigation) return;
      if (eventData.event.target.closest(".fusion-slider")) return;

      if (tabIndex < tabRoutes.length - 1) {
        updateTab(tabIndex + 1, 1); // 👉 вправо
      }
    },
    onSwipedRight: (eventData) => {
      if (isMatchNavigationLocked || !canUseShellSwipeNavigation) return;
      if (eventData.event.target.closest(".fusion-slider")) return;

      if (tabIndex > 0) {
        updateTab(tabIndex - 1, -1); // 👈 влево
      }
    },
    trackTouch: true,
    delta: 36,
    preventScrollOnSwipe: false,
  });

  useEffect(() => {
    if (!searchState.lobbyId || !uid) return;

    const lobbyRef = databaseRef(database, `lobbies/${searchState.lobbyId}`);
    const unsubscribe = onValue(lobbyRef, (snapshot) => {
      const lobby = snapshot.val();
      if (!lobby) return;

      const players = lobby.players || [];
      if (
        players.length === 2 &&
        ["waiting", "Play", "started"].includes(lobby.status) &&
        players.includes(uid)
      ) {
        const currentPath = location.pathname.toLowerCase();
        if (!isMatchNavigationLocked) {
          setIsMatchNavigationLocked(true);
        }
        if (!currentPath.includes("/fight")) {
          setUiLocked(true);
          navigate(searchState.searchStartPath || `/fight?start=${uid}`);
          setTimeout(() => setUiLocked(false), 1200); // достаточно, чтобы не тыкали во время переезда
        }
      }
    });

    return () => unsubscribe();
  }, [
    searchState.lobbyId,
    uid,
    location.pathname,
    navigate,
    searchState.searchStartPath,
    isMatchNavigationLocked,
  ]);
  useEffect(() => {
    if (!path.includes("/fight") && isMatchNavigationLocked) {
      setIsMatchNavigationLocked(false);
    }
  }, [path, isMatchNavigationLocked]);
  useEffect(() => {
    const reset = searchParams.get("resetSearch");
    if (reset === "1") {
      setSearchState({
        isSearching: false,
        searchStartPath: null,
        secondsElapsed: 0,
        lobbyId: null,
        startTimestamp: null,
      });

      // чтобы не зацикливалось при любом ререндере
      const url = new URL(window.location.href);
      url.searchParams.delete("resetSearch");
      window.history.replaceState(null, "", url.toString());
    }
  }, [searchParams, setSearchState]);

  useEffect(() => {
    const bg = backgroundRef.current;
    if (!bg) return;

    const path = location.pathname.toLowerCase();
    const shouldParallax =
      path.includes("/shop") ||
      path.includes("/collection") ||
      path.includes("/profile");

    if (!shouldParallax) {
      bg.style.backgroundPositionY = "0px";
      return;
    }

    let rafId = null;
    const onScroll = () => {
      const scrollY = window.scrollY;
      const maxShift = window.innerHeight;
      const desiredShift = scrollY * -0.4;
      const clampedShift = Math.max(-maxShift, Math.min(0, desiredShift));
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        bg.style.backgroundPositionY = `${clampedShift}px`;
      });
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [location.pathname]);

useEffect(() => {
  const hostname = window.location.hostname;
  const isDev = hostname === "localhost" || hostname === "26.144.164.51";
  const webApp = window.Telegram?.WebApp;

  if (isDev) {
    const fallbackUid = "880861299"; // Для разработки
    const finalUid = startParam || fallbackUid;

    setTelegramUser({ id: finalUid, first_name: "Dev" });
    setUid(finalUid);
    setIsVerified(true);

    const url = new URL(window.location.href);
    if (!url.searchParams.get("start")) {
      url.searchParams.set("start", finalUid);
      window.history.replaceState(null, "", url.toString());
    }

    return;
  }

  if (!webApp) return;

  async function initTelegramApp() {
    try {
      // Ждём полной готовности WebApp
      await webApp.ready();

      // Разворачиваем Mini App на весь экран
      webApp.expand?.();

      if (webApp.isVersionAtLeast?.("8.0") && webApp.requestFullscreen) {
        webApp.requestFullscreen();
      }

      webApp.disableVerticalSwipes?.();
      webApp.lockOrientation?.("portrait");

      // После fullscreen безопасно инициализируем пользователя
      const initDataRaw = webApp.initData || "";
      const unsafeData = webApp.initDataUnsafe || null;

      if (!initDataRaw || initDataRaw.length < 10) {
        setError(
          "Ошибка: Telegram не передал данные авторизации. Откройте WebApp из Telegram."
        );
        return;
      }

      if (!BOT_TOKEN) {
        setError(
          "Ошибка: для Telegram-авторизации не задан REACT_APP_TG_BOT_TOKEN. Добавьте его в .env."
        );
        return;
      }

      if (!checkTelegramAuth(initDataRaw, BOT_TOKEN)) {
        setError("Ошибка: недействительная подпись Telegram");
        return;
      }

      if (!unsafeData?.user) {
        setError("Ошибка: нет данных пользователя Telegram");
        return;
      }

      const user = unsafeData.user;
      setTelegramUser(user);

      try {
        await createOrUpdateUserProfile(user, setAccountSetup);
      } catch (err) {
        console.error("Ошибка создания профиля Firebase:", err);
        setError(
          "Ошибка создания аккаунта: стартовый инвентарь не был сформирован полностью. Попробуйте перезапустить приложение."
        );
        return;
      }

      setIsVerified(true);

      if (String(startParam) !== String(user.id)) {
        const url = new URL(window.location.href);
        url.searchParams.set("start", user.id);
        window.history.replaceState(null, "", url.toString());
        setUid(String(user.id));
      } else {
        setUid(String(startParam));
      }

      try {
        const deviceInfo = collectDeviceInfo();

        if (webApp?.sendData) {
          const payload = JSON.stringify(deviceInfo);
          webApp.sendData(payload);
        }
      } catch (e) {
        console.error("❌ Ошибка при сборе/отправке deviceInfo:", e);
      }

    } catch (e) {
      console.warn("Ошибка инициализации Telegram WebApp:", e);
    }
  }

  initTelegramApp();
}, [startParam]);

  useEffect(() => {
    const path = location.pathname.toLowerCase();

    if (path.includes("/shop")) setTabIndex(0);
    else if (path.includes("/collection")) setTabIndex(1);
    else if (path.includes("/fight")) setTabIndex(2);
    else if (path.includes("/upgrade")) setTabIndex(3);
    else if (path.includes("/profile")) setTabIndex(4);
  }, [location.pathname]);

  useEffect(() => {
    if (!window.Telegram || !window.Telegram.WebApp) {
      setError(
        "Ошибка: Telegram WebApp API недоступен. Откройте приложение через Telegram."
      );
    }
  }, []);

  useEffect(() => {
    if (!isVerified || !uid || isKicked) return;
    let isActive = true;
    let cleanup = null;

    const startSession = async () => {
      const disposer = await initSingleSession({
        rtdb: database,
        tgUserId: uid,
        onKicked: () => {
          setUiLocked(true);
          setIsKicked(true);
        },
      });

      if (!isActive) {
        disposer();
        return;
      }

      cleanup = disposer;
    };

    startSession();

    return () => {
      isActive = false;
      if (cleanup) cleanup();
    };
  }, [isVerified, uid, isKicked]);

  if (error) {
    return (
      <div style={{ padding: 20, color: "red" }}>
        <h2>Доступ запрещён</h2>
        <p>{error}</p>
      </div>
    );
  }
  if (isKicked) {
    return (
      <div
        style={{
          width: "100vw",
          height: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--app-bg)",
          color: "var(--text-primary)",
          textAlign: "center",
          padding: 24,
        }}
      >
        <h2 style={{ marginBottom: 12 }}>Сессия завершена</h2>
        <p style={{ maxWidth: 360, opacity: 0.8 }}>
          Вы вошли с другого устройства. Эта сессия завершена.
        </p>
      </div>
    );
  }
  if (false) {
    return (
      <div
        style={{
          width: "100vw",
          height: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--surface-1)",
          color: "var(--text-primary)",
          textAlign: "center",
          padding: 20,
        }}
      >
        <h1 style={{ fontSize: 28, marginBottom: 20 }}>
          ОТКРЫТЬ ПРИЛОЖЕНИЕ МОЖНО С ТЕЛЕФОНА
        </h1>

        <p style={{ fontSize: 18, marginBottom: 20 }}>
          Наведите камеру телефона на QR-код
        </p>

        <img
          src="/images/QR.png"
          alt="qr"
          style={{
            width: 220,
            height: 220,
            padding: 10,
            borderRadius: 12,
          }}
        />

        <p style={{ marginTop: 20, opacity: 0.6 }}>Доступ с ПК ограничен</p>
      </div>
    );
  }

  if (accountSetup.active) {
    return (
      <GlobalLoader
        loaded={accountSetup.loaded}
        total={accountSetup.total}
        badgeText="Создание аккаунта"
        titleText={
          accountSetup.phase === "creating_cards"
            ? "Создаем карты"
            : "Добавляем в инвентарь"
        }
        subtitleText={
          accountSetup.phase === "creating_cards"
            ? "Генерируем стартовый набор..."
            : "Обновляем профиль игрока..."
        }
      />
    );
  }
  if (!isVerified) {
    return (
      <div style={{ padding: 20 }}>
        <p>Проверка авторизации Telegram...</p>
      </div>
    );
  }
  if (!assetsReady) {
    return (
      <GlobalLoader
        loaded={assetsProgress.loaded}
        total={assetsProgress.total}
      />
    );
  }

  const isGameRoute = path === "/game";
  const isRaid = path === "/raid";
  const isOpenBox = path === "/open-box";
  const isDesktopShell = isDesktopViewport;
  const isFullBleedRoute = isGameRoute || isRaid || isOpenBox;
  const shouldRenderPrimaryNav =
    !isFullBleedRoute && !isMatchNavigationLocked;
  const arenaNavLabel = searchState.isSearching ? (
    <>
      {"\u0410\u0440\u0435\u043d\u0430"} (
      <NavTimer startTimestamp={searchState.startTimestamp} />)
    </>
  ) : (
    "\u0410\u0440\u0435\u043d\u0430"
  );
  const navItems = [
    {
      label: "\u0422\u043e\u0440\u0433\u043e\u0432\u0435\u0446",
      icon: <StoreIcon />,
      value: 0,
      route: tabRoutes[0],
    },
    {
      label: "\u0410\u0440\u0445\u0438\u0432",
      icon: <CollectionsIcon />,
      value: 1,
      route: tabRoutes[1],
    },
    {
      label: arenaNavLabel,
      icon: (
        <SportsEsportsIcon
          color={searchState.isSearching ? "warning" : "inherit"}
        />
      ),
      value: 2,
      route: tabRoutes[2],
      isActiveSearch: searchState.isSearching,
    },
    {
      label: "\u042d\u0432\u043e\u043b\u044e\u0446\u0438\u044f",
      icon: <UpgradeIcon />,
      value: 3,
      route: tabRoutes[3],
    },
    {
      label: "\u041f\u0440\u043e\u0444\u0438\u043b\u044c",
      icon: <AccountCircleIcon />,
      value: 4,
      route: tabRoutes[4],
    },
  ];
  const appShellClassName = `safe-container${
    isDesktopShell ? " app-shell app-shell--desktop" : " app-shell"
  }${isFullBleedRoute ? " app-shell--full-bleed" : ""}${
    shouldUseNaturalRouteScroll ? " app-shell--natural-scroll" : ""
  }`;
  const pageStageClassName = `page-stage${
    isDesktopShell ? " page-stage--desktop" : ""
  }${isFullBleedRoute ? " page-stage--full-bleed" : ""}`;
  const shouldShowAmbientAnimations =
    !path.includes("/fight") && !path.includes("/raid");

  return (
    <PerformanceProvider value={{ lowEndMode, isTransitioning }}>
      <UserProvider>
      <div>
        <div
          className={appShellClassName}
          {...(canUseShellSwipeNavigation ? handlers : {})}
        >
          {uiLocked && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                zIndex: 2000,
                background: "transparent",
              }}
            />
          )}
          {previousBackgroundClass && (
            <div
              className={`background-layer ${previousBackgroundClass}`}
              aria-hidden="true"
            />
          )}
          {activeBackgroundClass && (
            <div
              className={`background-layer ${activeBackgroundClass}${
                isBackgroundTransitioning ? " background-layer--fade-in" : ""
              }`}
              ref={backgroundRef}
            >
              {shouldShowAmbientAnimations && (
                <div className="ambient-animations" aria-hidden="true">
                  <span className="ambient-animations__orb ambient-animations__orb--one" />
                  <span className="ambient-animations__orb ambient-animations__orb--two" />
                  <span className="ambient-animations__orb ambient-animations__orb--three" />
                </div>
              )}
            </div>
          )}
          <div className="game-version">v1.1.11.14</div>

          <CurrencyBalance />

          {shouldRenderPrimaryNav && isDesktopShell && (
            <nav
              className={`app-side-nav${
                isMatchNavigationLocked ? " app-side-nav--locked" : ""
              }`}
              aria-label="\u041e\u0441\u043d\u043e\u0432\u043d\u0430\u044f \u043d\u0430\u0432\u0438\u0433\u0430\u0446\u0438\u044f"
            >
              <div className="app-side-nav__brand">
                <span className="app-side-nav__eyebrow">Project: Yum</span>
                <strong className="app-side-nav__title">
                  {"\u041d\u0430\u0432\u0438\u0433\u0430\u0446\u0438\u044f"}
                </strong>
              </div>
              <div className="app-side-nav__items">
                {navItems.map((item) => {
                  const isActive = tabIndex === item.value;

                  return (
                    <button
                      key={item.route}
                      type="button"
                      className={`app-side-nav__item cp-tap${
                        isActive ? " is-active" : ""
                      }${
                        item.isActiveSearch ? " app-side-nav__item--searching" : ""
                      }`}
                      onClick={() => {
                        if (uiLocked || isActive) return;
                        updateTab(item.value);
                      }}
                    >
                      <span className="app-side-nav__icon">{item.icon}</span>
                      <span className="app-side-nav__label">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </nav>
          )}

          {shouldRenderPrimaryNav && !isDesktopShell && (
            <div className="custom-nav-shell">
              <BottomNavigation
                value={tabIndex}
                onChange={(event, newValue) => {
                  if (uiLocked) return;
                  if (newValue !== tabIndex) {
                    updateTab(newValue);
                  }
                }}
                showLabels
                className={`custom-nav${
                  isMatchNavigationLocked ? " custom-nav--locked" : ""
                }`}
              >
                <BottomNavigationAction
                  className="cp-tab cp-tap"
                  label="Торговец"
                  icon={<StoreIcon />}
                  value={0}
                />
                <BottomNavigationAction
                  className="cp-tab cp-tap"
                  label="Архив"
                  icon={<CollectionsIcon />}
                  value={1}
                />
                <BottomNavigationAction
                  className="cp-tab cp-tap"
                  label={
                    searchState.isSearching ? (
                      <>
                        Арена (
                        <NavTimer startTimestamp={searchState.startTimestamp} />
                        )
                      </>
                    ) : (
                      "Арена"
                    )
                  }
                  icon={
                    <SportsEsportsIcon
                      color={searchState.isSearching ? "warning" : "inherit"}
                    />
                  }
                  value={2}
                />

                <BottomNavigationAction
                  className="cp-tab cp-tap"
                  label="Эволюция"
                  icon={<UpgradeIcon />}
                  value={3}
                />
                <BottomNavigationAction
                  className="cp-tab cp-tap"
                  label="Профиль"
                  icon={<AccountCircleIcon />}
                  value={4}
                />
              </BottomNavigation>
            </div>
          )}

          <div className={pageStageClassName}>
            <div
              className={`page-skeleton page-skeleton--${skeletonVariant}${
                contentReady ? " page-skeleton--hidden" : ""
              }`}
              aria-hidden="true"
            >
              {renderSkeletonContent()}
            </div>
            <div
              className={`page-content${
                contentReady ? " page-content--ready" : ""
              }`}
            >
              {lowEndMode ? (
                  <Routes
                    location={displayLocation}
                    key={displayLocation.pathname}
                  >
                    <Route
                      path="/fight"
                      element={
                        <AnimatedPageWrapper direction={direction} shouldReduceMotion={lowEffects}>
                          <FightPage
                            uid={uid}
                            searchState={searchState}
                            setSearchState={setSearchState}
                            onCountdownVisibilityChange={
                              setIsMatchNavigationLocked
                            }
                          />
                        </AnimatedPageWrapper>
                      }
                    />

                    <Route
                      path="/"
                      element={<Navigate to={`/fight?start=${uid}`} replace />}
                    />

                    <Route
                      path="/dev/countdown-overlay"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={true}
                        >
                          <React.Suspense fallback={null}>
                            <CountdownOverlaySandbox />
                          </React.Suspense>
                        </AnimatedPageWrapper>
                      }
                    />

                    <Route
                      path="/shop"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Shop uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/collection"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Collection uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/profile"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Profile uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/upgrade"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                        >
                          <UpgradePage uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/game"
                      element={
                        <DndProvider
                          backend={MultiBackend}
                          options={dndBackendOptions}
                        >
                          <AnimatedPageWrapper
                            direction={direction}
                            shouldReduceMotion={lowEffects}
                            isFullBleed
                          >
                            <Game uid={uid} />
                          </AnimatedPageWrapper>
                        </DndProvider>
                      }
                    />
                    <Route
                      path="/raid"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          isFullBleed
                        >
                          <Raid uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/profile/:userId"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Profile />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/open-box"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          isFullBleed
                        >
                          <OpenBoxPage uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/result"
                      element={
                        <AnimatedPageWrapper direction={direction} shouldReduceMotion={lowEffects}>
                          <ResultPage uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                  </Routes>
                ) : (
                  <Routes
                    location={displayLocation}
                    key={displayLocation.pathname}
                  >
                    <Route
                      path="/fight"
                      element={
                        <AnimatedPageWrapper direction={direction} shouldReduceMotion={lowEffects}>
                          <FightPage
                            uid={uid}
                            searchState={searchState}
                            setSearchState={setSearchState}
                            onCountdownVisibilityChange={
                              setIsMatchNavigationLocked
                            }
                          />
                        </AnimatedPageWrapper>
                      }
                    />

                    <Route
                      path="/"
                      element={<Navigate to={`/fight?start=${uid}`} replace />}
                    />

                    <Route
                      path="/dev/countdown-overlay"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={true}
                        >
                          <React.Suspense fallback={null}>
                            <CountdownOverlaySandbox />
                          </React.Suspense>
                        </AnimatedPageWrapper>
                      }
                    />

                    <Route
                      path="/shop"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Shop uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/collection"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Collection uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/profile"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Profile uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/upgrade"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                        >
                          <UpgradePage uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/game"
                      element={
                        <DndProvider
                          backend={MultiBackend}
                          options={dndBackendOptions}
                        >
                          <AnimatedPageWrapper
                            direction={direction}
                            shouldReduceMotion={lowEffects}
                            isFullBleed
                          >
                            <Game uid={uid} />
                          </AnimatedPageWrapper>
                        </DndProvider>
                      }
                    />
                    <Route
                      path="/raid"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          isFullBleed
                        >
                          <Raid uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/profile/:userId"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          allowScroll={allowShellScrollForRoute}
                        >
                          <Profile />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/open-box"
                      element={
                        <AnimatedPageWrapper
                          direction={direction}
                          shouldReduceMotion={lowEffects}
                          isFullBleed
                        >
                          <OpenBoxPage uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                    <Route
                      path="/result"
                      element={
                        <AnimatedPageWrapper direction={direction} shouldReduceMotion={lowEffects}>
                          <ResultPage uid={uid} />
                        </AnimatedPageWrapper>
                      }
                    />
                  </Routes>
                )}
            </div>
            {!lowEffects && transitionPhase && (
              <div
                key={transitionKey}
                className={`cp-page-transition${
                  transitionPhase ? " is-active" : ""
                }${
                  transitionPhase ? ` cp-page-transition--${transitionPhase}` : ""
                }`}
                style={overlayStyle}
                aria-hidden="true"
              />
            )}
            {lowEffects && transitionPhase && (
              <div
                key={transitionKey}
                className={`cp-page-transition cp-page-transition--soft cp-page-transition--${transitionPhase} is-active`}
                style={overlayStyle}
                aria-hidden="true"
              />
            )}
          </div>
        </div>
      </div>
      </UserProvider>
    </PerformanceProvider>
  );
}
export default App;
