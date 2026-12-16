// @vitest-environment happy-dom
import { act, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { useThree, type RootState } from "@react-three/fiber";
import TestRenderer from "@react-three/test-renderer";
import { CameraRig } from "../src/Scene";
import type { CameraView } from "../src/view";

const BESIDE: CameraView = { mode: "follow", position: [-20, -20, 10], target: [0, 0, 0] };

/** Where the kite of these tests is at `step` [three.js axes], 1 m on from the last. */
const kiteAtStep = (step: number) => new THREE.Vector3(60 + step, 100, -5);

/** The orbit controls, which a drag or zoom moves the lens with and then tells so. */
type Controls = THREE.EventDispatcher<{ change: object }> & {
  target: THREE.Vector3;
  setAzimuthalAngle: (angle: number) => void;
};

describe("the camera following the kite", () => {
  let renderer: Awaited<ReturnType<typeof TestRenderer.create>>;
  let state: RootState;
  let reports: CameraView[];
  /** The lens from the kite as each commit leaves it, before anything can be drawn. */
  let offsets: THREE.Vector3[];

  function Commit({ kite }: { kite: THREE.Vector3 }) {
    state = useThree();
    useLayoutEffect(() => {
      offsets.push(state.camera.position.clone().sub(kite));
    });
    return null;
  }

  const scene = (camera: CameraView, kite: THREE.Vector3) => (
    <>
      <CameraRig camera={camera} kite={kite} onCamera={(moved) => reports.push(moved)} />
      <Commit kite={kite} />
    </>
  );
  const draw = (camera: CameraView, step: number) =>
    renderer.update(scene(camera, kiteAtStep(step)));
  const offset = (step: number) => state.camera.position.clone().sub(kiteAtStep(step));

  /** Moves the lens `metres` towards three.js' +x, as a drag does. */
  const drag = (metres: number) =>
    act(async () => {
      const controls = state.controls as unknown as Controls;
      state.camera.position.x += metres;
      controls.target.x += metres;
      controls.dispatchEvent({ type: "change" });
    });

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    reports = [];
    offsets = [];
    renderer = await TestRenderer.create(scene(BESIDE, kiteAtStep(0)));
  });

  afterEach(async () => {
    await renderer.unmount();
    vi.unstubAllGlobals();
  });

  it("is never a frame behind it, and where the pointer is read from it neither", async () => {
    for (let step = 1; step <= 20; step++) await draw(BESIDE, step);
    for (const each of offsets) expect(each.distanceTo(offsets[0])).toBeLessThan(1e-9);
    const seenFrom = new THREE.Vector3().setFromMatrixPosition(state.camera.matrixWorld);
    expect(seenFrom.distanceTo(state.camera.position)).toBeLessThan(1e-9);
    expect(reports).toEqual([]);
  });

  it("stays where a drag has got to when the cameras reported on the way come back", async () => {
    await drag(1);
    await drag(1);
    const dragged = offset(0);
    expect(reports).toHaveLength(2);
    for (const [i, camera] of [BESIDE, ...reports].entries()) {
      await draw(camera, i + 1);
      expect(offset(i + 1).distanceTo(dragged)).toBeLessThan(1e-9);
    }
    expect(reports).toHaveLength(2);
  });

  it("goes where it is put, though a drag passed there before", async () => {
    await drag(1);
    await draw(reports[0], 1);
    await drag(1);
    await draw(reports[1], 2);
    await draw(BESIDE, 3);
    expect(offset(3).distanceTo(offsets[0])).toBeLessThan(1e-9);
    await draw(reports[0], 4);
    expect(offset(4).x - offsets[0].x).toBeCloseTo(1, 9);
  });

  it("stops there when put somewhere in the middle of a drag's glide", async () => {
    const start = offset(0);
    await act(async () => (state.controls as unknown as Controls).setAzimuthalAngle(1));
    await draw(reports.at(-1)!, 0);
    expect(offset(0).distanceTo(start)).toBeGreaterThan(0.1);
    await draw(BESIDE, 0);
    await act(async () => renderer.advanceFrames(30, 16));
    expect(offset(0).distanceTo(start)).toBeLessThan(1e-9);
  });

  it("turns under a finger, and stands as it did where the page scrolls instead", async () => {
    const surface = state.gl.domElement;
    Object.defineProperty(surface, "clientHeight", { value: 800 });
    const touch = (type: string, pageX: number, pageY: number) =>
      Object.defineProperties(new PointerEvent(type, { pointerType: "touch", isPrimary: true }), {
        pageX: { value: pageX },
        pageY: { value: pageY },
      });
    /** Puts a finger down at the middle and moves it by (x, y) px. */
    const swipe = (x: number, y: number) =>
      act(async () => {
        surface.dispatchEvent(touch("pointerdown", 600, 400));
        document.dispatchEvent(touch("pointermove", 600 + x, 400 + y));
      });
    const start = offset(0);
    expect(surface.style.touchAction).toBe("pan-y");

    await swipe(0, 60);
    expect(offset(0).distanceTo(start)).toBeGreaterThan(0.1);
    await act(async () => surface.dispatchEvent(touch("pointercancel", 600, 460)));
    await act(async () => renderer.advanceFrames(30, 16));
    expect(offset(0).distanceTo(start)).toBeLessThan(1e-9);

    await swipe(60, 0);
    await act(async () => document.dispatchEvent(touch("pointerup", 660, 400)));
    await act(async () => renderer.advanceFrames(30, 16));
    expect(offset(0).distanceTo(start)).toBeGreaterThan(1);
  });
});
