import { useCallback, useEffect, useRef, useState } from "react";
import {
  useLowEffectsSetting,
  usePrefersReducedMotionSetting,
} from "../perf/useVisualPreferences";

const DEFAULT_VARS = {
  rgbX: 0,
  rgbY: 0,
  sliceX1: 0,
  sliceX2: 0,
  sliceX3: 0,
  tearY: 40,
  tearH: 10,
  tearX: 0,
};

const randomBetween = (min, max) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

export default function useAmbientGlitch({
  enabled = true,
  minDelay = 4000,
  maxDelay = 12000,
  minDuration = 1000,
  maxDuration = 2800,
  burstMinDuration = 900,
  burstMaxDuration = 1600,
  burstCooldown = 1500,
} = {}) {
  const [isGlitching, setIsGlitching] = useState(false);
  const [glitchVars, setGlitchVars] = useState(DEFAULT_VARS);
  const prefersReducedMotion = usePrefersReducedMotionSetting();
  const lowEffects = useLowEffectsSetting();
  const timersRef = useRef([]);
  const ambientRef = useRef(null);
  const lastBurstRef = useRef(0);
  const enabledRef = useRef(enabled);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current = [];
  }, []);

  const resetVars = useCallback(() => {
    setGlitchVars(DEFAULT_VARS);
  }, []);

  const updateVars = useCallback(
    (intensity) => {
      const amp = lowEffects ? 2 : Math.max(3, Math.round(5 * intensity));
      const rgbAmp = lowEffects ? 2 : Math.max(4, Math.round(6 * intensity));
      const sliceAmp = lowEffects ? 3 : Math.max(5, Math.round(10 * intensity));
      const tearH = lowEffects ? 0 : randomBetween(6, 14);
      setGlitchVars({
        rgbX: randomBetween(-rgbAmp, rgbAmp),
        rgbY: randomBetween(-rgbAmp, rgbAmp),
        sliceX1: randomBetween(-sliceAmp, sliceAmp),
        sliceX2: randomBetween(-sliceAmp, sliceAmp),
        sliceX3: randomBetween(-sliceAmp, sliceAmp),
        tearY: randomBetween(16, 78),
        tearH,
        tearX: randomBetween(-amp, amp),
      });
    },
    [lowEffects]
  );

  const startSession = useCallback(
    ({ duration, impulses, intensity }) => {
      if (prefersReducedMotion || !enabledRef.current) return;
      clearTimers();
      setIsGlitching(true);
      let elapsed = 0;
      for (let i = 0; i < impulses; i += 1) {
        const gap = randomBetween(80, 240);
        elapsed += gap;
        const impulseId = setTimeout(() => {
          if (!enabledRef.current) return;
          updateVars(intensity);
        }, elapsed);
        timersRef.current.push(impulseId);
      }

      const endId = setTimeout(() => {
        if (!enabledRef.current) return;
        setIsGlitching(false);
        resetVars();
        if (ambientRef.current) ambientRef.current();
      }, duration);
      timersRef.current.push(endId);
    },
    [clearTimers, prefersReducedMotion, resetVars, updateVars]
  );

  useEffect(() => {
    clearTimers();
    setIsGlitching(false);
    resetVars();
    if (!enabled) {
      // Отключаем ambient glitch под countdown overlay, чтобы убрать визуальные артефакты.
      ambientRef.current = null;
      return undefined;
    }
    if (prefersReducedMotion) return undefined;

    const scheduleAmbient = () => {
      const delay = lowEffects
        ? randomBetween(7000, 16000)
        : randomBetween(minDelay, maxDelay);
      const timeoutId = setTimeout(() => {
        const duration = randomBetween(minDuration, maxDuration);
        const impulses = randomBetween(lowEffects ? 2 : 3, lowEffects ? 5 : 9);
        startSession({ duration, impulses, intensity: lowEffects ? 0.6 : 1 });
      }, delay);
      timersRef.current.push(timeoutId);
    };

    ambientRef.current = scheduleAmbient;
    scheduleAmbient();

    return () => {
      clearTimers();
    };
  }, [
    enabled,
    clearTimers,
    lowEffects,
    maxDelay,
    maxDuration,
    minDelay,
    minDuration,
    prefersReducedMotion,
    resetVars,
    startSession,
  ]);

  const triggerBurst = useCallback(() => {
    if (prefersReducedMotion || !enabledRef.current) return;
    const now = Date.now();
    if (now - lastBurstRef.current < burstCooldown) return;
    lastBurstRef.current = now;
    const duration = randomBetween(burstMinDuration, burstMaxDuration);
    const impulses = randomBetween(lowEffects ? 3 : 4, lowEffects ? 6 : 10);
    startSession({ duration, impulses, intensity: lowEffects ? 0.9 : 1.4 });
  }, [
    burstCooldown,
    burstMaxDuration,
    burstMinDuration,
    lowEffects,
    prefersReducedMotion,
    startSession,
  ]);

  const glitchStyle = {
    "--btn-g-rgb-x": `${glitchVars.rgbX}px`,
    "--btn-g-rgb-y": `${glitchVars.rgbY}px`,
    "--btn-g-slice-x-1": `${glitchVars.sliceX1}px`,
    "--btn-g-slice-x-2": `${glitchVars.sliceX2}px`,
    "--btn-g-slice-x-3": `${glitchVars.sliceX3}px`,
    "--btn-g-tear-y": `${glitchVars.tearY}%`,
    "--btn-g-tear-h": `${glitchVars.tearH}px`,
    "--btn-g-tear-x": `${glitchVars.tearX}px`,
  };

  return { isGlitching, glitchStyle, triggerBurst };
}
