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
          src="../runs/v3_psm_sim.arrow"
          onLoad={setRun}
          onFrameChange={setFrame}
          onError={(failure) => setError(failure.message)}
        />
      </div>
      <footer style={{ padding: "0.5rem", font: "13px system-ui", color: "#c8ccd4" }}>
        {error ??
          (run
            ? `${run.topology.metadata.name}, frame ${frame + 1} of ${run.frames.length}`
            : "…")}
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
