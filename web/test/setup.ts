import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};

// jsdom has no matchMedia; the landing carousel asks it about reduced motion.
window.matchMedia = () => ({ matches: false }) as MediaQueryList;

// jsdom has no object URLs; the log form previews a chosen photo through one.
URL.createObjectURL = () => "blob:preview";
URL.revokeObjectURL = () => {};
