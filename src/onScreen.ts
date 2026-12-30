import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A ref to an element, and a function giving back what it is called with while that element
 * is on the screen and not `covered`, else what it last gave back, which React then leaves as
 * it stands. The element counts as on the screen until the browser says otherwise.
 */
export function useStillOffScreen<Observed extends Element>(covered = false) {
  const element = useRef<Observed>(null);
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) =>
      setOnScreen(entries[entries.length - 1].isIntersecting),
    );
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, []);
  const shown = useRef<ReactNode>(null);
  const still = (latest: ReactNode) => {
    if (onScreen && !covered) shown.current = latest;
    return shown.current;
  };
  return [element, still] as const;
}
