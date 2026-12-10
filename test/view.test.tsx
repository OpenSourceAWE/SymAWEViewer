// @vitest-environment happy-dom
import { act, useEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import type { RootState } from "@react-three/fiber";
import TestRenderer from "@react-three/test-renderer";
import { SymAWEViewer, type SymAWEViewerProps } from "../src/SymAWEViewer";
import { kitePath } from "../src/parts";
import { framing } from "../src/Structure";
import { columnValues, decodeRun } from "../src/topology";
import { fieldOfView, FIELD_OF_VIEW, kiteAt, threePoint, type ViewerView } from "../src/view";
import { example, fixture, runOf, V3_RUN } from "./fixtures";

/** A canvas the viewer rendered: what it holds, and whether it is still mounted. */
interface StubCanvas {
  content: ReactNode;
  camera?: object;
  mounted: boolean;
}

/**
 * The canvases the viewer rendered, drawn by the test renderer when a test settles, and
 * the scene and three.js state of the one drawn last.
 */
const drawn = vi.hoisted(() => ({
  canvases: [] as StubCanvas[],
  scene: null as THREE.Scene | null,
  state: null as RootState | null,
}));

vi.mock("@react-three/fiber", async (original) => {
  const fiber = await original<typeof import("@react-three/fiber")>();

  function Probe() {
    drawn.state = fiber.useThree();
    return null;
  }

  /** A canvas holding its content for the test renderer to draw, and taking double-clicks. */
  function Canvas({ children, camera, onDoubleClick }: {
    children: ReactNode;
    camera?: object;
    onDoubleClick?: () => void;
  }) {
    const canvas = useRef<StubCanvas>({ content: null, camera, mounted: true });
    canvas.current.content = (
      <>
        {children}
        <Probe />
      </>
    );
    useEffect(() => {
      drawn.canvases.push(canvas.current);
      return () => {
        canvas.current.mounted = false;
      };
    }, []);
    return <div data-canvas onDoubleClick={onDoubleClick} />;
  }
  return { ...fiber, Canvas };
});

type Renderer = Awaited<ReturnType<typeof TestRenderer.create>>;
const renderers = new Map<StubCanvas, Renderer>();

/** Draws each canvas the viewer holds and takes down each it let go of. */
async function draw() {
  for (const canvas of drawn.canvases) {
    const renderer = renderers.get(canvas);
    if (!canvas.mounted) {
      await renderer?.unmount();
      renderers.delete(canvas);
    } else if (renderer) {
      await renderer.update(canvas.content as never);
    } else {
      const made = await TestRenderer.create(canvas.content as never, {
        camera: canvas.camera,
      } as never);
      renderers.set(canvas, made);
      drawn.scene = made.scene.instance as unknown as THREE.Scene;
    }
  }
  drawn.canvases = drawn.canvases.filter((canvas) => canvas.mounted);
}

const v3 = fixture(V3_RUN);
const segmentNames = columnValues<string>(decodeRun(v3).topology.segments, "name");

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("pointer: fine") || query.includes("reduced-motion"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await draw();
  container.remove();
  drawn.scene = null;
  drawn.state = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Draws the scene the viewer last rendered, and lets the viewer take in what it reports. */
async function settle() {
  for (let round = 0; round < 2; round++) {
    await act(async () => {});
    await draw();
  }
  await act(async () => {});
}

async function show(props: SymAWEViewerProps) {
  await act(async () => root.render(<SymAWEViewer {...props} />));
  await settle();
}

const find = <T extends Element>(selector: string) => container.querySelector<T>(selector);

/** The scrubber's frame. */
const scrubberFrame = () => Number(find<HTMLInputElement>('[aria-label="time"]')!.value);

/** The quantity ids of every series in the panels shown. */
const panelSeries = () =>
  [...container.querySelectorAll("[data-series]")].map((path) => path.getAttribute("data-series"));

async function click(element: Element | null) {
  await act(async () => element!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await settle();
}

async function scrubTo(frame: number) {
  const scrubber = find<HTMLInputElement>('[aria-label="time"]')!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(scrubber, String(frame));
    scrubber.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

const forceToggle = (label: string) =>
  [...container.querySelectorAll("label")]
    .find((element) => element.textContent?.includes(label))
    ?.querySelector("input") ?? null;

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

/** How many segments of the kite's path the trail draws, or 0 where it draws none. */
function trailSegments(): number {
  let segments = 0;
  drawn.scene!.traverse((object) => {
    if (object.type === "Line2") {
      const { geometry } = object as LineSegments2;
      segments = Math.min(geometry.instanceCount, geometry.getAttribute("instanceStart").count);
    }
  });
  return segments;
}

const target = () =>
  (drawn.state!.controls as unknown as { target: THREE.Vector3 }).target.clone();

/** The camera's position and what it looks at, as drawn. */
const lensView = () => ({ position: drawn.state!.camera.position.clone(), target: target() });

/** Whether every place the kite flies through is inside the camera's view. */
function seesWholeFlight(): boolean {
  const { camera } = drawn.state!;
  camera.updateMatrixWorld();
  const path = kitePath(decodeRun(v3));
  for (let frame = 0; frame * 3 < path.length; frame++) {
    const { x, y } = threePoint(kiteAt(path, frame)).project(camera);
    if (Math.abs(x) > 1 || Math.abs(y) > 1) return false;
  }
  return true;
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((element) => element.textContent === label)!;

describe("the viewer's view", () => {
  it("round-trips through JSON and opens again as it was", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, onViewChange: (view) => views.push(view) });
    await click(forceToggle("spring force"));
    await scrubTo(20);
    const view = views.at(-1)!;
    const copy = JSON.parse(JSON.stringify(view));
    expect(copy).toEqual(view);

    const pressed: ViewerView[] = [];
    const reported: ViewerView[] = [];
    await act(async () => root.unmount());
    root = createRoot(container);
    await show({
      data: v3,
      view: copy,
      onViewChange: (next) => reported.push(next),
      actions: [{ label: "share", onClick: (shown) => pressed.push(shown) }],
    });
    expect(scrubberFrame()).toBe(20);
    expect(forceToggle("spring force")!.checked).toBe(true);
    await click(find('[aria-label="share"]'));
    expect(pressed).toEqual([view]);
    expect(reported).toEqual([]);
  });

  it("shows the frame, selection and panels a host sets", async () => {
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
    expect(container.textContent).toContain("2.00 s");
    expect(find("[data-inspector]")!.getAttribute("data-inspector")).toBe(`segment ${segment}`);
    expect(panelSeries()).toEqual(["v_app"]);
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
  });

  it("drops with a warning what the run cannot show, keeping the rest", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const views: ViewerView[] = [];
    await show({
      data: v3,
      initialView: {
        time: 1,
        panels: [["v_app", "no_such_column"]],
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

  it("puts the segments back in their role colours when spring force goes off", async () => {
    await show({ data: v3 });
    const roles = segmentColours();
    await click(forceToggle("spring force"));
    expect(segmentColours()).not.toEqual(roles);
    await click(forceToggle("spring force"));
    expect(segmentColours()).toEqual(roles);
  });

  it("opens a new run with the forces off, unless its view says otherwise", async () => {
    await show({ data: v3 });
    await click(forceToggle("spring force"));
    expect(forceToggle("spring force")!.checked).toBe(true);
    await show({ data: v3.slice() });
    expect(forceToggle("spring force")!.checked).toBe(false);

    await show({ data: v3.slice(), initialView: { forces: { spring: true } } });
    expect(forceToggle("spring force")!.checked).toBe(true);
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
    await click(forceToggle("spring force"));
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
    await click(forceToggle("spring force"));
    expect(views.at(-1)!.camera).toEqual(camera);
    const kite = threePoint(kiteAt(kitePath(decodeRun(v3)), 40));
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

  it("starts a trail of the seconds the settings give again at a seek", async () => {
    const settings = { theme: { scene: { trail: { seconds: 1 } } } };
    await show({ data: v3, settings, initialView: { playing: false } });
    await scrubTo(40);
    expect(trailSegments()).toBe(0);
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

describe("the viewer's playback keys and reverse play", () => {
  /** Presses `code` on `target`, with shift where `shift` says. */
  async function press(code: string, { shift = false, target = document.body as Element } = {}) {
    await act(async () =>
      target.dispatchEvent(new KeyboardEvent("keydown", { code, shiftKey: shift, bubbles: true })),
    );
    await settle();
  }
  /** Presses the pointer down on `target`. */
  async function pressOn(target: Element) {
    const down = new PointerEvent("pointerdown", { bubbles: true });
    await act(async () => target.dispatchEvent(down));
  }
  const speedShown = () => {
    const list = find<HTMLSelectElement>('[aria-label="speed"]')!;
    return list.selectedOptions[0].textContent;
  };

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
    expect(container.textContent).toContain("◀ 0.00 s");
    for (let i = 0; i < 9; i++) await press("ArrowRight", { shift: true });
    expect(views.at(-1)!.speed).toBe(4);
    expect(scrubberFrame()).toBe(0);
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

  it("sends the keys only to the viewer last pressed on a page with two", async () => {
    const first: ViewerView[] = [];
    const second: ViewerView[] = [];
    await act(async () =>
      root.render(
        <>
          <div id="first">
            <SymAWEViewer data={v3} onViewChange={(view) => first.push(view)} />
          </div>
          <div id="second">
            <SymAWEViewer data={v3} onViewChange={(view) => second.push(view)} />
          </div>
        </>,
      ),
    );
    await settle();
    await press("ArrowRight");
    expect([first.length, second.length]).toEqual([0, 0]);
    await pressOn(find('#second [aria-label="time"]')!);
    await press("ArrowRight");
    expect([first.length, second.length]).toEqual([0, 1]);
    await pressOn(find('#first [aria-label="time"]')!);
    await press("ArrowLeft", { shift: true });
    expect([first.length, second.length]).toEqual([1, 1]);
    await pressOn(document.body);
    await press("Space");
    expect([first.length, second.length]).toEqual([1, 1]);
  });

  it("plays backwards at a negative speed, looping from the start to the end", async () => {
    const ticks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (tick: FrameRequestCallback) => ticks.push(tick));
    vi.spyOn(performance, "now").mockReturnValue(0);
    await show({ data: v3, initialView: { time: 1, speed: -1, playing: true } });
    const tickAt = async (now: number) => {
      await act(async () => ticks.shift()!(now));
      await settle();
    };
    await tickAt(500);
    expect(scrubberFrame()).toBe(10);
    expect(trailSegments()).toBe(decodeRun(v3).frames.length - 1 - 10);
    await tickAt(1000);
    expect(scrubberFrame()).toBe(0);
    await tickAt(1100);
    expect(scrubberFrame()).toBe(58);
  });
});

describe("the legend on a phone", () => {
  it("lies beside the scene rather than over the kite", async () => {
    await show({ data: v3 });
    const legend = [...container.querySelectorAll("p")].find((line) =>
      line.textContent?.includes("tether, reeled by a winch"),
    );
    expect(legend).toBeDefined();
    const overlaid: HTMLElement[] = [];
    for (let element = legend!.parentElement; element && element !== container; ) {
      if (element.style.position === "absolute") overlaid.push(element);
      element = element.parentElement;
    }
    expect(overlaid).toEqual([]);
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
    const { centre } = framing(decodeRun(structure).frames[0]);
    expect(target().distanceTo(centre)).toBeLessThan(1e-3);
  });
});
