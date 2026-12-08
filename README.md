# @symawe/viewer

> **Work in progress.** Early and unstable. The component API, the run format
> and the package name all change without notice. Not on npm — pin a git tag
> if you depend on it.

Browser viewer for SymbolicAWEModels runs. Reads the `.arrow` files SymAWE
exports: frame columns plus an awesIO structure topology carried in the schema
metadata.

Consumed by `symawe.com`. See it run live on the test fixtures at
[opensourceawe.github.io/SymAWEViewer](https://opensourceawe.github.io/SymAWEViewer/).

| V3 kite, beam model | V3 kite, point-mass model |
| --- | --- |
| ![The V3 kite's beam model: wing tubes, canopy and bridle above the tether](https://opensourceawe.github.io/SymAWEViewer/images/v3_beam_kite.png) | ![The V3 kite's point-mass model: wing points, canopy and bridle above the tether](https://opensourceawe.github.io/SymAWEViewer/images/v3_psm_kite.png) |

## Use

```tsx
import { SymAWEViewer } from "@symawe/viewer";

<div style={{ height: "100dvh" }}>
  <SymAWEViewer src="/sim/v3_beam_pose.arrow" />
</div>;
```

Size the parent: the viewer fills it. [Using SymAWEViewer from your own
software](https://opensourceawe.github.io/SymAWEViewer/guide.html) covers
installing it, loading a run by URL, as bytes or behind a login, its callbacks,
and hosts that are not React, such as a plain HTML page or a three.js app, with
examples that run live.

## What it draws

Everything is read from the structure document, and nothing is guessed from
names:

- **Segments by role.** A segment of a tether some winch reels is the power
  path; of a tether no winch reels, a tether; one of the pair a pulley trades
  length between, a pulley line; anything else, fixed bridle.
- **Tubes** as cylinders at their `diameter`, between their two bodies, or as
  lines where the file gives no `diameter`. Frames carry points only, so a body
  moves with the mean displacement of the points fixed to it, and a body with
  none with the bodies its tubes join it to.
- **Canopy faces** as a translucent surface over their corners.
- **Each `fixed` point** as a cone: the ground anchor.
- **Each wing's origin** as a small marker, where the log holds it: the slots
  behind a frame's points are panel corners, then one origin per orientation
  in `Qw`, the wings' first.
- **Bodies and spanwise stations** as groups of points. Clicking a point
  highlights its body, clicking again each station it belongs to.

`palette` recolors any of these; the overlay carries a legend of the roles the
run has.

![The V3 beam model's bridle up close, pulley lines and fixed bridle in their role colours beside the legend](https://opensourceawe.github.io/SymAWEViewer/images/v3_beam_bridle.png)

## Forces

Toggles over the 3D view draw the forces a run carries, at the time cursor, and work on a run of any length. They are all off when a run opens, and a force the run does not hold is not offered.

- **Spring force** colours each segment by `spring_force` on a diverging scale: compression, zero, tension. Off, the segments wear their role colours again. The scale spans the same force on both sides of zero, and that force is the 99.9th percentile of the run's magnitudes, so a single spike cannot turn the rest of the flight grey; anything beyond it saturates. The legend gives the scale and the range the run really reaches, in N.
- **Aero and drag force arrows** start at each slot of `aero_force_*` or `drag_force_*` holding a force. All arrows of a run share one length per newton, so they can be compared with each other and across frames, and the legend names the longest of each.

`palette` recolors them through `compression`, `unloaded`, `tension`, `aero` and `drag`.

## Time and panels

A run of more than one frame gets a scrubber and 2D panels under the 3D view, all on one time cursor: drag the scrubber, or click or drag in a panel, to seek. `frame` moves the cursor from the host and `onFrameChange` reports where it went. A run with no `time` column runs its cursor in frame numbers.

![The V3 kite's flight paused at 2 s: segments coloured by spring force and aero force arrows on the kite, the readout beside it, and six panels on one time cursor under the scrubber](https://opensourceawe.github.io/SymAWEViewer/images/v3_flight.png)

A run of one frame, such as a steady state, has no timeline: the same quantities are listed under the 3D view as a table of name, value and unit.

The panels open on winch force, apparent wind, AoA, heading/course, tether length and depower/steering, and the list above them adds the run's other named scalar and vector columns and generic variables. Angles are shown in degrees. The list leaves out a column holding only zeros or NaN, unless a default panel opens on it.

Three kinds of quantity are computed rather than read:

- **Roll, pitch and yaw** of the first wing, from its quaternion, as KiteUtils' `euler_KS`: against NED, so a level kite has zero yaw facing north, +90° facing east and -90° facing west.
- **Lift, drag and L/D**, the summed `aero_force_*` split along the apparent wind `v_wind_kite - vel_kite`. Drag is the part along it and lift all the rest, so side force in a turn counts as lift.
- **CL and CD**, labelled as estimates: at an assumed air density of 1.225 kg/m³ and the canopy's area projected along the kite's z axis in the first frame. A run without `canopy_faces` has neither.

## Inspecting a part

Click a point, a segment, the anchor of a winch or a wing's marker to open a side panel on it; click empty space or × to close it. The panel gives the part's name and what the structure document says about it, such as a segment's role, rest length and tether, and its state at the time cursor, each with its unit:

- **Point**: position, velocity and speed, from its slot of `X`/`Y`/`Z` and `VX`/`VY`/`VZ`.
- **Segment**: the `spring_force` row that indexes it, its length between its two points, and its strain against its rest length.
- **Wing**: position, velocity and speed of its origin, and roll, pitch and yaw from its quaternion.
- **Winch**: its slot of tether length, reel-out speed, winch force and the winch settings.
- **Tether**: the length of its segments together, its strain, and the force in the segment at each end.

![The inspector on a clicked tether segment: its role, points, rest length and tether, and its force, length and strain at 2 s](https://opensourceawe.github.io/SymAWEViewer/images/v3_inspect.png)

A part the document names beside the selected one, such as a segment's tether or a winch's winch point, is a link to that part. **pin** adds a quantity as a 2D panel, named after its part, and **CSV** above the panels saves every panel's quantities over time, one row per frame, the time first.

The same data is yours to draw in your own layout:

| Export | What it gives |
| --- | --- |
| `runQuantities(run)` | every quantity above, as plain arrays with a label and unit |
| `defaultPanels(quantities)` | the panels a run opens on, as lists of quantity ids |
| `runTimes(run)` | the time of each frame [s], or the frame numbers without a `time` column |
| `nearestFrame(times, time)` | the frame nearest a time |
| `kiteAttitude(w, x, y, z)` | roll, pitch and yaw [rad] of a quaternion |
| `run.table` | the run's Arrow table, for any column not listed |
| `RunPanels`, `TimePanel` | the scrubber and the panels you hand it, or the table of a one-frame run, and one panel |
| `run.provenance` | the run's `run` metadata key, decoded |
| `panelsOfRun(choice, run, quantities)` | the panels chosen on a run, or its defaults |
| `partQuantities(run, part)` | the state over time of a point, segment, wing, winch or tether |
| `partFacts(run, part)` | what the structure document says about a part |
| `findQuantity(run, quantities, id)` | a quantity of the run or of a part, by its id |
| `quantitiesCsv(times, header, quantities)` | quantities over time as CSV |
| `Inspector` | the side panel on one part |
| `runForces(run)` | the spring force and force arrows a run offers |
| `forceColors(forces, limit, palette)` | one frame's spring forces as segment colours, for `Structure`'s `segmentColors` |
| `arrowScale(forces, span)` | the metres per newton of a run's arrows, for `arrowEnds` |
| `arrowEnds(arrows, frame, scale)` | one frame's arrows, for `ForceArrowsView` |
| `ForceArrowsView` | arrows between `ends` in `color`, as thick as the run's `span` asks |
| `ForceControls`, `NO_FORCES_SHOWN` | the force toggles with their legends, and all of them off |

For custom chrome, drop `Structure` into your own `Canvas`, with `highlight`
and `onPick` for the groups:

```tsx
import { framing, loadRun, Structure } from "@symawe/viewer";
```

## Playing a run

A run of more than one frame starts playing as soon as it loads, at real time, and loops. Play/pause, the speed list (0.25× to 4×), Space and the scrubber all move the same time cursor. Space is ignored while a text field, list or button has the key. A visitor whose system asks for reduced motion gets the run paused on its first frame.

Behind the kite runs a trail of the last 3 s of its path, the mean of its wing and body points. A seek clears it, and it grows again from there.

The camera opens on the ground station and the kite together and orbits round the system. "follow kite" centres on the kite, then carries the camera and its target along by the kite's every step, so it stays in view where you orbited or panned to. On a touch screen the canvas passes vertical swipes to the page so it never traps scrolling, and orbits only where the pointer is fine, such as a mouse.

A readout in the corner gives kite speed [m/s], height [m], winch force [kN] and time at the cursor, each only where the run carries it. Height, the kite's mean z, is also a quantity the panels can show.

`panels` sets how the 2D panels start: `"open"` (the default), `"collapsed"` behind a toggle above the scrubber, or `"hidden"` for the scrubber and play controls alone, which leaves a phone screen to the 3D view. A one-frame run's table follows the same setting, and `"hidden"` leaves it out.

`theme` sets the scene around the structure, over the dark default; `background` is also the fog colour. Each field is optional:

| Field | What it sets |
| --- | --- |
| `ground` | a flat ground plane at zero height in this colour, or `null` for none |
| `gridCell`, `gridSection` | the 10 m and 50 m grid lines |
| `fog` | `[near, far]` distances [m] from the camera over which the background fades in, or `null` |
| `trail` | the kite's trail |
| `unlit` | `true` draws tubes and anchors flat in their colour, without lights |
| `ink`, `muted` | text and controls, and secondary text and axes, also in the force toggles and the inspector, which sit on `background` |

A light paper scene, with a kite drawn in one ink colour:

```tsx
const ink = "#505880";

<SymAWEViewer
  src="/sim/v3_psm_sim.arrow"
  background="#d6d6e4"
  palette={{ power: ink, tether: ink, pulley: ink, bridle: ink, tube: ink, canopy: ink, point: ink, anchor: ink }}
  theme={{ ground: "#ecdfc0", gridCell: "#e2d3aa", gridSection: "#8f95b8", fog: [600, 1800],
           trail: "#e06d2a", unlit: true, ink, muted: "#7b80a0" }}
  panels="collapsed"
/>
```

`DEFAULT_SCENE` and `resolveScene(theme)` give the scene the viewer draws. `kitePath(run)` gives the kite's mean position per frame and `kitePoints(run)` the points it averages. `advanceTime`, `trailStart`, `SPEEDS` and `TRAIL_SECONDS` are the playback rules, for a host driving its own clock through `frame`.

## Sweeps

`SweepView` compares the runs of a sweep. Hand it the points, each the parameter values a run was made at and that run, already loaded: it reads no manifest and fetches nothing.

```tsx
import { loadRun, SweepView } from "@symawe/viewer";

const points = await Promise.all(
  manifest.map(async ({ parameters, src }) => ({ parameters, run: await loadRun(src) })),
);
<SweepView points={points} onOpen={(point, i) => open(manifest[i].src)} />;
```

It draws one panel per parameter that differs between points, plotting the chosen quantity at the last frame of each run against that parameter. Where more than one parameter varies, a panel draws one curve for each combination of the others' values, named in its legend: a grid of wind speeds and depower settings gives a curve per depower against wind speed, and a curve per wind speed against depower. The list above the panels offers every quantity of `runQuantities`, and a run without one leaves a gap. Hover a marker to read its parameters and value, and click it to have `onOpen` called with that point and its index.

| Export | What it gives |
| --- | --- |
| `sweepQuantities(points)` | each quantity at the last frame of each run, one value per point |
| `sweepAxes(points)` | the parameters that vary |
| `axisCurves(points, axis)` | the curves along one parameter: the points of each, in its order, and the other parameters it holds |

## Run format

A run is one Arrow IPC file, uncompressed. `decodeRun` refuses a compressed one
by name: arrow-js decodes only codecs the host registers, and this viewer
registers none.

- Schema metadata key `topology` holds an awesIO structure document as JSON:
  `headers`/`units`/`data` blocks referencing each other by name.
- Columns `X`, `Y`, `Z` hold one world-frame position list per row, one row per
  frame, starting with one position per row of the `points` block. Slots after
  those draw no point.
- `spring_force` holds one force per row of the `segments` block, tension positive.
- `aero_force_*` and `drag_force_*` hold one force per slot of `X`, `Y` and `Z`.
- Any other `KiteUtils` `sysstate.yaml` column feeds the panels.
- Schema metadata key `run`, optional, says how the run was made, as a JSON object: its `kind` of job, and whatever else the producer records, such as the SymbolicAWEModels job runner's kite, parameters, job key, runner version with its commits, and wall time. The viewer shows it under an info button over the scene's top-right corner, left of the inspector while one is open: the kind, then each plain entry, then a titled group for each object, its nested entries named by their path.

The document is read against `schema/structure_schema.yml`, vendored from
1-Bart-1/awesIO@99a36e2, awesIO 0.1.0; `pnpm generate` writes its TypeScript
types to `src/generated/`. `decodeRun` refuses an unknown major `awesIO_version`
and warns on an unknown minor, reads an absent optional block as an empty one
and an absent optional column as absent, and refuses a document whose
`connectivity_sha` its own blocks do not hash to.

## Development

```sh
pnpm install
pnpm test        # generates the types, then runs vitest
pnpm typecheck
pnpm site        # builds the documentation site and its examples into site/dist
pnpm screenshots # writes the README's images into site/dist/images
```

`test/fixtures/v3_psm_sim.arrow` is 3 s of real V3 flight. `scripts/export_v3_fixture.jl`
flies it and `scripts/v3_fixture_document.mjs` brings its document to the vendored schema.

`pnpm exec playwright install chromium` fetches the browser the screenshots
need. Every push to `main` builds the site and its images and publishes them
with GitHub Pages.

## Versioning

Consumers pin a git tag. The site repo records which viewer tag it was built
against, so a site tag identifies exactly one viewer build.

## License

MIT — see [LICENSE](LICENSE).
