"use client";

import { useMutation } from "@tanstack/react-query";

/** Native share sheet with the server-rendered card; falls back to opening the image. */
export default function ShareRecap({ year = false }: { year?: boolean }) {
  const src = year ? "/recap/image?period=year" : "/recap/image";
  const share = useMutation({
    mutationFn: async () => {
      const blob = await (await fetch(src)).blob();
      const file = new File([blob], "nomikai-recap.png", {
        type: blob.type || "image/png",
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: year ? "My Nomikai year" : "My Nomikai week" });
      } else {
        window.open(src, "_blank");
      }
    },
  });
  return (
    <button
      className="btn btn-primary btn-block mt-5"
      disabled={share.isPending}
      onClick={() => share.mutate()}
    >
      {share.isPending ? "Preparing…" : year ? "Share this year's card" : "Share this week's card"}
    </button>
  );
}
