import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { searchFiles } from "@/services/backend";
import { useAppStore } from "@/state/store";
import type { SearchHit } from "@/types";

/** Filename search across the project, backed by the Rust walker. */
export function SearchPanel() {
  const project = useAppStore((state) => state.project);
  const openFile = useAppStore((state) => state.openFile);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const needle = query.trim();
    if (!project || needle.length === 0) {
      setResults([]);
      setSearching(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setSearching(true);
    setError(null);

    const timer = setTimeout(() => {
      searchFiles(needle)
        .then((hits) => {
          if (!cancelled) setResults(hits);
        })
        .catch((reason: unknown) => {
          if (cancelled) return;
          setResults([]);
          setError(reason instanceof Error ? reason.message : String(reason));
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, project]);

  return (
    <div className="search-panel">
      <div className="search-panel__form">
        <label className="search-field">
          <Icon name="search" size={14} />
          <input
            className="search-field__input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={project ? "Search files by name" : "Open a project first"}
            disabled={!project}
            autoFocus
            spellCheck={false}
            aria-label="Search files"
          />
          {query ? (
            <button
              className="icon-button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <Icon name="close" size={12} />
            </button>
          ) : null}
        </label>
      </div>

      <div className="search-results">
        {!project ? (
          <p className="search-hint">Open a project to search its files.</p>
        ) : null}
        {project && query.trim().length === 0 ? (
          <p className="search-hint">
            Type part of a file name or path. Hidden build folders such as
            <span className="mono"> node_modules </span> are skipped.
          </p>
        ) : null}
        {project && error ? <p className="search-hint">{error}</p> : null}
        {project && searching && query.trim() ? (
          <p className="search-hint">Searching…</p>
        ) : null}
        {project && !searching && query.trim() && results.length === 0 && !error ? (
          <p className="search-hint">No files match “{query.trim()}”.</p>
        ) : null}

        {results.map((hit) => (
          <button
            key={hit.path}
            className="search-result"
            title={hit.path}
            onClick={() => void openFile(hit.path)}
          >
            <Icon name="file" size={14} />
            <span className="search-result__main">
              <span className="search-result__name">{hit.name}</span>
              <span className="search-result__dir">{hit.dir || "project root"}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
