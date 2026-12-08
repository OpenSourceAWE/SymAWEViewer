# @symawe/viewer

> **Work in progress.** Early and unstable. The component API, the run format
> and the package name all change without notice. Not on npm — pin a git tag
> if you depend on it.

Browser viewer for SymbolicAWEModels runs. Reads the `.arrow` files SymAWE
exports: frame columns plus an awesIO structure topology carried in the schema
metadata.

Consumed by `symawe.com`.

## Use

```tsx
import { SymAWEViewer } from "@symawe/viewer";

<div style={{ height: "100dvh" }}>
  <SymAWEViewer src="/sim/v3_beam_pose.arrow" />
</div>;
```

**Size the parent, not the viewer.** The component sets `height: 100%` inline,
which a `className` cannot override — so `<SymAWEViewer className="h-dvh" />`
collapses to nothing. Give the wrapper the height, or pass `style`, which does
win. It warns on the console when it lands in a zero-height box.

It brings its own canvas and camera framing, and depends on no CSS framework.
Pass `data` instead of `src` when the host has already fetched the bytes behind
authentication, or `fetchOptions` to let the component send credentials itself.

Everything inside the viewer's box is the viewer's: the 3D scene, the panels, the
scrubber, the readout, the inspector, the legend and every button, and how they all
look. A host places the box, picks the run and the settings, adds its own buttons as
`actions`, and reacts to `onFrameChange`, `onLoad` and `onError`.

## Settings

How the viewer looks and which of its controls it shows is one settings file, in YAML
or JSON, checked against `schema/settings_schema.yml`. Pass `settings` as the name of a
built-in, the URL of a file, or the settings themselves:

```tsx
<SymAWEViewer src={run} />                                 // the default, symawe.com's look
<SymAWEViewer src={run} settings="dark" />                 // a built-in, by name
<SymAWEViewer src={run} settings="/viewer/settings.yml" /> // a file, by URL
<SymAWEViewer src={run} settings={{ controls: { panels: "collapsed", csv: false } }} />
```

A file may set any subset of the fields: each field it leaves out takes its value from
the default. A field the schema does not define, or a value it does not allow, is
refused with its name, as `theme.scene.fogg is not a settings field` or
`theme.text.ink is "red", but must be a colour as #rrggbb`: the viewer shows the
message in place of the run and passes it to `onError`.

Two built-ins ship in `settings/`: `symawe`, the default, with symawe.com's paper ground
under a pale sky, ink lines and flat colours; and `dark`, light lines lit from above
over a near-black scene. The default file is the reference, every field described:

```yaml
theme:
  font:
    family: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace' # CSS font-family list; the page loads any web font named
    size: 12 # [px] body text; small print scales with it
  text:
    ink: "#353b5c" # names, values and controls
    muted: "#606a98" # labels, units, axes and hints
    accent: "#e06d2a" # time cursor, scrubber, a control switched on
    warning: "#a3361b" # a run that failed to load
  surface:
    fill: "#ecdfc0" # boxes and buttons over the scene
    opacity: 0.92 # [0-1] of that fill
    strip: "#ecdfc0" # the strip under the scene holding the scrubber and panels
    border: "#505880" # outline of boxes, buttons and panels
    border_width: 2 # [px] of that outline; 0 for none
    radius: 8 # [px] corner radius of boxes, buttons and panels
  scene:
    sky: "#d6d6e4" # behind the scene, and the fog's colour
    fog: # linear fog towards the sky, or null for none
      near: 700 # [m] from the camera where it starts
      far: 3200 # [m] from the camera where only sky is left
    ground: "#ecdfc0" # flat ground at zero height, or null for none
    grid:
      cell_size: 25 # [m] spacing of the fine lines
      cell_colour: "#e2d3aa"
      section_size: 100 # [m] spacing of the bold lines, a multiple of cell_size
      section_colour: "#8f95b8"
      section_opacity: 0.45 # [0-1]
    lighting: flat # flat: solids in their own colour; lit: shaded by a light from above
    line_width: 3 # [px] of the structure's segments
    point_size: 4 # [px] diameter of the structure's points; 0 hides them
    trail:
      colour: "#e06d2a"
      width: 2.5 # [px]
  structure:
    power: "#a3361b" # segments of a tether a winch reels
    tether: "#a3361b" # segments of a tether no winch reels
    pulley: "#1f5e55" # segments a pulley trades length between
    bridle: "#505880" # every other segment
    tube: "#353b5c" # tubes between bodies
    canopy: "#606a98" # canopy faces and wing origin markers
    canopy_opacity: 0.35 # [0-1]
    point: "#353b5c"
    anchor: "#a3361b" # the cone on each fixed point
    highlight: "#e06d2a" # the selected part and the picked group of points
  forces:
    unloaded: "#1f5e55" # a segment carrying no spring force
    tension: ["#e8a628", "#a3361b"] # evenly spaced up to the most tensile force of the scale
    compression: ["#8f95b8"] # evenly spaced down to the most compressive force of the scale
    aero: "#1f5e55" # aerodynamic force arrows
    drag: "#e06d2a" # drag force arrows
  plots:
    fill: "#e2d3aa" # behind each 2D panel, or null for none
    series: ["#505880", "#a3361b", "#1f5e55", "#e8a628"] # lines sharing a panel, in order, repeating
    line_width: 1.6 # [px]

controls:
  play: true # play/pause button, and Space toggling it
  speed: true # list of playback speeds
  follow: true # switch carrying the camera along with the kite
  forces: true # toggles for spring force colours and force arrows
  add_panel: true # list adding a quantity as a panel, and the × removing one
  pin: true # the inspector's pin, adding a part's quantity as a panel
  csv: true # button saving the panels' quantities as CSV
  inspector: true # clicking a part opens the inspector on it
  info: true # button showing how the run was made, where the run says
  legend: true # run name, counts and colour legend over the scene
  readout: true # kite speed, height, winch force and time over the scene
  panels: open # open, collapsed or hidden
  open_panels: # each a list of column names on one axis; a column the run lacks is skipped
    - [winch_force]
    - [v_app]
    - [AoA]
    - [heading, course]
    - [l_tether]
    - [depower, steering]
```

The viewer names fonts but loads none: a page that wants IBM Plex Mono loads it, and
any other page falls back to its system monospace.

| Export | What it gives |
| --- | --- |
| `DEFAULT_SETTINGS`, `DEFAULT_THEME` | the default settings, and their theme |
| `BUILT_IN_SETTINGS`, `builtInSettings(name)` | the built-ins' names, and one of them resolved |
| `resolveSettings(settings)` | settings checked and completed from the default; throws naming each field refused |
| `settingsProblems(settings)` | what is wrong with settings, a line per field, without throwing |
| `loadSettings(source)` | the settings a name, URL or object gives |

## Your own buttons

`actions` adds buttons of the host's to the viewer's toolbar, over the scene's top-right
corner, drawn in the viewer's theme. Each has a label, an optional icon as SVG path data
in a 24 × 24 box, and a callback that receives where the viewer stands: the run, the
frame and time at the cursor, and the part the inspector is open on. On a viewer
narrower than 720 px a button with an icon shows the icon alone, its label as its tooltip,
and the legend over the scene keeps only the run's name and colours.

```tsx
<SymAWEViewer
  src={run}
  actions={[
    { label: "share", icon: SHARE_PATH, onClick: ({ time }) => share(`${url}#t=${time}`) },
    { label: "open in notebook", onClick: ({ run, frame, selection }) => open(run, frame, selection) },
  ]}
/>
```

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

The settings' `theme.structure` colours each of these; the overlay carries a legend of
the roles the run has.

## Forces

Toggles over the 3D view draw the forces a run carries, at the time cursor, and work on a run of any length. They are all off when a run opens, and a force the run does not hold is not offered.

- **Spring force** colours each segment by `spring_force` on a diverging scale: compression, zero, tension. Off, the segments wear their role colours again. The scale spans the same force on both sides of zero, and that force is the 99.9th percentile of the run's magnitudes, so a single spike cannot turn the rest of the flight grey; anything beyond it saturates. The legend gives the scale and the range the run really reaches, in N.
- **Aero and drag force arrows** start at each slot of `aero_force_*` or `drag_force_*` holding a force. All arrows of a run share one length per newton, so they can be compared with each other and across frames, and the legend names the longest of each.

The settings' `theme.forces` colours them. The spring force scale runs from `unloaded` at zero through the `tension` colours to the most tensile force, and through the `compression` colours to the most compressive.

## Time and panels

A run of more than one frame gets a scrubber and 2D panels under the 3D view, all on one time cursor: drag the scrubber, or click or drag in a panel, to seek. `frame` moves the cursor from the host and `onFrameChange` reports where it went. A run with no `time` column runs its cursor in frame numbers.

A run of one frame, such as a steady state, has no timeline: the same quantities are listed under the 3D view as a table of name, value and unit.

The panels open on the settings' `open_panels`, by default winch force, apparent wind, AoA, heading/course, tether length and depower/steering, and the list above them adds the run's other named scalar and vector columns and generic variables. Angles are shown in degrees. The list leaves out a column holding only zeros or NaN, unless a default panel opens on it.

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

A part the document names beside the selected one, such as a segment's tether or a winch's winch point, is a link to that part. **pin** adds a quantity as a 2D panel, named after its part, and **CSV** above the panels saves every panel's quantities over time, one row per frame, the time first.

The same data is yours to draw in your own layout:

| Export | What it gives |
| --- | --- |
| `runQuantities(run)` | every quantity above, as plain arrays with a label and unit |
| `defaultPanels(quantities, openPanels)` | the panels a run opens on, as lists of quantity ids |
| `runTimes(run)` | the time of each frame [s], or the frame numbers without a `time` column |
| `nearestFrame(times, time)` | the frame nearest a time |
| `kiteAttitude(w, x, y, z)` | roll, pitch and yaw [rad] of a quaternion |
| `run.table` | the run's Arrow table, for any column not listed |
| `RunPanels`, `TimePanel` | the scrubber and the panels you hand it, or the table of a one-frame run, and one panel |
| `run.provenance` | the run's `run` metadata key, decoded |
| `panelsOfRun(choice, run, quantities, openPanels)` | the panels chosen on a run, or its defaults |
| `partQuantities(run, part)` | the state over time of a point, segment, wing, winch or tether |
| `partFacts(run, part)` | what the structure document says about a part |
| `findQuantity(run, quantities, id)` | a quantity of the run or of a part, by its id |
| `quantitiesCsv(times, header, quantities)` | quantities over time as CSV |
| `Inspector` | the side panel on one part |
| `runForces(run)` | the spring force and force arrows a run offers |
| `forceColors(forces, limit, colours)` | one frame's spring forces as segment colours, for `Structure`'s `segmentColors` |
| `arrowScale(forces, span)` | the metres per newton of a run's arrows, for `arrowEnds` |
| `arrowEnds(arrows, frame, scale)` | one frame's arrows, for `ForceArrowsView` |
| `ForceArrowsView` | arrows between `ends` in `color`, as thick as the run's `span` asks |
| `ForceControls`, `NO_FORCES_SHOWN` | the force toggles with their legends, and all of them off |
| `springGradient(colours)` | the spring force scale as a CSS gradient |

Each of these takes the `theme` of resolved settings, and draws in the default theme
without one. Software that builds something other than a run viewer can drop
`Structure` into its own `Canvas`, with `highlight` and `onPick` for the groups:

```tsx
import { framing, loadRun, Structure } from "@symawe/viewer";
```

## Playing a run

A run of more than one frame starts playing as soon as it loads, at real time, and loops. Play/pause, the speed list (0.25× to 4×), Space and the scrubber all move the same time cursor. Space is ignored while a text field, list or button has the key. A visitor whose system asks for reduced motion gets the run paused on its first frame.

Behind the kite runs a trail of the last 3 s of its path, the mean of its wing and body points. A seek clears it, and it grows again from there.

The camera opens on the ground station and the kite together and orbits round the system. "follow kite" centres on the kite, then carries the camera and its target along by the kite's every step, so it stays in view where you orbited or panned to. On a touch screen the canvas passes vertical swipes to the page so it never traps scrolling, and orbits only where the pointer is fine, such as a mouse.

A readout in the corner gives kite speed [m/s], height [m], winch force [kN] and time at the cursor, each only where the run carries it. Height, the kite's mean z, is also a quantity the panels can show.

The settings' `controls.panels` sets how the 2D panels start: `open`, `collapsed` behind a toggle above the scrubber, or `hidden` for the scrubber and play controls alone, which leaves a phone screen to the 3D view. A one-frame run's table follows the same setting, and `hidden` leaves it out.

`kitePath(run)` gives the kite's mean position per frame and `kitePoints(run)` the points it averages. `advanceTime`, `trailStart`, `SPEEDS` and `TRAIL_SECONDS` are the playback rules, for a host driving its own clock through `frame`.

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

## Peer dependencies

`react`, `react-dom`, `three`, `@react-three/fiber` and `@react-three/drei` are
peer dependencies on purpose. A consumer that bundles its own copy of three.js
alongside one from here gets two `THREE` namespaces, and every `instanceof`
check silently fails. Hosts should `resolve.dedupe` all five.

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
- Schema metadata key `run`, optional, says how the run was made, as a JSON object: its `kind` of job, and whatever else the producer records, such as the SymbolicAWEModels job runner's kite, parameters, job key, runner version with its commits, and wall time. The viewer shows it under an info button in the toolbar over the scene's top-right corner, left of the inspector while one is open: the kind, then each plain entry, then a titled group for each object, its nested entries named by their path.

The document is read against `schema/structure_schema.yml`, vendored from
1-Bart-1/awesIO@99a36e2, awesIO 0.1.0; `pnpm generate` writes its TypeScript
types to `src/generated/`, with the settings schema's types, its compiled check and the
built-in settings. `decodeRun` refuses an unknown major `awesIO_version`
and warns on an unknown minor, reads an absent optional block as an empty one
and an absent optional column as absent, and refuses a document whose
`connectivity_sha` its own blocks do not hash to.

## Development

```sh
pnpm install
pnpm test        # generates the types, then runs vitest
pnpm typecheck
```

`test/fixtures/v3_psm_sim.arrow` is 3 s of real V3 flight. `scripts/export_v3_fixture.jl`
flies it and `scripts/v3_fixture_document.mjs` brings its document to the vendored schema.

## Versioning

Consumers pin a git tag. The site repo records which viewer tag it was built
against, so a site tag identifies exactly one viewer build.

## License

MIT — see [LICENSE](LICENSE).
