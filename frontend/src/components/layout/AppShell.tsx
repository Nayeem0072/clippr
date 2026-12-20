import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar, MobileNav, MobileTopBar } from "./Sidebar";
import { TopNav } from "./TopNav";
import { ToastProvider } from "../ui/Toast";
import { CommandPalette } from "../ui/CommandPalette";
import { TipCard } from "../ui/TipCard";
import { useAuth } from "../../hooks/useAuth";

function AnimatedOutlet() {
  const location = useLocation();
  return (
    <div key={location.pathname} className="page-enter">
      <Outlet />
    </div>
  );
}

/**
 * Start each page at the top. Signed-in pages scroll inside `.app-content`, not the window, so
 * the browser never resets it on navigation: without this a page opened scrolled as far down as
 * the last one was. Only path changes count (tabs in `?view=` keep their place), and a `#hash`
 * link is left to scroll to its target.
 */
function useScrollToTopOnNavigate(scroller: React.RefObject<HTMLElement | null>, ready: boolean) {
  const { pathname, hash } = useLocation();
  useLayoutEffect(() => {
    if (hash) return;
    if (scroller.current) scroller.current.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [pathname, ready]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function AppShell() {
  const { isLoggedIn, isLoading, user } = useAuth();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  useScrollToTopOnNavigate(contentRef, !isLoading && isLoggedIn);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k" && !e.defaultPrevented) {
        e.preventDefault();
        setPaletteOpen(prev => !prev);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  if (isLoading) {
    return (
      <ToastProvider>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg className="animate-spin" width="24" height="24" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
        </div>
      </ToastProvider>
    );
  }

  if (!isLoggedIn) {
    return (
      <ToastProvider>
        <div className="topnav-layout">
          <TopNav />
          <div className="topnav-content">
            <AnimatedOutlet />
          </div>
        </div>
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        userHandle={user?.handle}
      />
      <div className="app-layout">
        <Sidebar />
        <div className="app-content" ref={contentRef}>
          <MobileTopBar />
          <main className="app-main">
            <AnimatedOutlet />
          </main>
        </div>
      </div>
      <MobileNav />
      <TipCard />
    </ToastProvider>
  );
}
