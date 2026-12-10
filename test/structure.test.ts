import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { describe, expect, it } from "vitest";
import { pixelSize, segmentPickThreshold } from "../src/Structure";
import { BUILT_IN_SETTINGS, builtInSettings } from "../src/settings";

/** Width and height of the view [px]. */
const VIEW = 400;

/** Whether a press `offset` [px] right of the view's centre hits `object`, seen by `camera`. */
function hits(
  object: THREE.Object3D,
  camera: THREE.Camera,
  offset: number,
  raycaster: THREE.Raycaster,
): boolean {
  camera.updateMatrixWorld();
  object.updateMatrixWorld();
  raycaster.setFromCamera(new THREE.Vector2((2 * offset) / VIEW, 0), camera);
  return raycaster.intersectObject(object).length > 0;
}

/** Whether a press `offset` [px] beside a `width` [px] segment through the centre picks it. */
function picksSegment(width: number, offset: number): boolean {
  const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 10);
  camera.position.z = 5;
  const material = new LineMaterial({ linewidth: width });
  material.resolution.set(VIEW, VIEW);
  const geometry = new LineSegmentsGeometry().setPositions([0, -100, 0, 0, 100, 0]);
  const raycaster = new THREE.Raycaster();
  raycaster.params.Line2 = { threshold: segmentPickThreshold(width) };
  return hits(new LineSegments2(geometry, material), camera, offset, raycaster);
}

/** Whether a press `offset` [px] beside a point at the centre `distance` [m] away picks it. */
function picksPoint(distance: number, offset: number): boolean {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 10_000);
  camera.position.z = distance;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const raycaster = new THREE.Raycaster();
  raycaster.params.Points.threshold = 5 * pixelSize(camera, distance, VIEW);
  return hits(new THREE.Points(geometry), camera, offset, raycaster);
}

describe("the structure's segments in each built-in look", () => {
  const scenes = BUILT_IN_SETTINGS.map(
    (name) => [name, builtInSettings(name).theme.scene] as const,
  );

  it.each(scenes)("are hairlines in %s, as on symawe.com, the selected one wider", (_, scene) => {
    expect(scene.line_width).toBe(1);
    expect(scene.highlight_width).toBeGreaterThan(scene.line_width);
  });

  it.each(scenes)("are picked by a press 4 px beside them in %s, but not 6 px", (_, scene) => {
    expect(picksSegment(scene.line_width, 4)).toBe(true);
    expect(picksSegment(scene.line_width, 6)).toBe(false);
  });
});

describe("picking a part", () => {
  it("reaches as far beside a segment however wide it is drawn", () => {
    for (const width of [0.5, 1, 3, 5]) {
      expect(picksSegment(width, 4.5)).toBe(true);
      expect(picksSegment(width, 5.5)).toBe(false);
    }
  });

  it("reaches as far beside a point however far the camera is from it", () => {
    for (const distance of [5, 50, 500]) {
      expect(picksPoint(distance, 4.5)).toBe(true);
      expect(picksPoint(distance, 5.5)).toBe(false);
    }
  });
});
