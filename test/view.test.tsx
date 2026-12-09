// @vitest-environment happy-dom
import { act, useEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import type { RootState } from "@react-three/fiber";
import { SymAWEViewer, type SymAWEViewerProps } from "../src/SymAWEViewer";
import { decodeRun, columnValues } from "../src/topology";
import { runOf, example, fixture, V3_RUN } from "./fixtures";
import { kitePath } from "../src/parts";
import { framing } from "../src/Structure";
import { kiteAt, threePoint, type ViewerView } from "../src/view";

/** The scene the stub canvas last drew, its three.js state, and when it is drawn. */
const drawn = vi.hoisted(() => ({
  scene: null as THREE.Scene | null,
  state: null as RootState | null,
  ready: Promise.resolve() as Promise<unknown>,
}));

vi.mock("@react-three/fiber", async (original) => {
  const fiber = await original<typeof import("@react-three/fiber")>();
  // Imported once the mock is in place: the test renderer imports this module.
  const testRenderer = () => import("@react-three/test-renderer").then((module) => module.default);
  type Renderer = Awaited<ReturnType<Awaited<ReturnType<typeof testRenderer>>["create"]>>;

  function Probe() {
    drawn.state = fiber.useThree();
    return null;
  }

  /** The canvas drawn by the test renderer: no WebGL, the same scene graph. */
  function Canvas({ children, camera }: { children: ReactNode; camera?: object }) {
    const content = (
      <>
        {children}
        <Probe />
      </>
    );
    const renderer = useRef<Promise<Renderer> | null>(null);
    const latest = useRef(content);
    latest.current = content;
    useEffect(() => {
      const created = testRenderer().then((TestRenderer) =>
        TestRenderer.create(latest.current, { camera } as never),
      );
      renderer.current = created;
      drawn.ready = created.then((made) => {
        drawn.scene = made.scene.instance as unknown as THREE.Scene;
      });
      return () => {
        created.then((made) => made.unmount());
      };
    }, []);
    useEffect(() => {
      const created = renderer.current!;
      drawn.ready = Promise.all([drawn.ready, created]).then(([, made]) =>
        made.update(latest.current),
      );
    });
    return null;
  }
  return { ...fiber, Canvas };
});

const v3 = fixture(V3_RUN);
const segmentNames = columnValues<string>(decodeRun(v3).topology.segments, "name");

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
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
  container.remove();
  drawn.scene = null;
  drawn.state = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Waits for the test renderer to draw what the viewer last rendered. */
const settle = () => act(() => drawn.ready);

async function show(props: SymAWEViewerProps) {
  await act(async () => root.render(<SymAWEViewer {...props} />));
  await settle();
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
  const colours = segments.geometry.getAttribute("instanceColorStart") as THREE.InterleavedBufferAttribute;
  return Array.from(colours.data.array as Float32Array);
}

const target = () =>
  (drawn.state!.controls as unknown as { target: THREE.Vector3 }).target.clone();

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
    await show({ data: v3, onViewChange: (view) => views.push(view) });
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
