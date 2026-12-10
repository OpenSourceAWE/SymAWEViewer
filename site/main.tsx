/// <reference types="vite/client" />
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { marked } from "marked";
import { SymAWEViewer } from "../src";
import readme from "../README.md?raw";

declare const RUN_NAMES: string[];

/** The README sections titled `titles`, rendered as HTML. */
function readmeSections(...titles: string[]): string {
  const sections = readme.split(/^(?=## )/m);
  const wanted = sections.filter((section) =>
    titles.some((title) => section.startsWith(`## ${title}\n`)),
  );
  return marked.parse(wanted.join("\n"), { async: false });
}

const DOCS = readmeSections(
  "Use",
  "What it draws",
  "Playing a run",
  "Time and panels",
  "Comparing runs",
  "Forces",
  "Inspecting a part",
);

function runFromLocation(): string {
  const asked = new URLSearchParams(location.search).get("run");
  return asked && RUN_NAMES.includes(asked) ? asked : RUN_NAMES[0];
}

function Page() {
  const [run, setRun] = useState(runFromLocation);

  const choose = (name: string) => {
    history.replaceState(null, "", `?run=${name}`);
    setRun(name);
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
        <SymAWEViewer src={`runs/${run}.arrow`} />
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
