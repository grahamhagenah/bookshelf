import { useEffect, useState } from "react";
import { useNavigation } from "react-router";

// A thin bar across the top while the next page is on its way. Open
// Library can keep a book's page waiting for seconds, and a tap that
// seems to do nothing gets tapped again. Quick pages never show it: it
// waits a moment before appearing.
const DELAY_MS = 150;

export default function LoadingBar() {
  const busy = useNavigation().state !== "idle";
  const [phase, setPhase] = useState<"hidden" | "growing" | "done">("hidden");

  useEffect(() => {
    if (busy) {
      const timer = setTimeout(() => setPhase("growing"), DELAY_MS);
      return () => clearTimeout(timer);
    }
    // Finished: run to the end, then fade away
    setPhase((current) => (current === "growing" ? "done" : "hidden"));
    const timer = setTimeout(() => setPhase("hidden"), 400);
    return () => clearTimeout(timer);
  }, [busy]);

  // Starts empty, then creeps toward the end without reaching it; slower
  // the further it gets, so a long wait still looks like progress
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (phase !== "growing") return;
    setWidth(0);
    const frame = requestAnimationFrame(() => setWidth(90));
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  if (phase === "hidden") return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading"
      aria-busy={phase === "growing"}
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5"
    >
      <div
        className="h-full bg-forest-600 dark:bg-forest-400"
        style={{
          width: phase === "done" ? "100%" : `${width}%`,
          opacity: phase === "done" ? 0 : 1,
          transition:
            phase === "done"
              ? "width 150ms ease-out, opacity 250ms ease-in 150ms"
              : "width 10s cubic-bezier(0.1, 0.7, 0.2, 1)",
        }}
      />
    </div>
  );
}
