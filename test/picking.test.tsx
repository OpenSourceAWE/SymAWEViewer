// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { events, useStore, type RootState } from "@react-three/fiber";
import TestRenderer from "@react-three/test-renderer";
import { kitePath, kitePoints, type Part } from "../src/parts";
import { decodeRun } from "../src/run";
import { Structure } from "../src/Structure";
import { canopyPositions, columnValues } from "../src/topology";
import { kiteAt, threePoint } from "../src/view";
import { fixture, V3_RUN } from "./fixtures";

const run = decodeRun(fixture(V3_RUN));
const path = kitePath(run)!.values;
const names = columnValues<string>(run.topology.points, "name");
const kite = new Set(kitePoints(run));

/** How far the kite flies between the frames tested here [m], and how far its camera is. */
const FLOWN = 300;
const DISTANCE = 35;

/** Frame `frame` of the run, carried `metres` along x. */
function carried(frame: number, metres: number) {
  const pose = run.frames[frame];
  return { ...pose, x: pose.x.map((x) => x + metres) };
}

describe("a press on a flying kite", () => {
  let renderer: Awaited<ReturnType<typeof TestRenderer.create>>;
  let store: ReturnType<typeof useStore>;
  let selected: Part | null;
  let hovered: (Part | null)[];

  function Store() {
    store = useStore();
    return null;
  }

  const scene = (frame: number, metres: number, drawnHovered?: Part | null) => (
    <>
      <Store />
      <Structure
        run={run}
        frame={carried(frame, metres)}
        onSelect={(part) => (selected = part)}
        onMiss={() => (selected = null)}
        onHover={(part) => hovered.push(part)}
        hovered={drawnHovered}
      />
    </>
  );

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    hovered = [];
    renderer = await TestRenderer.create(scene(0, 0));
    store.getState().setEvents(events(store));
    press(new THREE.Vector3());
    await renderer.update(scene(40, FLOWN));
    const { camera, scene: drawn, size }: RootState = store.getState();
    // Both set by the WebGL renderer, which the tests draw without.
    drawn.updateMatrixWorld();
    drawn.traverse((object) => {
      if (object instanceof LineSegments2) object.material.resolution.set(size.width, size.height);
    });
    const centre = threePoint(kiteAt(path, 40)).add(new THREE.Vector3(FLOWN, 0, 0));
    camera.position.copy(centre).add(new THREE.Vector3(-0.6, 0.3, 0.8).setLength(DISTANCE));
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    await act(async () => renderer.advanceFrames(1, 16));
  });

  afterEach(async () => {
    await renderer.unmount();
    vi.unstubAllGlobals();
  });

  /** Where point `index` is drawn [three.js axes]. */
  const drawnAt = (index: number) => {
    const { x, y, z } = carried(40, FLOWN);
    return threePoint([x[index], y[index], z[index]]);
  };

  /** A pointer event of `type`, of pointer `pointerId`, where `place` is seen. */
  function pointerAt(type: string, place: THREE.Vector3, pointerId = 1): PointerEvent {
    const { camera, size } = store.getState();
    const { x, y } = place.clone().project(camera);
    const native = new PointerEvent(type, { pointerId, isPrimary: true });
    Object.defineProperties(native, {
      offsetX: { value: ((x + 1) / 2) * size.width },
      offsetY: { value: ((1 - y) / 2) * size.height },
    });
    return native;
  }

  /**
   * Clicks with pointer `pointerId` where `place` is seen, and gives the part selected. The
   * canvas hears the press before the scene does, or after it where `sceneFirst`.
   */
  function press(place: THREE.Vector3, pointerId = 1, sceneFirst = false): Part | null {
    const { gl, events } = store.getState();
    const native = pointerAt("pointerdown", place, pointerId);
    selected = null;
    const hearers = [
      () => gl.domElement.dispatchEvent(native),
      () => events.handlers!.onPointerDown(native),
    ];
    for (const hear of sceneFirst ? hearers.reverse() : hearers) hear();
    gl.domElement.dispatchEvent(new PointerEvent("pointerup", { pointerId }));
    return selected;
  }

  it("selects the point under the pointer, though lines end there", () => {
    for (const index of kite) {
      const place = drawnAt(index);
      const picked = press(place);
      expect(picked?.kind).toBe("point");
      const { camera, size } = store.getState();
      const apart = drawnAt(names.indexOf(picked!.name)).project(camera).sub(place.project(camera));
      expect(Math.hypot(apart.x * size.width, apart.y * size.height) / 2).toBeLessThan(1);
    }
  });

  it("keeps the selection through a pinch, whichever finger lifts first", () => {
    const { domElement } = store.getState().gl;
    const finger = (type: string, pointerId: number) =>
      new PointerEvent(type, { pointerId, isPrimary: pointerId === 1 });
    for (const first of [1, 2]) {
      const kept = press(drawnAt([...kite][0]));
      expect(kept).not.toBeNull();
      for (const id of [1, 2]) domElement.dispatchEvent(finger("pointerdown", id));
      for (const id of [first, 3 - first]) domElement.dispatchEvent(finger("pointerup", id));
      expect(selected).toEqual(kept);
    }
  });

  it("selects the line under the pointer, not one nearer the camera beside it", () => {
    const segments = columnValues<string>(run.topology.segments, "name");
    const ends = columnValues<[string, string]>(run.topology.segments, "points");
    const middles = ends.map(([a, b]) =>
      drawnAt(names.indexOf(a)).lerp(drawnAt(names.indexOf(b)), 0.5),
    );
    const { camera, size } = store.getState();
    const onScreen = (place: THREE.Vector3) => {
      const { x, y } = place.clone().project(camera);
      return new THREE.Vector2((x * size.width) / 2, (y * size.height) / 2);
    };
    const clear = middles.flatMap((middle, row) => {
      const alone = names.every((_, i) => onScreen(drawnAt(i)).distanceTo(onScreen(middle)) > 6);
      return alone && Math.abs(onScreen(middle).x) < size.width / 2 ? [row] : [];
    });
    expect(clear.length).toBeGreaterThan(10);
    const picked = clear.map((row) => press(middles[row])?.name);
    expect(picked).toEqual(clear.map((row) => segments[row]));
  });

  /** Moves the pointer to where `place` is seen. */
  const pointTo = (place: THREE.Vector3) =>
    store.getState().events.handlers!.onPointerMove(pointerAt("pointermove", place));

  it("names the part under the pointer as it comes to it, and none once it leaves", () => {
    const index = [...kite][0];
    pointTo(drawnAt(index));
    expect(hovered.at(-1)).toEqual(press(drawnAt(index)));
    pointTo(drawnAt(index));
    expect(hovered).toHaveLength(1);
    pointTo(drawnAt(index).add(new THREE.Vector3(0, 60, 0)));
    expect(hovered.at(-1)).toBeNull();
  });

  it("names the part a move of the camera puts under a still pointer, as it is drawn", async () => {
    const place = drawnAt([...kite][0]);
    const { camera, gl } = store.getState();
    gl.domElement.dispatchEvent(new PointerEvent("pointermove"));
    pointTo(place);
    expect(hovered.at(-1)).not.toBeNull();
    camera.position.y += 60;
    await act(async () => renderer.advanceFrames(1, 16));
    expect(hovered.at(-1)).toBeNull();
  });

  it("selects the part drawn under the pointer, though the flight has moved it on", async () => {
    const index = [...kite][0];
    pointTo(drawnAt(index));
    const shown = hovered.at(-1);
    expect(shown).not.toBeNull();
    // The flight's next pose is committed, and is pressed before it is drawn.
    await renderer.update(scene(40, FLOWN + 2));
    expect(press(drawnAt(index))).toEqual(shown);
  });

  it("selects the part still drawn as hovered, though the pointer has left it since", async () => {
    const index = [...kite][0];
    const away = drawnAt(index).add(new THREE.Vector3(0, 60, 0));
    pointTo(drawnAt(index));
    const shown = hovered.at(-1)!;
    await renderer.update(scene(40, FLOWN, shown));
    pointTo(away);
    expect(hovered.at(-1)).toBeNull();
    expect(press(away)).toEqual(shown);
    await renderer.update(scene(40, FLOWN, null));
    expect(press(away)).toBeNull();
  });

  it("selects one part whichever of the canvas and the scene hears a press first", async () => {
    const index = [...kite][0];
    const away = drawnAt(index).add(new THREE.Vector3(0, 60, 0));
    const landed = press(drawnAt(index));
    expect(landed).not.toBeNull();
    expect(press(drawnAt(index), 1, true)).toEqual(landed);
    pointTo(drawnAt(index));
    await renderer.update(scene(40, FLOWN, landed));
    pointTo(away);
    expect(press(away, 1, true)).toEqual(landed);
  });

  it("leaves a touch elsewhere to what it lands on, whatever the mouse is over", () => {
    pointTo(drawnAt([...kite][0]));
    expect(press(drawnAt([...kite][0]).add(new THREE.Vector3(0, 60, 0)), 2)).toBeNull();
  });

  it("selects the wing by its canopy, away from the points and lines that edge it", () => {
    const corners = canopyPositions(run, carried(40, FLOWN));
    const [a, b, c] = [0, 3, 6].map((at) =>
      threePoint([corners[at], corners[at + 1], corners[at + 2]]),
    );
    const face = new THREE.Triangle(a, b, c);
    const middle = face.getMidpoint(new THREE.Vector3());
    const { camera } = store.getState();
    camera.position.copy(middle).addScaledVector(face.getNormal(new THREE.Vector3()), 5);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    const [wing] = columnValues<string>(run.topology.wings, "name");
    expect(press(middle)).toEqual({ kind: "wing", name: wing });
  });
});
