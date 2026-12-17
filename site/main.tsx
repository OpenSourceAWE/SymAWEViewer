/// <reference types="vite/client" />
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { SymAWEViewer, type PartialView } from "../src";
import { renderMarkdown } from "./markdown";
import viewer from "./viewer.md?raw";

declare const RUN_NAMES: string[];

const DOCS = renderMarkdown(viewer);

function runFromLocation(): string {
  const asked = new URLSearchParams(location.search).get("run");
  return asked && RUN_NAMES.includes(asked) ? asked : RUN_NAMES[0];
}

/** The view the page's address asks for, as JSON; none where it asks for none or is cut off. */
function viewFromLocation(): PartialView | undefined {
  const asked = new URLSearchParams(location.search).get("view");
  if (!asked) return undefined;
  try {
    return JSON.parse(asked);
  } catch (error) {
    console.warn(`the address asks for a view that is not JSON: ${error}`);
    return undefined;
  }
}

function Page() {
  const [run, setRun] = useState(runFromLocation);
  const [view, setView] = useState(viewFromLocation);

  const choose = (name: string) => {
    history.replaceState(null, "", `?run=${name}`);
    setRun(name);
    setView(undefined);
  };

  return (
    <main>
      <header>
        <h1>SymAWEViewer</h1>
        <p>
          A React component that draws airborne wind energy simulation runs in the
          browser. Below it runs live on the fixtures of{" "}
          <a href="https://github.com/OpenSourceAWE/SymAWEViewer">the repository</a>, a
          3 s flight of the V3 kite and two of its structures: drag to orbit, scroll to
          zoom, click a part to inspect it.
        </p>
        <p>
          To put it in your own application, React or not, read{" "}
          <a href="guide.html">using SymAWEViewer from your own software</a>.
        </p>
        <label>
          run{" "}
          <select value={run} onChange={(event) => choose(event.target.value)}>
            {RUN_NAMES.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </header>
      <div className="viewer">
        <SymAWEViewer src={`runs/${run}.arrow`} initialView={view} />
      </div>
      <article dangerouslySetInnerHTML={{ __html: DOCS }} />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
