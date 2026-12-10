# Changelog

## Unreleased

### Added

- `references` draws other runs, or bare kite paths, beside the run on the same time cursor where their times overlap: each kite path in its colour, a run's structure faded at the cursor's time or a marker at a path's kite, a legend entry that hides and shows it, and a run's matching quantities dashed on the panels. The view's `hiddenReferences` holds those switched off, and the settings' `theme.references` styles them.
- Pumping power, winch force times reel-out speed summed over the winches, as a panel quantity, a readout line and a winch's inspector quantity, for any run logging both columns; and the average power of each complete pumping cycle, with a line on every panel where a cycle begins. `pumpingPower` and `pumpingCycles` give the same.
- A documentation site on GitHub Pages: the viewer live on the test fixtures, the README's images rendered from it, and a guide to using it from your own software, whose examples run live.
- `mount(element, props)` draws a viewer into any element, and the standalone build `@symawe/viewer/standalone` carries React and three.js inside it, for a plain HTML page or a three.js application.
- One settings file, YAML or JSON and checked against `schema/settings_schema.yml`, sets how the viewer looks and which of its controls show: scene, ground and grid, fog, lighting, line widths, structure and force colours, trail, fonts, boxes and panels, and the panels a run opens on. `settings` takes a built-in's name, a file's URL or the settings; fields left out take the default, and an unknown field or a bad value is refused by name. symawe.com's look is the default, and `dark` ships beside it.
- What the viewer shows is one view that survives JSON, `ViewerView`: the time cursor, playing and speed, the camera's mode, position and target, the selected part, the panels and whether they are open, and the force toggles. `view` sets it and `initialView` opens each run on it, either in part, and `onViewChange` hears every change. A view from one run opens on another, dropping with a console warning what that run cannot show.
- `actions` adds the host's own buttons to the viewer's toolbar, each called with the view and the run.
- `SweepView` draws a chosen quantity at the last frame of each run of a sweep against each parameter that varies: one panel per parameter, with a curve for each combination of the others. Clicking a point calls `onOpen` with it. `sweepQuantities`, `sweepAxes` and `axisCurves` give the same data.
- A run of one frame lists its quantities as a table of name, value and unit under the 3D view, where a longer run gets the timeline and panels.
- A run's optional `run` metadata key, how it was made, shows under an info button over the scene: its kind, its parameters, the commits it ran from and whatever else it records. It is decoded as `run.provenance`, and `decodeRun` refuses one that is not a JSON object.
- Click a point, segment, winch anchor or wing marker to inspect it: its name and role from the structure document, and its state at the time cursor with units. A pin adds any of these quantities as a 2D panel, and CSV saves the panels' quantities over time.
- A run of more than one frame shows a scrubber and 2D panels under the 3D view, on one time cursor with it. The panels open on winch force, apparent wind, AoA, heading/course, tether length and depower/steering, and a list adds the run's other columns, roll, pitch and yaw, lift, drag, L/D and estimated CL and CD. Angles are in degrees, and heading, course, bearing, roll and yaw stay within one turn, -180° to 180°, with the line broken where one wraps; the time axis is in seconds.
- `runQuantities`, `defaultPanels`, `runTimes`, `nearestFrame`, `kiteAttitude`, `RunPanels`, `TimePanel` and `Run.table` give the same data for a custom layout.
- A run of more than one frame plays on load at real time and loops, paused under reduced motion; play/pause, speed (0.25×–4×, forwards or backwards, a backwards speed and the clock marked ◀), Space, the left and right arrows stepping a second and shift with an arrow changing speed drive the time cursor; the keys go to the viewer last clicked or focused, or to the only one on the page. `stepFrame` and `nextSpeed` give the same steps.
- A 3 s trail behind the kite, whichever way it plays, cleared on a seek; `kitePath` and `kitePoints` give the kite's mean position.
- A flight opens with the camera following the kite, which stays in view for the whole run on a desktop and a phone; a one-frame run opens framed on the structure. "follow kite" lets go and takes hold again, keeping where you orbited or panned to; on a touch screen the canvas lets the page scroll and orbits only for a fine pointer.
- A readout of kite speed, height, winch force and time at the cursor.
- Toggles over the 3D view colour each segment by its spring force, from compression through zero to tension with a legend in N, and draw the aero and drag forces as arrows. `runForces`, `forceColors`, `arrowScale`, `arrowEnds`, `ForceArrowsView` and `ForceControls` give the same for a custom layout.

### Fixed

- A run can log its angles in degrees: an angle column whose Arrow field metadata says `unit: deg` is read as it is, where every angle was taken as radians and a run in degrees showed 57.3 times its angles, heading and course spinning a turn a second. A column declaring a unit the viewer cannot convert is left out with a console warning. A panel of angles held within one turn now spans -180° to 180° with gridlines at -90°, 0° and 90°.
- On a viewer narrower than 720 px, such as a phone, the run's name and legend sit in a band above the scrubber instead of over the scene, where they covered the kite.
- Segments are drawn as fine as on symawe.com: `theme.scene.line_width` is 1 px in the default and dark settings, down from 5 and 2. The selected part's segments are drawn over them at the new `theme.scene.highlight_width`, 5 px, rather than only in another colour.
- A click picks the part it pressed, even where a playing flight carries it off the pointer before the release, and no longer clears the selection when it does. A click reaches 5 px beside a segment or point however thin it is drawn, where a point used to catch clicks within 1/250 of the run's span, tens of pixels when zoomed onto the kite. `Structure` takes `onMiss` for a click on no part, and lets the pointer through its parts where the host passes neither `onPick` nor `onSelect`.
- Force arrows no longer hide the kite they act on: they are sized to the kite rather than to the whole run, so the longest is half the kite's span whatever the tether's length, and drawn as thin lines of `theme.forces.arrow_width` px with small heads, the aero arrows in a blue no segment wears. `ForceArrowsView` takes the shafts' `width` and the kite's `span`, and `framing` frames a subset of points, such as `kitePoints`.
- A run's note opens from the info button rather than covering the top of the 3D view on a desktop; the overlay keeps the run's name, counts and legend. `RunInfo` and `Toolbar` take the `note`, and `RunInfo`'s `provenance` is optional.
- A log written by SymbolicAWEModels is read: its frames carry panel corners and wing and body origins after the points, which were refused before.
- A pan or orbit of the 3D view is kept when the cursor moves; any redraw used to put the camera's target back on the run's centre.

### Changed

- BREAKING: the viewer opens in symawe.com's light look rather than the dark one, which is now `settings="dark"`. The `background`, `palette` and `showOverlay` props and the `children` slot are gone: settings set all of them, and the host's buttons are `actions`. `Palette`, `DEFAULT_PALETTE`, `resolvePalette`, `CHROME` and `SERIES_COLORS` give way to the settings' theme, which `Structure`, `RunPanels`, `TimePanel`, `Inspector`, `ForceControls` and `SweepView` take as `theme`.
- The orbit camera frames the run's first frame and stays put while the cursor moves.
- The kite's height is a panel quantity, so a run of positions only now lists one quantity rather than none.
