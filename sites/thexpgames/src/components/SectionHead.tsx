import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { IconArrowR } from "./Icons";
import Reveal from "./Reveal";

export default function SectionHead({ eyebrow, title, sub, to, cta }: { eyebrow?: string; title: ReactNode; sub?: string; to?: string; cta?: string }) {
  return (
    <Reveal className="mb-2 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
        <h2 className="h-section">{title}</h2>
        {sub && <p className="mt-2 max-w-xl text-mut">{sub}</p>}
        <span aria-hidden className="neon-rule" />
      </div>
      {to && <Link to={to} className="group inline-flex items-center gap-2 text-sm font-bold text-ink/90 transition-colors hover:text-accent">{cta || "See all"}<IconArrowR className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" /></Link>}
    </Reveal>
  );
}
