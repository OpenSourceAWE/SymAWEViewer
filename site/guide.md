# Using SymAWEViewer from your own software

SymAWEViewer is a window onto a simulation run. Your application decides where the window goes and how large it is, and hands it a run. Everything inside the window is the viewer's: the 3D scene, the camera and its controls, playback and the time cursor, the 2D panels, the overlay and legend, and what a click on the kite inspects. You choose what it shows through its props and how it looks through its settings, never by reaching into it.

Every example on this page is a file the site's own build compiles and serves, so none of them can drift from the component. Each one runs live: open it beside the code.

## Install

The package is not on npm. Install it from a git tag, which builds it on install:

```sh
pnpm add github:OpenSourceAWE/SymAWEViewer#<tag>
```

`react`, `react-dom`, `three`, `@react-three/fiber` and `@react-three/drei` are peer dependencies, so the viewer uses your application's copies rather than bringing its own. A bundle holding two copies of three.js has two `THREE` namespaces, and every `instanceof` check between them fails without an error. Tell your bundler to keep one copy of each; with Vite:

```ts
export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom", "three", "@react-three/fiber", "@react-three/drei"],
  },
});
```

A host that is not React needs none of this: see Hosts that are not React, below.

## A React host

[Run it live.](examples/react.html)

<!-- example: examples/react.tsx -->

**The parent decides how tall the viewer is.** In a parent with a height, as above, the viewer fills it, and panels that do not fit scroll inside the viewer. In a parent without one, the viewer is as tall as its content: the views take 60 % of the window's height, between 320 and 640 px, every panel stands under them, and only the page scrolls. The viewer sets its own height inline, which a `className` cannot override; `style` can.

## Loading a run

There are four ways to hand it a run:

- **By URL**: `src="/runs/flight.arrow"`. The viewer fetches it, and shows an Arrow stream as it downloads.
- **With credentials**: `src` plus `fetchOptions`, which go to that `fetch` unchanged, such as `{ credentials: "include" }` for a cookie session or `{ headers: { Authorization: "Bearer …" } }`.
- **As bytes**: `data`, an `ArrayBuffer` or `Uint8Array` you fetched yourself, for a request your own client makes, such as one behind a token it refreshes. `data` wins over `src`.
- **As a run**: `run`, a `Run` you hold, which may still be growing: see below. `run` wins over both.

[Run it live.](examples/bytes.html)

<!-- example: examples/bytes.tsx -->

Changing `src`, `data` or `run` loads the new run and opens it on `initialView`, or where none is given on what the run opens with: nothing inspected, the default panels and every force toggle off. A `view` the host sets carries over to the new run. Pass the same `data` or `run` while the run is the same: a new one loads it again, back at its opening view. A run that fails to load, decode or verify shows its reason in the window and goes to `onError`.

## A run that is still growing

The viewer shows a run while it is being produced, so a visitor watches the kite fly while the simulation computes. A finished file is the same thing with every frame there at once: there is one viewer and one way it draws a run. A run grows in one of three ways:

- **From a URL**: `src` pointing at an Arrow IPC stream, such as one a server writes record batch by record batch as its simulation steps. The viewer opens once the schema has arrived and appends each batch as it lands. A file in the IPC file format arrives whole, as its footer comes last.
- **From your own loop**: `run`, a `Run` of your structure document, to which you `append` frames. A frame is an object holding each column by name, a number or a list of numbers: `time`, then `X`, `Y` and `Z` with a position per point, and whichever log columns your simulation has, under the names of the [run format](https://github.com/OpenSourceAWE/SymAWEViewer#run-format). `end()` says no more will come.
- **From your own Arrow reader**: `openRun(reader.schema)` makes the run from the stream's schema, and `run.append(batch)` takes each record batch.

[Run it live.](examples/stream.html)

<!-- example: public/examples/stream.html -->

While it grows, the viewer plays from the first frame. Playback holds at the newest frame rather than looping, and while it plays there it moves with each frame that arrives: a slow simulation is watched live, and a fast one plays at real time until you seek to its end. The panels and the scrubber extend, the readout and trail keep up, and the inspector, pinned panels and CSV cover what has arrived. The line colours span the values so far, so a scale widens as larger ones arrive. The camera opens following the kite, or on the first frame where the run has no kite, and "whole flight" frames what has arrived so far. Once the run ends it loops like any other. A live simulation has nothing to play back: `controls.timeline: false` in the settings leaves out the scrubber and the play controls and keeps the cursor on the newest frame.

A frame whose columns, or whose lists' lengths, differ from the first frame's is refused: `append` throws and the run keeps what it had. A stream that breaks off keeps the frames that arrived and goes to `onError`. Appending a frame costs the same however long the run already is.

## Props and callbacks

| Prop | What it does |
| --- | --- |
| `src`, `data`, `run`, `fetchOptions` | The run, as above. |
| `view` | What the viewer shows, set by the host: see The view, below. |
| `initialView` | The view each run opens on, which the viewer then changes itself. |
| `onViewChange(view)` | Called with the whole view at every change, by playback, a seek, the camera or a control: the React example above shows its time in its footer. |
| `onLoad(run)` | Called once a run opens, with its topology and the frames so far: use it for the kite's name or the connectivity hash, and `run.length` and `run.complete` for how far it has come. |
| `onError(error)` | Called when a run fails to load, decode or verify, or breaks off. |
| `settings` | How the viewer looks and which of its controls show: a built-in's name, a settings file's URL, or the settings themselves. See below. |
| `references` | Other runs or bare kite paths to compare against, drawn faded on the same time cursor: see Comparing runs, below. |
| `actions` | Your own buttons, drawn in the viewer's toolbar in its theme. Each gets a `label`, an optional `icon` and an `onClick(view, run)` called with the view and the run: the React example's **mark** button is one. |
| `link` | The run's address, which the "share" dialog gives beside its video, or a function that makes one when it is asked for: see [Sharing a run](./#sharing-a-run). |
| `className`, `style` | On the viewer's outer box. |

The `Run` that `onLoad` gives you is the run the viewer shows. `decodeRun` and `loadRun` give you the same, whole, without a viewer, `streamRun` as it downloads, `run.subscribe` tells you when it grows, and `runQuantities` the quantities its panels draw, for a host that wants a run's numbers. The [README](https://github.com/OpenSourceAWE/SymAWEViewer#readme) explains each prop and lists every export.

## The view

What the viewer shows is one object that survives JSON, so a host can keep it in a URL and open the same view again: "this flight, at 2.3 s, tether segment 3 selected, the force panel open, following the kite".

```json
{
  "time": 2.3,
  "playing": false,
  "speed": 1,
  "camera": { "mode": "follow", "position": [-12.4, -40.1, 13.9], "target": [0, 0, 0] },
  "selection": { "kind": "segment", "name": "3" },
  "panels": [["winch_force"], ["v_app"]],
  "panelsOpen": true,
  "lines": "strain",
  "forces": { "aero": false, "drag": false },
  "hiddenReferences": []
}
```

`time` is in seconds, or the frame number for a run with no `time` column. The camera's `position` and `target` are east, north and up in metres: measured from the kite while it follows the kite, from the origin when it stands free. `selection` is the part the inspector is open on, `panels` the panels under the scene as lists of quantity ids sharing an axis, `lines` what colours the lines, or `null` for their roles, `forces` the force arrow toggles, and `hiddenReferences` the references switched off.

The props work like those of a React input:

- **`initialView`** opens each run on that view, then the viewer changes it as the user plays, seeks, orbits and toggles.
- **`view`** sets it. The viewer shows that view and no other, and the user's changes reach the host through `onViewChange` only, so a host that does not pass them back holds the viewer still.
- **`onViewChange(view)`** hears the whole view at every change, but not when a run opens: a host keeping the view in its address keeps the one it opened on until the first change.

Either takes part of a view: `{ time: 2.3 }` opens at 2.3 s and takes the rest from what the run opens with. A view taken from one run opens on another: its time goes to the nearest frame, and whatever that run cannot show, such as a panel of a column it lacks or a part it does not name, is dropped with a warning on the console rather than refused.

```tsx
const [view, setView] = useState(() => JSON.parse(decodeURIComponent(location.hash.slice(1)) || "{}"));
useEffect(() => history.replaceState(null, "", `#${encodeURIComponent(JSON.stringify(view))}`), [view]);
<SymAWEViewer src={run} view={view} onViewChange={setView} />;
```

## Comparing runs

`references` draws other runs, or kite paths alone, beside the run: an optimiser's ideal cycle, the flight log a simulation should reproduce, the previous run. Each is named in the legend, where a click hides or shows it, and drawn on the run's time cursor where their times overlap: its whole kite path, its structure faded at the cursor's time, or a marker at its kite for a path alone. Where a reference run has a panel's quantities, the panel draws them dashed in its colour.

```tsx
const optimum = { times: [0, 0.1, 0.2 /* … */], positions: [0, 0, 150, 1, 0, 150 /* x, y, z per time [m] */] };
<SymAWEViewer
  src="/runs/today.arrow"
  references={[
    { name: "yesterday", src: "/runs/yesterday.arrow" },
    { name: "measured", data: logBytes },
    { name: "optimum", path: optimum },
  ]}
/>;
```

A reference is fetched or decoded once: handing the same `src`, `data` or `path` again draws it at once. Times are compared as given, so shift a reference that started at another time before handing it over. One that fails to load, has a path whose lengths do not match, or repeats a name goes to `onError`, and the others are drawn.

A run logging `winch_force` and `v_reelout` also gets pumping power, the force times the reel-out speed summed over the winches, as a panel the run opens on and in the readout, with the average over each complete pumping cycle and a line on every panel where a cycle begins.

## Settings

Everything about the viewer's look, and which of its controls it shows, is one settings object, in YAML or JSON: the scene, ground, grid and fog, the line widths, the colours of the structure, the forces and the panels, the fonts, and switches for play, follow and whole flight, reset view, the line colours and force toggles, the inspector, the legend, the readout, the view of the kite in its own frame, CSV and the panels a run opens on. symawe.com's look is the default. `settings` takes one of three things:

- **A built-in, by name**: `"symawe"`, the default, or `"dark"`. The three.js example below uses `"dark"` to sit beside a dark scene.
- **A file, by URL**: the plain page below loads this one, which widens the grid and hides the panels.
- **The settings themselves**: the React example above passes `{ controls: { csv: false } }` to drop the CSV button.

<!-- example: public/examples/settings.yml -->

A file sets only what differs from the default; [`settings/symawe.yml`](https://github.com/OpenSourceAWE/SymAWEViewer/blob/main/settings/symawe.yml) sets every field, with its meaning, unit and allowed values. A field the schema does not know, or a value it does not allow, is refused by name: the viewer shows the message in place of the run and passes it to `onError`. The viewer names its font, IBM Plex Mono, but loads none: load it on your page, or it falls back to the system's monospace.

## Where a run comes from

A run is the `.arrow` log [SymbolicAWEModels](https://github.com/OpenSourceAWE/SymbolicAWEModels.jl) writes for a simulation:

```julia
save_log(logger, sys_struct, "flight"; path = "runs")   # writes runs/flight.arrow
```

It is one uncompressed Arrow IPC file. Its columns hold one row per frame, with `X`, `Y` and `Z` the world-frame position of every point. Its schema metadata holds, under the key `topology`, the kite's structure as an [awesIO structure document](https://github.com/1-Bart-1/awesIO): its points, segments, tethers, winches, bodies, tubes and canopy, which is what the viewer draws the frames on. The viewer reads that document against the awesIO schema it vendors, and refuses a file whose structure does not hash to the connectivity hash it carries, or that is compressed. The [README](https://github.com/OpenSourceAWE/SymAWEViewer#run-format) gives the format in full.

## Hosts that are not React

`mount` puts a viewer into any element and takes the same props as the component. It returns `update`, which replaces the props, and `unmount`, which removes the viewer and frees its canvas.

The standalone build is the whole viewer in one ES module, React and three.js included, so a page that loads it bundles nothing and installs nothing. The site serves the build of `main` as [`symawe-viewer.js`](symawe-viewer.js); an install from a git tag has the tagged build at `dist/standalone.js`, which a host imports as `@symawe/viewer/standalone`.

### A plain HTML page

[Run it live.](examples/plain.html)

<!-- example: public/examples/plain.html -->

### A three.js application

The viewer draws in its own canvas, so it sits beside your scene or over it, never inside it. [Run it live.](examples/three.html)

<!-- example: examples/three.ts -->

The standalone build carries its own three.js, separate from yours. The two never share an object, so the only sign of it is three.js warning once on the console that it was loaded twice. A host that already bundles React and dedupes three.js imports `mount` from `@symawe/viewer` instead, and loads three.js once.

## The boundary

The viewer owns everything inside its box. It opens the camera on the whole flight, follows the kite, orbits, pans and zooms towards the pointer, returns to where it started, plays the run, inspects what is clicked and draws its own panels, legend and error. Of that state, what it shows is the view: `view` and `initialView` set it and `onViewChange` reports it. Nothing else reaches the host and no other prop sets it.

The host owns everything outside: where the box goes and how large it is, which run it shows and in which settings, and the page around it. A button of the host's goes into the viewer's toolbar through `actions`, drawn in the viewer's theme, rather than over the scene. Software that builds something other than a run viewer can put `Structure`, the kite alone as a `@react-three/fiber` object, into a `Canvas` of its own.
