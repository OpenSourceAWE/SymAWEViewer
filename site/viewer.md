## What it draws

Everything is read from the structure document, and nothing is guessed from names:

- **Segments by role.** A segment of a tether some winch reels is the power path; of a tether no winch reels, a tether; one of the pair a pulley trades length between, a pulley line; anything else, fixed bridle.
- **Tubes** as cylinders at their `diameter`, between their two bodies, or as lines where the file gives no `diameter`. Frames carry points only, so a body moves with the mean displacement of the points fixed to it, and a body with none with the bodies its tubes join it to.
- **Points** as round dots, which shrink with a distant kite.
- **Canopy faces** as a translucent surface over their corners.
- **Each `fixed` point** as a cone: the ground anchor.
- **The origin of a wing without a canopy** as a small marker, where the log holds it: the slots behind a frame's points are panel corners, then one origin per orientation in `Qw`, the wings' first.
- **Bodies and spanwise stations** as groups of points. Clicking a point highlights its body, clicking again each station it belongs to.

The settings' `theme.structure` colours each of these. The kite's own view carries a legend of the roles the run has, or the scene where there is no such view. The "i" in the scene's corner opens the run's name, counts and note, how it was made and how to move the view.

![The V3 beam model's bridle up close, pulley lines and fixed bridle in their role colours beside the legend](https://opensourceawe.github.io/SymAWEViewer/images/v3_beam_bridle.png)

## Line colours and forces

A box over the 3D view colours the lines and draws the forces a run carries, at the time cursor, on a run of any length. A run opens with the lines in their role colours and no arrows, and what the run does not log is not offered. In a viewer narrower than 720 px the box folds to a "forces" button and the legend moves out of the scene to a band above the scrubber, so neither covers the kite.

- **Line colours** colour every segment by one of:
  - **force**, its `spring_force` [kN];
  - **stress**, that force over the cross-section of its `diameter` [MPa];
  - **strain**, its length over its unstretched length, less one [%];
  - **share of own peak force**, its tension as a share of the highest tension it carries in the run so far [%], on a scale from 0 to 100 %;
  - **slack**, whether it carries no tension;
  - **drag**, the mean of `point_drag` at its two ends [N].

  Any other scale runs from the run's lowest value, not below zero, to the value 98 % of the run's values stay under, both as far as the run has arrived, so a few extreme lines cannot leave every other one the same colour; anything above saturates. A negative value, such as a compressed line, takes the compression colours down to minus the top of the scale. The legend gives the scale and the range the run really reaches. A segment of a tether a winch reels is unstretched at an even share of the winch's `l_tether`, so its strain does not grow as the tether reels out; any other segment is unstretched at its `rest_length`. The settings' `controls.line_colours` lists which of these the box offers.
- **Aero and drag force arrows** start at each slot of `aero_force_*` or `drag_force_*` holding a force. All arrows of a run share one length per newton, so they can be compared with each other and across frames, and the legend names the longest of each. The longest arrow of the run is half the kite's span, and the arrows are thin lines with small heads, so the kite stays readable under them however long its tether.

The settings' `theme.forces` colours them and sets the arrows' line width. A line colour scale runs from `unloaded` at its bottom through the `tension` colours to its top, and below zero through the `compression` colours.

## Time and panels

A run of more than one frame gets a scrubber and 2D panels under the 3D view, all on one time cursor: drag the scrubber, or click or drag in a panel, to seek. The [view](guide.html#the-view)'s `time` is the cursor, which a host sets and hears. A run with no `time` column runs its cursor in frame numbers.

![The V3 kite's flight paused at 2 s: segments coloured by force and aero force arrows on the kite, and six panels on one time cursor under the scrubber](https://opensourceawe.github.io/SymAWEViewer/images/v3_flight.png)

A run of one frame, such as a steady state, has no timeline: the same quantities are listed under the 3D view as a table of name, value and unit.

The panels open on the settings' `open_panels`, by default apparent wind, winch force, pumping power, height, tether length and steering, and the list above them adds every other number the run logs: each scalar column, and each element of a vector column. The KiteUtils `sysstate.yaml` columns and `height`, `mechanical_power` and `flight_phase` have names and units; any other column is listed under the `name` and `unit` its column metadata gives, else under its own name and unitless. A list holding a value per position slot, such as `point_drag`, belongs to the points instead. Angles are shown in degrees, and a panel of heading, course or another angle held within one turn spans -180° to 180°. A force, power, energy or torque is shown in k from a thousand of its unit and in M from a million, such as kN and kW, all lines of a panel alike; Steering and depower are in %. CSV instead keeps the values and units the run logged, each column's unit in its header. A value is written with three significant figures of the largest the quantity reaches, always with as many decimals, so it neither jitters nor changes width while the run plays. The list leaves out a column holding only zeros or NaN, unless a default panel opens on it.

These quantities are computed rather than read:

- **Roll, pitch and yaw** of the first wing, from its quaternion, as KiteUtils' `euler_KS`: against NED, so a level kite has zero yaw facing north, +90° facing east and -90° facing west.
- **Lift, drag and L/D**, the summed `aero_force_*` split along the apparent wind `v_wind_kite - vel_kite`. Drag is the part along it and lift all the rest, so side force in a turn counts as lift.
- **CL and CD**, labelled as estimates: at an assumed air density of 1.225 kg/m³ and the canopy's area projected along the kite's z axis in the first frame. A run without `canopy_faces` has neither.
- **Pumping power**, the mechanical power at the winches: `winch_force` times `v_reelout`, summed over the winches [W]. Any run logging both columns has it, and the inspector gives each winch its own.
- **Cycle average power**: where the first winch reels out, reels in and reels out again, the power averaged over each complete cycle in time, from the start of one reel-out to the start of the next. A phase changes once the speed passes 0.2 m/s the other way, and a phase shorter than 1 s counts as part of the one around it, so a measured speed jittering around zero at a phase change does not split a cycle; a reel-out starts where the speed last turned positive. It holds that average over the cycle's frames and nothing outside a complete cycle, and a line across every panel marks where each cycle begins and the last one ends.

## Inspecting a part

Click a point, a segment, the anchor of a winch or a wing to open a box on it, in the scene's top-left corner or, in a viewer narrower than 720 px, under the scrubber; click empty space or × to close it. The part you press is the one picked, even where a playing flight carries it off the pointer before you let go, and a click reaches 5 px beside the thin segments and the points: it picks the point nearest the pointer there, or else the nearest segment, whichever of them lies in front. The part under the pointer and the selected one are drawn wider in both views, at the settings' `highlight_width`, in their own colour or in `theme.structure.selected`. The box gives the part's name and what the structure document says about it, such as a segment's role, rest length and tether, and its state at the time cursor, each with its unit:

- **Point**: position, velocity and speed, from its slot of `X`/`Y`/`Z` and `VX`/`VY`/`VZ`, and its drag, from its slot of `point_drag`, else the length of its slot of `drag_force_*`.
- **Segment**: the `spring_force` row that indexes it, its length between its two points, its rest length, and its stretch beyond that in mm and as strain in %, as the line colours take it. A segment of a tether a winch reels rests at an even share of the tether length `l_tether` that winch has out, any other at the rest length the document gives it; the former also shows its winch's tether length, winch force and reel-out speed.
- **Wing**: position, velocity and speed of its origin, and roll, pitch and yaw from its quaternion.
- **Winch**: its slot of tether length, reel-out speed, winch force and the winch settings.
- **Tether**: the length of its segments together, their rest length, stretch and strain together, and the force in the segment at each end.

![The inspector on a clicked tether segment: its role, points, rest length and tether, and its force, length and strain at 2 s](https://opensourceawe.github.io/SymAWEViewer/images/v3_inspect.png)

A part the document names beside the selected one, such as a segment's tether or a winch's winch point, is a link to that part. Selecting a part on a run of more than one frame puts its main quantities over the whole run first among the panels, until it is closed or another is selected: a point's height (position z) and drag, a segment's force and stretch, a tether's force at its start and stretch, a wing's height, and a winch's force and reel-out speed. **pin** keeps a quantity as a 2D panel, named after its part, and **CSV** above the panels saves every panel's quantities over time, one row per frame, the time first, in the units the run logged; strain, which no run logs, is saved as a fraction.

## Playing a run

A run of more than one frame starts playing as soon as it loads, at real time, and loops. Play/pause, the speed buttons, the keys and the scrubber all move the same time cursor. The buttons run from 0.25× to 4×, and the ◀ before them plays backwards at any of them, which marks the clock ◀; a run playing backwards loops from its start to its end. Space plays and pauses, the left and right arrows step a second back or on, and shift with an arrow moves through the speeds, from forwards through the slowest speeds into backwards. The keys go to the viewer last clicked or focused; on a page with one viewer it takes them from the start, and on a page with more, none does until one is clicked, nor after a click outside them all. They are ignored while a text field or list has them, and Space while a button has it. A visitor whose system asks for reduced motion gets the run paused on its first frame.

Behind the kite runs a trail of its path, the mean of the points of its spanwise stations, its bodies and its canopy faces, over the whole flight played so far: before the cursor, or after it while the run plays backwards. The settings' `theme.scene.trail.seconds` shortens it to that many seconds; such a trail is cleared by a seek, an arrow step or turning the direction round, and grows again from there.

A run opens on the whole flight: the camera stands still, framing the first frame and every place the kite flies through, and "whole flight" returns it there. "follow kite" moves the camera beside the kite, towards the ground station at four kite spans with the tether leading down from it, and carries it along by the kite's every step, so the kite stays where you orbit or pan it to; pressed again it lets go, leaving the camera where it stands. A host's `initialView` of `{ camera: { mode: "follow" } }` opens that way. "reset view", greyed while the camera is where it started, and a double-click on the scene put it back there: where the run opened in the camera's mode, or that mode's opening camera. Scrolling zooms towards what is under the pointer, and the camera never orbits to straight under its target. A view narrower than it is tall widens the field of view to see as far across as a square one. The camera's mode and position are part of the [view](guide.html#the-view). On a touch screen a sideways drag orbits, a pinch zooms and two fingers pan, in this view and the kite's own, while a vertical swipe scrolls the page, so the canvas never traps it.

Beside the scene a second view shows the kite in its own frame: the KA frame of its first wing, origin at the wing's origin, x from the leading edge back, y along the span and z from the bridle up. The kite stands still there while it flies, seen from ahead, so only its deformation moves and the bridle and canopy can be read through a figure eight. It shares the scene's highlight, selection and line colours, and has its own orbit and "reset view". On a screen narrower than 720 px it stacks under the scene only once "body frame", under the scrubber, asks for it, so a phone keeps its height for the scene. It needs the wing's orientation and origin in the log (`Qw`…`Qz` and the origin slots); the settings' `controls.body_view` turns it off.

With the settings' `controls.readout` on, a readout in the corner gives kite speed [m/s], height [m], the force of all winches together [kN], pumping power [kW], the average power of the cycle the cursor is in [kW] and time at the cursor, each only where the run carries it. Height, the run's `height` column or else the kite's mean z, is also a quantity the panels can show.

The settings' `controls.panels` sets how the 2D panels start: `open`, `collapsed` behind a toggle above the scrubber, or `hidden` for the scrubber and play controls alone, which leaves a phone screen to the 3D view. A one-frame run's table follows the same setting, and `hidden` leaves it out.
