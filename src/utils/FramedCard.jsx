import React, { useEffect, useRef, useState } from "react";
import CardImage from "./CardImage";
import {
  useLowEffectsSetting,
  usePrefersReducedMotionSetting,
} from "../perf/useVisualPreferences";
import { toRoman } from "../utils/toRoman";

const rarityFrameMap = {
  обычная: "/frames/common.png",
  common: "/frames/common.png",

  редкая: "/frames/rare.png",
  rare: "/frames/rare.png",

  эпическая: "/frames/epic.png",
  epic: "/frames/epic.png",

  легендарная: "/frames/legend.png",
  legendary: "/frames/legend.png",

  lootbox: "/frames/lootbox.png",
  box: "/frames/lootbox.png",
};

function normalizeRarity(rarity) {
  if (!rarity) return "обычная";
  const lower = rarity.toLowerCase();

  if (lower.includes("легенд")) return "легендарная";
  if (lower.includes("эпич")) return "эпическая";
  if (lower.includes("редк")) return "редкая";
  if (lower.includes("comm") || lower.includes("обыч")) return "обычная";
  if (lower.includes("box") || lower.includes("loot")) return "lootbox";

  return lower;
}

function getGlowColor(card) {
  if (card.damage) return "var(--accent-pvp)"; // красный
  if (Array.isArray(card.damage_over_time) && card.damage_over_time.length > 0)
    return "var(--accent-yellow)";
  if (card.damage_multiplier) return "var(--accent-magenta)"; // фиолетовый
  if (card.remove_multiplier) return "var(--accent-cyan)"; // бирюзовый
  if (card.heal) return "var(--accent-pve)"; // зелёный
  return "transparent"; // по умолчанию
}

function normalizeCardGlitchStrength(primaryValue, fallbackValue) {
  const parsedPrimary = Number.parseFloat(primaryValue);
  const parsedFallback = Number.parseFloat(fallbackValue);
  const parsed = Number.isFinite(parsedPrimary) ? parsedPrimary : parsedFallback;
  if (!Number.isFinite(parsed)) return 0;
  if (parsed <= 0) return 0;
  if (parsed >= 1) return 1;
  return parsed;
}

function getCardNameSizeClass(name) {
  const normalized = String(name || "").trim();
  if (!normalized) return "";

  const compactLength = normalized.replace(/\s+/g, "").length;
  const hasSplitPunctuation = /[-–—]/.test(normalized);

  if (
    compactLength >= 17 ||
    normalized.length >= 19 ||
    (hasSplitPunctuation && compactLength >= 13)
  ) {
    return "card-name--compact";
  }
  if (compactLength >= 13 || normalized.length >= 15) {
    return "card-name--tight";
  }

  return "";
}

function FramedCard({
  card,
  rarityAccessLevel = {},
  onClick,
  quantityBadge = null,
  showQuantityBadge = false,
  showLevel = false,
  showPriority = false, // 👈 Новый флаг
  glowColor = null,
  showName = true,
  size = "default",
  className = "",
  title,
  style,
  onTouchStart,
  onTouchEnd,
  onPointerDown,
  onPointerUp,
  stopTouchStartPropagation = true,
  ...rest
}) {
  const normalizedRarity = normalizeRarity(card.rarity);
  const frameSrc =
    rarityFrameMap[normalizedRarity] || rarityFrameMap["обычная"];
  const shouldPreferLocal = true;
  const assetType = normalizedRarity === "lootbox" ? "lootbox" : "card";
  const fallbackSrc =
    card.image_url ||
    card.imageUrl ||
    card.image ||
    (normalizedRarity === "lootbox" ? "/LUTBOX.png" : "");
  const cardNameSizeClass = getCardNameSizeClass(card.name);

  const color = glowColor || getGlowColor(card);
  const glitchStrength = normalizeCardGlitchStrength(card.fleet, card.float);
  const [isGlitching, setIsGlitching] = useState(false);
  const [glitchVars, setGlitchVars] = useState({
    x: 0,
    y: 0,
    skew: 0,
    rgbX: 0,
    rgbY: 0,
    sliceX1: 0,
    sliceX2: 0,
    sliceX3: 0,
    tearY: 0,
    tearH: 0,
  });
  const prefersReducedMotion = usePrefersReducedMotionSetting();
  const lowEffects = useLowEffectsSetting();
  const glitchTimersRef = useRef([]);

  useEffect(() => {
    glitchTimersRef.current.forEach((timer) => clearTimeout(timer));
    glitchTimersRef.current = [];
    setIsGlitching(false);
    setGlitchVars((prev) => ({
      ...prev,
      x: 0,
      y: 0,
      skew: 0,
      rgbX: 0,
      rgbY: 0,
      sliceX1: 0,
      sliceX2: 0,
      sliceX3: 0,
      tearY: 0,
      tearH: 0,
    }));
    if (prefersReducedMotion || glitchStrength <= 0) return undefined;

    const mountedRef = { current: true };
    const randomBetween = (min, max) =>
      Math.floor(Math.random() * (max - min + 1)) + min;

    const scheduleSession = () => {
      const intensityFactor = lowEffects
        ? glitchStrength * 0.35
        : glitchStrength;
      const delayMin = Math.round(80 + (1 - intensityFactor) * 7200);
      const delayMax = Math.round(260 + (1 - intensityFactor) * 10800);
      const delay = randomBetween(delayMin, delayMax);
      const timeoutId = setTimeout(() => {
        if (!mountedRef.current) return;
        const durationMin = Math.round(120 + intensityFactor * 4200);
        const durationMax = Math.round(300 + intensityFactor * 5200);
        const duration = randomBetween(durationMin, durationMax);
        const minImpulse = Math.max(1, Math.round(1 + intensityFactor * 6));
        const maxImpulse = Math.max(
          minImpulse,
          Math.round(2 + intensityFactor * (lowEffects ? 10 : 22))
        );
        const impulseCount = randomBetween(minImpulse, maxImpulse);
        let elapsed = 0;

        setIsGlitching(true);

        const scheduleImpulse = (delay) => {
          const impulseId = setTimeout(() => {
            if (!mountedRef.current) return;
            const amp = Math.max(
              1,
              Math.round((lowEffects ? 3 : 5) + intensityFactor * (lowEffects ? 5 : 13))
            );
            const sliceAmp = Math.max(
              1,
              Math.round((lowEffects ? 4 : 6) + intensityFactor * (lowEffects ? 7 : 18))
            );
            setGlitchVars({
              x: randomBetween(-amp, amp),
              y: randomBetween(-amp, amp),
              skew:
                randomBetween(-12, 12) /
                Math.max(1.5, (lowEffects ? 10 : 7) - intensityFactor * 5),
              rgbX: randomBetween(-amp, amp),
              rgbY: randomBetween(-amp, amp),
              sliceX1: randomBetween(-sliceAmp, sliceAmp),
              sliceX2: randomBetween(-sliceAmp, sliceAmp),
              sliceX3: randomBetween(-sliceAmp, sliceAmp),
              tearY: randomBetween(12, 78),
              tearH: randomBetween(
                Math.round(6 + intensityFactor * 6),
                Math.round(10 + intensityFactor * 20)
              ),
            });
          }, delay);
          glitchTimersRef.current.push(impulseId);
        };

        for (let i = 0; i < impulseCount; i += 1) {
          const gap = randomBetween(
            Math.max(35, Math.round(30 + (1 - intensityFactor) * 90)),
            Math.max(45, Math.round(55 + (1 - intensityFactor) * 250))
          );
          elapsed += gap;
          scheduleImpulse(elapsed);
        }

        const endId = setTimeout(() => {
          if (!mountedRef.current) return;
          setIsGlitching(false);
          setGlitchVars((prev) => ({
            ...prev,
            x: 0,
            y: 0,
            skew: 0,
            rgbX: 0,
            rgbY: 0,
            sliceX1: 0,
            sliceX2: 0,
            sliceX3: 0,
            tearY: 0,
            tearH: 0,
          }));
          scheduleSession();
        }, duration);
        glitchTimersRef.current.push(endId);
      }, delay);
      glitchTimersRef.current.push(timeoutId);
    };

    scheduleSession();
    return () => {
      mountedRef.current = false;
      glitchTimersRef.current.forEach((timer) => clearTimeout(timer));
      glitchTimersRef.current = [];
    };
  }, [glitchStrength, lowEffects, prefersReducedMotion]);

  const handlePointerDown = (event) => {
    if (onPointerDown) onPointerDown(event);
  };

  const handlePointerUp = (event) => {
    if (onPointerUp) onPointerUp(event);
  };

  const handleTouchStart = (event) => {
    if (stopTouchStartPropagation) {
      event.stopPropagation();
    }
    if (onTouchStart) onTouchStart(event);
  };

  return (
    <div
      className={`card-frame-wrapper cp-card cp-tap${
        isGlitching ? " is-glitching" : ""
      }${className ? ` ${className}` : ""}`}
      data-card-size={size}
      onClick={onClick}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onTouchStart={handleTouchStart}
      onTouchEnd={onTouchEnd}
      {...rest}
      style={{
        "--card-glow-color": color,
        "--cp-card-img": fallbackSrc
          ? `url("${String(fallbackSrc).replace(/"/g, '\\"')}")`
          : "none",
        "--g-x": `${glitchVars.x}px`,
        "--g-y": `${glitchVars.y}px`,
        "--g-skew": `${glitchVars.skew}deg`,
        "--g-rgb-x": `${glitchVars.rgbX}px`,
        "--g-rgb-y": `${glitchVars.rgbY}px`,
        "--g-slice-x-1": `${glitchVars.sliceX1}px`,
        "--g-slice-x-2": `${glitchVars.sliceX2}px`,
        "--g-slice-x-3": `${glitchVars.sliceX3}px`,
        "--g-tear-y": `${glitchVars.tearY}%`,
        "--g-tear-h": `${glitchVars.tearH}px`,
        ...style,
      }}
      title={title}
    >
      {showLevel && card.lvl && (
        <div className="card-level-overlay">{toRoman(card.lvl)}</div>
      )}

      {showPriority && card.priority && (
        <div className="card-priority-overlay">{card.priority}</div>
      )}

      <img src={frameSrc} alt="Рамка" className="card-border-frame" />
      <div
        className={`framed-container ${
          card.quantity <= 0 || card.locked ? "inactive-card" : ""
        } ${!showName ? "no-name" : ""}`}
        title={
          card.locked
            ? `Доступно с уровня ${rarityAccessLevel[normalizedRarity] || 1}`
            : ""
        }
      >
        {showQuantityBadge &&
          (quantityBadge || <div className="card-quantity-badge" />)}

        {showName && (
          <div
            className={`card-name${
              cardNameSizeClass ? ` ${cardNameSizeClass}` : ""
            }`}
          >
            {card.name}
          </div>
        )}
        <div className="card-image-wrapper">
          <span className="cp-img-base" aria-hidden="true" />
          <span className="cp-img-rgb cp-img-rgb--c" aria-hidden="true" />
          <span className="cp-img-rgb cp-img-rgb--m" aria-hidden="true" />
          <span className="cp-img-slices" aria-hidden="true" />
          <span className="cp-img-tear" aria-hidden="true" />
          <span className="cp-img-noise" aria-hidden="true" />
          <CardImage
            name={card.name}
            fallbackSrc={fallbackSrc}
            preferLocal={shouldPreferLocal}
            assetType={assetType}
            alt={card.name}
            className="card-image"
            loading="lazy"
          />
        </div>
      </div>
    </div>
  );
}

export default FramedCard;
export { getGlowColor };
