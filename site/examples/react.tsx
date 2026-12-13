import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SymAWEViewer, type Run, type ViewerView } from "@symawe/viewer";

/** One line on what the viewer showed when "mark" was pressed. */
function describe({ time, selection }: ViewerView): string {
  const when = `t = ${time.toFixed(2)} s`;
  return selection ? `${when}, ${selection.kind} ${selection.name}` : when;
}

function App() {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewerView | null>(null);
  const [marks, setMarks] = useState<string[]>([]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
      {/* The viewer fills its parent: the parent is what gets a size. */}
      <div style={{ flex: 1, minHeight: 0 }}>
        <SymAWEViewer
          src="../runs/v3_psm_sim.arrow"
          settings={{ controls: { csv: false } }}
          actions={[{ label: "mark", onClick: (shown) => setMarks([...marks, describe(shown)]) }]}
          onLoad={setRun}
          onViewChange={setView}
          onError={(failure) => setError(failure.message)}
        />
      </div>
      <footer style={{ padding: "0.5rem", font: "13px system-ui", color: "#353b5c" }}>
        {error ??
          (run ? `${run.topology.metadata.name}${view ? `, ${describe(view)}` : ""}` : "…")}
        {marks.map((mark, press) => (
          <div key={press}>marked {mark}</div>
        ))}
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
