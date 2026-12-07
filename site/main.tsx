/// <reference types="vite/client" />
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { marked } from "marked";
import { SymAWEViewer } from "../src";
import readme from "../README.md?raw";

declare const RUN_NAMES: string[];

const PLAYBACK_FPS = 30;

/** The README sections titled `titles`, rendered as HTML. */
function readmeSections(...titles: string[]): string {
  const sections = readme.split(/^(?=## )/m);
  const wanted = sections.filter((section) =>
    titles.some((title) => section.startsWith(`## ${title}\n`)),
  );
  return marked.parse(wanted.join("\n"), { async: false });
}

const DOCS = readmeSections("Use", "What it draws");

function runFromLocation(): string {
  const asked = new URLSearchParams(location.search).get("run");
  return asked && RUN_NAMES.includes(asked) ? asked : RUN_NAMES[0];
}

interface FramesProps {
  count: number;
  frame: number;
  onFrame: (frame: number) => void;
}

/** A play button and a slider over a run's frames. */
function Frames({ count, frame, onFrame }: FramesProps) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => onFrame((frame + 1) % count), 1000 / PLAYBACK_FPS);
    return () => clearTimeout(timer);
  }, [playing, frame, count, onFrame]);

  return (
    <div className="frames">
      <button onClick={() => setPlaying(!playing)}>{playing ? "pause" : "play"}</button>
      <input
        type="range"
        min={0}
        max={count - 1}
        value={frame}
        onChange={(event) => onFrame(Number(event.target.value))}
      />
      <span>
        frame {frame + 1} / {count}
      </span>
    </div>
  );
}

function Page() {
  const [run, setRun] = useState(runFromLocation);
  const [frameCount, setFrameCount] = useState(0);
  const [frame, setFrame] = useState(0);

  const choose = (name: string) => {
    history.replaceState(null, "", `?run=${name}`);
    setRun(name);
    setFrame(0);
    setFrameCount(0);
  };

  return (
    <main>
      <header>
        <h1>SymAWEViewer</h1>
        <p>
          A React component that draws airborne wind energy simulation runs in the
          browser. Below it runs live on a fixture of{" "}
          <a href="https://github.com/OpenSourceAWE/SymAWEViewer">the repository</a>:
          drag to orbit, scroll to zoom, click a point to highlight its body and
          again for its stations.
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
        <SymAWEViewer
          src={`runs/${run}.arrow`}
          frame={frame}
          onLoad={(loaded) => setFrameCount(loaded.frames.length)}
        />
      </div>
      {frameCount > 1 && <Frames count={frameCount} frame={frame} onFrame={setFrame} />}
      <article dangerouslySetInnerHTML={{ __html: DOCS }} />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
