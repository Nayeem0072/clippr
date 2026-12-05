import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { usePagedList } from "../../hooks/usePagedList";
import { LoadMore } from "../../components/ui/LoadMore";
import { useSearch } from "../../hooks/useSearch";
import { trendingApi } from "../../api/trending";
import { DocCard } from "../../components/document/DocCard";
import { Button } from "../../components/ui/Button";
import { Spinner } from "../../components/ui/Spinner";
import { SUPPORTED_LANGUAGES } from "../../lib/constants";
import { FilterField, ListFilters } from "../../components/ui/ListFilters";
import { useListFilters } from "../../hooks/useListFilters";
import { LIST_FILTER_FIELDS, filterParams } from "../../lib/listFilters";
import { useAuth } from "../../hooks/useAuth";

/** The week's most-viewed public pastes, shown under the search results. */
function TrendingSection() {
  const q = usePagedList({
    queryKey: ["trending", 20],
    fetchPage: (page) => trendingApi.list(20, 7, page),
    items: (p) => p.results,
    staleTime: 60_000,
  });
  const { isLoading } = q;
  const data = q.first;
  const results = q.items;

  return (
    <section className="search-trending" aria-labelledby="trending-heading">
      <div className="search-trending-head">
        <h2 id="trending-heading">Trending this week</h2>
        <p>Most-viewed public pastes in the last {data?.window_days ?? 7} days</p>
      </div>
      {isLoading && <Spinner />}
      {data && results.length === 0 && (
        <p className="search-meta">
          Nothing trending yet. <Link to="/new" style={{ color: "var(--color-blue)", textDecoration: "none" }}>Share a paste →</Link>
        </p>
      )}
      {results.length > 0 && (
        <div className="search-grid">
          {results.map((doc, i) => (
            <div key={doc.slug} className="search-trending-item">
              {i < 3 && (
                <span className="trending-rank" aria-label={`Number ${i + 1} this week`} title={`Number ${i + 1} this week`}>
                  {i + 1}
                </span>
              )}
            <DocCard
              slug={doc.slug}
              title={doc.title}
              language={doc.language}
              privacy={doc.privacy}
              created_at={doc.created_at}
              owner_handle={doc.owner_handle}
              weekly_views={doc.weekly_views}
            />
            </div>
          ))}
        </div>
      )}
      <LoadMore hasNextPage={q.hasNextPage} isFetchingNextPage={q.isFetchingNextPage} fetchNextPage={q.fetchNextPage} />
    </section>
  );
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [lang, setLang] = useState(params.get("lang") ?? "");
  const [page, setPage] = useState(1);
  const { user } = useAuth();
  // Signed out, you only ever find public pastes, so only the kind filter means anything.
  const filters = useListFilters(user ? ["kind", "privacy", "group"] : ["kind"]);
  const filterKey = JSON.stringify(filterParams(filters.filter));
  // A language only means something for code: picking another kind drops it.
  const codeKind = !filters.filter.kind || filters.filter.kind === "code";
  useEffect(() => {
    if (!codeKind) setLang("");
  }, [codeKind]);

  // Results update as you type (useSearch debounces); the URL follows so searches can be shared.
  // The filters write the URL themselves, so keep them.
  useEffect(() => {
    const t = setTimeout(() => {
      setParams((p) => {
        const next = new URLSearchParams();
        if (q.trim()) next.set("q", q.trim());
        if (lang) next.set("lang", lang);
        for (const k of LIST_FILTER_FIELDS) {
          const v = p.get(k);
          if (v) next.set(k, v);
        }
        return next;
      }, { replace: true });
    }, 300);
    return () => clearTimeout(t);
  }, [q, lang, setParams]);

  useEffect(() => setPage(1), [q, lang, filterKey]);

  const { data, isFetching } = useSearch({ q: q.trim(), lang: (codeKind && lang) || undefined, page, filter: filters.filter });
  const searching = q.trim().length >= 2;

  return (
    <div className="search-page">
      <h1>Search</h1>

      <form className="search-form" role="search" onSubmit={(e) => e.preventDefault()}>
        <div className="search-field">
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="search"
            placeholder="Search for code, configs, notes, sheets, diagrams…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pp-input"
            aria-label="Search pastes"
            autoFocus
          />
        </div>
        <ListFilters
          state={filters}
          extraCount={codeKind && lang ? 1 : 0}
          onClearExtra={() => setLang("")}
          extra={
            codeKind && (
              <FilterField
                label="Language"
                anyLabel="All languages"
                value={lang}
                options={SUPPORTED_LANGUAGES}
                onChange={setLang}
              />
            )
          }
        />
      </form>

      <section className="search-results" aria-label="Search results" aria-busy={isFetching}>
        {!searching ? (
          <p className="search-hint">Type at least 2 characters to search titles, code, diagram labels, sheet cells and to-dos.</p>
        ) : !data ? (
          <div className="search-hint"><Spinner /></div>
        ) : (
          <>
            <p className="search-meta">
              {data.total} result{data.total !== 1 ? "s" : ""} for "<span style={{ color: "var(--color-ink-2)" }}>{q.trim()}</span>"
            </p>
            {data.results.length === 0 ? (
              <p className="search-hint">
                {filters.count > 0 ? "No pastes match with these filters. Try clearing them." : "No pastes match. Try different keywords."}
              </p>
            ) : (
              <div className="search-grid">
                {data.results.map((r) => (
                  <DocCard key={r.slug} {...r} owner_handle={r.owner_handle} excerpt={r.excerpt} />
                ))}
              </div>
            )}
            {(data.has_more || page > 1) && (
              <div className="search-pager">
                {page > 1 && <Button variant="ghost" size="sm" onClick={() => setPage((p) => p - 1)}>Previous</Button>}
                {data.has_more && <Button variant="ghost" size="sm" onClick={() => setPage((p) => p + 1)}>Next</Button>}
              </div>
            )}
          </>
        )}
      </section>

      <TrendingSection />
    </div>
  );
}
