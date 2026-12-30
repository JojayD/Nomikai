"use client";

import { usePathname, useRouter } from "next/navigation";

/** The phone's back button: the installed app has no browser toolbar to offer one. */
export default function BackButton() {
  const pathname = usePathname();
  const router = useRouter();
  if (pathname === "/") return null;
  return (
    <button
      type="button"
      aria-label="Back"
      className="back-btn"
      // ponytail: history.length also counts pages from before the visitor arrived,
      // so back can leave the site, as the browser's own would. Track in-app
      // navigations if that ever matters.
      onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
    >
      <svg
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m15 5-7 7 7 7" />
      </svg>
    </button>
  );
}
