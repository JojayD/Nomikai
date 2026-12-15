import { useSyncExternalStore } from "react";

// The server's and the browser's Intl answers can differ (another ICU version,
// another zone), and rendering both breaks hydration. Both hooks give a fixed
// answer on the server and while hydrating, and the browser's own after that.
const noZones: string[] = [];
let zones: string[] | undefined;
const browserZones = () =>
  (zones ??=
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : noZones);
const serverZones = () => noZones;
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => "UTC";
const subscribeNever = () => () => {};

/** The zones to offer in a picker; just `fallback` until the browser's list is known. */
export function useTimezones(fallback: string) {
  const listed = useSyncExternalStore(subscribeNever, browserZones, serverZones);
  return listed.length ? listed : [fallback];
}

/** The device's zone; "UTC" on the server and while hydrating. */
export function useBrowserTimezone() {
  return useSyncExternalStore(subscribeNever, browserZone, serverZone);
}
