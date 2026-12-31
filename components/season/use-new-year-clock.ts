"use client";

import { useEffect, useState } from "react";
import { newYearClock, type NewYearClock } from "@/lib/new-year";

/**
 * Les cadrans à l'heure du visiteur. Le premier rendu reprend l'heure du
 * serveur en UTC, pour être le même des deux côtés ; la suite vient de
 * l'horloge du navigateur, chaque seconde jusqu'à minuit.
 */
export function useNewYearClock(serverNow: number): NewYearClock {
  const [clock, setClock] = useState(() => newYearClock(serverNow, 0));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const now = Date.now();
      const next = newYearClock(now, new Date(now).getTimezoneOffset());
      setClock(next);
      // Calé sur la seconde ; plus rien à compter une fois l'année commencée.
      if (!next.begun) timer = setTimeout(tick, 1000 - (now % 1000));
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, []);

  return clock;
}
