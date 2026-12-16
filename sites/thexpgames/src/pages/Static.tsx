import { Link, useNavigate } from "react-router-dom";
import { useEffect, type ReactNode } from "react";
import { brand } from "@/brand";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import { useRegistry } from "@/lib/registry";
import { supabase } from "@ffg/lib/supabase";
import Reveal from "@/components/Reveal";

const CONTACT = "sales@forgeflowlabs.com";

function Doc({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="wrap max-w-3xl py-14 sm:py-20">
      <p className="eyebrow">Legal</p>
      <h1 className="mt-3 font-display text-5xl font-extrabold">{title}</h1>
      <p className="mt-2 text-sm text-mut">Last updated {updated}</p>
      <div className="mt-8 space-y-4 text-[16px] leading-relaxed text-ink/85 [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-extrabold [&_h2]:text-ink [&_a]:text-accent [&_a]:underline">{children}</div>
    </div>
  );
}

export function About() {
  const { games } = useRegistry();
  useDocumentMeta({ title: "About", path: "/about" });
  return (
    <div className="wrap max-w-4xl py-14 sm:py-20">
      <p className="eyebrow">About</p>
      <h1 className="mt-3 font-display text-5xl font-extrabold sm:text-7xl">Games that <span className="text-grad">level you up</span></h1>
      <p className="mt-6 max-w-2xl text-xl leading-relaxed text-mut">{brand.name} is a free arcade of {games.length} browser games: action, arcade, strategy, RPG and board games, built by {brand.publisher.name}. Everything runs in your browser on desktop, tablet or phone.</p>
      <div className="mt-12 grid gap-5 sm:grid-cols-3">
        {[["No paywalls", "Every game is free to play from the first click to the last level."], ["Your progress follows you", "Sign in to keep cloud saves, XP, levels and achievements on every device."], ["Made to be played", "Each game page lists its controls and has a short how-to-play and tips."]].map(([t, d], i) => (
          <Reveal key={t} delay={i * 80}><div className="glass h-full rounded-3xl p-6"><h2 className="font-display text-xl font-extrabold">{t}</h2><p className="mt-2 text-sm leading-relaxed text-mut">{d}</p></div></Reveal>
        ))}
      </div>
      <p className="mt-12 text-mut">Questions, bug reports or ideas? Write to <a className="font-semibold text-accent underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
    </div>
  );
}

export function Privacy() {
  useDocumentMeta({ title: "Privacy", path: "/privacy" });
  return (
    <Doc title="Privacy" updated="December 14, 2026 (draft for owner review)">
      <p>{brand.name} ({brand.domain}) is run by {brand.publisher.name} in Dallas, Texas. You can play most games without an account. This page says what we collect and why.</p>
      <h2>If you create an account</h2>
      <p>We store your email address, your chosen username and, if you use Google sign-in, the basic profile details Google shares. While signed in we store your gameplay data: scores, achievements, experience points, friend connections and cloud saves for games that support them.</p>
      <h2>Everyone</h2>
      <p>Our hosting provider (Cloudflare) receives standard technical information when you load a page, such as your IP address and browser type. We use Google Analytics to count visits and see which games and pages are popular; it sets cookies, receives your IP address in shortened (anonymised) form, and is not used to identify you or to show you advertising. You can block it with your browser's privacy settings or a tracking blocker. Your browser's local storage holds recently played games, favourites and game settings on your device.</p>
      <h2>Cookies and storage</h2>
      <p>We use local storage and a sign-in session so you stay logged in. You can clear them in your browser settings; some features, such as staying signed in, will stop working.</p>
      <h2>Children</h2>
      <p>The service is not directed to children under 13 and we do not knowingly collect their personal information.</p>
      <h2>Your choices</h2>
      <p>To see or delete your account data, write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. See also our <Link to="/terms">terms</Link>.</p>
    </Doc>
  );
}

export function Terms() {
  useDocumentMeta({ title: "Terms", path: "/terms" });
  return (
    <Doc title="Terms of Service" updated="December 14, 2026 (draft for owner review)">
      <h2>Using the service</h2>
      <p>{brand.name} offers free browser games for personal, non-commercial entertainment. Do not copy, redistribute, modify or reverse-engineer the games, and do not use automated tools in a way that degrades the service for others.</p>
      <h2>Ownership</h2>
      <p>The games, graphics, code and content are owned by {brand.publisher.name} or used under licence, with credits listed in each game. All rights reserved.</p>
      <h2>Accounts</h2>
      <p>You are responsible for your account. We may remove accounts or scores that abuse the service, for example by submitting impossible results.</p>
      <h2>Disclaimer</h2>
      <p>The service is provided "as is" without warranties. We do not guarantee uninterrupted access or bug-free games. Saves kept only in your browser can be lost if you clear its data; signed-in cloud saves are kept on our servers where a game supports them.</p>
      <h2>Contact</h2>
      <p>Questions? <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. See also our <Link to="/privacy">privacy page</Link>.</p>
    </Doc>
  );
}

export function NotFound() {
  useDocumentMeta({ title: "Page not found", noindex: true });
  return (
    <div className="wrap py-28 text-center">
      <p className="font-display text-[clamp(6rem,22vw,14rem)] font-extrabold leading-none text-grad">404</p>
      <h1 className="mt-2 font-display text-3xl font-extrabold">Game over: that page isn't here</h1>
      <p className="mt-3 text-mut">Try the search (Ctrl K) or head back to the arcade.</p>
      <Link to="/games" className="btn btn-accent mt-8"><span className="sweep" aria-hidden />Browse all games</Link>
    </div>
  );
}

/** OAuth (Google) lands here. supabase-js reads the tokens from the URL on its own; we just wait for the session and go home. */
export function AuthCallback() {
  const nav = useNavigate();
  useDocumentMeta({ title: "Signing you in", noindex: true });
  useEffect(() => {
    let done = false;
    const go = () => { if (!done) { done = true; nav("/", { replace: true }); } };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((e) => { if (e === "SIGNED_IN") go(); });
    supabase.auth.getSession().then(({ data }) => { if (data.session) go(); });
    const t = setTimeout(go, 6000);
    return () => { subscription.unsubscribe(); clearTimeout(t); };
  }, [nav]);
  return <div className="grid min-h-[50vh] place-items-center"><div className="text-center" role="status"><div className="mx-auto mb-4 h-11 w-11 animate-spin rounded-full border-[3px] border-white/15 border-t-accent" /><p className="text-mut">Signing you in…</p></div></div>;
}
