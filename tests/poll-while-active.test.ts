import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_AFTER_MS, pollWhileActive } from "@/lib/poll-while-active";

const EVERY = 30_000;

describe("pollWhileActive", () => {
  let page: EventTarget & { visibilityState: string };
  let view: EventTarget;
  let read: ReturnType<typeof vi.fn<() => void>>;
  let stop: () => void;

  function show(visibilityState: "visible" | "hidden") {
    page.visibilityState = visibilityState;
    page.dispatchEvent(new Event("visibilitychange"));
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    view = new EventTarget();
    vi.stubGlobal("document", page);
    vi.stubGlobal("window", view);
    read = vi.fn<() => void>();
    stop = pollWhileActive(read, EVERY);
  });

  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("lit à chaque période tant que l'onglet est visible", () => {
    vi.advanceTimersByTime(3 * EVERY);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("s'arrête dans un onglet caché et relit au retour", () => {
    show("hidden");
    vi.advanceTimersByTime(60 * 60_000);
    expect(read).not.toHaveBeenCalled();

    show("visible");
    expect(read).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(EVERY);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("ne relit pas pour un aller-retour plus court que la période", () => {
    show("hidden");
    vi.advanceTimersByTime(EVERY / 2);
    show("visible");
    expect(read).not.toHaveBeenCalled();
  });

  it("s'arrête après dix minutes sans geste et reprend au premier", () => {
    vi.advanceTimersByTime(IDLE_AFTER_MS);
    const before = read.mock.calls.length;
    vi.advanceTimersByTime(60 * 60_000);
    expect(read).toHaveBeenCalledTimes(before);

    view.dispatchEvent(new Event("pointermove"));
    expect(read).toHaveBeenCalledTimes(before + 1);
    view.dispatchEvent(new Event("pointermove"));
    expect(read).toHaveBeenCalledTimes(before + 1);
  });

  it("n'écoute plus rien une fois arrêté", () => {
    stop();
    view.dispatchEvent(new Event("keydown"));
    show("visible");
    vi.advanceTimersByTime(IDLE_AFTER_MS);
    expect(read).not.toHaveBeenCalled();
  });
});
