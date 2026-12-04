/** The Settings page's sections (pages/user/SettingsPage.tsx), one shown at a time, kept in `?section=`. */
export const SETTINGS_SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "password", label: "Password" },
  { id: "appearance", label: "Appearance and editor" },
  { id: "claude", label: "Connect Claude" },
  { id: "account", label: "Account" },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["id"];

/** The section a `?section=` value names; anything else opens Profile. */
export function parseSection(v: string | null): SettingsSection {
  return SETTINGS_SECTIONS.some((s) => s.id === v) ? (v as SettingsSection) : "profile";
}
