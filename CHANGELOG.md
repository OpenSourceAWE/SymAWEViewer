# Changelog

## Unreleased

### Added

- A documentation site on GitHub Pages: the viewer live on the test fixtures, the README's images rendered from it, and a guide to using it from your own software, whose examples run live.
- `mount(element, props)` draws a viewer into any element, and the standalone build `@symawe/viewer/standalone` carries React and three.js inside it, for a plain HTML page or a three.js application.
- `SweepView` draws a chosen quantity at the last frame of each run of a sweep against each parameter that varies: one panel per parameter, with a curve for each combination of the others. Clicking a point calls `onOpen` with it. `sweepQuantities`, `sweepAxes` and `axisCurves` give the same data.
- A run of one frame lists its quantities as a table of name, value and unit under the 3D view, where a longer run gets the timeline and panels.
- A run's optional `run` metadata key, how it was made, shows under an info button over the scene: its kind, its parameters, the commits it ran from and whatever else it records. It is decoded as `run.provenance`, and `decodeRun` refuses one that is not a JSON object.
- Click a point, segment, winch anchor or wing marker to inspect it: its name and role from the structure document, and its state at the time cursor with units. A pin adds any of these quantities as a 2D panel, and CSV saves the panels' quantities over time.
- A run of more than one frame shows a scrubber and 2D panels under the 3D view, on one time cursor with it. The panels open on winch force, apparent wind, AoA, heading/course, tether length and depower/steering, and a list adds the run's other columns, roll, pitch and yaw, lift, drag, L/D and estimated CL and CD. Angles are in degrees.
- `onFrameChange` reports the frame the cursor moved to; `runQuantities`, `defaultPanels`, `runTimes`, `nearestFrame`, `kiteAttitude`, `RunPanels`, `TimePanel` and `Run.table` give the same data for a custom layout.
- A run of more than one frame plays on load at real time and loops, paused under reduced motion; play/pause, speed (0.25×–4×) and Space drive the time cursor.
- A 3 s trail behind the kite, cleared on a seek; `kitePath` and `kitePoints` give the kite's mean position.
- A "follow kite" camera beside orbit, which keeps where you orbited or panned to; on a touch screen the canvas lets the page scroll and orbits only for a fine pointer.
- A readout of kite speed, height, winch force and time at the cursor.
- `theme` sets ground, grid, fog, trail, unlit materials and the colours of text, the force toggles, the inspector and the run info; `background` is also the fog colour. `DEFAULT_SCENE` and `resolveScene` give the scene drawn.
- `panels` starts the 2D panels, or a one-frame run's table, `"open"`, `"collapsed"` or `"hidden"`.
- Toggles over the 3D view colour each segment by its spring force, from compression through zero to tension with a legend in N, and draw the aero and drag forces as arrows. `runForces`, `forceColors`, `arrowScale`, `arrowEnds`, `ForceArrowsView` and `ForceControls` give the same for a custom layout, and `palette` takes `compression`, `unloaded`, `tension`, `aero` and `drag`.

### Fixed

- A log written by SymbolicAWEModels is read: its frames carry panel corners and wing and body origins after the points, which were refused before.
- A pan or orbit of the 3D view is kept when the cursor moves; any redraw used to put the camera's target back on the run's centre.

### Changed

- The orbit camera frames the run's first frame and stays put while the cursor moves.
- The kite's height is a panel quantity, so a run of positions only now lists one quantity rather than none.
