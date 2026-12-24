import { MAX_LINK_DAYS, parseLinkDays } from "../../lib/secretLink";

interface LinkDaysInputProps {
  value: string;
  onChange: (value: string) => void;
}

/** "Open for [7] days": how long a secret link works. */
export default function LinkDaysInput({ value, onChange }: LinkDaysInputProps) {
  return (
    <span className="link-days">
      Open for
      <input
        className="pp-input"
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_LINK_DAYS}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Days the link stays open"
        aria-invalid={parseLinkDays(value) === null}
      />
      {parseLinkDays(value) === null ? `days (1 to ${MAX_LINK_DAYS})` : value.trim() === "1" ? "day" : "days"}
    </span>
  );
}
