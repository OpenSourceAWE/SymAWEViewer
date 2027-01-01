/// <reference types="vite/client" />
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { marked } from "marked";
import { SymAWEViewer, type PartialView } from "../src";
import readme from "../README.md?raw";

declare const RUN_NAMES: string[];

/** The README sections titled `titles`, rendered as HTML. */
function readmeSections(...titles: string[]): string {
  const sections = readme.split(/^(?=## )/m);
  const wanted = titles.map((title) => {
    const section = sections.find((candidate) => candidate.startsWith(`## ${title}\n`));
    if (!section) throw new Error(`README.md has no section titled "${title}"`);
    return section;
  });
  return marked
    .parse(wanted.join("\n"), { async: false })
    .replace(/<h(\d)>(.*?)<\/h\1>/g, (_, level: string, title: string) => {
      const id = title.toLowerCase().replaceAll(" ", "-");
      return `<h${level} id="${id}">${title}</h${level}>`;
    });
}

const DOCS = readmeSections(
  "Use",
  "Settings",
  "The view",
  "What it draws",
  "Line colours and forces",
  "Time and panels",
  "Comparing runs",
  "Inspecting a part",
  "Playing a run",
  "Sharing a run",
);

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
        <SymAWEViewer src={`runs/${run}.arrow`} initialView={view} link={location.href} />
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
