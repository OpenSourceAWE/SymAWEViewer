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

The viewer fills a parent that has a height. In one without, it is as tall as its views and panels, so a page that scrolls has no second scroll bar inside it. [Using SymAWEViewer from your own
software](https://opensourceawe.github.io/SymAWEViewer/guide.html) covers
installing it, loading a run by URL, as bytes or behind a login, showing a run
while a simulation still produces it, its callbacks, and hosts that are not React, such as a plain HTML page or a three.js app, with
examples that run live.

Everything inside the viewer's box is the viewer's: the 3D scene, the panels, the
scrubber, the readout, the inspector, the legend and every button, and how they all
look. A host places the box, picks the run and the settings, adds its own buttons as
`actions`, reads and sets what the viewer shows through `view`, `initialView` and
`onViewChange`, and reacts to `onLoad` and `onError`.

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
over a near-black scene. [`settings/symawe.yml`](settings/symawe.yml) is the reference:
it sets every field, each with its meaning, unit and allowed values. A file of your own
sets only what differs from it, such as a wider grid and no CSV button:

```yaml
theme:
  scene:
    grid:
      cell_size: 50 # [m] spacing of the fine lines
      section_size: 250 # [m] spacing of the bold lines, a multiple of cell_size
controls:
  csv: false # button saving the panels' quantities as CSV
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
in a 24 × 24 box, and a callback that receives what the viewer shows, its
[view](#the-view), and the run. On a viewer
narrower than 720 px a button with an icon shows the icon alone, its label as its tooltip,
the legend moves out of the scene to a band above the scrubber, and the line colours and
force arrows fold to a "forces" button, so neither covers the kite.

```tsx
<SymAWEViewer
  src={run}
  actions={[
    { label: "share", icon: SHARE_PATH, onClick: (view) => share(`${url}#${encodeURIComponent(JSON.stringify(view))}`) },
    { label: "open in notebook", onClick: ({ time, selection }, run) => open(run, time, selection) },
  ]}
/>
```

## The view

What the viewer shows is one plain object, `ViewerView`, which survives JSON:

| Field | What it holds |
| --- | --- |
| `time` | the time at the cursor [s], or the frame number for a run with no `time` column |
| `playing`, `speed` | whether the run plays, and at which of `SPEEDS`, negative playing backwards |
| `camera` | a `CameraView`: `mode`, `follow` or `free`, and the camera's `position` and `target`, each a `ViewPoint` of east, north and up [m]: measured from the kite while following, from the origin when free |
| `selection` | the part the inspector is open on, as `{ kind, name }`, or `null` |
| `panels`, `panelsOpen` | the panels under the scene, each a list of quantity ids sharing an axis, and whether they are unfolded |
| `lines` | what colours the lines: `force`, `stress`, `strain`, `peak`, `slack` or `drag`, or `null` for their roles |
| `forces` | which force arrows are on: `aero` and `drag` |
| `hiddenReferences` | the names of the [references](#comparing-runs) switched off |

It works like a React input. `initialView` opens each run on it and leaves the viewer
to change it; `view` sets it, so the viewer shows that view and nothing else until the
host passes another; `onViewChange` hears the whole view at every change, from
playback, a seek, the camera, a toggle or a panel, but not when a run opens. It hears
them while the viewer is off the screen too, where what the viewer shows, such as the
clock, stands still until it is back. Either
takes part of a view, a `PartialView`: the fields left out are those the run opens with.
A view in a URL is written with `encodeURIComponent`, since a browser escapes its quotes.

```tsx
const [view, setView] = useState<PartialView>(() => JSON.parse(decodeURIComponent(location.hash.slice(1)) || "{}"));
<SymAWEViewer src={run} view={view} onViewChange={setView} />;
```

A view taken from one run opens on another. Its time goes to that run's nearest frame,
and what the run cannot show is dropped with a warning on the console: an unknown field,
a part the run does not name, a panel of a column it lacks, a force it does not carry, a
reference the host does not give. On a run that is still arriving, `initialView` is read
again as it grows, until the user changes that field.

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
- **Points** as round dots, which shrink with a distant kite.
- **Canopy faces** as a translucent surface over their corners.
- **Each `fixed` point** as a cone: the ground anchor.
- **The origin of a wing without a canopy** as a small marker, where the log holds it: the slots
  behind a frame's points are panel corners, then one origin per orientation
  in `Qw`, the wings' first.
- **Bodies and spanwise stations** as groups of points. Clicking a point
  highlights its body, clicking again each station it belongs to.

The settings' `theme.structure` colours each of these. The kite's own view carries a legend of
the roles the run has, or the scene where there is no such view. The "i" in the scene's corner
opens the run's name, counts and note, how it was made and how to move the view.

![The V3 beam model's bridle up close, pulley lines and fixed bridle in their role colours beside the legend](https://opensourceawe.github.io/SymAWEViewer/images/v3_beam_bridle.png)

## Line colours and forces

A box over the 3D view colours the lines and draws the forces a run carries, at the time cursor, on a run of any length. A run opens with the lines in their role colours and no arrows, and what the run does not log is not offered.

- **Line colours** colour every segment by one of:
  - **force**, its `spring_force` [kN];
  - **stress**, that force over the cross-section of its `diameter` [MPa];
  - **strain**, its length over its unstretched length, less one [%];
  - **share of own peak force**, its tension as a share of the highest tension it carries in the run so far [%], on a scale from 0 to 100 %;
  - **slack**, whether it carries no tension;
  - **drag**, the mean of `point_drag` at its two ends [N].

  Any other scale runs from the run's lowest value, not below zero, to the value 98 % of the run's values stay under, both as far as the run has arrived, so a few extreme lines cannot leave every other one the same colour; anything above saturates. A negative value, such as a compressed line, takes the compression colours down to minus the top of the scale. The legend gives the scale and the range the run really reaches. A segment of a tether a winch reels is unstretched at an even share of the winch's `l_tether`, so its strain does not grow as the tether reels out; any other segment is unstretched at its `rest_length`. The settings' `controls.line_colours` lists which of these the box offers.
- **Aero and drag force arrows** start at each slot of `aero_force_*` or `drag_force_*` holding a force. The arrows of each force share one length per newton, so they can be compared across the kite and across frames, and the legend names the longest of each. Aero and drag have a scale of their own, as drag is often a small part of the lift. The longest is half the kite's span, or longer from so far away that it would be under 70 px on screen.

The settings' `theme.structure.inflated` draws a wing with spanwise stations as an inflated kite: a tapered leading edge tube, a strut at each station and an arched canopy, in the colours of `tube` and `canopy`, in place of its points, segments and flat faces.

The settings' `theme.forces` colours them and sets the arrows' line width. A line colour scale runs from `unloaded` at its bottom through the `tension` colours to its top, and below zero through the `compression` colours.

## Time and panels

A run of more than one frame gets a scrubber and 2D panels under the 3D view, all on one time cursor: drag the scrubber, or click or drag in a panel, to seek. The [view](#the-view)'s `time` is the cursor, which a host sets and hears. A run with no `time` column runs its cursor in frame numbers.

![The V3 kite's flight paused at 2 s: segments coloured by force and aero force arrows on the kite, and six panels on one time cursor under the scrubber](https://opensourceawe.github.io/SymAWEViewer/images/v3_flight.png)

A run of one frame, such as a steady state, has no timeline: the same quantities are listed under the 3D view as a table of name, value and unit.

The panels open on the settings' `open_panels`, by default apparent wind, winch force, pumping power, height, tether length and steering, and the list above them adds every other number the run logs: each scalar column, and each element of a vector column. The KiteUtils `sysstate.yaml` columns and `height`, `mechanical_power` and `flight_phase` have names and units; any other column is listed under the `name` and `unit` its column metadata gives, else under its own name and unitless. A list holding a value per position slot, such as `point_drag`, belongs to the points instead. Angles are shown in degrees, and a panel of heading, course or another angle held within one turn spans -180° to 180°. A force, power, energy or torque is shown in k from a thousand of its unit and in M from a million, such as kN and kW, all lines of a panel alike; Steering and depower are in %. CSV instead keeps the values and units the run logged, each column's unit in its header. A value is written with three significant figures of the largest the quantity reaches, always with as many decimals, so it neither jitters nor changes width while the run plays. The list leaves out a column holding only zeros or NaN, unless a default panel opens on it.

Three kinds of quantity are computed rather than read:

- **Roll, pitch and yaw** of the first wing, from its quaternion, as KiteUtils' `euler_KS`: against NED, so a level kite has zero yaw facing north, +90° facing east and -90° facing west.
- **Lift, drag and L/D**, the summed `aero_force_*` split along the apparent wind `v_wind_kite - vel_kite`. Drag is the part along it and lift all the rest, so side force in a turn counts as lift.
- **CL and CD**, labelled as estimates: at an assumed air density of 1.225 kg/m³ and the canopy's area projected along the kite's z axis in the first frame. A run without `canopy_faces` has neither.
- **Pumping power**, the mechanical power at the winches: `winch_force` times `v_reelout`, summed over the winches [W]. Any run logging both columns has it, and the inspector gives each winch its own.
- **Cycle average power**: where the first winch reels out, reels in and reels out again, the power averaged over each complete cycle in time, from the start of one reel-out to the start of the next. A phase changes once the speed passes 0.2 m/s the other way, and a phase shorter than 1 s counts as part of the one around it, so a measured speed jittering around zero at a phase change does not split a cycle; a reel-out starts where the speed last turned positive. It holds that average over the cycle's frames and nothing outside a complete cycle, and a line across every panel marks where each cycle begins and the last one ends.

`pumpingPower(run)` gives the power per frame and each cycle's first and last frame and average power, and `pumpingCycles(times, speed, power)` the cycles of any speed and power series.

## Comparing runs

A run alone says little; the question is usually how it compares, such as with an optimiser's ideal pumping cycle, the flight log a simulation should reproduce, or the previous run. `references` hands the viewer other runs, or bare kite paths where only a trajectory exists, to draw beside the run on the same time cursor:

```tsx
<SymAWEViewer
  src="/runs/today.arrow"
  references={[
    { name: "yesterday", src: "/runs/yesterday.arrow" },
    { name: "optimum", path: { times, positions } },
  ]}
/>
```

Each takes a `name`, unique among them, and one of `src`, `data` or `path`. A `src` loads with the run's `fetchOptions`. A `path` gives the kite's position as flat `[x, y, z, …]` east, north and up [m] at each of its ascending `times` [s].

- **In the scene**, each reference draws its whole kite path in its colour. While the cursor's time lies within its times, a run also draws its structure at its frame nearest that time, in its colour faded towards the sky, and a bare path a marker at its kite. Outside its times only the path stays.
- **In the legend**, each is named in its colour, a switch that hides and shows it everywhere. The names switched off are the view's `hiddenReferences`.
- **On the panels**, a run that has a panel's quantities draws them dashed in its colour, over the run's time axis where their times overlap. Parts it shares with the run, such as a selected or pinned segment of the same structure, compare too.

Times are compared as they are: a reference recorded from another start time is shifted by the host before it is handed over. The settings' `theme.references` sets their colours in order, their path width, how far a structure fades, and whether a run's structure is drawn at all. A reference that fails to load or repeats a name goes to `onError`, and the others are drawn.

## Inspecting a part

Click a point, a segment, the anchor of a winch or a wing to open a box on it, in the scene's top-left corner or, in a viewer narrower than 720 px, under the scrubber; click empty space or × to close it. The part you press is the one picked: the one highlighted under the pointer as you press, even where a playing flight has carried it on since it was drawn or carries it off before you let go. A click reaches 5 px beside the thin segments and the points: it picks the point nearest the pointer there, or else the nearest segment, whichever of them lies in front. The part under the pointer and the selected one are drawn wider in both views, at the settings' `highlight_width`, in their own colour or in `theme.structure.selected`. The box gives the part's name and what the structure document says about it, such as a segment's role, rest length and tether, and its state at the time cursor, each with its unit:

- **Point**: position, velocity and speed, from its slot of `X`/`Y`/`Z` and `VX`/`VY`/`VZ`, and its drag, from its slot of `point_drag`, else the length of its slot of `drag_force_*`.
- **Segment**: the `spring_force` row that indexes it, its length between its two points, its rest length, and its stretch beyond that in mm and as strain in %, as the line colours take it. A segment of a tether a winch reels rests at an even share of the tether length `l_tether` that winch has out, any other at the rest length the document gives it; the former also shows its winch's tether length, winch force and reel-out speed.
- **Wing**: position, velocity and speed of its origin, and roll, pitch and yaw from its quaternion.
- **Winch**: its slot of tether length, reel-out speed, winch force and the winch settings.
- **Tether**: the length of its segments together, their rest length, stretch and strain together, and the force in the segment at each end.

![The inspector on a clicked tether segment: its role, points, rest length and tether, and its force, length and strain at 2 s](https://opensourceawe.github.io/SymAWEViewer/images/v3_inspect.png)

A part the document names beside the selected one, such as a segment's tether or a winch's winch point, is a link to that part. Selecting a part on a run of more than one frame puts its main quantities over the whole run first among the panels, until it is closed or another is selected: a point's height (position z) and drag, a segment's force and stretch, a tether's force at its start and stretch, a wing's height, and a winch's force and reel-out speed. **pin** keeps a quantity as a 2D panel, named after its part, and **CSV** above the panels saves every panel's quantities over time, one row per frame, the time first, in the units the run logged; strain, which no run logs, is saved as a fraction.

The same data is yours to draw in your own layout:

| Export | What it gives |
| --- | --- |
| `runQuantities(run)` | every quantity above, each with its `values`, label and unit, which extend as the run grows, and `logged`, the same as the run logged it |
| `defaultPanels(quantities, openPanels)` | the panels a run opens on, as lists of quantity ids |
| `runTimes(run)` | the time of each frame [s], or the frame numbers without a `time` column, as `.values` |
| `nearestFrame(times, time)` | the frame nearest a time |
| `kiteAttitude(w, x, y, z)` | roll, pitch and yaw [rad] of a quaternion |
| `run.column(name)` | any column of the run, for one not listed: `at(frame, slot)` and `row(frame)` |
| `RunPanels`, `TimePanel` | the scrubber and the panels you hand it, a selected part's first, or the table of a one-frame run, and one panel |
| `run.provenance` | the run's `run` metadata key, decoded |
| `panelsOfRun(choice, run, quantities, openPanels)` | the panels chosen on a run, or its defaults |
| `partQuantities(run, part)` | the state over time of a point, segment, wing, winch or tether |
| `partPanels(part, quantities)` | the panels selecting a part opens, as lists of quantity ids |
| `inDisplayUnits(quantities)` | quantities of one panel in kN, kW and the like where they are large |
| `partFacts(run, part)` | what the structure document says about a part |
| `findQuantity(run, quantities, id)` | a quantity of the run or of a part, by its id |
| `quantitiesCsv(times, header, quantities)` | quantities over time as CSV, in the units the run logged |
| `Inspector` | the side panel on one part |
| `new LineGrades(run)`, `LINE_GRADES`, `gradeLabel(id)` | what a run's lines can be coloured by so far, every such grade, and its label |
| `lineGrades.get(id)` | one grade of every segment in each frame, with its scale so far; `row(frame, until)` gives a share of the peak up to frame `until` |
| `lineColors(values, scale, colours)` | one frame of a grade as segment colours, for `Structure`'s `segmentColors` |
| `runForces(run)` | the force arrows a run's columns can draw |
| `arrowScale(force, span)` | the metres per newton of one force's arrows, for `arrowEnds`, from the kite's `span` |
| `arrowEnds(run, arrows, frame, scale)` | one frame's arrows, for `ForceArrowsView` |
| `ForceArrowsView` | arrows between `ends` in `color`: shafts `width` px wide, heads sized to the kite's `span` |
| `ForceControls`, `NO_FORCES_SHOWN` | the line colour choice and arrow toggles with their legends, and no arrows |
| `lineGradient(colours, compressive)` | a line colour scale as a CSS gradient |
| `pumpingPower(run)`, `pumpingCycles(times, speed, power)` | pumping power per frame, and each complete cycle with its average power |

Each of these takes the `theme` of resolved settings, and draws in the default theme
without one. Software that builds something other than a run viewer can drop
`Structure` into its own `Canvas`, with `highlight` and `onPick` for the groups, `onSelect` for a clicked part, `onHover` for the part under the pointer, and `onMiss` for a click on none. Without `onPick` or `onSelect` the pointer passes through its parts to whatever is behind:

```tsx
import { framing, loadRun, Structure } from "@symawe/viewer";
```

## Playing a run

A run of more than one frame starts playing as soon as it loads, at real time, and loops. Play/pause, the speed buttons, the keys and the scrubber all move the same time cursor. The buttons run from 0.25× to 4×, and the ◀ before them plays backwards at any of them, which marks the clock ◀; a run playing backwards loops from its start to its end. Space plays and pauses, the left and right arrows step a second back or on, and shift with an arrow moves through the speeds, from forwards through the slowest speeds into backwards. The keys go to the viewer last clicked or focused; on a page with one viewer it takes them from the start, and on a page with more, none does until one is clicked, nor after a click outside them all. They are ignored while a text field or list has them, and Space while a button has it. A visitor whose system asks for reduced motion gets the run paused on its first frame.

Behind the kite runs a trail of its path, the mean of the points of its spanwise stations, its bodies and its canopy faces, over the whole flight played so far: before the cursor, or after it while the run plays backwards. The last figure of eight is drawn at full strength, and the path before it fades to a faint line that stays: `theme.scene.trail.faded` says how faint, and 1 turns the fade off. An eight is over once the path, seen from the ground anchor, has crossed itself twice; a flight that never crosses itself keeps its whole trail. The settings' `theme.scene.trail.seconds` shortens the trail to that many seconds; such a trail is cleared by a seek, an arrow step or turning the direction round, and grows again from there.

A run opens on the whole flight: the camera stands still, looking towards +x +y and down, framing the first frame and every place the kite flies through, and "whole flight" returns it there. The settings' `controls.whole_flight: along_x` looks along +x at the middle of the kite's path instead. A free camera that a host places by position in `initialView` is what "whole flight" returns to instead. "follow kite" moves the camera beside the kite, towards the ground station at four kite spans with the tether leading down from it, and carries it along by the kite's every step, so the kite stays where you orbit or pan it to; pressed again it lets go, leaving the camera where it stands. A host's `initialView` of `{ camera: { mode: "follow" } }` opens that way. "reset view", greyed while the camera is where it started, and a double-click on the scene put it back there: where the run opened in the camera's mode, or that mode's opening camera. Scrolling zooms towards what is under the pointer, and the camera never orbits to straight under its target. A view narrower than it is tall widens the field of view to see as far across as a square one. The camera's mode and position are part of the [view](#the-view). On a touch screen a sideways drag orbits, a pinch zooms and two fingers pan, in this view and the kite's own, while a vertical swipe scrolls the page, so the canvas never traps it.

Beside the scene a second view shows the same 3D picture in the kite's own frame: the KA frame of its first wing, origin at the wing's origin, x from the leading edge back, y along the span and z from the bridle up. The kite stands still there while it flies, seen from ahead, so only its deformation moves and the bridle and canopy can be read through a figure eight, while the ground and the trail turn around it. All the scene draws is drawn here too, such as force arrows, line colours, references and the selected part, and only the camera is its own, with its own orbit and "reset view". On a screen narrower than 720 px it stacks under the scene only once "body frame", under the scrubber, asks for it, so a phone keeps its height for the scene. It needs the wing's orientation and origin in the log (`Qw`…`Qz` and the origin slots); the settings' `controls.body_view` turns it off.

The settings' `controls.projection: orthographic` draws the world view without perspective, so distance does not make the kite smaller. A host draws its own lines there with `guides`, such as the path a kite should fly:

```tsx
<SymAWEViewer
  run={run}
  settings={{ controls: { projection: "orthographic" } }}
  guides={[{ points: [[100, -40, 60], [100, 40, 60]], colour: "#2b6cb0", width: 2, dash: 4 }]}
/>
```

Points are in metres in the run's world frame, `width` is in pixels and `dash`, for a dashed line, is in metres. For lines that move with the flight, `guides` takes a function instead: the viewer calls it with the time it draws [s], which may lie between two frames, and draws the lines it gives. A line whose `points` are the same array as before is not built again.

With the settings' `controls.shortcuts` on, F follows the kite, G shows the whole flight, V and B reset the two views, L goes to the next line colour, and X and C switch the aero and drag force arrows. Each letter is printed on its control where the page has a mouse. They work anywhere on the page, but not in a text field. The CSS variable `--symawe-views-height` on an element around the viewer sets the height of the 3D views, for a page with a bar fixed over them.

With the settings' `controls.readout` on, a readout in the corner gives kite speed [m/s], height [m], the force of all winches together [kN], pumping power [kW], the average power of the cycle the cursor is in [kW] and time at the cursor, each only where the run carries it. Height, the run's `height` column or else the kite's mean z, is also a quantity the panels can show.

The settings' `controls.panels` sets how the 2D panels start: `open`, `collapsed` behind a toggle above the scrubber, or `hidden` for the scrubber and play controls alone, which leaves a phone screen to the 3D view. A one-frame run's table follows the same setting, and `hidden` leaves it out.

The 3D views draw the flight between its logged frames too, at every refresh of the screen, so it moves evenly at any speed and logging rate. Positions, force arrows, references and the kite's own frame are blended from the two frames around the time drawn; the numbers, the panels, the line colours and the view's `time` are always those of a logged frame. Following a run that is still growing, the picture glides after the newest frame, one to two frames behind it, and never stops or jumps where frames arrive unevenly or slower than real time. More than a second behind, it goes straight to the newest.

A run that is still growing plays from its first frame and holds at its newest rather than looping; while it plays there, it moves on with each frame that arrives. Its whole flight is not known yet, so it opens following the kite, or on its first frame where it has no kite, and "whole flight" frames what has arrived so far. Once the run ends it loops like any other. A live simulation has nothing to play back: the settings' `controls.timeline: false` leaves out the clock, the scrubber, the play and speed controls, their keys and seeking on a panel, and keeps the cursor on the newest frame.

`kitePath(run)` gives the kite's mean position per frame and `kitePoints(run)` the points it averages. `advanceTime`, `trailStart`, `stepFrame`, `nextSpeed`, `SPEEDS` and `STEP_SECONDS` are the playback rules, for a host driving its own clock through the view's `time`.

## Sharing a run

The "share" button over the scene opens one dialog to share the run on screen: a video of it to post on social media and, where the page around the viewer gives one, a link to it. On a live simulation the video shows the last seconds flown, without having pressed record. A run at rest has no flight to film, so its dialog holds the link alone, and it has no button where the page gives none.

The video opens on what the scene shows, with the same camera, following the kite or standing still, and without what is selected. Toggles choose what is in it, seen at once in the picture beside them:

| Toggle | In the video |
| --- | --- |
| trail | the kite's path behind it |
| aero and drag force arrows | those the run logs |
| line colours | the lines coloured as in the scene, or by the first of `controls.line_colours` the run has where the scene shows their roles |
| flight numbers | speed, height, force, power, cycle average and time, at the top left |
| caption | the line of `controls.video_caption` |
| panels | each 2D panel of the page, under the scene; none at first |

A panel spans the part of the flight that the video shows, so its time cursor crosses it once as the video plays. The panels share at most 55 % of the picture's height, and the scene fills the rest.

The video comes wide (1920 × 1080), square (1080 × 1080) or upright (1080 × 1920), and shows 15, 30 or 60 seconds from the time cursor on, or the whole flight. A slider moves the start. No video lasts longer than a minute: a longer flight plays faster to fit. It is drawn frame by frame rather than recorded, so it plays evenly however slow the device is, at 60 pictures a second. The page has to stay open while it is made, and the flight behind the dialog stands still until it closes: a recorded one plays on from there, a live one from its newest frame.

The result is an MP4 without sound. "share" opens the device's own share menu where the browser has one that takes files, as on most phones, and "save" downloads it. The video is made in the browser and sent nowhere. It is in H.264, which every app takes, or in VP9 or AV1 where the browser cannot make that, and the dialog then says that some apps may refuse it. Browsers make videos only on a page served over HTTPS or from `localhost`.

`link` gives the address to copy. Where a run has no address before the host saves it, `link` is a function that saves it and returns its address. It is called when the visitor asks for a link, with the video as a `File`, or null while none was made, and returns null where the visitor changed their mind. A modal `<dialog>` the host opens meanwhile stands over the viewer's own.

```tsx
<SymAWEViewer src={src} link={location.href} />
<SymAWEViewer run={run} link={async (video) => (await saveRun(run, video)).url} />
```

The settings' `controls.video_caption` writes a line at the top left of every video, such as the site's address, and `controls.video: false` leaves the button out:

```yaml
controls:
  video_caption: symawe.com
```

## Sweeps

`SweepView` compares the runs of a sweep. Hand it the points, each the parameter values a run was made at and that run, already loaded: it reads no manifest and fetches nothing.

```tsx
import { loadRun, SweepView } from "@symawe/viewer";

const points = await Promise.all(
  manifest.map(async ({ parameters, src }) => ({ parameters, run: await loadRun(src) })),
);
<SweepView points={points} onOpen={(point, i) => open(manifest[i].src)} />;
```

It draws one panel per parameter that differs between points, plotting the chosen quantity at the last frame of each run against that parameter. Where more than one parameter varies, a panel draws one curve for each combination of the others' values, named in its legend: a grid of wind speeds and depower settings gives a curve per depower against wind speed, and a curve per wind speed against depower. The list above the panels offers every quantity of `runQuantities` that some run has a value of at its last frame, and a run without one leaves a gap. A cycle's average power ends with its cycle, so it is not among them. Hover a marker to read its parameters and value, and click it to have `onOpen` called with that point and its index.

| Export | What it gives |
| --- | --- |
| `sweepQuantities(points)` | each quantity at the last frame of each run, one value per point |
| `sweepAxes(points)` | the parameters that vary |
| `axisCurves(points, axis)` | the curves along one parameter: the points of each, in its order, and the other parameters it holds |

## Run format

A run is one Arrow IPC file or stream, uncompressed. `streamRun`, which `src` uses,
reads a stream batch by batch as it downloads, and `loadRun` resolves once it
is whole; `decodeRun` takes the bytes of either whole. Both refuse a compressed one by name: arrow-js decodes only codecs
the host registers, and this viewer registers none. A host producing frames
itself builds a `Run` of its structure document and `append`s them, each a
record batch or an object of the columns below by name.

- Schema metadata key `topology` holds an awesIO structure document as JSON:
  `headers`/`units`/`data` blocks referencing each other by name.
- Columns `X`, `Y`, `Z` hold one world-frame position list per row, one row per
  frame, starting with one position per row of the `points` block. Slots after
  those draw no point.
- `spring_force` holds one force per row of the `segments` block, tension positive.
- `aero_force_*` and `drag_force_*` hold one force per slot of `X`, `Y` and `Z`.
- Any other numeric column feeds the panels, as [Time and panels](#time-and-panels) says. A `KiteUtils` `sysstate.yaml` angle is read in radians as KiteUtils logs it, or in degrees where its field metadata key `unit` says `deg` or `deg/s`; one declaring a unit the viewer cannot convert is left out of the panels with a console warning.
- Schema metadata key `run`, optional, says how the run was made, as a JSON object: its `kind` of job, and whatever else the producer records, such as the SymbolicAWEModels job runner's kite, parameters, job key, runner version with its commits, and wall time. The viewer shows it under the "i" button in the scene's bottom-left corner: the run's `note` from its structure document first, then the kind, then each plain entry, then a titled group for each object, its nested entries named by their path.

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
