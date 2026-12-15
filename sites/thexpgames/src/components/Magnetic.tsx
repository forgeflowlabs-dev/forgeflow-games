import { useRef, type ReactNode, type ElementType, type HTMLAttributes } from "react";
import { fancyPointerOK } from "@/hooks/motion";

/** Wrapper that gently pulls its child toward the cursor (desktop, motion-allowed only). */
export default function Magnetic({ children, strength = 0.28, className = "", as: Tag = "span" }: { children: ReactNode; strength?: number; className?: string; as?: ElementType } & HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || !fancyPointerOK()) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    el.style.transform = `translate(${(dx * strength).toFixed(1)}px, ${(dy * strength).toFixed(1)}px)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ""; };
  return (
    <Tag ref={ref as never} onPointerMove={move} onPointerLeave={leave} className={`inline-block transition-transform duration-200 ease-out will-change-transform ${className}`}>
      {children}
    </Tag>
  );
}
