// @vitest-environment happy-dom
import { act, Children, type PropsWithChildren, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { bodyPlaces } from "../src/BodyView";
import { kitePath, kitePoints, pointPick } from "../src/parts";
import { quaternionAt, runTimes } from "../src/quantities";
import { referenceColour } from "../src/ReferenceView";
import { RunScene, type RunPicture } from "../src/RunCanvas";
import { GridMaterial, TrailMaterial } from "../src/materials";
import { SymAWEViewer } from "../src/SymAWEViewer";
import { DEFAULT_THEME } from "../src/settings";
import { framing, pixelSize, segmentPickThreshold } from "../src/Structure";
import { decodeRun, openRun, Run, RunColumn } from "../src/run";
import { columnValues } from "../src/topology";
import {
  fieldOfView,
  FIELD_OF_VIEW,
  kiteAt,
  threePoint,
  viewPoint,
  type PartialView,
  type ViewerView,
} from "../src/view";
import {
  eightAt,
  example,
  fixture,
  FRAMES_PER_EIGHT,
  growingV3Run,
  growTo,
  oneCycle,
  reelingV3Log,
  retimedV3,
  runOf,
  V3_RUN,
  withoutRows,
} from "./fixtures";
import { animationFrames, mountedViewer, stubScreen } from "./mounted";
import { drawn, type StubCanvas } from "./stubCanvas";

vi.mock("@react-three/fiber", async (original) =>
  (await import("./stubCanvas")).stubFiber(await original()),
);

const v3 = fixture(V3_RUN);
const segmentNames = columnValues<string>(decodeRun(v3).topology.segments, "name");

const {
  show,
  render,
  find,
  click,
  scrubTo,
  settle,
  scrubberFrame,
  panelSeries,
  container,
  remount,
} = mountedViewer();

const bodyFrameButton = () =>
  [...container().querySelectorAll("button")].find(
    (button) => button.textContent === "body frame",
  ) ?? null;

const forceToggle = (label: string) =>
  [...container().querySelectorAll("label")]
    .find((element) => element.textContent?.includes(label))
    ?.querySelector("input") ?? null;

/** The list choosing what colours the lines. */
const lineChoice = () =>
  [...container().querySelectorAll("label")]
    .find((element) => element.textContent?.startsWith("colour"))
    ?.querySelector("select") ?? null;

/** Colours the lines by `grade`, or by role for "", as a user picks it from the list. */
async function colourLinesBy(grade: string) {
  const select = lineChoice()!;
  await act(async () => {
    select.value = grade;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}

/** The colours of the structure's segments, as drawn. */
function segmentColours(): number[] {
  const lines: LineSegments2[] = [];
  drawn.scene!.traverse((object) => {
    if (object instanceof LineSegments2) lines.push(object);
  });
  const segments = lines.reduce((most, line) =>
    line.geometry.instanceCount > most.geometry.instanceCount ? line : most,
  );
  const colours = segments.geometry.getAttribute("instanceColorStart");
  return Array.from((colours as THREE.InterleavedBufferAttribute).data.array);
}

/** Each piece of the trail, with the material that says how much of it is drawn. */
function trailLines() {
  const lines: (LineSegments2 & { material: TrailMaterial })[] = [];
  drawn.scene!.traverse((object) => {
    const line = object as (typeof lines)[number];
    if (line.material instanceof TrailMaterial) lines.push(line);
  });
  return lines;
}

/** The geometry of each piece of the trail. */
const trailPieces = () => trailLines().map(({ geometry }) => geometry);

/** How far behind the kite the trail is at full strength and has faded, in frames, and to what. */
function trailFade() {
  const { full, faint, faded } = trailLines()[0].material.uniforms;
  return { full: full.value, faint: faint.value, faded: faded.value };
}

/** How many segments of the kite's path the trail draws, or 0 where it draws none. */
function trailSegments(): number {
  return trailLines()
    .filter(({ visible }) => visible)
    .reduce((segments, { geometry, material }) => {
      const ahead = Math.max(-material.uniforms.behind.value, 0);
      return segments + geometry.getAttribute("instanceStart").count - ahead;
    }, 0);
}

const target = () =>
  (drawn.state!.controls as unknown as { target: THREE.Vector3 }).target.clone();

/** The camera's position and what it looks at, as drawn. */
const lensView = () => ({ position: drawn.state!.camera.position.clone(), target: target() });

/** The highest place in the view [-1 to 1] that no button over it covers. */
const BELOW_BUTTONS = 0.7;

/** Where the camera sees `point`, across and up the view [-1 to 1]. */
function seenAt(point: THREE.Vector3): THREE.Vector3 {
  const { camera } = drawn.state!;
  camera.updateMatrixWorld();
  return point.clone().project(camera);
}

/** Whether every place the kite flies through is in the camera's view, below the buttons. */
function seesWholeFlight(): boolean {
  const path = kitePath(decodeRun(v3))!.values;
  for (let frame = 0; frame * 3 < path.length; frame++) {
    const { x, y } = seenAt(threePoint(kiteAt(path, frame)));
    if (Math.abs(x) > 1 || y < -1 || y > BELOW_BUTTONS) return false;
  }
  return true;
}

/** Expects the first frame of `data` in the middle of the view below the buttons, and none of it under them. */
function expectFramed(data: ArrayBuffer | Uint8Array) {
  const { frames } = decodeRun(data);
  const { x, y } = seenAt(framing(frames[0]).centre);
  expect(x).toBeCloseTo(0, 4);
  expect(y).toBeCloseTo((BELOW_BUTTONS - 1) / 2, 2);
  const places = Array.from({ length: frames[0].x.length }, (_, i) =>
    seenAt(threePoint([frames[0].x[i], frames[0].y[i], frames[0].z[i]])),
  );
  expect(Math.max(...places.map((place) => place.y))).toBeLessThan(BELOW_BUTTONS);
}

const button = (label: string) =>
  [...container().querySelectorAll("button")].find((element) => element.textContent === label)!;

describe("the viewer's view", () => {
  it("round-trips through JSON and opens again as it was", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, onViewChange: (view) => views.push(view) });
    await colourLinesBy("strain");
    await click(forceToggle("aero force arrows"));
    await scrubTo(20);
    const view = views.at(-1)!;
    const copy = JSON.parse(JSON.stringify(view));
    expect(copy).toEqual(view);

    const pressed: ViewerView[] = [];
    const reported: ViewerView[] = [];
    await remount();
    await show({
      data: v3,
      view: copy,
      onViewChange: (next) => reported.push(next),
      actions: [{ label: "share", onClick: (shown) => pressed.push(shown) }],
    });
    expect(scrubberFrame()).toBe(20);
    expect(lineChoice()!.value).toBe("strain");
    expect(forceToggle("aero force arrows")!.checked).toBe(true);
    await click(find('[aria-label="share"]'));
    expect(pressed).toEqual([view]);
    expect(reported).toEqual([]);
  });

  it("shows the frame, selection and panels a host sets, the selection's plots first", async () => {
    const segment = segmentNames[3];
    await show({
      data: v3,
      view: {
        time: 2,
        selection: { kind: "segment", name: segment },
        panels: [["v_app"]],
        panelsOpen: true,
      },
    });
    expect(scrubberFrame()).toBe(40);
    expect(container().textContent).toContain("0:02.0 / 0:03.0");
    expect(find("[data-inspector]")!.getAttribute("data-inspector")).toBe(`segment ${segment}`);
    expect(panelSeries()).toEqual([
      `segment:${segment}/force`,
      `segment:${segment}/stretch`,
      "v_app",
    ]);
  });

  it("moves the cursor where the host's view moves it, and reports seeks", async () => {
    const times: number[] = [];
    const onViewChange = (view: ViewerView) => times.push(view.time);
    await show({ data: v3, view: { time: 1 }, onViewChange });
    expect(scrubberFrame()).toBe(20);
    await show({ data: v3, view: { time: 2.5 }, onViewChange });
    expect(scrubberFrame()).toBe(50);
    await scrubTo(10);
    expect(times.at(-1)).toBeCloseTo(0.5, 9);
    expect(scrubberFrame()).toBe(50);
    const plot = find("svg[style*='crosshair']")!;
    Object.assign(plot, { setPointerCapture: () => {} });
    await act(async () =>
      plot.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 44 })),
    );
    expect(times.at(-1)).toBe(0);
    await act(async () =>
      plot.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 10_000 })),
    );
    expect(times.at(-1)).toBeCloseTo(3, 9);
  });

  it("drops with a warning what the run cannot show, keeping the rest", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const views: ViewerView[] = [];
    await show({
      data: v3,
      initialView: {
        time: 1,
        panels: [["v_app", "no_such_column"], ["v_app"]],
        selection: { kind: "segment", name: "no such segment" },
        wobble: 3,
      } as never,
      onViewChange: (view) => views.push(view),
    });
    expect(scrubberFrame()).toBe(20);
    expect(panelSeries()).toEqual(["v_app"]);
    expect(find("[data-inspector]")).toBeNull();
    const dropped = warn.mock.calls.map(([message]) => String(message)).filter((message) =>
      message.includes("dropped"),
    );
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatch(/: panel no_such_column, selection, wobble$/);
  });

  it("takes a field given as undefined as left out, and drops one no view has", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const views: ViewerView[] = [];
    const initialView = { time: undefined, selection: undefined, toString: 1 } as never;
    await show({ data: v3, initialView, onViewChange: (view) => views.push(view) });
    await scrubTo(20);
    expect(Object.hasOwn(views.at(-1)!, "toString")).toBe(false);
    const dropped = warn.mock.calls.map(String).filter((message) => message.includes("dropped"));
    expect(dropped).toEqual([expect.stringMatching(/: toString$/)]);
  });

  it("opens free on a run with no kite for a view that follows one, and says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { topology } = decodeRun(v3);
    const kiteless = runOf(withoutRows(topology, "spanwise_stations", "canopy_faces"));
    await show({
      data: kiteless,
      initialView: { camera: { mode: "follow", position: [5, 0, 1], target: [0, 0, 0] } },
    });
    expectFramed(kiteless);
    expect(warn.mock.calls.map(String)).toContainEqual(expect.stringMatching(/dropped .*: camera/));
  });

  it("reads nothing of the log again as a host that sets the view moves the cursor", async () => {
    const run = growingV3Run(61, true);
    const view: PartialView = {
      selection: { kind: "segment", name: segmentNames[3] },
      panels: [[`segment:${segmentNames[3]}/strain`]],
    };
    const copy = () => structuredClone(view);
    await show({ run, view: { ...copy(), time: 1 } });
    const read = vi.spyOn(RunColumn.prototype, "at");
    await show({ run, view: { ...copy(), time: 2 } });
    expect(scrubberFrame()).toBe(40);
    expect(read).not.toHaveBeenCalled();
  });

  it("puts the segments back in their role colours when the lines go back to role", async () => {
    await show({ data: v3 });
    const roles = segmentColours();
    await colourLinesBy("force");
    const byForce = segmentColours();
    expect(byForce).not.toEqual(roles);
    await colourLinesBy("peak");
    expect(segmentColours()).not.toEqual(byForce);
    await colourLinesBy("");
    expect(segmentColours()).toEqual(roles);
  });

  it("opens a new run in role colours with no arrows, unless its view says otherwise", async () => {
    await show({ data: v3 });
    await colourLinesBy("force");
    await show({ data: v3.slice() });
    expect(lineChoice()!.value).toBe("");
    expect(forceToggle("aero force arrows")!.checked).toBe(false);

    await show({ data: v3.slice(), initialView: { lines: "slack", forces: { aero: true } } });
    expect(lineChoice()!.value).toBe("slack");
    expect(forceToggle("aero force arrows")!.checked).toBe(true);
  });

  it("offers only the grades the settings list, and drops another from a view", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const settings = { controls: { line_colours: ["strain", "drag"] } } as never;
    await show({ data: v3, settings, initialView: { lines: "force" } });
    const offered = [...lineChoice()!.querySelectorAll("option")].map(({ value }) => value);
    expect(offered).toEqual(["", "strain"]);
    expect(lineChoice()!.value).toBe("");
    expect(warn.mock.calls.map(String)).toContainEqual(expect.stringMatching(/dropped .*: lines$/));
  });

  /** Moves the orbit controls' target to `point`, as a pan by the user does. */
  async function pan(to: (target: THREE.Vector3) => THREE.Vector3) {
    const controls = drawn.state!.controls as unknown as THREE.EventDispatcher<{
      change: object;
    }> & { target: THREE.Vector3 };
    await act(async () => {
      controls.target.copy(to(controls.target.clone()));
      controls.dispatchEvent({ type: "change" });
    });
    await settle();
  }

  it("leaves the camera target where the user put it through a scrub or a toggle", async () => {
    await show({ data: v3, initialView: { camera: { mode: "free" } } });
    const put = new THREE.Vector3(3, 40, -7);
    await pan(() => put);
    await scrubTo(30);
    await colourLinesBy("force");
    expect(target()).toEqual(put);
  });

  it("follows the kite on a flight, the target staying where the user put it beside it", async () => {
    const views: ViewerView[] = [];
    await show({
      data: v3,
      initialView: { camera: { mode: "follow" } },
      onViewChange: (view) => views.push(view),
    });
    expect(find('[aria-pressed="true"]')?.textContent).toBe("follow kite");
    await pan((target) => target.add(new THREE.Vector3(1, 2, 3)));
    const { camera } = views.at(-1)!;
    expect(camera.mode).toBe("follow");
    await scrubTo(40);
    await colourLinesBy("force");
    expect(views.at(-1)!.camera).toEqual(camera);
    const kite = threePoint(kiteAt(kitePath(decodeRun(v3))!.values, 40));
    expect(target().distanceTo(kite.add(threePoint(camera.target)))).toBeLessThan(1e-3);
  });

  it("opens a flight on the whole of it, and goes back there from following the kite", async () => {
    await show({ data: v3 });
    expect(find('[aria-pressed="true"]')?.textContent).toBe("whole flight");
    expect(seesWholeFlight()).toBe(true);
    const opening = lensView();
    await click(button("follow kite"));
    await scrubTo(40);
    await pan((target) => target.add(new THREE.Vector3(5, 0, 0)));
    await click(button("whole flight"));
    expect(find('[aria-pressed="true"]')?.textContent).toBe("whole flight");
    expect(lensView().position.distanceTo(opening.position)).toBeLessThan(1e-3);
    expect(lensView().target.distanceTo(opening.target)).toBeLessThan(1e-3);
  });

  it("looks towards +x and +y over the whole flight, down on it", async () => {
    await show({ data: v3 });
    const opening = lensView();
    const [x, y, z] = viewPoint(opening.target.sub(opening.position));
    expect(x).toBeGreaterThan(0);
    expect(y).toBeCloseTo(x, 2);
    expect(z).toBeLessThan(0);
  });

  it("looks along +x at the kite over the whole flight where the settings say so", async () => {
    const settings = { controls: { whole_flight: "along_x" } } as const;
    const run = growingV3Run(1);
    await show({ run, settings, initialView: { camera: { mode: "free" } } });
    const opening = lensView();
    const kite = threePoint(kiteAt(kitePath(run)!.values, 0));
    expect(seenAt(kite).x).toBeCloseTo(0, 4);
    const looks = opening.target.clone().sub(opening.position).normalize();
    expect(looks.x).toBeCloseTo(1, 9);
    expect(seesWholeFlight()).toBe(true);

    await click(button("follow kite"));
    await act(async () => growTo(run, 61));
    await settle();
    await click(button("whole flight"));
    expect(seesWholeFlight()).toBe(true);
  });

  it("follows the kite from beside it, and lets go of it where the camera stands", async () => {
    await show({ data: v3 });
    await scrubTo(40);
    await click(button("follow kite"));
    const kite = threePoint(kiteAt(kitePath(decodeRun(v3))!.values, 40));
    const { span } = framing(decodeRun(v3).frames[0], kitePoints(decodeRun(v3)));
    expect(target().distanceTo(kite)).toBeLessThan(1e-3);
    expect(lensView().position.distanceTo(kite)).toBeLessThan(5 * span);
    expect(button("reset view").disabled).toBe(true);
    const beside = lensView();
    await click(button("follow kite"));
    await scrubTo(10);
    expect(lensView().position.distanceTo(beside.position)).toBeLessThan(1e-2);
  });

  it("puts the camera back where it started by the reset button or a double-click", async () => {
    await show({ data: v3 });
    const opening = lensView();
    expect(button("reset view").disabled).toBe(true);
    for (const reset of [() => click(button("reset view")), () => doubleClick()]) {
      await pan((target) => target.add(new THREE.Vector3(3, 1, -2)));
      expect(button("reset view").disabled).toBe(false);
      await reset();
      expect(button("reset view").disabled).toBe(true);
      expect(lensView().position.distanceTo(opening.position)).toBeLessThan(1e-3);
      expect(lensView().target.distanceTo(opening.target)).toBeLessThan(1e-3);
    }
  });

  it("offers a host that sets the view the camera the run opened with", async () => {
    const views: ViewerView[] = [];
    const onViewChange = (view: ViewerView) => views.push(view);
    await show({ data: v3, view: {}, onViewChange });
    const opening = lensView();
    const moved: PartialView = {
      camera: { mode: "free", position: [50, 0, 10], target: [0, 0, 0] },
    };
    await show({ data: v3, view: moved, onViewChange });
    expect(button("reset view").disabled).toBe(false);
    await click(button("reset view"));
    await show({ data: v3, view: views.at(-1)!, onViewChange });
    expect(lensView().position.distanceTo(opening.position)).toBeLessThan(1e-3);
    expect(button("reset view").disabled).toBe(true);
  });

  async function doubleClick() {
    const canvas = find("[data-canvas]")!;
    await act(async () => canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    await settle();
  }

  it("zooms towards the pointer, and never orbits to straight under the target", async () => {
    await show({ data: v3 });
    const controls = drawn.state!.controls as unknown as {
      zoomToCursor: boolean;
      maxPolarAngle: number;
    };
    expect(controls.zoomToCursor).toBe(true);
    expect(controls.maxPolarAngle).toBeLessThan(Math.PI);
  });

  it("draws the trail over the whole flight so far, through a seek", async () => {
    await show({ data: v3, initialView: { playing: false } });
    await scrubTo(40);
    expect(trailSegments()).toBe(40);
  });

  it("draws a trail of the seconds the settings give, through a seek, a step and a turn", async () => {
    const settings = { theme: { scene: { trail: { seconds: 1 } } } };
    await show({ data: v3, settings, initialView: { playing: false } });
    await scrubTo(40);
    expect(trailSegments()).toBe(20);
    await press("ArrowLeft");
    expect(trailSegments()).toBe(20);
    await click(find('[aria-label="play backwards"]'));
    expect(trailSegments()).toBe(20);
  });

  /** The V3 kite of the first frame, flown along `eights` lying eights at 20 frames a second. */
  function eightsRun(eights: number): Run {
    const { x, y, z } = decodeRun(v3).frames[0];
    const run = new Run(example("v3_psm_structure"));
    const middle = eightAt(10);
    for (let frame = 0; frame < eights * FRAMES_PER_EIGHT + 20; frame++) {
      const [X, Y, Z] = eightAt(frame).map((along, axis) =>
        [x, y, z][axis].map((point) => point + along - middle[axis]),
      );
      run.append({ time: frame / 20, X, Y, Z });
    }
    run.end();
    return run;
  }

  it("draws the last eight at full strength and what came before it faintly", async () => {
    const run = eightsRun(4);
    await show({ run, initialView: { playing: false, time: 10 } });
    expect(trailFade().full).toBe(200);
    await scrubTo(3.5 * FRAMES_PER_EIGHT);
    const { full, faint, faded } = trailFade();
    expect(Math.abs(full - FRAMES_PER_EIGHT)).toBeLessThan(10);
    expect(faint).toBeGreaterThan(full);
    expect(faint).toBeLessThan(2 * FRAMES_PER_EIGHT);
    expect(faded).toBe(DEFAULT_THEME.scene.trail.faded);
    expect(trailSegments()).toBe(3.5 * FRAMES_PER_EIGHT);
  });

  it("draws the eight ahead at full strength while the run plays backwards", async () => {
    const settings = { theme: { scene: { trail: { faded: 0.5 } } } };
    const time = (0.5 * FRAMES_PER_EIGHT) / 20;
    await show({
      run: eightsRun(4),
      settings,
      initialView: { playing: false, speed: -1, time },
    });
    const { full, faded } = trailFade();
    expect(Math.abs(full - FRAMES_PER_EIGHT)).toBeLessThan(10);
    expect(faded).toBe(0.5);
  });
});

describe("fieldOfView", () => {
  const across = (aspect: number) =>
    Math.tan(THREE.MathUtils.degToRad(fieldOfView(aspect) / 2)) * aspect;

  it("keeps the camera's field of view in a view at least as wide as tall", () => {
    expect(fieldOfView(1)).toBe(FIELD_OF_VIEW);
    expect(fieldOfView(2)).toBe(FIELD_OF_VIEW);
  });

  it("sees as far across in a narrow view as in a square one", () => {
    expect(across(0.5)).toBeCloseTo(across(1), 9);
    expect(across(0.25)).toBeCloseTo(across(1), 9);
  });
});

/** Presses `key` on `target`, with shift where `shift` says and as a held key where `repeat` does. */
async function press(
  key: string,
  { shift = false, repeat = false, target = document.body as Element } = {},
) {
  const init = { key, code: key, shiftKey: shift, repeat, bubbles: true };
  await act(async () => target.dispatchEvent(new KeyboardEvent("keydown", init)));
  await settle();
}

/** Presses the pointer down on `target`. */
async function pressOn(target: Element) {
  const down = new PointerEvent("pointerdown", { bubbles: true });
  await act(async () => target.dispatchEvent(down));
}

describe("the viewer's playback keys and reverse play", () => {
  const speedShown = () =>
    [...container().querySelectorAll('[aria-label="speed"] [aria-pressed="true"]')]
      .map((button) => button.textContent)
      .join(" ");

  it("steps a second either way with the arrows, stopping at the run's ends", async () => {
    await show({ data: v3 });
    await press("ArrowRight");
    expect(scrubberFrame()).toBe(20);
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(scrubberFrame()).toBe(0);
  });

  it("changes speed with shift and the arrows, through the list into reverse", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, onViewChange: (view) => views.push(view) });
    for (let i = 0; i < 3; i++) await press("ArrowLeft", { shift: true });
    expect(views.at(-1)!.speed).toBe(-0.25);
    expect(speedShown()).toBe("◀ 0.25×");
    expect(container().textContent).toContain("◀ 0:00.0");
    for (let i = 0; i < 9; i++) await press("ArrowRight", { shift: true });
    expect(views.at(-1)!.speed).toBe(4);
    expect(scrubberFrame()).toBe(0);
  });

  it("offers each speed as a button, and a switch playing backwards at it", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, onViewChange: (view) => views.push(view) });
    await click(button("2×"));
    await click(find('[aria-label="play backwards"]'));
    expect(views.map(({ speed }) => speed)).toEqual([2, -2]);
    await click(button("0.5×"));
    await click(find('[aria-label="play backwards"]'));
    expect(views.map(({ speed }) => speed)).toEqual([2, -2, -0.5, 0.5]);
  });

  it("leaves the keys to a form field outside the viewer", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, onViewChange: (view) => views.push(view) });
    const field = document.createElement("input");
    document.body.append(field);
    await press("ArrowRight", { target: field });
    await press("ArrowLeft", { shift: true, target: field });
    await press("Space", { target: field });
    field.remove();
    expect(views).toEqual([]);
  });

  it("leaves Space to a focused checkbox", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, onViewChange: (view) => views.push(view) });
    await press("Space", { target: find("input[type=checkbox]")! });
    expect(views).toEqual([]);
  });

  it("plays and pauses with Space, with shift held too", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, initialView: { playing: false }, onViewChange: (view) => views.push(view) });
    await press("Space");
    await press("Space", { shift: true });
    expect(views[0].playing).toBe(true);
    expect(views.at(-1)!.playing).toBe(false);
  });

  it("acts once for a held Space or letter, and goes on for a held arrow", async () => {
    const views: ViewerView[] = [];
    const settings = { controls: { shortcuts: true } };
    await show({ data: v3, settings, onViewChange: (view) => views.push(view) });
    await press("ArrowRight", { repeat: true });
    expect(scrubberFrame()).toBe(20);
    await press("f");
    await press("f", { repeat: true });
    expect(views).toHaveLength(2);
    await press("Space");
    await press("Space", { repeat: true });
    expect(views.at(-1)!.playing).toBe(true);
  });

  it("sends the keys only to the viewer last pressed on a page with two", async () => {
    const first: ViewerView[] = [];
    const second: ViewerView[] = [];
    const settings = { controls: { shortcuts: true } };
    await render(
      <>
        <div id="first">
          <SymAWEViewer data={v3} settings={settings} onViewChange={(view) => first.push(view)} />
        </div>
        <div id="second">
          <SymAWEViewer data={v3} settings={settings} onViewChange={(view) => second.push(view)} />
        </div>
      </>,
    );
    await press("ArrowRight");
    await press("f");
    expect([first.length, second.length]).toEqual([0, 0]);
    await pressOn(find('#second [aria-label="time"]')!);
    await press("ArrowRight");
    await press("f");
    expect([first.length, second.length]).toEqual([0, 2]);
    await pressOn(find('#first [aria-label="time"]')!);
    await press("ArrowLeft", { shift: true });
    expect([first.length, second.length]).toEqual([1, 2]);
    await pressOn(document.body);
    await press("Space");
    expect([first.length, second.length]).toEqual([1, 2]);
  });

  it("plays backwards at a negative speed, looping from the start to the end", async () => {
    const tickAt = animationFrames();
    await show({ data: v3, initialView: { time: 1, speed: -1, playing: true } });
    await tickAt(500);
    expect(scrubberFrame()).toBe(10);
    expect(trailSegments()).toBe(decodeRun(v3).frames.length - 1 - 10);
    await tickAt(1000);
    expect(scrubberFrame()).toBe(0);
    await tickAt(1100);
    expect(scrubberFrame()).toBe(58);
  });
});

describe("the info box", () => {
  it("tells of a click on a part only where one inspects", async () => {
    await show({ data: v3 });
    expect(container().textContent).toContain("to inspect it");
    await show({ data: v3, settings: { controls: { inspector: false } } });
    expect(container().textContent).toContain("to orbit");
    expect(container().textContent).not.toContain("to inspect it");
  });
});

describe("the scene of the V3 run", () => {
  it("sizes its force arrows to the kite, not to the tether", async () => {
    await show({ data: v3 });
    const before = new Set<THREE.Object3D>();
    drawn.scene!.traverse((object) => before.add(object));
    await click(forceToggle("aero force arrows"));
    const shafts: LineSegments2[] = [];
    drawn.scene!.traverse((object) => {
      if (object instanceof LineSegments2 && !before.has(object)) shafts.push(object);
    });
    expect(shafts).toHaveLength(1);
    const ends = shafts[0].geometry.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute;
    const flat = ends.data.array;
    const lengths = Array.from({ length: flat.length / 6 }, (_, i) =>
      Math.hypot(...[0, 1, 2].map((axis) => flat[i * 6 + 3 + axis] - flat[i * 6 + axis])),
    );
    const run = decodeRun(v3);
    const kite = framing(run.frames[0], kitePoints(run)).span;
    expect(Math.max(...lengths)).toBeGreaterThan(0.1 * kite);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(0.5 * kite);
  });

  it("reaches 5 px beside a segment and the run's farthest point for a click, in both views", async () => {
    await show({ data: v3 });
    await click(bodyFrameButton());
    const run = decodeRun(v3);
    const { line_width } = DEFAULT_THEME.scene;
    const { centre, span } = framing(run.frames[0]);
    const { position, quaternion } = bodyPlaces(run)!(0);
    const centres = [centre, centre.clone().applyQuaternion(quaternion).add(position)];
    drawn.canvases.forEach(({ state }, view) => {
      const { raycaster, camera, size, advance } = state!;
      advance(0);
      const farthest = camera.position.distanceTo(centres[view]) + span;
      const pixel = pixelSize(camera, farthest, size.height);
      expect(raycaster.params.Points.threshold).toBeCloseTo(5 * pixel, 6);
      expect(raycaster.params.Line2).toEqual({ threshold: segmentPickThreshold(line_width) });
    });
  });
});

describe("the viewer on a log that repeats a time", () => {
  it("plays backwards through the frames that share it", async () => {
    const tickAt = animationFrames();
    const stalled = retimedV3((time) => (time > 0.97 && time < 1.07 ? 1 : time));
    await show({ data: stalled, initialView: { time: 1.2, speed: -1, playing: true } });
    for (let now = 50; now <= 600; now += 50) await tickAt(now);
    expect(scrubberFrame()).toBe(12);
  });
});

describe("the viewer on a one-frame structure", () => {
  const structure = runOf(example("v3_psm_structure"));

  it("opens framed on the structure, with no scrubber and no panels", async () => {
    const views: ViewerView[] = [];
    await show({ data: structure, onViewChange: (view) => views.push(view) });
    expect(find('[aria-label="time"]')).toBeNull();
    expect(panelSeries()).toEqual([]);
    expect(find('[aria-pressed]')).toBeNull();
    expect(views).toEqual([]);
    expectFramed(structure);
  });

  it("has no body view, logging no orientation", async () => {
    await show({ data: structure });
    expect(drawn.canvases).toHaveLength(1);
    expect(bodyPlaces(decodeRun(structure))).toBeUndefined();
  });
});

/** Positions of the kite's points [three.js axes], as `canvas` draws them. */
function kiteDrawn(canvas: StubCanvas): THREE.Vector3[] {
  const all: THREE.Points[] = [];
  canvas.scene!.traverse((object) => {
    if (object instanceof THREE.Points) all.push(object);
  });
  const points = all.reduce((most, next) =>
    next.geometry.getAttribute("position").count > most.geometry.getAttribute("position").count
      ? next
      : most,
  );
  points.updateWorldMatrix(true, false);
  const positions = points.geometry.getAttribute("position");
  return kitePoints(decodeRun(v3)).map((i) =>
    new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(points.matrixWorld),
  );
}

/** Every mesh, line and set of points `canvas` draws, placed where it is drawn. */
function drawnObjects(canvas: StubCanvas): THREE.Mesh[] {
  const objects: THREE.Mesh[] = [];
  canvas.scene!.updateMatrixWorld(true);
  canvas.scene!.traverse((object) => {
    if ("geometry" in object) objects.push(object as THREE.Mesh);
  });
  return objects;
}

/** What `object` draws, wherever it is placed. */
function look({ type, geometry, material }: THREE.Mesh) {
  const place = geometry.getAttribute("instanceStart") ?? geometry.getAttribute("position");
  const { array } =
    place instanceof THREE.InterleavedBufferAttribute
      ? place.data
      : (place as THREE.BufferAttribute);
  const colours =
    material instanceof GridMaterial
      ? [material.uniforms.cellColour.value, material.uniforms.sectionColour.value]
      : [(material as THREE.MeshBasicMaterial).color];
  const colour = colours.map((one) => one.getHexString()).join();
  return { type, points: Array.from(array), colour };
}

/** The farthest any of the kite's points moved between `from` and `to`. */
const farthestMove = (from: THREE.Vector3[], to: THREE.Vector3[]) =>
  Math.max(...from.map((point, i) => point.distanceTo(to[i])));

describe("the body view", () => {
  it("puts the wing's origin at zero and its KA axes along x, y and z", () => {
    const run = decodeRun(v3);
    const frame = 60;
    const { position, quaternion } = bodyPlaces(run)!(frame);
    const [w, x, y, z] = quaternionAt(run)!(frame);
    const attitude = new THREE.Quaternion(x, y, z, w);
    const origin = new THREE.Vector3().fromArray(run.frames[frame].wings);
    for (const axis of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
      const place = new THREE.Vector3(...axis).applyQuaternion(attitude).add(origin);
      const seen = threePoint([place.x, place.y, place.z]);
      seen.applyQuaternion(quaternion).add(position);
      expect(seen.distanceTo(threePoint([...axis]))).toBeLessThan(1e-3);
    }
  });

  it("draws all the world view does, moved as one, force arrows and references too", async () => {
    const run = decodeRun(v3);
    const path = { times: runTimes(run).values, positions: kitePath(run)!.values };
    await show({
      data: v3,
      references: [{ name: "path", path }],
      initialView: { time: 1, forces: { aero: true, drag: true } },
    });
    await click(bodyFrameButton());
    const [world, body] = drawn.canvases.map((canvas) => drawnObjects(canvas));
    const { aero, drag } = DEFAULT_THEME.forces;
    const colours = world.map((object) => `#${look(object).colour}`);
    const reference = referenceColour(DEFAULT_THEME, 0);
    expect(colours).toEqual(expect.arrayContaining([aero, drag, reference]));
    expect(body.map(look)).toEqual(world.map(look));
    const place = body[0].matrixWorld.clone().multiply(world[0].matrixWorld.clone().invert());
    expect(place.equals(new THREE.Matrix4())).toBe(false);
    world.forEach((object, i) => {
      const moved = place.clone().multiply(object.matrixWorld).toArray();
      body[i].matrixWorld.toArray().forEach((value, at) => expect(value).toBeCloseTo(moved[at], 3));
    });
  });

  it("is under the pointer where it will be drawn, before it is drawn again", async () => {
    await show({ data: v3 });
    await click(bodyFrameButton());
    await scrubTo(60);
    const stale: number[] = [];
    drawn.canvases[1].scene!.traverse((object) => {
      if (!(object instanceof THREE.Points)) return;
      const before = object.matrixWorld.clone();
      object.updateWorldMatrix(true, false);
      if (!before.equals(object.matrixWorld)) stale.push(object.id);
    });
    expect(stale).toEqual([]);
  });

  it("holds the kite still while it flies, seen from ahead", async () => {
    await show({ data: v3 });
    await click(bodyFrameButton());
    expect(drawn.canvases).toHaveLength(2);
    const [world, body] = drawn.canvases;
    const before = { world: kiteDrawn(world), body: kiteDrawn(body) };
    await scrubTo(60);
    expect(farthestMove(before.world, kiteDrawn(world))).toBeGreaterThan(1);
    expect(farthestMove(before.body, kiteDrawn(body))).toBeLessThan(0.3);
    const { target } = body.state!.controls as unknown as { target: THREE.Vector3 };
    const lens = body.state!.camera.position.clone().sub(target).normalize();
    expect(lens.x).toBeCloseTo(-1);
  });

  it("goes back to where it opened by its reset button and by its letter, once moved", async () => {
    await show({ data: v3, settings: { controls: { shortcuts: true } } });
    await click(bodyFrameButton());
    const reset = find<HTMLButtonElement>('[aria-label="reset body view"]')!;
    const { camera, controls } = drawn.canvases[1].state!;
    const opened = camera.position.clone();
    for (const goBack of [() => click(reset), () => press("b")]) {
      await act(async () => {
        camera.position.y += 5;
        (controls as unknown as THREE.EventDispatcher<{ change: object }>).dispatchEvent({
          type: "change",
        });
      });
      await settle();
      expect(camera.position.distanceTo(opened)).toBeGreaterThan(1);
      expect(reset.disabled).toBe(false);
      await goBack();
      expect(camera.position.distanceTo(opened)).toBeLessThan(1e-9);
      expect(reset.disabled).toBe(true);
    }
  });

  it("makes room in a narrow view by its lens, as the world view does, and stays at its start", async () => {
    await show({ data: v3 });
    await click(bodyFrameButton());
    const { state } = drawn.canvases[1];
    const opened = state!.camera.position.clone();
    await act(async () => state!.setSize(300, 600));
    await settle();
    expect(state!.camera.position.distanceTo(opened)).toBeLessThan(1e-9);
    expect((state!.camera as THREE.PerspectiveCamera).fov).toBeCloseTo(fieldOfView(0.5));
    expect(find<HTMLButtonElement>('[aria-label="reset body view"]')!.disabled).toBe(true);
  });

  it("is left out when the settings turn it off", async () => {
    await show({ data: v3, settings: { controls: { body_view: false } } });
    expect(drawn.canvases).toHaveLength(1);
    expect(bodyFrameButton()).toBeNull();
  });
});

describe("the selected part", () => {
  const row = 3;
  const selection = { kind: "segment", name: segmentNames[row] } as const;
  /** Width and colour of the line drawn over the selected segment in each view. */
  const marked = () =>
    drawn.canvases.map(({ scene }) => {
      const lines: LineSegments2[] = [];
      scene!.traverse((object) => {
        if (object.type === "LineSegments2") lines.push(object as LineSegments2);
      });
      const line = lines.find(({ geometry }) => geometry.instanceCount === 1)!;
      const { data } = line.geometry.getAttribute("instanceColorStart") as
        THREE.InterleavedBufferAttribute;
      return { width: line.material.linewidth, colour: Array.from(data.array) };
    });

  it("is drawn wider in its own colour, the same in both views", async () => {
    await show({ data: v3, initialView: { selection } });
    await click(bodyFrameButton());
    const colour = segmentColours().slice(row * 6, row * 6 + 6);
    expect(marked()).toEqual([{ width: 5, colour }, { width: 5, colour }]);
  });

  it("drops the station a click on a point marked, once another part is clicked", async () => {
    await show({ data: v3 });
    /** The marks and clicks of the structure as the viewer last drew it. */
    const structure = () => {
      const parts = Children.toArray(
        (drawn.canvases[0].content as ReactElement<PropsWithChildren>).props.children,
      ).flat() as ReactElement<{ picture: RunPicture }>[];
      return parts.find(({ type }) => type === RunScene)!.props.picture.marks;
    };
    const run = decodeRun(v3);
    const point = kitePoints(run)[0];
    const names = columnValues<string>(run.topology.points, "name");
    await act(async () => {
      structure().onPick!(pointPick(run, point));
      structure().onSelect!({ kind: "point", name: names[point] });
    });
    await settle();
    expect(structure().highlight).not.toBeNull();
    await act(async () => structure().onSelect!(selection));
    await settle();
    expect(structure().highlight).toBeNull();
    expect(structure().selected).toEqual(selection);
  });

  it("takes the colour the settings give it", async () => {
    const settings = { theme: { structure: { selected: "#ffffff" } } };
    await show({ data: v3, settings, initialView: { selection } });
    expect(marked()[0].colour).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe("the scene on a phone", () => {
  /** Whether `element` lies over the scene rather than beside it. */
  function overlaid(element: HTMLElement): boolean {
    for (let each = element; each !== container(); each = each.parentElement!) {
      if (each.style.position === "absolute") return true;
    }
    return false;
  }

  it("has the legend and the inspector beside it rather than over the kite", async () => {
    await show({ data: v3, initialView: { selection: { kind: "segment", name: segmentNames[3] } } });
    const legend = [...container().querySelectorAll("p")].find((line) =>
      line.textContent?.includes("tether, reeled by a winch"),
    );
    expect(overlaid(legend!)).toBe(false);
    expect(overlaid(find<HTMLElement>("[data-inspector]")!)).toBe(false);
  });

  it("turns under a finger in both views, and leaves vertical swipes to the page", async () => {
    stubScreen("coarse");
    await show({ data: v3 });
    await click(bodyFrameButton());
    expect(drawn.canvases).toHaveLength(2);
    for (const { state } of drawn.canvases) {
      const { domElement } = state!.controls as unknown as { domElement: HTMLElement };
      expect(domElement.style.touchAction).toBe("pan-y");
    }
    expect(find<HTMLButtonElement>('[aria-label="reset body view"]')!.disabled).toBe(true);
  });

  it("offers no resetting of the body view where the settings switch it off", async () => {
    await show({ data: v3, settings: { controls: { reset_view: false } } });
    await click(bodyFrameButton());
    expect(drawn.canvases).toHaveLength(2);
    expect(find('[aria-label="reset body view"]')).toBeNull();
  });

  it("spaces its panels by half the settings' gap", async () => {
    await show({ data: v3, settings: { theme: { surface: { gap: 20 } } } });
    const grid = find("[data-series]")!.closest<HTMLElement>("[style*='grid-template-columns']")!;
    expect(grid.style.gap).toBe("10px");
    expect(grid.style.marginTop).toBe("10px");
  });

  it("keeps the whole view until the body view is asked for", async () => {
    await show({ data: v3 });
    expect(drawn.canvases).toHaveLength(1);
    expect(bodyFrameButton()!.getAttribute("aria-pressed")).toBe("false");
    await click(bodyFrameButton());
    expect(drawn.canvases).toHaveLength(2);
    await click(bodyFrameButton());
    expect(drawn.canvases).toHaveLength(1);
  });

  it("folds the line colours and force arrows to a button until opened", async () => {
    await show({ data: v3 });
    const folded = find<HTMLDetailsElement>("details:has(select)")!;
    expect(folded.open).toBe(false);
    expect(folded.querySelector("summary")!.textContent).toBe("forces");
  });
});

describe("the viewer on a run that is still growing", () => {
  /** `run` grown to `frames` frames while the viewer shows it. */
  async function growWhileShown(run: Run, frames: number) {
    await act(async () => growTo(run, frames));
    await settle();
  }

  it("extends its scrubber as frames arrive, opening on the whole run's panels", async () => {
    const run = growingV3Run(1);
    await show({ run });
    const scrubber = () => find<HTMLInputElement>('[aria-label="time"]')!;
    expect(scrubber().max).toBe("0");
    await growWhileShown(run, 31);
    expect(scrubber().max).toBe("30");
    const grownPanels = panelSeries();

    await remount();
    await show({ data: v3 });
    expect(grownPanels).toEqual(panelSeries());
  });

  it("follows the newest frame while it plays there, and stays put when paused", async () => {
    const tick = animationFrames();
    const run = growingV3Run(1);
    await show({ run, initialView: { playing: true } });
    await tick(0);
    await growWhileShown(run, 10);
    await tick(16);
    expect(scrubberFrame()).toBe(9);
    await growWhileShown(run, 20);
    await tick(32);
    expect(scrubberFrame()).toBe(19);

    await click(find('[aria-label="pause"]'));
    await growWhileShown(run, 30);
    await tick(48);
    expect(scrubberFrame()).toBe(19);
  });

  it("stays on the newest frame, with nothing to play or seek, without a timeline", async () => {
    const views: ViewerView[] = [];
    const run = growingV3Run(1);
    const settings = { controls: { timeline: false } };
    await show({ run, settings, onViewChange: (view) => views.push(view) });
    await growWhileShown(run, 31);
    const drawn = target().clone();
    for (const control of ['[aria-label="pause"]', '[aria-label="play"]', '[aria-label="time"]']) {
      expect(find(control)).toBeNull();
    }
    expect(find("[data-clock]")).toBeNull();
    expect(find('[aria-label="speed"]')).toBeNull();
    expect(panelSeries()).toContain("height");

    await press("ArrowLeft");
    const plot = find('[data-series="height"]')!.closest("svg")!;
    plot.setPointerCapture = () => {};
    await pressOn(plot);
    await settle();
    expect(target().distanceTo(drawn)).toBe(0);
    expect(views).toEqual([]);

    await act(async () => run.end());
    await settle();
    expect(target().distanceTo(drawn)).toBe(0);
    await click(button("follow kite"));
    expect(views.at(-1)!.time).toBe(runTimes(run).values.at(-1));
  });

  it("plays on from where it was paused, though frames arrived since", async () => {
    const tick = animationFrames();
    const run = growingV3Run(10);
    await show({ run, initialView: { playing: true } });
    await tick(0);
    await tick(1000);
    expect(scrubberFrame()).toBe(9);
    await click(find('[aria-label="pause"]'));
    await growWhileShown(run, 61);
    await click(find('[aria-label="play"]'));
    await tick(1100);
    expect(scrubberFrame()).toBe(11);
  });

  it("opens on what its initial view asks for once the frames it needs arrive", async () => {
    const run = growingV3Run(1);
    const views: ViewerView[] = [];
    await show({
      run,
      initialView: { time: 2 },
      onViewChange: (view) => views.push(view),
    });
    await growWhileShown(run, 21);
    expect(scrubberFrame()).toBe(20);
    await click(find('[aria-label="follow"], [aria-pressed="true"]'));
    expect(views.at(-1)!.camera.mode).toBe("free");
    await growWhileShown(run, 61);
    expect(scrubberFrame()).toBe(40);
    await scrubTo(5);
    await act(async () => run.end());
    await settle();
    expect(scrubberFrame()).toBe(5);
  });

  it("plays at real time behind the newest frame, holding there rather than looping", async () => {
    const tick = animationFrames();
    const run = growingV3Run(21);
    await show({ run, initialView: { playing: true, time: 0 } });
    await tick(0);
    await tick(500);
    expect(scrubberFrame()).toBe(10);
    await tick(5000);
    expect(scrubberFrame()).toBe(20);
  });

  it("colours a line by its share of the peak so far, though the cursor stands still", async () => {
    const run = growingV3Run(2);
    await show({ run, initialView: { lines: "peak" } });
    await growWhileShown(run, 61);
    const grown = segmentColours();
    await remount();
    await show({ run, initialView: { lines: "peak" } });
    expect(grown).toEqual(segmentColours());
  });

  it("keeps the camera where it is as frames arrive", async () => {
    const views: ViewerView[] = [];
    const run = growingV3Run(1);
    await show({ run, onViewChange: (view) => views.push(view) });
    const before = target();
    await growWhileShown(run, 61);
    expect(target().distanceTo(before)).toBe(0);
    expect(views).toEqual([]);
  });

  it("draws and reads out the cycle average once a run watched from its start ends", async () => {
    const log = reelingV3Log(oneCycle);
    const run = openRun(log.schema, "growing");
    run.append(log);
    await show({
      run,
      settings: { controls: { readout: true, open_panels: [["cycle_power"]] } },
      initialView: { time: 10 },
    });
    const averageDrawn = () =>
      [...container().querySelectorAll('[data-series="cycle_power"] path')].some((path) =>
        path.getAttribute("d"),
      );
    expect(averageDrawn()).toBe(false);
    expect(find("dl")!.textContent).not.toContain("cycle average");
    await act(async () => run.end());
    await settle();
    expect(averageDrawn()).toBe(true);
    expect(find("dl")!.textContent).toContain("cycle average");
  });

  it("leaves a camera asked to stand free where it opened as frames arrive", async () => {
    const run = growingV3Run(1);
    await show({ run, initialView: { camera: { mode: "free" } } });
    const opened = lensView();
    await growWhileShown(run, 61);
    expect(lensView()).toEqual(opened);
    expect(button("reset view").disabled).toBe(true);
  });

  it("keeps the camera it opened with when the settings change after the run ends", async () => {
    const run = growingV3Run(21);
    await show({ run });
    const opened = lensView();
    await act(async () => run.end());
    await show({ run, settings: { controls: { add_panel: false } } });
    expect(lensView()).toEqual(opened);
    expect(button("reset view").disabled).toBe(true);
  });

  it("opens following the kite, and frames what has arrived by whole flight", async () => {
    const run = growingV3Run(1);
    await show({ run });
    expect(find('[aria-pressed="true"]')?.textContent).toBe("follow kite");
    await growWhileShown(run, 31);
    expect(button("reset view").disabled).toBe(true);
    await click(button("whole flight"));
    expect(button("reset view").disabled).toBe(true);
    await growWhileShown(run, 61);
    const before = target();
    await click(button("whole flight"));
    expect(target().distanceTo(before)).toBeGreaterThan(0);
    expect(seesWholeFlight()).toBe(true);
    expect(button("reset view").disabled).toBe(true);
  });

  it("extends its trail by its last piece alone, leaving the rest as built", async () => {
    const flight = decodeRun(v3);
    const run = new Run(example("v3_psm_structure"));
    const appendTo = (frames: number) => {
      for (let frame = run.length; frame < frames; frame++) {
        const { x, y, z } = flight.frames[frame % flight.length];
        run.append({ time: frame * 0.05, X: x, Y: y, Z: z });
      }
    };
    appendTo(300);
    await show({ run, initialView: { playing: false, time: 280 * 0.05 } });
    expect(trailSegments()).toBe(280);
    const [first, last] = trailPieces();
    await act(async () => appendTo(310));
    await settle();
    expect(trailSegments()).toBe(280);
    expect(trailPieces()[0]).toBe(first);
    expect(trailPieces()[1]).not.toBe(last);
  });

  it("shows a run grown to its end as it shows the same file loaded whole", async () => {
    const initialView: PartialView = {
      selection: { kind: "segment", name: segmentNames[3] },
      lines: "force",
      panels: [["winch_force"], [`segment:${segmentNames[3]}/force`]],
      camera: { mode: "follow" },
    };
    const opened = { initialView };
    await show({ data: v3, ...opened });
    await scrubTo(30);
    const whole = { html: container().innerHTML, colours: segmentColours() };

    await remount();
    const run = growingV3Run(1);
    await show({ run, ...opened });
    await growWhileShown(run, 61);
    await act(async () => run.end());
    await scrubTo(30);
    expect(container().innerHTML).toBe(whole.html);
    expect(segmentColours()).toEqual(whole.colours);
  });
});

