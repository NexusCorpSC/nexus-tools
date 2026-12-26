/**
 * A periodic read that stops when nobody is reading.
 *
 * Every read runs a server function, and a tab forgotten in the background
 * asks as often as one being looked at. So the clock stops as soon as the tab
 * is hidden, and after `IDLE_AFTER_MS` without a gesture on a visible one. It
 * starts again when the reader comes back, with a read at once if the last one
 * is older than the period.
 */

/** Without a gesture for this long, the page is taken for abandoned. */
export const IDLE_AFTER_MS = 10 * 60_000;

const GESTURES = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchstart",
] as const;

/** Starts the reads, the first one a period from now. Returns the stop. */
export function pollWhileActive(read: () => void, everyMs: number): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastGesture = Date.now();
  let lastRead = Date.now();

  function pause() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function readNow() {
    lastRead = Date.now();
    read();
  }

  function tick() {
    if (Date.now() - lastGesture >= IDLE_AFTER_MS) pause();
    else readNow();
  }

  function resume() {
    if (timer || document.visibilityState !== "visible") return;
    timer = setInterval(tick, everyMs);
    if (Date.now() - lastRead >= everyMs) readNow();
  }

  function onGesture() {
    lastGesture = Date.now();
    resume();
  }

  function onVisibility() {
    // Coming back to the tab is a gesture in itself.
    if (document.visibilityState === "visible") onGesture();
    else pause();
  }

  resume();
  document.addEventListener("visibilitychange", onVisibility);
  for (const gesture of GESTURES) {
    window.addEventListener(gesture, onGesture, { passive: true });
  }

  return () => {
    pause();
    document.removeEventListener("visibilitychange", onVisibility);
    for (const gesture of GESTURES) {
      window.removeEventListener(gesture, onGesture);
    }
  };
}
