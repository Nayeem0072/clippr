import { Link, useLocation, useNavigate } from "react-router-dom";
import { ThemePicker } from "./ThemePicker";
import { useAuth } from "../../hooks/useAuth";
import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { libraryUnreadQuery } from "../../api/library";
import { NotificationBell } from "./NotificationBell";
import { FolderIcon } from "../collection/FolderIcon";

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  exact?: boolean;
  /** A count shown after the label (a dot on the icon when the menu is collapsed). */
  badge?: number;
  /** Where the link goes, when it isn't `to` (e.g. with a query string); `to` still decides when it's active. */
  href?: string;
  /** Overrides the path match, for links that share a path (Activities and Profile). */
  active?: boolean;
}

function NavLink({ to, label, icon, exact, badge, href, active: activeOverride }: NavItem) {
  const { pathname } = useLocation();
  const active = activeOverride ?? (exact ? pathname === to : pathname === to || pathname.startsWith(to + "/"));
  const name = badge ? `${label}, ${badge} unread` : label;
  return (
    // title/aria-label keep icon-only links (collapsed menu) named and give them a tooltip.
    <Link to={href ?? to} className={`nav-link ${active ? "active" : ""}`} title={name} aria-label={name}>
      <span className="nav-icon-wrap">
        {icon}
        {!!badge && <span className="nav-dot" aria-hidden="true" />}
      </span>
      <span className="nav-label">{label}</span>
      {!!badge && <span className="nav-badge" aria-hidden="true">{badge > 99 ? "99+" : badge}</span>}
    </Link>
  );
}

// A pulse line: Activities (what you and your teams worked on lately).
const ActivityIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M1.5 8.5h3l2-5 3 9 2-4h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);
const ProfileIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="5.5" r="2.75" stroke="currentColor" strokeWidth="1.4"/>
    <path d="M2.5 14c.6-2.6 2.8-4.25 5.5-4.25s4.9 1.65 5.5 4.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
  </svg>
);
const OrgsIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    <circle cx="6" cy="5" r="2.5" stroke="currentColor" strokeWidth="1.4"/>
    <path d="M1 13c0-2.76 2.24-5 5-5s5 2.24 5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
    <path d="M11 3.5c1.38 0 2.5 1.12 2.5 2.5S12.38 8.5 11 8.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
    <path d="M13 11c.9.8 1.5 1.9 1.5 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
  </svg>
);
const SearchIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.4"/>
    <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
  </svg>
);
const PlusIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    <rect x="1.5" y="1.5" width="13" height="13" rx="3.5" stroke="currentColor" strokeWidth="1.4"/>
    <path d="M8 5v6M5 8h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
  </svg>
);
const MuxIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    <rect x="1.5" y="1.5" width="13" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.4"/>
    <path d="M7 1.5v13M7 8h7.5" stroke="currentColor" strokeWidth="1.4"/>
  </svg>
);
// A cog (outline adapted from Feather Icons, MIT), so it isn't mistaken for the theme toggle's sun.
const SettingsIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3"/>
    <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>
  </svg>
);
const PlannerIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="2" y="3" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
    <path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4M5.8 10.2l1.5 1.5 3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
// Books on a shelf: your pastes, pastes sent or shared with you, and the ones you saved.
const LibraryIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="2" y="2.5" width="3" height="11" rx="0.8" stroke="currentColor" strokeWidth="1.4" />
    <rect x="6.5" y="2.5" width="3" height="11" rx="0.8" stroke="currentColor" strokeWidth="1.4" />
    <path d="M11.2 3.6l2.6-.7 2 9.7-2.6.7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" transform="translate(-1.6 0.4)" />
  </svg>
);

const SparkleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    <path d="M8 1.5l1.6 4.1 4.1 1.6-4.1 1.6L8 12.9 6.4 8.8 2.3 7.2l4.1-1.6L8 1.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
    <path d="M13 11.5v3M11.5 13h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
  </svg>
);

const COLLAPSED_KEY = "clippr-sidebar-collapsed";

/** Desktop menu collapsed to icons only; remembered in this browser. */
function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // storage unavailable
    }
  }, [collapsed]);
  return [collapsed, setCollapsed] as const;
}

const CollapseIcon = ({ collapsed }: { collapsed: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="1.5" y="2" width="13" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
    <path d="M6 2v12" stroke="currentColor" strokeWidth="1.4" />
    <path
      d={collapsed ? "M9 6l2 2-2 2" : "M11 6L9 8l2 2"}
      stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
    />
  </svg>
);

/** With unread sends or shares, the Library link opens Shared with me, where they sit at the top. */
const libraryHref = (unread: number) => (unread > 0 ? "/library?view=shared" : "/library");

export function Sidebar() {
  const { user, logoutAsync } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  const toggleLabel = collapsed ? "Expand menu" : "Collapse menu";
  const { data: unreadData } = useQuery(libraryUnreadQuery);
  const libraryUnread = unreadData?.count ?? 0;
  const { pathname, search } = useLocation();
  const onOwnPage = pathname === `/${user?.handle}`;
  const profileView = new URLSearchParams(search).get("view") === "profile";

  return (
    <aside className={`app-sidebar${collapsed ? " collapsed" : ""}`} data-collapsed={collapsed}>
      {/* Logo + theme toggle + notification bell */}
      <div className="sidebar-head">
        <Link to="/new" className="sidebar-logo" title="Clippr" aria-label="Clippr home">
          <div style={{
            width: 32, height: 32, borderRadius: 10,
            background: "var(--gradient-brand)",
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0,
          }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M3 2h7l3 3v9a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" fill="white"/>
              <path d="M10 2l3 3h-2.5A.5.5 0 0110 4.5V2z" fill="rgba(0,128,255,0.4)"/>
              <path d="M5 7h6M5 9.5h6M5 12h4" stroke="rgba(0,128,255,0.7)" strokeWidth="1.1" strokeLinecap="round"/>
            </svg>
          </div>
          <span className="sidebar-brand">Clippr</span>
        </Link>
        <div className="sidebar-head-actions">
          <ThemePicker />
          <NotificationBell />
        </div>
      </div>

      <p className="sidebar-section">Pastes</p>
      <nav aria-label="Pastes" style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 24 }}>
        <NavLink to="/new" label="New Paste" icon={<PlusIcon />} exact />
        <NavLink to="/search" label="Search" icon={<SearchIcon />} />
        <NavLink to={`/${user?.handle}`} label="Activities" icon={<ActivityIcon />} active={onOwnPage && !profileView} />
        <NavLink to="/library" href={libraryHref(libraryUnread)} label="Library" icon={<LibraryIcon />} badge={libraryUnread} />
        <NavLink to="/collections" label="Collections" icon={<FolderIcon />} />
      </nav>

      <p className="sidebar-section">Tools</p>
      <nav aria-label="Tools" style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 24 }}>
        <NavLink to="/planner" label="Daily Planner" icon={<PlannerIcon />} />
        <NavLink to="/mux" label="Mux" icon={<MuxIcon />} />
      </nav>

      <p className="sidebar-section">Account</p>
      <nav aria-label="Account" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <NavLink to={`/${user?.handle}`} href={`/${user?.handle}?view=profile`} label="Profile" icon={<ProfileIcon />} active={onOwnPage && profileView} />
        <NavLink to="/groups" label="Groups" icon={<OrgsIcon />} />
        <NavLink to="/settings" label="Settings" icon={<SettingsIcon />} />
        <NavLink to="/whats-new" label="What's new" icon={<SparkleIcon />} />
      </nav>

      {/* Bottom: collapse toggle + user card */}
      <div style={{ marginTop: "auto" }}>
        <button
          type="button"
          className="nav-link sidebar-toggle"
          onClick={() => setCollapsed((c) => !c)}
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={!collapsed}
        >
          <CollapseIcon collapsed={collapsed} />
          <span className="nav-label">Collapse</span>
        </button>
        <div className="sidebar-user">
          <div title={user?.display_name ?? user?.handle} style={{
            width: 32, height: 32, borderRadius: 10,
            background: "var(--gradient-brand)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 13, fontWeight: 700, color: "#0A0A14", flexShrink: 0,
          }}>
            {(user?.handle ?? "?")[0].toUpperCase()}
          </div>
          <div className="sidebar-user-text" style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 13, fontWeight: 600, color: "var(--color-ink)", margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {user?.display_name ?? user?.handle}
            </p>
            <p style={{ fontSize: 11, color: "var(--color-ink-3)", margin: 0 }}>@{user?.handle}</p>
          </div>
          <button
            onClick={async () => { await logoutAsync(); navigate("/"); }}
            title="Sign out"
            style={{
              background: "none", border: "none", cursor: "pointer",
              color: "var(--color-ink-3)", padding: 4, borderRadius: 6, transition: "color 150ms",
              display: "flex", alignItems: "center",
            }}
            onMouseOver={e => (e.currentTarget.style.color = "#f87171")}
            onMouseOut={e => (e.currentTarget.style.color = "var(--color-ink-3)")}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M9.5 4.5l2.5 2.5-2.5 2.5M12 7H5.5M7 2H2.5A.5.5 0 002 2.5v9a.5.5 0 00.5.5H7"
                stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>
      </div>
    </aside>
  );
}

export function MobileTopBar() {
  return (
    <div className="mobile-topbar">
      <Link to="/new" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
        <div style={{
          width: 28, height: 28, borderRadius: 8,
          background: "var(--gradient-brand)",
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M3 2h7l3 3v9a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" fill="white"/>
            <path d="M10 2l3 3h-2.5A.5.5 0 0110 4.5V2z" fill="rgba(0,128,255,0.4)"/>
            <path d="M5 7h6M5 9.5h6M5 12h4" stroke="rgba(0,128,255,0.7)" strokeWidth="1.1" strokeLinecap="round"/>
          </svg>
        </div>
        <span style={{ fontSize: 15, fontWeight: 700, color: "var(--color-ink)", letterSpacing: "-0.3px" }}>Clippr</span>
      </Link>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <ThemePicker />
        <NotificationBell />
      </div>
    </div>
  );
}

const MoreIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
  </svg>
);

/** Pages reached from the phone nav's "More" sheet (the bar itself keeps five items). */
const MORE_ITEMS_BEFORE_PROFILE = [
  { to: "/collections", label: "Collections", icon: <FolderIcon /> },
  { to: "/planner", label: "Daily Planner", icon: <PlannerIcon /> },
  { to: "/mux", label: "Mux", icon: <MuxIcon /> },
];
const MORE_ITEMS_AFTER_PROFILE = [
  { to: "/groups", label: "Groups", icon: <OrgsIcon /> },
  { to: "/settings", label: "Settings", icon: <SettingsIcon /> },
  { to: "/whats-new", label: "What's new", icon: <SparkleIcon /> },
];

export function MobileNav() {
  const { pathname, search } = useLocation();
  const { user } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);

  const active = useCallback((path: string, exact = false) =>
    exact ? pathname === path : pathname === path || pathname.startsWith(path + "/")
  , [pathname]);

  const { data: countData } = useQuery(libraryUnreadQuery);
  const unreadCount = countData?.count ?? 0;

  const onOwnPage = pathname === `/${user?.handle}`;
  const profileView = onOwnPage && new URLSearchParams(search).get("view") === "profile";
  // Same order as the desktop sidebar (the bar itself has the first four Pastes items).
  const moreItems = [
    ...MORE_ITEMS_BEFORE_PROFILE.map((i) => ({ ...i, isActive: active(i.to) })),
    { to: `/${user?.handle}?view=profile`, label: "Profile", icon: <ProfileIcon />, isActive: profileView },
    ...MORE_ITEMS_AFTER_PROFILE.map((i) => ({ ...i, isActive: active(i.to) })),
  ];

  // Close the sheet on navigation (Profile only changes the query) and on Escape.
  useEffect(() => setMoreOpen(false), [pathname, search]);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMoreOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  const moreActive = moreItems.some((i) => i.isActive);

  return (
    <>
      {moreOpen && (
        <>
          <div className="mobile-more-backdrop" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <div className="mobile-more-sheet" role="dialog" aria-label="More pages" id="mobile-more-sheet">
            {moreItems.map((i) => (
              <Link key={i.to} to={i.to} className={`mobile-more-item ${i.isActive ? "active" : ""}`}>
                {i.icon}
                {i.label}
              </Link>
            ))}
          </div>
        </>
      )}
      <nav className="mobile-nav">
        <Link to="/new" className={`mobile-nav-item ${active("/new", true) ? "active" : ""}`}>
          <PlusIcon />
          New
        </Link>
        <Link to="/search" className={`mobile-nav-item ${active("/search") ? "active" : ""}`}>
          <SearchIcon />
          Search
        </Link>
        <Link to={`/${user?.handle}`} className={`mobile-nav-item ${onOwnPage && !profileView ? "active" : ""}`}>
          <ActivityIcon />
          Activities
        </Link>
        <Link
          to={libraryHref(unreadCount)}
          className={`mobile-nav-item ${active("/library") ? "active" : ""}`}
          aria-label={unreadCount > 0 ? `Library, ${unreadCount} unread` : undefined}
        >
          <div style={{ position: "relative", display: "inline-flex" }}>
            <LibraryIcon />
            {unreadCount > 0 && (
              <span style={{
                position: "absolute", top: -3, right: -4,
                width: 7, height: 7, borderRadius: "50%", background: "var(--color-blue)",
              }} />
            )}
          </div>
          Library
        </Link>
        <button
          type="button"
          className={`mobile-nav-item ${moreActive || moreOpen ? "active" : ""}`}
          aria-expanded={moreOpen}
          aria-controls="mobile-more-sheet"
          onClick={() => setMoreOpen((o) => !o)}
        >
          <MoreIcon />
          More
        </button>
      </nav>
    </>
  );
}
