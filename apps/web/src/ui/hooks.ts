import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { IsoDate } from "@ima/core";
import { localIsoDate } from "../lib/dates.ts";

/** Sets the browser tab title for a page. */
export function useTitle(title: string | null): void {
  useEffect(() => {
    document.title = title === null ? "IMA Rulebook" : `${title} | IMA Rulebook`;
  }, [title]);
}

/** Today's local date, read once when the page mounts. */
export function useToday(): IsoDate {
  const [today] = useState(() => localIsoDate(new Date()));
  return today;
}

/** The content width of an element, kept current as it resizes. */
export function useElementWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
