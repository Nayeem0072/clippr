import { useState, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { usersApi } from "../../api/users";
import { useAuth } from "../../hooks/useAuth";
import { useTheme } from "../../hooks/useTheme";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { useToast } from "../../components/ui/Toast";
import { ConnectClaudeCard } from "../../components/settings/ConnectClaudeCard";
import { PICKER_THEMES } from "../../lib/themes";
import { SETTINGS_SECTIONS, parseSection, type SettingsSection } from "../../lib/settingsSections";
import { loadTipState, resetTips, setTipsOff } from "../../lib/tips";

const VIM_KEY = "clippr-vim-mode";

/**
 * Settings: a side menu of sections on the left, the chosen section on the right (one at a time).
 * The section is kept in `?section=`, so links can open one directly (e.g. `?section=claude`).
 * On phones the menu becomes a scrolling row of pills above the section.
 */
export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const section = parseSection(params.get("section"));
  const pick = (id: SettingsSection) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (id === "profile") next.delete("section");
      else next.set("section", id);
      return next;
    }, { replace: true });

  return (
    <div className="settings-page">
      <header>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>Settings</h1>
      </header>
      <div className="settings-layout">
        <nav aria-label="Settings sections" className="settings-nav">
          {SETTINGS_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`settings-nav-item${section === s.id ? " active" : ""}`}
              aria-current={section === s.id ? "page" : undefined}
              onClick={() => pick(s.id)}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <div className="settings-panel">
          {section === "profile" && <ProfileSection />}
          {section === "password" && <PasswordSection />}
          {section === "appearance" && <AppearanceSection />}
          {section === "claude" && (
            <Section title="Connect Claude">
              <ConnectClaudeCard bare />
            </Section>
          )}
          {section === "account" && <AccountSection />}
        </div>
      </div>
    </div>
  );
}

function Section({ title, description, footer, children }: {
  title: string; description?: string; footer?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <section className="settings-card" aria-labelledby="settings-section-title">
      <div className="settings-card-head">
        <h2 id="settings-section-title">{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="settings-card-body">{children}</div>}
      {footer && <div className="settings-card-foot">{footer}</div>}
    </section>
  );
}

function ProfileSection() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [profile, setProfile] = useState({ display_name: "", bio: "", avatar_url: "" });

  useEffect(() => {
    if (user) setProfile({ display_name: user.display_name ?? "", bio: user.bio ?? "", avatar_url: user.avatar_url ?? "" });
  }, [user]);

  const save = useMutation({
    mutationFn: () => usersApi.updateMe(profile),
    onSuccess: (data) => {
      qc.setQueryData(["me"], { user: data.user });
      toast("Profile updated", "success");
    },
    onError: (e: any) => toast(e.message, "error"),
  });

  const name = profile.display_name || user?.handle || "?";
  return (
    <Section
      title="Profile"
      description="How you appear on your pastes and in groups."
      footer={<Button onClick={() => save.mutate()} loading={save.isPending}>Save profile</Button>}
    >
      <div className="settings-profile">
        <div className="settings-avatar-col">
          {profile.avatar_url ? (
            <img className="settings-avatar" src={profile.avatar_url} alt="" />
          ) : (
            <span className="settings-avatar" aria-hidden="true">{name[0].toUpperCase()}</span>
          )}
          <span className="settings-handle">@{user?.handle}</span>
        </div>
        <div className="settings-fields">
          <Input label="Display name" value={profile.display_name} onChange={(e) => setProfile((p) => ({ ...p, display_name: e.target.value }))} />
          <div>
            <label htmlFor="settings-bio" style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--color-ink-2)", marginBottom: 6 }}>Bio</label>
            <textarea
              id="settings-bio"
              value={profile.bio}
              onChange={(e) => setProfile((p) => ({ ...p, bio: e.target.value }))}
              rows={3}
              className="pp-input"
              style={{ height: "auto", padding: "10px 12px", resize: "vertical" }}
            />
          </div>
          <Input label="Avatar URL" placeholder="https://..." value={profile.avatar_url} onChange={(e) => setProfile((p) => ({ ...p, avatar_url: e.target.value }))} />
        </div>
      </div>
    </Section>
  );
}

function PasswordSection() {
  const { toast } = useToast();
  const [pw, setPw] = useState({ current_password: "", new_password: "" });
  const save = useMutation({
    mutationFn: () => usersApi.updateMe(pw),
    onSuccess: () => {
      setPw({ current_password: "", new_password: "" });
      toast("Password updated", "success");
    },
    onError: (e: any) => toast(e.message, "error"),
  });
  return (
    <Section
      title="Password"
      description="At least 8 characters."
      footer={
        <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!pw.current_password || !pw.new_password}>
          Update password
        </Button>
      }
    >
      <div className="settings-two-col">
        <Input label="Current password" type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw((p) => ({ ...p, current_password: e.target.value }))} />
        <Input label="New password" type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw((p) => ({ ...p, new_password: e.target.value }))} />
      </div>
    </Section>
  );
}

function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  const [vim, setVim] = useState(() => localStorage.getItem(VIM_KEY) === "true");
  const toggleVim = () => {
    const next = !vim;
    setVim(next);
    localStorage.setItem(VIM_KEY, next ? "true" : "false");
    window.dispatchEvent(new StorageEvent("storage", { key: VIM_KEY, newValue: next ? "true" : "false" }));
  };
  return (
    <Section title="Appearance and editor" description="Saved in this browser.">
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <span className="settings-label" id="settings-theme-label">Theme</span>
        <div role="radiogroup" aria-labelledby="settings-theme-label" className="settings-themes">
          {PICKER_THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={t.id === theme}
              className={`settings-theme${t.id === theme ? " active" : ""}`}
              onClick={() => setTheme(t.id)}
            >
              <span className="settings-theme-preview" style={{ background: t.swatch.bg }} aria-hidden="true">
                <span style={{ background: t.swatch.card }} />
                <span style={{ background: t.swatch.accent }} />
              </span>
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-row">
        <div>
          <span className="settings-row-title" id="settings-vim-label">Vim keybindings</span>
          <p className="settings-row-hint">In the code editor. Takes effect straight away.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={vim}
          aria-labelledby="settings-vim-label"
          className={`settings-switch${vim ? " on" : ""}`}
          onClick={toggleVim}
        >
          <span />
        </button>
      </div>
      <TipsRow />
    </Section>
  );
}

function TipsRow() {
  const [on, setOn] = useState(() => !loadTipState().off);
  const [reset, setReset] = useState(false);
  const toggle = () => { setTipsOff(on); setOn(!on); };
  return (
    <div className="settings-row">
      <div>
        <span className="settings-row-title" id="settings-tips-label">Tips</span>
        <p className="settings-row-hint">
          Short tips about Clippr's features, one at a time as you use it.{" "}
          <button
            type="button"
            className="settings-link-btn"
            disabled={reset}
            onClick={() => { resetTips(); setOn(true); setReset(true); }}
          >
            {reset ? "Tips will show again" : "Show all tips again"}
          </button>
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby="settings-tips-label"
        className={`settings-switch${on ? " on" : ""}`}
        onClick={toggle}
      >
        <span />
      </button>
    </div>
  );
}

function AccountSection() {
  const { user, logoutAsync } = useAuth();
  const navigate = useNavigate();
  return (
    <Section title="Account" description={`Signed in as @${user?.handle ?? ""} on this device.`}>
      <div>
        <Button variant="danger" onClick={async () => { await logoutAsync(); navigate("/"); }}>
          Sign out
        </Button>
      </div>
    </Section>
  );
}
