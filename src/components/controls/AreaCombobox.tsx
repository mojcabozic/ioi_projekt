import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { compareNames } from '../../lib/format';

export interface ComboboxArea {
  id: string;
  name: string;
}

interface AreaComboboxProps {
  label: string;
  areas: ComboboxArea[];
  value: string | null;
  onChange: (id: string | null) => void;
  placeholder?: string;
}

export function normaliseSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function AreaCombobox({
  label,
  areas,
  value,
  onChange,
  placeholder = 'Type a name…',
}: AreaComboboxProps) {
  const id = useId();
  const listboxId = `${id}-listbox`;
  const selected = areas.find((area) => area.id === value) ?? null;
  const [query, setQuery] = useState(selected?.name ?? '');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuery(selected?.name ?? '');
  }, [selected?.id, selected?.name]);

  const sortedAreas = useMemo(
    () => [...areas].sort((a, b) => compareNames(a.name, b.name)),
    [areas],
  );

  const filtered = useMemo(() => {
    const needle = normaliseSearch(query);
    if (!needle || (selected && query === selected.name)) return sortedAreas;
    return sortedAreas.filter((area) => normaliseSearch(area.name).includes(needle));
  }, [query, selected, sortedAreas]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open, areas]);

  const activeOption = filtered[activeIndex];

  const select = (area: ComboboxArea | undefined) => {
    if (!area) return;
    onChange(area.id);
    setQuery(area.name);
    setOpen(false);
  };

  return (
    <div className="control-group combobox">
      <label className="control-label" htmlFor={id}>
        {label}
      </label>
      <div className="combobox-input-wrap">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && activeOption ? `${id}-option-${activeOption.id}` : undefined
          }
          autoComplete="off"
          placeholder={placeholder}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onBlur={() => {
            setOpen(false);
            if (!query.trim()) {
              onChange(null);
            } else if (selected) {
              setQuery(selected.name);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) =>
                filtered.length ? (index + 1) % filtered.length : 0,
              );
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) =>
                filtered.length
                  ? (index - 1 + filtered.length) % filtered.length
                  : 0,
              );
            } else if (event.key === 'Home') {
              if (open) {
                event.preventDefault();
                setActiveIndex(0);
              }
            } else if (event.key === 'End') {
              if (open) {
                event.preventDefault();
                setActiveIndex(Math.max(0, filtered.length - 1));
              }
            } else if (event.key === 'Enter') {
              if (open) {
                event.preventDefault();
                select(filtered[activeIndex]);
              }
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        <span className="combobox-clear-slot" aria-hidden="true">
          {query ? '⌕' : ''}
        </span>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {open ? `${filtered.length} matching areas` : ''}
      </span>
      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={`${label} results`}
          className="combobox-listbox"
        >
          {filtered.length === 0 ? (
            <li className="combobox-empty">No matching areas</li>
          ) : (
            filtered.map((area, index) => (
              <li
                key={area.id}
                id={`${id}-option-${area.id}`}
                role="option"
                aria-selected={index === activeIndex}
                className={`combobox-option ${index === activeIndex ? 'is-active' : ''}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  select(area);
                  inputRef.current?.focus();
                }}
                onMouseEnter={() => setActiveIndex(index)}
              >
                {area.name}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
