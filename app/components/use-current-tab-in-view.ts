import { useLayoutEffect, useRef } from "react";

// A row of tabs that scrolls sideways on a narrow screen starts back at
// its left end on each page, hiding the current tab when it's far along
// (Trends, say). This brings the current one into the middle of the row,
// before it's painted, without scrolling the page itself.
export function useCurrentTabInView<Element extends HTMLElement>(key: unknown) {
  const ref = useRef<Element>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    const left = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    row.scrollLeft = Math.max(0, Math.min(left, row.scrollWidth - row.clientWidth));
  }, [key]);
  return ref;
}
