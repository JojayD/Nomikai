"use client";

import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { relativeTime, type EntryRowData } from "../../ui/entry-card";
import { box, tile } from "../../ui/styles";

const PAGE_SIZE = 12;

// Every refetch signs new URLs. A tile keeps the URL that already loaded, so
// one reaction does not download the whole grid again.
function Tile({ row }: { row: EntryRowData }) {
  const [kept, setKept] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const src = kept ?? (row.photo_url !== bad ? row.photo_url : null);

  if (!src)
    return (
      <div className={`${tile} ${box} overflow-hidden p-2 text-12 wrap-anywhere`}>
        <p>Photo unavailable</p>
        <p className="opacity-70">{row.drink_name}</p>
      </div>
    );

  return (
    <a
      href={row.photo_url ?? src}
      target="_blank"
      rel="noreferrer"
      className="relative block rounded-md"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL */}
      <img
        src={src}
        alt={`Photo of ${row.drink_name}, ${relativeTime(row.logged_at)}`}
        loading="lazy"
        className={`${tile} bg-surface object-cover`}
        onLoad={() => setKept(src)}
        onError={() => {
          setKept(null);
          setBad(src);
        }}
      />{" "}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export default function PhotoGrid({
  viewerId,
  profileId,
  fetchEntries,
}: {
  viewerId: string;
  profileId: string;
  fetchEntries: (
    params: Record<string, string>,
    signal: AbortSignal
  ) => Promise<EntryRowData[]>;
}) {
  const photos = useInfiniteQuery({
    queryKey: ["entries", viewerId, profileId, "photos"],
    retry: false,
    // Cached photos must not reappear after access is lost.
    gcTime: 0,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      fetchEntries(
        { limit: String(PAGE_SIZE), offset: String(pageParam), photos: "true" },
        signal
      ),
    getNextPageParam: (last, _all, lastOffset) =>
      last.length < PAGE_SIZE ? null : lastOffset + PAGE_SIZE,
  });
  const rows = photos.data?.pages.flat() ?? [];
  const failed = photos.isError && !photos.data;

  if (!failed && !rows.length) return null;

  return (
    <section className="border-b border-divider px-4 py-4">
      <h3 className="kicker">Photos</h3>
      {failed ? (
        <div role="alert" className="mt-2 text-13">
          <p>Could not load photos.</p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => photos.refetch()}
          >
            Retry photos
          </button>
        </div>
      ) : (
        <ul aria-label="Photos" className="mt-2 grid grid-cols-3 gap-1 lg:grid-cols-4">
          {rows.map((row) => (
            <li key={`${row.id}:${row.photo_path}`}>
              <Tile row={row} />
            </li>
          ))}
        </ul>
      )}
      {photos.isFetchNextPageError && (
        <p role="alert" className="mt-2 text-13">Could not load more photos.</p>
      )}
      {photos.hasNextPage && (
        <button
          type="button"
          className="btn btn-secondary btn-block"
          disabled={photos.isFetchingNextPage}
          onClick={() => photos.fetchNextPage()}
        >
          {photos.isFetchingNextPage ? "Loading…" : "Load more photos"}
        </button>
      )}
    </section>
  );
}
