import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";
import type * as THREE from "three";
import TestRenderer from "@react-three/test-renderer";
import { SymAWEViewer, type SymAWEViewerProps } from "../src/SymAWEViewer";
import { drawn, type StubCanvas } from "./stubCanvas";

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
      canvas.scene = made.scene.instance as unknown as THREE.Scene;
    }
  }
  drawn.canvases = drawn.canvases.filter((canvas) => canvas.mounted);
  drawn.scene = drawn.canvases[0]?.scene ?? null;
  drawn.state = drawn.canvases[0]?.state ?? null;
}

/** Draws the scene the viewer last rendered, and lets the viewer take in what it reports. */
async function settle() {
  for (let round = 0; round < 2; round++) {
    await act(async () => {});
    await draw();
  }
  await act(async () => {});
}

/** A clock the test moves: runs the animation frames the viewer asked for, at `now` [ms]. */
export function animationFrames() {
  let clock = 0;
  let requests = 0;
  const queued = new Map<number, FrameRequestCallback>();
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    queued.set(++requests, callback);
    return requests;
  });
  vi.stubGlobal("cancelAnimationFrame", (request: number) => queued.delete(request));
  return async (now: number) => {
    clock = now;
    const due = [...queued.values()];
    queued.clear();
    await act(async () => due.forEach((callback) => callback(now)));
    await settle();
  };
}

/** A screen whose primary pointer is `pointer`, which prefers reduced motion. */
export function stubScreen(pointer: "fine" | "coarse") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes(`pointer: ${pointer}`) || query.includes("reduced-motion"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/**
 * A viewer mounted afresh for each test of the file that calls this, on a fine pointer
 * that prefers reduced motion, with the means to drive it as a user does. The file mocks
 * `@react-three/fiber` with `stubFiber`.
 */
export function mountedViewer() {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    stubScreen("fine");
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

  const find = <T extends Element>(selector: string) => container.querySelector<T>(selector);

  async function render(node: ReactNode) {
    await act(async () => root.render(node));
    await settle();
  }

  return {
    settle,
    find,
    /** The element the viewer is mounted in. */
    container: () => container,
    /** Renders `node`, such as a page holding more than one viewer. */
    render,
    async show(props: SymAWEViewerProps) {
      await render(<SymAWEViewer {...props} />);
    },
    /** Takes the viewer down and mounts the next `show` afresh. */
    async remount() {
      await act(async () => root.unmount());
      root = createRoot(container);
    },
    /** The scrubber's frame. */
    scrubberFrame: () => Number(find<HTMLInputElement>('[aria-label="time"]')!.value),
    /** The quantity ids of every series in the panels shown. */
    panelSeries: () =>
      [...container.querySelectorAll("[data-series]")].map((path) =>
        path.getAttribute("data-series"),
      ),
    async click(element: Element | null) {
      await act(async () => element!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      await settle();
    },
    async scrubTo(frame: number) {
      const scrubber = find<HTMLInputElement>('[aria-label="time"]')!;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      await act(async () => {
        setValue.call(scrubber, String(frame));
        scrubber.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await settle();
    },
  };
}
