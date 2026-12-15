import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { brand } from "@/brand";
import Logo from "./Logo";
import { m, AnimatePresence, LayoutGroup } from "@/lib/motion";
import { useAuth } from "@/lib/auth-context";
import { useUI } from "@/lib/ui";
import { useScrollState } from "@/hooks/motion";
import { useRegistry } from "@/lib/registry";
import { CATEGORIES } from "@/lib/categories";
import { IconSearch, IconMenu, IconClose, IconChevronD, IconTrophy, IconUser, IconLogout, IconBolt, IconArrowR } from "./Icons";

const NAV = [
  { to: "/games", label: "Games" },
  { to: "/leaderboards", label: "Leaderboards" },
  { to: "/achievements", label: "Achievements" },
];

function XpRing({ level, percent, size = 40 }: { level: number; percent: number; size?: number }) {
  return (
    <span className="relative grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size, background: `conic-gradient(rgb(var(--c-accent)) ${percent * 3.6}deg, rgb(255 255 255 / .12) 0)` }} aria-hidden>
      <span className="grid place-items-center rounded-full bg-surface font-display font-extrabold text-ink" style={{ width: size - 6, height: size - 6, fontSize: size * 0.4 }}>{level}</span>
    </span>
  );
}

function UserArea() {
  const { user, profile, xp, ready, openAuth, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); wrap.current?.querySelector<HTMLButtonElement>("button")?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!ready) return <span className="skeleton h-10 w-24 rounded-full" aria-hidden />;
  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => openAuth("signin")} className="hidden rounded-full px-4 py-2 text-sm font-semibold text-mut transition-colors hover:text-ink sm:block">Sign in</button>
        <button type="button" onClick={() => openAuth("signup")} className="btn btn-accent btn-sm whitespace-nowrap !px-3.5 sm:!px-4"><span className="sweep" aria-hidden />Join<span className="hidden sm:inline">&nbsp;free</span></button>
      </div>
    );
  }
  const name = profile?.username || user.email?.split("@")[0] || "Player";
  return (
    <div ref={wrap} className="relative">
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}
        className="glass group flex items-center gap-3 rounded-full py-1 pl-1 pr-3 transition-colors hover:bg-white/10">
        <XpRing level={xp.level} percent={xp.percent} />
        <span className="hidden min-w-0 text-left sm:block">
          <span className="block max-w-[110px] truncate text-[13px] font-bold leading-tight">{name}</span>
          <span className="block text-[11px] font-semibold leading-tight text-accent">{profile?.xp ?? 0} XP</span>
        </span>
        <IconChevronD className={`h-3.5 w-3.5 text-mut transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence>
        {open && (
          <m.div role="menu" initial={{ opacity: 0, y: -8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }}
            className="glass absolute right-0 top-[calc(100%+10px)] z-50 w-72 origin-top-right overflow-hidden rounded-2xl shadow-2xl shadow-black/60">
            <div className="p-4">
              <div className="flex items-center gap-3">
                <XpRing level={xp.level} percent={xp.percent} size={52} />
                <div className="min-w-0">
                  <p className="truncate font-display text-lg font-extrabold">{name}</p>
                  <p className="text-xs text-mut">Level {xp.level}</p>
                </div>
              </div>
              <div className="mt-4" role="progressbar" aria-valuemin={0} aria-valuemax={xp.needed} aria-valuenow={xp.current} aria-label={`XP toward level ${xp.level + 1}`}>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <m.div className="xp-fill h-full rounded-full bg-gradient-to-r from-accent4 to-accent" initial={{ width: 0 }} animate={{ width: `${xp.percent}%` }} transition={{ duration: 0.8, ease: "easeOut" }} />
                </div>
                <p className="mt-1.5 text-[11px] text-mut"><span className="font-bold text-ink">{xp.current}</span> / {xp.needed} XP to level {xp.level + 1}</p>
              </div>
            </div>
            <div className="border-t border-white/10 p-1.5 text-sm">
              {[{ to: "/profile", l: "Profile", I: IconUser }, { to: "/achievements", l: "Achievements", I: IconBolt }, { to: "/leaderboards", l: "Leaderboards", I: IconTrophy }].map(({ to, l, I }) => (
                <Link key={to} to={to} role="menuitem" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-mut transition-colors hover:bg-white/8 hover:text-ink"><I className="h-4 w-4" />{l}</Link>
              ))}
              <button type="button" role="menuitem" onClick={() => { setOpen(false); void signOut(); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-accent3 transition-colors hover:bg-white/8"><IconLogout className="h-4 w-4" />Sign out</button>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function Header() {
  const { stuck, p } = useScrollState(16);
  const { pathname } = useLocation();
  const { openPalette } = useUI();
  const { games } = useRegistry();
  const [menu, setMenu] = useState(false);
  const [cats, setCats] = useState(false);
  const catRef = useRef<HTMLDivElement>(null);
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => { setMenu(false); setCats(false); }, [pathname]);
  useEffect(() => {
    document.body.style.overflow = menu ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [menu]);
  useEffect(() => {
    if (!cats) return;
    const away = (e: PointerEvent) => { if (!catRef.current?.contains(e.target as Node)) setCats(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setCats(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [cats]);

  const count = (slug: string) => games.filter((g) => g.genre === slug).length;

  return (
    <>
      <div aria-hidden className="fixed left-0 top-0 z-[70] h-[3px] w-full origin-left bg-gradient-to-r from-accent via-accent4 to-accent2" style={{ transform: `scaleX(${p})` }} />
      <a href="#main" className="sr-only z-[80] rounded-full bg-accent px-4 py-2 font-bold text-[#0b0d05] focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <header className={`sticky top-0 z-[60] transition-[background-color,box-shadow,backdrop-filter] duration-300 ${stuck ? "bg-bg/75 shadow-[0_1px_0_rgb(255_255_255/.08)] backdrop-blur-xl backdrop-saturate-150" : "bg-transparent"}`}>
        <div className={`wrap flex items-center gap-3 transition-[height] duration-300 ${stuck ? "h-[62px]" : "h-[76px]"}`}>
          <Link to="/" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label={`${brand.name} home`} className="mr-1 shrink-0 rounded-xl sm:mr-3"><Logo /></Link>

          <nav aria-label="Main" className="ml-2 hidden items-center gap-1 lg:flex">
            <LayoutGroup id="nav">
              {NAV.slice(0, 1).map((n) => <NavItem key={n.to} {...n} />)}
              <div ref={catRef} className="relative">
                <button type="button" aria-expanded={cats} aria-haspopup="true" onClick={() => setCats((c) => !c)} className="relative flex items-center gap-1 rounded-full px-4 py-2 text-[15px] font-semibold text-mut transition-colors hover:text-ink">
                  Categories <IconChevronD className={`h-3.5 w-3.5 transition-transform ${cats ? "rotate-180" : ""}`} />
                </button>
                <AnimatePresence>
                  {cats && (
                    <m.div initial={{ opacity: 0, y: -8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} className="glass absolute left-0 top-[calc(100%+10px)] z-50 w-[22rem] origin-top-left rounded-2xl p-2 shadow-2xl shadow-black/60">
                      <ul className="grid grid-cols-2 gap-1">
                        {CATEGORIES.map((c) => (
                          <li key={c.slug}>
                            <Link to={`/category/${c.slug}`} onClick={() => setCats(false)} className="flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors hover:bg-white/8">
                              <span className="flex items-center gap-2"><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: brand.genreColors[c.slug] }} />{c.label}</span>
                              <span className="text-xs font-medium text-mut">{count(c.slug)}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
              {NAV.slice(1).map((n) => <NavItem key={n.to} {...n} />)}
            </LayoutGroup>
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3">
            <button type="button" onClick={openPalette} aria-label="Search games (Ctrl K)" className="glass group flex h-10 items-center gap-2.5 rounded-full px-3.5 text-sm text-mut transition-colors hover:text-ink sm:min-w-[210px]">
              <IconSearch className="h-4 w-4" />
              <span className="hidden flex-1 text-left sm:block">Search games…</span>
              <span className="hidden items-center gap-1 sm:flex"><kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">{isMac ? "⌘" : "Ctrl"}</kbd><kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">K</kbd></span>
            </button>
            <UserArea />
            <button type="button" className="grid h-10 w-10 place-items-center rounded-full glass lg:hidden" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} onClick={() => setMenu((x) => !x)}>
              {menu ? <IconClose className="h-5 w-5" /> : <IconMenu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {menu && (
          <m.div id="mobile-menu" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[55] overflow-y-auto bg-bg/95 pt-[84px] backdrop-blur-2xl lg:hidden">
            <nav aria-label="Mobile" className="wrap pb-16">
              <ul className="space-y-1">
                {[{ to: "/", label: "Home" }, ...NAV].map((n, i) => (
                  <m.li key={n.to} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * i }}>
                    <Link to={n.to} className="flex items-center justify-between rounded-2xl px-2 py-3 font-display text-3xl font-extrabold">{n.label}<IconArrowR className="h-6 w-6 text-mut" /></Link>
                  </m.li>
                ))}
              </ul>
              <p className="eyebrow mb-3 mt-8">Categories</p>
              <ul className="grid grid-cols-2 gap-2">
                {CATEGORIES.map((c) => (
                  <li key={c.slug}><Link to={`/category/${c.slug}`} className="glass flex items-center gap-2 rounded-2xl px-4 py-3.5 text-[15px] font-semibold"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: brand.genreColors[c.slug] }} />{c.label}<span className="ml-auto text-xs text-mut">{count(c.slug)}</span></Link></li>
                ))}
              </ul>
            </nav>
          </m.div>
        )}
      </AnimatePresence>
    </>
  );
}

function NavItem({ to, label }: { to: string; label: string }) {
  return (
    <NavLink to={to} className={({ isActive }) => `relative rounded-full px-4 py-2 text-[15px] font-semibold transition-colors ${isActive ? "text-ink neon-text" : "text-mut hover:text-ink"}`}>
      {({ isActive }) => (<>
        {label}
        {isActive && <m.span layoutId="nav-pill" className="neon-underline absolute inset-x-4 -bottom-0.5 h-[3px] rounded-full" />}
      </>)}
    </NavLink>
  );
}
