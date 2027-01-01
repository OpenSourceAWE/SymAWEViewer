// @vitest-environment happy-dom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { GridMaterial } from "../src/materials";
import type { ViewerView } from "../src/view";
import { fixture, V3_RUN } from "./fixtures";
import { mountedViewer } from "./mounted";
import { drawn } from "./stubCanvas";

vi.mock("@react-three/fiber", async (original) =>
  (await import("./stubCanvas")).stubFiber(await original()),
);

const v3 = fixture(V3_RUN);
const { show, find, click, scrubTo, settle, container } = mountedViewer();

const clock = () => find("[data-clock]")!.textContent;

/** The kite's points in each canvas, as the scene holds them before its `place` moves them. */
const poses = () =>
  drawn.canvases.map(({ scene }) => {
    const points = scene!.getObjectByProperty("type", "Points") as THREE.Points;
    return Array.from(points.geometry.getAttribute("position").array);
  });

/** The ground's grid in the main view. */
const gridDrawn = () => {
  const grids: THREE.Mesh<THREE.PlaneGeometry, GridMaterial>[] = [];
  drawn.scene!.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof GridMaterial) grids.push(object);
  });
  expect(grids).toHaveLength(1);
  return grids[0];
};

/** Tells the observers of each element `selector` finds whether it is on the screen. */
let moveOnScreen: (selector: string, isIntersecting: boolean) => Promise<void>;

beforeEach(() => {
  const observed = new Map<Element, (entries: { isIntersecting: boolean }[]) => void>();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private hear: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(element: Element) {
        observed.set(element, this.hear);
      }
      disconnect() {}
    },
  );
  moveOnScreen = async (selector, isIntersecting) => {
    const within = [...observed].filter(([element]) => element.matches(selector));
    expect(within).not.toHaveLength(0);
    await act(async () => within.forEach(([, hear]) => hear([{ isIntersecting }])));
    await settle();
  };
});

describe("the viewer's drawing", () => {
  it("is on demand, asked for in both views by a change of frame", async () => {
    await show({ data: v3 });
    await click([...container().querySelectorAll("button")].find(
      (button) => button.textContent === "body frame",
    )!);
    expect(drawn.canvases.map(({ frameloop }) => frameloop)).toEqual(["demand", "demand"]);
    const asked = drawn.canvases.map(({ state }) => {
      const invalidate = vi.fn();
      state!.set({ invalidate });
      return invalidate;
    });
    await settle();
    asked.forEach((invalidate) => invalidate.mockClear());
    await scrubTo(30);
    for (const invalidate of asked) expect(invalidate).toHaveBeenCalled();
  });

  it("puts the ground's grid behind the see-through canopy, never over it", async () => {
    await show({ data: v3 });
    const grid = gridDrawn();
    expect(grid.material.transparent).toBe(true);
    expect(grid.renderOrder).toBeLessThan(0);
  });

  it("lays the grid flat at zero height, out to the last bold line around the fog's end", async () => {
    await show({
      data: v3,
      settings: { theme: { scene: { fog: { near: 100, far: 250 }, grid: { section_size: 100 } } } },
    });
    const { min, max } = new THREE.Box3().setFromObject(gridDrawn());
    const corners = [...min.toArray(), ...max.toArray()];
    [-300, 0, -300, 300, 0, 300].forEach((along, i) => expect(corners[i]).toBeCloseTo(along));
  });

  it("stands still in a view off the screen, which catches up once back on it", async () => {
    await show({ data: v3 });
    const before = poses();
    await moveOnScreen("[data-canvas]", false);
    const time = clock();
    await scrubTo(30);
    expect(clock()).not.toBe(time);
    expect(poses()).toEqual(before);
    await moveOnScreen("[data-canvas]", true);
    expect(poses()).not.toEqual(before);
  });

  it("stands still whole off the screen, while the host still hears the view", async () => {
    let heard: ViewerView | undefined;
    const share = vi.fn();
    await show({
      data: v3,
      onViewChange: (view) => (heard = view),
      actions: [{ label: "share", onClick: share }],
    });
    const time = clock();
    await moveOnScreen(":not([data-canvas])", false);
    await scrubTo(30);
    expect(heard!.time).toBeGreaterThan(0);
    expect(clock()).toBe(time);
    await click(find('[aria-label="share"]')!);
    expect(share.mock.lastCall![0]).toEqual(heard);
    await moveOnScreen(":not([data-canvas])", true);
    expect(clock()).not.toBe(time);
  });
});
