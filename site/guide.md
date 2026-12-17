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
- **From your own loop**: `run`, a `Run` of your structure document, to which you `append` frames. A frame is an object holding each column by name, a number or a list of numbers: `time`, then `X`, `Y` and `Z` with a position per point, and whichever log columns your simulation has, under the names of the [run format](#run-format). `end()` says no more will come.
- **From your own Arrow reader**: `openRun(reader.schema)` makes the run from the stream's schema, and `run.append(batch)` takes each record batch.

[Run it live.](examples/stream.html)

<!-- example: public/examples/stream.html -->

While it grows, the viewer plays from the first frame. Playback holds at the newest frame rather than looping, and while it plays there it moves with each frame that arrives: a slow simulation is watched live, and a fast one plays at real time until you seek to its end. The panels and the scrubber extend, the readout and trail keep up, and the inspector, pinned panels and CSV cover what has arrived. The line colours span the values so far, so a scale widens as larger ones arrive. The camera opens following the kite, or on the first frame where the run has no kite, and "whole flight" frames what has arrived so far. Once the run ends it loops like any other.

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
| `actions` | Your own buttons, drawn in the viewer's toolbar in its theme. Each gets a `label`, an optional `icon` as SVG path data in a 24 × 24 box, and an `onClick(view, run)` called with the view and the run: the React example's **mark** button is one. In a viewer narrower than 720 px a button with an icon shows the icon alone, its label as its tooltip. |
| `className`, `style` | On the viewer's outer box. |

The `Run` that `onLoad` gives you is the run the viewer shows. `decodeRun` and `loadRun` give you the same, whole, without a viewer, `streamRun` as it downloads, `run.subscribe` tells you when it grows, and `runQuantities` the quantities its panels draw, for a host that wants a run's numbers. [Exports](#exports), below, lists every export.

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

`time` is in seconds, or the frame number for a run with no `time` column. The camera's `position` and `target` are east, north and up in metres: measured from the kite while it follows the kite, from the origin when it stands free. `speed` is one of `SPEEDS`, negative playing backwards. `selection` is the part the inspector is open on, as `{ kind, name }` or `null`, `panels` the panels under the scene as lists of quantity ids sharing an axis, `lines` what colours the lines, or `null` for their roles, `forces` the force arrow toggles, and `hiddenReferences` the references switched off.

The props work like those of a React input:

- **`initialView`** opens each run on that view, then the viewer changes it as the user plays, seeks, orbits and toggles.
- **`view`** sets it. The viewer shows that view and no other, and the user's changes reach the host through `onViewChange` only, so a host that does not pass them back holds the viewer still.
- **`onViewChange(view)`** hears the whole view at every change, but not when a run opens: a host keeping the view in its address keeps the one it opened on until the first change.

Either takes part of a view: `{ time: 2.3 }` opens at 2.3 s and takes the rest from what the run opens with. A view taken from one run opens on another: its time goes to the nearest frame, and whatever that run cannot show, such as a panel of a column it lacks or a part it does not name, is dropped with a warning on the console rather than refused. On a run that is still growing, `initialView` is read again as it grows, until the user changes that field.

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

A `src` loads with the run's `fetchOptions`, and a `path` gives the kite's position as flat `[x, y, z, …]` east, north and up [m] at each of its ascending `times` [s]. The settings' `theme.references` sets their colours in order, their path width, how far a structure fades, and whether a run's structure is drawn at all. A reference is fetched or decoded once: handing the same `src`, `data` or `path` again draws it at once. Times are compared as given, so shift a reference that started at another time before handing it over. One that fails to load, has a path whose lengths do not match, or repeats a name goes to `onError`, and the others are drawn.

A run logging `winch_force` and `v_reelout` also gets pumping power, the force times the reel-out speed summed over the winches, as a panel the run opens on and in the readout, with the average over each complete pumping cycle and a line on every panel where a cycle begins.

## Comparing a sweep

`SweepView` compares the runs of a sweep. Hand it the points, each the parameter values a run was made at and that run, already loaded: it reads no manifest and fetches nothing.

```tsx
import { loadRun, SweepView } from "@symawe/viewer";

const points = await Promise.all(
  manifest.map(async ({ parameters, src }) => ({ parameters, run: await loadRun(src) })),
);
<SweepView points={points} onOpen={(point, i) => open(manifest[i].src)} />;
```

It draws one panel per parameter that differs between points, plotting the chosen quantity at the last frame of each run against that parameter. Where more than one parameter varies, a panel draws one curve for each combination of the others' values, named in its legend: a grid of wind speeds and depower settings gives a curve per depower against wind speed, and a curve per wind speed against depower. The list above the panels offers every quantity of `runQuantities` that some run has a value of at its last frame, and a run without one leaves a gap. A cycle's average power ends with its cycle, so it is not among them. Hover a marker to read its parameters and value, and click it to have `onOpen` called with that point and its index.

## Settings

Everything about the viewer's look, and which of its controls it shows, is one settings object, in YAML or JSON: the scene, ground, grid and fog, the line widths, the colours of the structure, the forces and the panels, the fonts, and switches for play, follow and whole flight, reset view, the line colours and force toggles, the inspector, the legend, the readout, the view of the kite in its own frame, CSV and the panels a run opens on. symawe.com's look is the default. `settings` takes one of three things:

- **A built-in, by name**: `"symawe"`, the default, with a paper ground under a pale sky, ink lines and flat colours, or `"dark"`, light lines lit from above over a near-black scene. The three.js example below uses `"dark"` to sit beside a dark scene.
- **A file, by URL**: the plain page below loads this one, which widens the grid and hides the panels.
- **The settings themselves**: the React example above passes `{ controls: { csv: false } }` to drop the CSV button.

<!-- example: public/examples/settings.yml -->

A file sets only what differs from the default; [`settings/symawe.yml`](https://github.com/OpenSourceAWE/SymAWEViewer/blob/main/settings/symawe.yml) sets every field, with its meaning, unit and allowed values. A field the schema does not know, or a value it does not allow, is refused by name: the viewer shows the message in place of the run and passes it to `onError`. The viewer names its font, IBM Plex Mono, but loads none: load it on your page, or it falls back to the system's monospace.

## Where a run comes from

A run is the `.arrow` log [SymbolicAWEModels](https://github.com/OpenSourceAWE/SymbolicAWEModels.jl) writes for a simulation:

```julia
save_log(logger, sys_struct, "flight"; path = "runs")   # writes runs/flight.arrow
```

It is one uncompressed Arrow IPC file. Its columns hold one row per frame, with `X`, `Y` and `Z` the world-frame position of every point. Its schema metadata holds, under the key `topology`, the kite's structure as an [awesIO structure document](https://github.com/1-Bart-1/awesIO): its points, segments, tethers, winches, bodies, tubes and canopy, which is what the viewer draws the frames on.

### Run format

A run is one Arrow IPC file or stream, uncompressed. `streamRun`, which `src` uses, reads a stream batch by batch as it downloads, and `loadRun` resolves once it is whole; `decodeRun` takes the bytes of either whole. Both refuse a compressed one by name: arrow-js decodes only codecs the host registers, and this viewer registers none.

- Schema metadata key `topology` holds an awesIO structure document as JSON: `headers`/`units`/`data` blocks referencing each other by name.
- Columns `X`, `Y`, `Z` hold one world-frame position list per row, one row per frame, starting with one position per row of the `points` block. Slots after those draw no point: panel corners, then one wing origin per orientation in `Qw`, the wings' first.
- `spring_force` holds one force per row of the `segments` block, tension positive.
- `aero_force_*` and `drag_force_*` hold one force per slot of `X`, `Y` and `Z`.
- Any other numeric column feeds the panels. The KiteUtils `sysstate.yaml` columns and `height`, `mechanical_power` and `flight_phase` have names and units; any other is listed under the `name` and `unit` its column metadata gives, else under its own name and unitless. A `sysstate.yaml` angle is read in radians as KiteUtils logs it, or in degrees where its field metadata key `unit` says `deg` or `deg/s`; one declaring a unit the viewer cannot convert is left out of the panels with a console warning.
- Schema metadata key `run`, optional, says how the run was made, as a JSON object: its `kind` of job, and whatever else the producer records, such as the SymbolicAWEModels job runner's kite, parameters, job key, runner version with its commits, and wall time. The viewer shows it under the "i" button: the run's `note` from its structure document first, then the kind, then each plain entry, then a titled group for each object, its nested entries named by their path.

The document is read against `schema/structure_schema.yml`, vendored from 1-Bart-1/awesIO@99a36e2, awesIO 0.1.0. `decodeRun` refuses an unknown major `awesIO_version` and warns on an unknown minor, reads an absent optional block as an empty one and an absent optional column as absent, and refuses a document whose `connectivity_sha` its own blocks do not hash to.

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

## Exports

Each export that draws takes the `theme` of resolved settings, and draws in the default theme without one.

### Resolving settings

| Export | What it gives |
| --- | --- |
| `DEFAULT_SETTINGS`, `DEFAULT_THEME` | the default settings, and their theme |
| `BUILT_IN_SETTINGS`, `builtInSettings(name)` | the built-ins' names, and one of them resolved |
| `resolveSettings(settings)` | settings checked and completed from the default; throws naming each field refused |
| `settingsProblems(settings)` | what is wrong with settings, a line per field, without throwing |
| `loadSettings(source)` | the settings a name, URL or object gives |

### A run's numbers and panels

| Export | What it gives |
| --- | --- |
| `runQuantities(run)` | every quantity the panels offer, each with its `values`, label and unit, which extend as the run grows, and `logged`, the same as the run logged it |
| `defaultPanels(quantities, openPanels)` | the panels a run opens on, as lists of quantity ids |
| `panelsOfRun(choice, run, quantities, openPanels)` | the panels chosen on a run, or its defaults |
| `runTimes(run)` | the time of each frame [s], or the frame numbers without a `time` column, as `.values` |
| `nearestFrame(times, time)` | the frame nearest a time |
| `kiteAttitude(w, x, y, z)` | roll, pitch and yaw [rad] of a quaternion |
| `run.column(name)` | any column of the run, for one not listed: `at(frame, slot)` and `row(frame)` |
| `run.provenance` | the run's `run` metadata key, decoded |
| `pumpingPower(run)`, `pumpingCycles(times, speed, power)` | pumping power per frame and each complete cycle's first and last frame and average power, of a run or of any speed and power series |
| `inDisplayUnits(quantities)` | quantities of one panel in kN, kW and the like where they are large |
| `quantitiesCsv(times, header, quantities)` | quantities over time as CSV, in the units the run logged |
| `RunPanels`, `TimePanel` | the scrubber and the panels you hand it, a selected part's first, or the table of a one-frame run, and one panel |

### A part

| Export | What it gives |
| --- | --- |
| `partQuantities(run, part)` | the state over time of a point, segment, wing, winch or tether |
| `partPanels(part, quantities)` | the panels selecting a part opens, as lists of quantity ids |
| `partFacts(run, part)` | what the structure document says about a part |
| `findQuantity(run, quantities, id)` | a quantity of the run or of a part, by its id |
| `Inspector` | the side panel on one part |

### Line colours and forces

| Export | What it gives |
| --- | --- |
| `new LineGrades(run)`, `LINE_GRADES`, `gradeLabel(id)` | what a run's lines can be coloured by so far, every such grade, and its label |
| `lineGrades.get(id)` | one grade of every segment in each frame, with its scale so far |
| `lineColors(values, scale, colours)` | one frame of a grade as segment colours, for `Structure`'s `segmentColors` |
| `lineGradient(colours, compressive)` | a line colour scale as a CSS gradient |
| `runForces(run)` | the force arrows a run's columns can draw |
| `arrowScale(arrows, span)` | the metres per newton of a run's arrows, for `arrowEnds`, from the kite's `span` |
| `arrowEnds(run, arrows, frame, scale)` | one frame's arrows, for `ForceArrowsView` |
| `ForceArrowsView` | arrows between `ends` in `color`: shafts `width` px wide, heads sized to the kite's `span` |
| `ForceControls`, `NO_FORCES_SHOWN` | the line colour choice and arrow toggles with their legends, and no arrows |

### Playback

| Export | What it gives |
| --- | --- |
| `kitePath(run)`, `kitePoints(run)` | the kite's mean position per frame, and the points it averages |
| `advanceTime`, `trailStart`, `stepFrame`, `nextSpeed`, `SPEEDS`, `STEP_SECONDS` | the playback rules, for a host driving its own clock through the view's `time` |

### Sweeps

| Export | What it gives |
| --- | --- |
| `sweepQuantities(points)` | each quantity at the last frame of each run, one value per point |
| `sweepAxes(points)` | the parameters that vary |
| `axisCurves(points, axis)` | the curves along one parameter: the points of each, in its order, and the other parameters it holds |

### The kite alone

`Structure` draws the kite in a `Canvas` of your own, with `highlight` and `onPick` for the groups, `onSelect` for a clicked part, `onHover` for the part under the pointer, `onMiss` for a click on none, and `markerHeight` [m] to size its anchor markers. Without `onPick` or `onSelect` the pointer passes through its parts to whatever is behind.

```tsx
import { framing, loadRun, Structure } from "@symawe/viewer";
```
