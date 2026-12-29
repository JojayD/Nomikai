// Line icons for the landing page: a 24px grid, round caps, currentColor.
const PATHS = {
  medal: (
    <>
      <circle cx="12" cy="15" r="5.5" />
      <path d="M9.2 10.3 6.5 3h3.8L12 6.6 13.7 3h3.8l-2.7 7.3" />
    </>
  ),
  glass: <path d="M7 3h10l-1.2 18H8.2zM7.5 9h9" />,
  night: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5zM17 3v4M15 5h4" />,
  board: <path d="M3 20h18M4.5 20v-7h5v7M9.5 20V5h5v15M14.5 20V10h5v10" />,
  pin: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  recap: (
    <>
      <rect x="4" y="5" width="16" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M4 10h16M9 17v-2M12 17v-4M15 17v-3" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({
  name,
  size = 24,
  strokeWidth = 1.6,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  );
}
