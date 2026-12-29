"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiError, api, json } from "@/lib/api";
import { type Counts, newRanks } from "@/lib/achievements";
import { normalizeDrinkName } from "@/lib/normalize";
import { compressPhoto, photoForm, photoProblem } from "@/lib/photo";
import Header from "../ui/header";
import { box, list, listItem, notice } from "../ui/styles";
import BarPicker from "./bar-picker";
import CameraDialog from "./camera-dialog";

type Drink = {
  id: number;
  name: string;
  normalized_name: string;
  is_alcoholic: boolean;
};

// drinkId null = free-text entry
type Selection = { drinkId: number | null; name: string };

type EntryRow = {
  drink_id: number | null;
  drink_name: string | null;
  custom_drink_name: string | null;
  night_out_id: string | null;
  night_out_name: string | null;
  logged_at: string;
  location: string | null;
  bar_id: string | null;
  note: string | null;
  rating: number | null;
  photo_path: string | null;
};

type HistoryRow = {
  drink_id: number | null;
  custom_drink_name: string | null;
  normalized_drink_name: string;
};

// One autocomplete option: from the user's history (timesLogged > 0) or the
// curated list. drinkId null = free-text entry.
type Option = {
  drinkId: number | null;
  name: string;
  normalized: string;
  isAlcoholic: boolean | null;
  timesLogged: number;
};

function toLocalInput(d: Date) {
  const c = new Date(d);
  c.setMinutes(c.getMinutes() - c.getTimezoneOffset());
  return c.toISOString().slice(0, 16);
}

export default function LogPage() {
  return (
    <Suspense>
      <LogLoader />
    </Suspense>
  );
}

// Edit mode needs the entry in hand before the form mounts: the inputs are
// controlled, so their initial values are the seeding step.
function LogLoader() {
  const params = useSearchParams();
  const editId = params.get("id");
  const prefill = params.get("drink")?.trim() ?? "";
  // "Log a drink here" on a night's page
  const night = params.get("night");
  const entry = useQuery({
    queryKey: ["entry", editId],
    queryFn: () => api<EntryRow>(`/entries/${editId}`),
    enabled: !!editId,
    retry: false,
  });

  if (editId && entry.isPending) {
    return (
      <main className="desktop-page log-page flex flex-1 flex-col">
        <Header kicker="Log a drink" />
        <div className="kicker px-4 py-7">Loading…</div>
      </main>
    );
  }
  if (editId && entry.isError) {
    return (
      <main className="desktop-page log-page flex flex-1 flex-col">
        <Header kicker="Log a drink" />
        <p
          className="px-4 py-7 text-13 font-semibold text-accent"
        >
          Could not load that entry.
        </p>
      </main>
    );
  }
  return <LogForm key={`${editId ?? prefill}:${night}`} editId={editId} entry={entry.data ?? null} prefill={prefill} night={night} />;
}

function LogForm({
  editId,
  entry,
  prefill,
  night,
}: {
  editId: string | null;
  entry: EntryRow | null;
  prefill: string;
  night: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<{ id: string } | null>("/me"),
    staleTime: Infinity,
  });
  const userId = me.data?.id ?? null;
  useEffect(() => {
    if (me.isSuccess && !me.data) router.push("/login");
  }, [me.isSuccess, me.data, router]);

  const [showDetails, setShowDetails] = useState(!!entry);
  // Phones show one step at a time: 0 drink and where, 1 rating, 2 extras.
  // Desktop and edit mode show the whole form.
  const [step, setStep] = useState(0);
  const shown = (n: number) => (editId || step === n ? "" : " max-lg:!hidden");
  const goTo = (n: number) => {
    setShowDetails(true);
    setStep(n);
  };
  // Curated list: fetched on first focus, then reused for the session.
  const [drinksWanted, setDrinksWanted] = useState(false);
  const drinks = useQuery({
    queryKey: ["drinks"],
    queryFn: () => api<Drink[]>("/drinks"),
    // also needed once details are open, to match a tapped bar-menu drink
    enabled: drinksWanted || showDetails,
    staleTime: Infinity,
  });

  // Own logging history, for ranking repeats above the curated list (F4).
  const history = useQuery({
    queryKey: ["drink-history"],
    enabled: drinksWanted && !!userId,
    queryFn: () => api<HistoryRow[]>("/entries/history"),
  });

  const [sel, setSel] = useState<Selection | null>(
    entry
      ? {
          drinkId: entry.drink_id,
          name: entry.drink_id ? entry.drink_name! : entry.custom_drink_name!,
        }
      : prefill && [...prefill].length <= 120
        ? { drinkId: null, name: prefill }
        : null
  );
  const [query, setQuery] = useState("");
  const [loggedAt, setLoggedAt] = useState(() =>
    toLocalInput(entry ? new Date(entry.logged_at) : new Date())
  );
  const [location, setLocation] = useState(entry?.location ?? "");
  const [barId, setBarId] = useState(entry?.bar_id ?? null);
  const [note, setNote] = useState(entry?.note ?? "");
  const [rating, setRating] = useState<number | null>(entry?.rating ?? null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // Preview of the chosen/captured photo; the object URL is released when it changes.
  const photoPreview = useMemo(
    () => (photo ? URL.createObjectURL(photo) : null),
    [photo]
  );
  useEffect(
    () => () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoPreview]
  );
  // edit mode: path of the photo already on the entry; removePhoto marks it for deletion
  const existingPhotoPath = entry?.photo_path ?? null;
  const [removePhoto, setRemovePhoto] = useState(false);

  // Night out (F12): "" = none, "__new__" = create one at save time.
  const [nightSel, setNightSel] = useState(entry?.night_out_id ?? night ?? "");
  const [newNightName, setNewNightName] = useState("");
  const [newNightLoc, setNewNightLoc] = useState("");
  const nights = useQuery({
    queryKey: ["night-outs"],
    enabled: (showDetails || !!night) && !!userId,
    queryFn: async () => {
      const since = new Date();
      since.setDate(since.getDate() - 7);
      const rows = await api<{ id: string; name: string; can_log?: boolean }[]>(
        `/night-outs?since=${encodeURIComponent(since.toISOString())}`
      );
      // a closed shared night takes no more drinks
      return rows.filter((n) => n.can_log !== false);
    },
  });
  // The entry's own night, or the one in ?night=, may be missing from the
  // list (older than 7 days, or closed): keep it selectable rather than
  // silently dropping the assignment.
  const pinned = entry?.night_out_id ?? night;
  const nightOptions =
    pinned && !nights.data?.some((n) => n.id === pinned)
      ? [
          {
            id: pinned,
            name:
              (pinned === entry?.night_out_id && entry.night_out_name) ||
              "This night out",
          },
          ...(nights.data ?? []),
        ]
      : (nights.data ?? []);

  const [cameraOpen, setCameraOpen] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);

  // Stable across retries so a re-tap after the entry landed but the photo
  // failed reuses the same rows instead of inserting duplicates. Reset per
  // fresh entry in resetForm.
  const entryId = useRef(crypto.randomUUID());
  const nightId = useRef(crypto.randomUUID());

  function entryFields() {
    return {
      drink_id: sel!.drinkId,
      custom_drink_name: sel!.drinkId ? null : sel!.name,
      night_out_id: nightSel && nightSel !== "__new__" ? nightSel : null,
      logged_at: new Date(loggedAt).toISOString(),
      location: location.trim() || null,
      bar_id: location.trim() ? barId : null,
      note: note.trim() || null,
      rating,
    };
  }

  // Snapshotted at submit time and passed in, so a re-render mid-flight cannot
  // swap the values out from under an in-flight write.
  type Payload = {
    fields: ReturnType<typeof entryFields>;
    photoFile: File | null;
    newNight: { id: string; name: string; location: string | null } | null;
  };

  // "+ New night out" is created alongside the entry, in one transaction, so
  // a failed save cannot leave an orphan session behind.
  const saveEdit = useMutation({
    mutationFn: async ({ fields, photoFile, newNight }: Payload) => {
      await api(`/entries/${editId}`, {
        method: "PATCH",
        ...json({ ...fields, new_night_out: newNight }),
      });
      try {
        if (photoFile) {
          await api(`/entries/${editId}/photo`, {
            method: "POST",
            body: photoForm(await compressPhoto(photoFile)),
          });
        } else if (removePhoto && existingPhotoPath) {
          await api(`/entries/${editId}/photo`, { method: "DELETE" });
        }
      } catch (error) {
        throw new Error(`Entry saved, but photo change failed. Please retry. ${error instanceof Error ? error.message : ""}`);
      }
    },
    onSettled: () => queryClient.invalidateQueries(),
    onSuccess: () => {
      // feed, profile history, stats, and the night-out list all reflect a
      // saved entry — refetch everything rather than tracking keys
      setSaved({ id: editId!, name: sel!.name });
    },
  });

  // Achievement counts, read either side of the write to see which ranks it reached.
  const fetchCounts = () =>
    queryClient
      .fetchQuery({
        queryKey: ["achievements", userId],
        queryFn: () => api<Counts>(`/profiles/${userId}/achievements`),
        staleTime: 0,
        // retry: false — a failed count must not hold up the entry write
        retry: false,
      })
      .catch(() => null);

  const createEntry = useMutation({
    // The id is generated here so the confirmation screen can link to the
    // entry before the write lands.
    mutationFn: async ({ id, fields, photoFile, newNight }: Payload & { id: string }) => {
      const before = await fetchCounts();
      try {
        await api("/entries", {
          method: "POST",
          ...json({ id, ...fields, new_night_out: newNight }),
        });
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== "23505") throw e;
        // A previous attempt saved the row. Persist any edits made since the
        // photo failed, using the owner-scoped update endpoint.
        await api(`/entries/${id}`, {
          method: "PATCH",
          ...json({ ...fields, new_night_out: newNight }),
        });
      }
      try {
        if (photoFile) {
          await api(`/entries/${id}/photo`, {
            method: "POST",
            body: photoForm(await compressPhoto(photoFile)),
          });
        }
      } catch (error) {
        throw new Error(`Entry saved, but photo failed. Retry or remove the selected photo. ${error instanceof Error ? error.message : ""}`);
      }
      return newRanks(before, await fetchCounts());
    },
    onSettled: () => queryClient.invalidateQueries(),
    // restore the form with everything intact so retry is one tap
    onError: () => setSaved(null),
  });

  const removeEntry = useMutation({
    // The API removes the stored photo along with the row.
    mutationFn: () => api(`/entries/${editId}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["entry", editId] });
      queryClient.invalidateQueries();
      router.push("/");
      router.refresh();
    },
  });

  const busy = saveEdit.isPending || removeEntry.isPending;
  const pending = createEntry.isPending;
  const failure = saveEdit.error ?? createEntry.error ?? removeEntry.error;
  // 403 with a night picked: the night closed, was deleted, or we left it.
  const nightGone =
    failure instanceof ApiError && failure.status === 403 && !!nightSel;
  const error =
    (failure
      ? failure instanceof Error
        ? failure.message +
          (nightGone ? " Set Night out to None to save it without the night." : "")
        : "Could not save."
      : null);

  const normalizedQuery = normalizeDrinkName(query);
  // Exact matches first, then own repeats (by times logged), then the catalog.
  let matches: Option[] = [];
  if (normalizedQuery) {
    const byId = new Map((drinks.data ?? []).map((d) => [d.id, d]));
    const hist = new Map<string, Option>();
    for (const h of history.data ?? []) {
      const existing = hist.get(h.normalized_drink_name);
      if (existing) {
        existing.timesLogged++;
        continue;
      }
      const curated = h.drink_id ? byId.get(h.drink_id) : undefined;
      const name = curated?.name ?? h.custom_drink_name;
      if (!name) continue; // curated list still loading
      hist.set(h.normalized_drink_name, {
        drinkId: h.drink_id,
        name,
        normalized: h.normalized_drink_name,
        isAlcoholic: curated?.is_alcoholic ?? null,
        timesLogged: 1,
      });
    }
    const histMatches = [...hist.values()]
      .filter((o) => o.normalized.includes(normalizedQuery))
      .sort((a, b) => b.timesLogged - a.timesLogged);
    const curatedMatches = (drinks.data ?? [])
      .filter(
        (d) =>
          d.normalized_name.includes(normalizedQuery) &&
          !hist.has(d.normalized_name)
      )
      .map(
        (d): Option => ({
          drinkId: d.id,
          name: d.name,
          normalized: d.normalized_name,
          isAlcoholic: d.is_alcoholic,
          timesLogged: 0,
        })
      );
    matches = [...histMatches, ...curatedMatches]
      .sort((a, b) =>
        Number(b.normalized === normalizedQuery) - Number(a.normalized === normalizedQuery)
      )
      .slice(0, 8);
  }
  const exactMatch = matches.some((m) => m.normalized === normalizedQuery);

  function resetForm() {
    setSel(null);
    setQuery("");
    setShowDetails(false);
    setStep(0);
    setLoggedAt(toLocalInput(new Date()));
    setLocation("");
    setBarId(null);
    setNote("");
    setRating(null);
    setNightSel(night ?? "");
    setNewNightName("");
    setNewNightLoc("");
    setPhoto(null);
    setCameraOpen(false);
    setPhotoError(null);
    setSaved(null);
    entryId.current = crypto.randomUUID();
    nightId.current = crypto.randomUUID();
    saveEdit.reset();
    createEntry.reset();
  }

  // Required fields can sit on a hidden step, where the browser's own
  // "required" check fails without a message, so gate the buttons on them.
  const ready =
    !!sel && !!loggedAt && !(nightSel === "__new__" && !newNightName.trim());

  function submit() {
    if (!ready || !sel || !userId) return;
    if (busy || pending) return;
    setCameraOpen(false);

    const payload = {
      fields: entryFields(),
      photoFile: photo,
      newNight:
        nightSel === "__new__" && newNightName.trim()
          ? {
              id: nightId.current,
              name: newNightName.trim(),
              location: newNightLoc.trim() || null,
            }
          : null,
    };
    if (editId) return saveEdit.mutate(payload);

    // New entry: optimistic — confirmation renders now, insert runs behind it.
    const id = entryId.current;
    setSaved({ id, name: sel.name });
    createEntry.mutate({ id, ...payload });
  }

  if (saved) {
    return (
      <main className="desktop-page log-page flex flex-1 flex-col">
        <Header kicker="Log a drink" />
        <div className="px-4 py-7">
          <div className="kicker mb-2" role="status">{pending ? "Saving…" : "Logged"}</div>
          <h2 className="break-words text-32 leading-[1.05] tracking-[-0.03em]">
            {saved.name}
          </h2>
          <div aria-live="polite">
            {createEntry.data?.map((line) => (
              <p key={line} className={`${notice} mt-3`}>
                {line}
              </p>
            ))}
          </div>
          <button
            className="btn btn-primary btn-block mt-6"
            disabled={pending}
            onClick={resetForm}
          >
            Log another
          </button>
          {!editId && (
            <button
              className="btn btn-secondary btn-block"
              disabled={pending}
              onClick={() => {
                router.replace(`/log?id=${saved.id}`);
                setSaved(null);
              }}
            >
              Edit details
            </button>
          )}
          <Link
            href={night ? `/nights/${night}` : "/"}
            aria-disabled={pending}
            onClick={(e) => pending && e.preventDefault()}
            className={`btn btn-secondary btn-block ${pending ? "pointer-events-none opacity-50" : ""}`}
          >
            Done
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="desktop-page log-page flex flex-1 flex-col">
      <Header kicker="Log a drink" />
      <form
        className="flex flex-1 flex-col p-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset className="contents" disabled={busy || pending}>
        {night && !editId && (
          // on phones the night picker is two steps away
          <p className="kicker mb-2">
            Logging to {nightOptions.find((n) => n.id === night)?.name}
          </p>
        )}
        {sel ? (
          <div
            className={`${box} flex items-baseline gap-3 px-3.5 py-3`}
          >
            <span className="mr-auto min-w-0 break-words text-20 font-extrabold tracking-[-0.02em]">
              {sel.name}
            </span>
            <button
              type="button"
              className="btn btn-ghost text-13"
              onClick={() => {
                setSel(null);
                setQuery("");
              }}
            >
              Change
            </button>
          </div>
        ) : (
          <div className="field">
            <label htmlFor="drink">What are you drinking?</label>
            <input
              id="drink"
              className="input"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                // On a full page load autoFocus focuses the field before
                // hydration, so onFocus never fires; typing asks for the list too.
                setDrinksWanted(true);
              }}
              onFocus={() => setDrinksWanted(true)}
              placeholder="Start typing…"
              autoComplete="off"
              autoFocus
            />
            {normalizedQuery && (
              <div
                className={`${list} mt-1`}
              >
                {matches.map((m) => (
                  <button
                    key={m.normalized}
                    type="button"
                    className={`${listItem} text-15`}
                    onClick={() => setSel({ drinkId: m.drinkId, name: m.name })}
                  >
                    {m.name}
                    {m.timesLogged > 0 && (
                      <span className="kicker ml-2">
                        logged {m.timesLogged}×
                      </span>
                    )}
                    {m.isAlcoholic === false && (
                      <span className="kicker ml-2">zero proof</span>
                    )}
                  </button>
                ))}
                {!exactMatch && (
                  <button
                    type="button"
                    className={`${listItem} text-15`}
                    onClick={() => setSel({ drinkId: null, name: query.trim() })}
                  >
                    Log “{query.trim()}” as written
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <BarPicker
          className={shown(0)}
          value={location}
          onChange={(value, id) => {
            setLocation(value);
            setBarId(id);
          }}
          onPickDrink={(name) => {
            // same as typing it: the curated drink when the name matches
            const curated = drinks.data?.find(
              (d) => d.name.toLowerCase() === name.toLowerCase()
            );
            setSel({ drinkId: curated?.id ?? null, name: curated?.name ?? name });
          }}
        />

        {showDetails ? (
          <div className="log-details">
            <div className={`field mt-4${shown(2)}`}>
              <label htmlFor="loggedAt">When</label>
              <input
                id="loggedAt"
                className="input"
                type="datetime-local"
                value={loggedAt}
                onChange={(e) => setLoggedAt(e.target.value)}
                required
              />
            </div>
            <div className={`field mt-3${shown(2)}`}>
              <label htmlFor="note">
                Note · optional · {note.length}/140
              </label>
              <input
                id="note"
                className="input"
                maxLength={140}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className={`field mt-3${shown(1)}`}>
              <label>Recommend it?</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={`btn btn-md !mt-0 flex-1 ${rating === 3 ? "btn-primary" : "btn-secondary"}`}
                  aria-pressed={rating === 3}
                  onClick={() => setRating(rating === 3 ? null : 3)}
                >
                  Yes
                </button>
                <button
                  type="button"
                  className={`btn btn-md !mt-0 flex-1 ${rating === 2 ? "btn-primary" : "btn-secondary"}`}
                  aria-pressed={rating === 2}
                  onClick={() => setRating(rating === 2 ? null : 2)}
                >
                  Meh
                </button>
                <button
                  type="button"
                  className={`btn btn-md !mt-0 flex-1 ${rating === 1 ? "btn-primary" : "btn-secondary"}`}
                  aria-pressed={rating === 1}
                  onClick={() => setRating(rating === 1 ? null : 1)}
                >
                  No
                </button>
              </div>
            </div>
            <div className={`field mt-3${shown(2)}`}>
              <label htmlFor="nightOut">Night out · optional</label>
              <select
                id="nightOut"
                className="input"
                value={nightSel}
                onChange={(e) => setNightSel(e.target.value)}
              >
                <option value="">None</option>
                {nightOptions.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
                <option value="__new__">+ New night out</option>
              </select>
              {nightSel === "__new__" && (
                <div className="mt-2 flex flex-col gap-2">
                  <input
                    className="input"
                    value={newNightName}
                    onChange={(e) => setNewNightName(e.target.value)}
                    placeholder="Name, e.g. Marcus birthday"
                    maxLength={80}
                    required
                  />
                  <input
                    className="input"
                    value={newNightLoc}
                    onChange={(e) => setNewNightLoc(e.target.value)}
                    placeholder="Where · optional"
                  />
                </div>
              )}
            </div>
            <div className={`field mt-3${shown(2)}`}>
              <label htmlFor="photo">
                Photo · optional
                {existingPhotoPath && !removePhoto && !photo && " · attached"}
              </label>
              <input
                id="photo"
                ref={photoInputRef}
                className="hidden"
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  const problem = f ? photoProblem(f) : null;
                  setPhotoError(problem);
                  if (problem) {
                    e.target.value = "";
                    setPhoto(null);
                    return;
                  }
                  setPhoto(f);
                  setRemovePhoto(false);
                }}
              />
              {photoError && (
                <p
                  className="mt-1 text-13 font-semibold text-accent"
                >
                  {photoError}
                </p>
              )}
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className="btn btn-secondary !mt-0 flex-1 gap-2"
                  disabled={busy || pending}
                  onClick={() => setCameraOpen(true)}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M9 4 7 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2-3Z" /><circle cx="12" cy="13" r="4" /></svg>
                  Take photo
                </button>
                <button
                  type="button"
                  className="btn btn-secondary !mt-0 flex-1"
                  disabled={busy || pending}
                  onClick={() => photoInputRef.current?.click()}
                >
                  Photo library
                </button>
              </div>
              {photo && photoPreview && (
                <div className="mt-2 text-13">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                  <img
                    src={photoPreview}
                    alt="Selected photo"
                    className="max-h-80 w-full rounded-md object-cover"
                  />
                  <button type="button" className="btn btn-ghost mt-1 text-13" onClick={() => {
                    setPhoto(null);
                    if (photoInputRef.current) photoInputRef.current.value = "";
                  }}>Remove selected photo</button>
                </div>
              )}
              {existingPhotoPath && !removePhoto && !photo && (
                <button
                  type="button"
                  className="btn btn-ghost mt-1 text-13"
                  onClick={() => setRemovePhoto(true)}
                >
                  Remove current photo
                </button>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-ghost mt-4 self-start text-13 max-lg:!hidden"
            onClick={() => setShowDetails(true)}
          >
            + Add details — time, note, photo
          </button>
        )}

        {/* pinned to the bottom of the screen on phones */}
        <div className="max-lg:sticky max-lg:bottom-0 max-lg:mt-auto max-lg:bg-bg max-lg:pb-4">
        {!editId && (
          <div className="mt-4 flex items-center justify-between lg:hidden">
            <button
              type="button"
              className="btn btn-secondary"
              aria-label="Back"
              disabled={step === 0}
              onClick={() => goTo(step - 1)}
            >
              {"<"}
            </button>
            <span className="kicker">
              {step + 1} / 3 · {["Drink", "Rating", "Extras"][step]}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              aria-label="Next"
              disabled={step === 2 || !sel}
              onClick={() => goTo(step + 1)}
            >
              {">"}
            </button>
          </div>
        )}
        <button
          className="btn btn-primary btn-block mt-6 max-lg:!mt-3"
          disabled={!ready || busy || !userId}
        >
          {editId ? "Save changes" : "Log it"}
        </button>
        </div>
        {editId && (
          <button
            type="button"
            className="btn btn-md btn-block !border-accent !text-accent"
            disabled={busy}
            onClick={() => removeEntry.mutate()}
          >
            Delete entry
          </button>
        )}
        {error && (
          <p
            className="mt-4 text-13 font-semibold text-accent"
          >
            {error}
          </p>
        )}
        </fieldset>
      </form>
      {cameraOpen && !busy && !pending && (
        <CameraDialog
          onClose={() => setCameraOpen(false)}
          onPhoto={(file) => {
            setPhoto(file);
            setPhotoError(null);
            setRemovePhoto(false);
            if (photoInputRef.current) photoInputRef.current.value = "";
          }}
        />
      )}
    </main>
  );
}
