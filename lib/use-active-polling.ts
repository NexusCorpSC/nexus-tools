"use client";

import { useEffect, useRef } from "react";
import { pollWhileActive } from "@/lib/poll-while-active";

/**
 * Calls `refresh` every `everyMs`, for as long as somebody is there to read
 * the page. See `pollWhileActive`. Nothing is read on mount: a page that needs
 * it calls `refresh` itself.
 */
export function useActivePolling(refresh: () => unknown, everyMs: number) {
  // The latest closure, so a re-render does not restart the clock.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(
    () => pollWhileActive(() => void refreshRef.current(), everyMs),
    [everyMs],
  );
}
