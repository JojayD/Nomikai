"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, json } from "@/lib/api";
import Header from "../../ui/header";

// A night starts the moment it is created; friends are invited on its page.
export default function NewNightPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");

  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>("/night-outs", {
        method: "POST",
        ...json({ name: name.trim(), location: place.trim() || null }),
      }),
    onSuccess: ({ id }) => {
      queryClient.invalidateQueries({ queryKey: ["night-outs"] });
      router.push(`/nights/${id}`);
    },
  });

  return (
    <main className="desktop-page night-page flex flex-1 flex-col">
      <Header kicker="Night out" />
      <form
        className="px-4 py-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !create.isPending) create.mutate();
        }}
      >
        <h2 className="text-26 tracking-[-0.03em]">Start a night out</h2>
        <p className="mt-1 text-13 opacity-70">
          It starts now and closes by itself in 8 hours. Invite friends next.
        </p>
        <div className="field mt-4">
          <label htmlFor="nightName">Name</label>
          <input
            id="nightName"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Marcus birthday"
            maxLength={80}
            required
          />
        </div>
        <div className="field mt-3">
          <label htmlFor="nightPlace">Where · optional</label>
          <input
            id="nightPlace"
            className="input"
            value={place}
            onChange={(e) => setPlace(e.target.value)}
          />
        </div>
        {create.error && (
          <p role="alert" className="mt-3 text-13 font-semibold text-accent">
            {create.error.message}
          </p>
        )}
        <button
          className="btn btn-primary btn-block mt-6"
          disabled={!name.trim() || create.isPending}
        >
          {create.isPending ? "Starting…" : "Start night"}
        </button>
      </form>
    </main>
  );
}
