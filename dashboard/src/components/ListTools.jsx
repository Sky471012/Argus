import { useEffect, useState } from 'react';
import { IconSearch } from './landing/icons';

export const PAGE_SIZE = 15;

export function SearchBox({ value, onChange, placeholder = 'Search…' }) {
  return (
    <div className="search-box">
      <IconSearch width={15} height={15} />
      <input
        className="input"
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function useListPage(items, query, toText, pageSize = PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const q = query.trim().toLowerCase();
  const filtered = q ? items.filter((it) => toText(it).toLowerCase().includes(q)) : items;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [q]);

  const start = filtered.length === 0 ? 0 : (current - 1) * pageSize + 1;
  const end = Math.min(current * pageSize, filtered.length);

  return {
    filtered,
    pageItems: filtered.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    totalPages,
    setPage,
    rangeLabel: `${start}–${end} of ${filtered.length}`,
  };
}

export function Pagination({ page, totalPages, setPage, rangeLabel }) {
  return (
    <div className="pager">
      <span className="muted pager-range">{rangeLabel}</span>
      <div className="pager-nav">
        <button
          className="btn btn-small btn-ghost"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          ‹ Prev
        </button>
        <span className="pager-page">
          Page {page} of {totalPages}
        </span>
        <button
          className="btn btn-small btn-ghost"
          disabled={page >= totalPages}
          onClick={() => setPage(page + 1)}
        >
          Next ›
        </button>
      </div>
    </div>
  );
}
