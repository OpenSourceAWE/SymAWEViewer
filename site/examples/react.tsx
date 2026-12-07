import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SymAWEViewer, type Run } from "@symawe/viewer";

function App() {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState(0);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
      {/* The viewer fills its parent: the parent is what gets a size. */}
      <div style={{ flex: 1, minHeight: 0 }}>
        <SymAWEViewer
          src="../runs/v3_beam_structure.arrow"
          frame={frame}
          onLoad={setRun}
          onError={(failure) => setError(failure.message)}
        />
      </div>
      <footer style={{ padding: "0.5rem", font: "13px system-ui", color: "#c8ccd4" }}>
        {error ?? (run ? `${run.topology.metadata.name}, ${run.frames.length} frames` : "…")}
        {run && run.frames.length > 1 && (
          <input
            type="range"
            min={0}
            max={run.frames.length - 1}
            value={frame}
            onChange={(event) => setFrame(Number(event.target.value))}
          />
        )}
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
