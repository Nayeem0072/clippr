import { useState } from "react";
import { Button } from "../ui/Button";
import { DROP_REASONS } from "../../lib/planner";

interface IProps {
  /** The task's text, for the controls' names. */
  text: string;
  onDrop: (note: string) => void;
  onKeep: () => void;
}

/** Asks why a carried-over task is being dropped: a reason chip, or a reason typed in. */
export default function DropTaskPanel({ text, onDrop, onKeep }: IProps) {
  const [note, setNote] = useState("");
  return (
    <div className="planner-drop" role="group" aria-label={`Drop "${text}"`}>
      <div className="planner-drop-reasons">
        <span className="planner-drop-label">Letting it go?</span>
        {DROP_REASONS.map((r) => (
          <button key={r} type="button" className="planner-chip" onClick={() => onDrop(r)}>
            {r}
          </button>
        ))}
      </div>
      <div className="planner-drop-row">
        <input
          className="pp-input planner-drop-input"
          aria-label="Other reason"
          placeholder="Other reason (optional)…"
          maxLength={500}
          value={note}
          autoFocus
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onDrop(note.trim());
            if (e.key === "Escape") {
              e.preventDefault();
              onKeep();
            }
          }}
        />
        <Button size="sm" onClick={() => onDrop(note.trim())}>Remove task</Button>
        <Button size="sm" variant="secondary" onClick={onKeep}>Keep task</Button>
      </div>
    </div>
  );
}
