"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Compass } from "lucide-react";

import type { ShellNavGroup } from "./plugga-shell";
import styles from "./shell-figma.module.css";

type SearchEntry = {
  id: string;
  label: string;
  groupLabel: string;
};

export function GlobalSearchModal({
  open,
  onClose,
  navigation,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  navigation: ShellNavGroup[];
  onNavigate: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const entries = useMemo<SearchEntry[]>(() => {
    const list: SearchEntry[] = [];
    for (const group of navigation) {
      for (const item of group.items) {
        if (item.disabled) continue;
        list.push({
          id: item.id,
          label: item.label,
          groupLabel: group.label,
        });
      }
    }
    return list;
  }, [navigation]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 8);
    return entries
      .filter(
        (entry) =>
          entry.label.toLowerCase().includes(q) || entry.groupLabel.toLowerCase().includes(q),
      )
      .slice(0, 10);
  }, [entries, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((prev) =>
          filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (event.key === "Enter" && filtered[activeIndex]) {
        event.preventDefault();
        onNavigate(filtered[activeIndex].id);
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, filtered, activeIndex, onClose, onNavigate]);

  if (!open) return null;

  return (
    <div
      className={styles.searchBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label="Busca global"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.searchModal}>
        <div className={styles.searchInputRow}>
          <Search size={18} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            className={styles.searchInput}
            placeholder="Buscar no sistema…"
            aria-label="Buscar no sistema"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>

        <div className={styles.searchResults} role="listbox" aria-label="Resultados da busca">
          {filtered.length > 0 ? (
            <>
              <div className={styles.searchSectionTitle}>Telas</div>
              {filtered.map((entry, idx) => (
                <button
                  key={entry.id}
                  type="button"
                  role="option"
                  aria-selected={idx === activeIndex}
                  className={`${styles.searchResultItem}${idx === activeIndex ? ` ${styles.searchResultItemActive}` : ""}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onNavigate(entry.id);
                    onClose();
                  }}
                >
                  <span className={styles.searchResultIcon} aria-hidden="true">
                    <Compass size={18} strokeWidth={1.7} />
                  </span>
                  <span className={styles.searchResultText}>
                    <span className={styles.searchResultTitle}>{entry.label}</span>
                    <span className={styles.searchResultMeta}>{entry.groupLabel}</span>
                  </span>
                </button>
              ))}
            </>
          ) : (
            <div className={styles.searchEmpty}>Nenhuma tela encontrada para &ldquo;{query}&rdquo;.</div>
          )}
        </div>
      </div>
    </div>
  );
}
