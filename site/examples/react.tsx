import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SymAWEViewer, type Run, type ViewerState } from "@symawe/viewer";

/** One line on where the viewer stood when "mark" was pressed. */
function describe({ time, frame, selection }: ViewerState): string {
  const when = time === null ? `frame ${frame + 1}` : `t = ${time.toFixed(2)} s`;
  return selection ? `${when}, ${selection.kind} ${selection.name}` : when;
}

function App() {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState(0);
  const [marks, setMarks] = useState<string[]>([]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
      {/* The viewer fills its parent: the parent is what gets a size. */}
      <div style={{ flex: 1, minHeight: 0 }}>
        <SymAWEViewer
          src="../runs/v3_psm_sim.arrow"
          settings={{ controls: { csv: false } }}
          actions={[{ label: "mark", onClick: (state) => setMarks([...marks, describe(state)]) }]}
          onLoad={setRun}
          onFrameChange={setFrame}
          onError={(failure) => setError(failure.message)}
        />
      </div>
      <footer style={{ padding: "0.5rem", font: "13px system-ui", color: "#353b5c" }}>
        {error ??
          (run
            ? `${run.topology.metadata.name}, frame ${frame + 1} of ${run.frames.length}`
            : "…")}
        {marks.map((mark) => (
          <div key={mark}>marked {mark}</div>
        ))}
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
