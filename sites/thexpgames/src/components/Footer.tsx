import { Link } from "react-router-dom";
import { brand } from "@/brand";
import Logo from "./Logo";
import { CATEGORIES } from "@/lib/categories";

export default function Footer() {
  return (
    <footer className="relative mt-24 border-t border-white/8 bg-surface/60">
      <div className="wrap grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo className="!h-12" />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-mut">{brand.tagline}. Play in your browser on desktop, tablet or phone. No downloads and no ads, ever.</p>
        </div>
        <nav aria-label="Play">
          <h2 className="mb-3 font-body text-xs font-bold uppercase tracking-[.16em] text-ink">Play</h2>
          <ul className="space-y-2 text-sm text-mut">
            <li><Link className="hover:text-ink" to="/games">All games</Link></li>
            {CATEGORIES.slice(0, 5).map((c) => <li key={c.slug}><Link className="hover:text-ink" to={`/category/${c.slug}`}>{c.label}</Link></li>)}
          </ul>
        </nav>
        <nav aria-label="Community">
          <h2 className="mb-3 font-body text-xs font-bold uppercase tracking-[.16em] text-ink">Level up</h2>
          <ul className="space-y-2 text-sm text-mut">
            <li><Link className="hover:text-ink" to="/achievements">Achievements</Link></li>
            <li><Link className="hover:text-ink" to="/leaderboards">Leaderboards</Link></li>
            <li><Link className="hover:text-ink" to="/profile">Your profile</Link></li>
          </ul>
        </nav>
        <nav aria-label="About">
          <h2 className="mb-3 font-body text-xs font-bold uppercase tracking-[.16em] text-ink">About</h2>
          <ul className="space-y-2 text-sm text-mut">
            <li><Link className="hover:text-ink" to="/about">About {brand.shortName}</Link></li>
            <li><Link className="hover:text-ink" to="/privacy">Privacy</Link></li>
            <li><Link className="hover:text-ink" to="/terms">Terms</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-white/8">
        <div className="wrap flex flex-wrap items-center justify-between gap-3 py-5 text-xs text-mut">
          <p>© {new Date().getFullYear()} {brand.name}. Built and run by <a className="underline decoration-white/20 underline-offset-2 hover:text-ink" href={brand.publisher.url} rel="noopener">{brand.publisher.name}</a>.</p>
          <p>Press <kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">Ctrl</kbd> <kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">K</kbd> to search anywhere</p>
        </div>
      </div>
    </footer>
  );
}
