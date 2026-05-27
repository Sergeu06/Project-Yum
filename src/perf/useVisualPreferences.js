import { useReducedMotion } from "framer-motion";
import { usePerformance } from "./PerformanceContext";
import { getLowEndMode } from "./perfFlags";

export function usePrefersReducedMotionSetting() {
  return Boolean(useReducedMotion());
}

export function useLowEffectsSetting() {
  const { lowEndMode } = usePerformance();
  const prefersReducedMotion = usePrefersReducedMotionSetting();

  return Boolean(lowEndMode ?? getLowEndMode()) || prefersReducedMotion;
}
