import { act, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import NightsStrip from "@/app/nights-strip";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ api }));

afterEach(() => vi.useRealTimers());

test("tonight's nights are asked for again every 30 seconds", async () => {
  vi.useFakeTimers();
  api.mockResolvedValue([]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NightsStrip />
    </QueryClientProvider>,
  );
  const asked = () => api.mock.calls.filter(([path]) => String(path).startsWith("/night-outs?since=")).length;
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(asked()).toBe(1);
  await act(() => vi.advanceTimersByTimeAsync(29_000));
  expect(asked()).toBe(1);
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(asked()).toBe(2);
});
