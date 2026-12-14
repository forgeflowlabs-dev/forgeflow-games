import { lazy, Suspense, useEffect, useRef } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { MotionRoot } from "@/lib/motion";
import { AuthProvider } from "@/lib/auth-context";
import { RegistryProvider } from "@/lib/registry";
import { UIProvider } from "@/lib/ui";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import CommandPalette from "@/components/CommandPalette";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
const AuthModal = lazy(() => import("@/components/AuthModal"));
/** the sign-in dialog (and the Supabase auth helpers it needs) only loads the first time someone opens it */
function AuthModalGate() {
  const { authOpen } = useAuth();
  const [seen, setSeen] = useState(false);
  useEffect(() => { if (authOpen) setSeen(true); }, [authOpen]);
  return seen ? <Suspense fallback={null}><AuthModal /></Suspense> : null;
}
import Toasts from "@/components/Toasts";
import { Aurora, CursorLight } from "@/components/Ambient";
import ScrollXp from "@/components/ScrollXp";
import { NeonDefs } from "@/components/Logo";
import Home from "@/pages/Home";
const Games = lazy(() => import("@/pages/Games"));
const Category = lazy(() => import("@/pages/Category"));
const GamePage = lazy(() => import("@/pages/Game"));
const About = lazy(() => import("@/pages/Static").then((m) => ({ default: m.About })));
const Privacy = lazy(() => import("@/pages/Static").then((m) => ({ default: m.Privacy })));
const Terms = lazy(() => import("@/pages/Static").then((m) => ({ default: m.Terms })));
const NotFound = lazy(() => import("@/pages/Static").then((m) => ({ default: m.NotFound })));
const AuthCallback = lazy(() => import("@/pages/Static").then((m) => ({ default: m.AuthCallback })));
const Account = lazy(() => import("@/pages/Account").then((m) => ({ default: m.Profile })));
const Achievements = lazy(() => import("@/pages/Account").then((m) => ({ default: m.Achievements })));
const Leaderboards = lazy(() => import("@/pages/Account").then((m) => ({ default: m.Leaderboards })));

function ScrollAndFocus() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; } // initial load: leave focus alone so the skip link is the first Tab stop
    // new page: scroll to top (the game page does its own) and move focus to <main> so keyboard / screen-reader users start at the content
    if (!pathname.startsWith("/games/")) window.scrollTo({ top: 0 });
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [pathname]);
  return null;
}

/** route transition: new pages fade/slide in; the very first paint is never animated (keeps LCP honest) */
function Page({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const first = useRef(pathname), moved = useRef(false);
  if (pathname !== first.current) moved.current = true;
  return <div key={pathname} className={moved.current ? "page-in" : ""}>{children}</div>;
}
export default function App() {
  return (
    <MotionRoot>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <RegistryProvider>
          <AuthProvider>
            <UIProvider>
              <ScrollAndFocus />
              <NeonDefs /><Aurora /><CursorLight /><ScrollXp />
              <div className="flex min-h-screen flex-col">
                <Header />
                <main id="main" tabIndex={-1} className="relative flex-1 outline-none">
                  <Suspense fallback={<div className="wrap min-h-[130vh] py-20"><div className="skeleton h-72 rounded-3xl" /></div>}>
                    <Page>
                    <Routes>
                      <Route path="/" element={<Home />} />
                      <Route path="/games" element={<Games />} />
                      <Route path="/games/:slug" element={<GamePage />} />
                      <Route path="/category/:name" element={<Category />} />
                      <Route path="/profile" element={<Account />} />
                      <Route path="/achievements" element={<Achievements />} />
                      <Route path="/leaderboards" element={<Leaderboards />} />
                      <Route path="/about" element={<About />} />
                      <Route path="/privacy" element={<Privacy />} />
                      <Route path="/terms" element={<Terms />} />
                      <Route path="/auth/callback" element={<AuthCallback />} />
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                    </Page>
                  </Suspense>
                </main>
                <Footer />
              </div>
              <CommandPalette />
              <AuthModalGate />
              <Toasts />
            </UIProvider>
          </AuthProvider>
        </RegistryProvider>
      </BrowserRouter>
    </MotionRoot>
  );
}
