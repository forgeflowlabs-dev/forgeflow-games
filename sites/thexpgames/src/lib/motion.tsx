import { LazyMotion, MotionConfig, m, AnimatePresence, LayoutGroup } from "motion/react";
import type { ReactNode } from "react";

// domMax is needed for `layout` animations (the animated category filter). Loaded lazily so it never blocks first paint.
const loadFeatures = () => import("./motion-features").then((r) => r.default);

export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      {/* reducedMotion="user": transforms/layout animations switch off for people who ask the OS for less motion */}
      <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 380, damping: 32, mass: 0.8 }}>{children}</MotionConfig>
    </LazyMotion>
  );
}
export { m, AnimatePresence, LayoutGroup };
