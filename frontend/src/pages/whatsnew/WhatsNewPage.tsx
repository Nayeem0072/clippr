import { Link } from "react-router-dom";
import { CHANGELOG, groupByDate, formatChangelogDate, type ChangeKind } from "../../lib/changelog";

const KIND_LABEL: Record<ChangeKind, string> = { new: "New", improved: "Improved", fixed: "Fixed" };

export default function WhatsNewPage() {
  const days = groupByDate(CHANGELOG);

  return (
    <div className="whatsnew">
      <header style={{ marginBottom: 28 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>What's new</h1>
        <p style={{ fontSize: 13, color: "var(--color-ink-3)", margin: 0 }}>
          Everything we've added to clippr, newest first
        </p>
      </header>

      <ol className="whatsnew-days">
        {days.map((day) => (
          <li key={day.date} className="whatsnew-day">
            <h2 className="whatsnew-date">
              <time dateTime={day.date}>{formatChangelogDate(day.date)}</time>
            </h2>
            <ul className="whatsnew-entries">
              {day.entries.map((entry) => (
                <li key={entry.title} className="pp-card whatsnew-entry">
                  <div className="whatsnew-entry-head">
                    <span className={`whatsnew-kind whatsnew-kind-${entry.kind}`}>{KIND_LABEL[entry.kind]}</span>
                    <h3 className="whatsnew-title">{entry.title}</h3>
                  </div>
                  <p className="whatsnew-desc">{entry.description}</p>
                  {entry.link && (
                    <Link to={entry.link.to} className="whatsnew-link">
                      {entry.link.label} →
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
