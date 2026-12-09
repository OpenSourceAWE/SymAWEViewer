import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { describe, expect, it } from "vitest";
import { segmentPickThreshold } from "../src/Structure";
import { BUILT_IN_SETTINGS, builtInSettings } from "../src/settings";

const VIEW = 400;

/** Whether a click `offset` [px] beside a vertical `width` [px] segment through the view's centre picks it. */
function picks(width: number, offset: number): boolean {
  const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 10);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const material = new LineMaterial({ linewidth: width });
  material.resolution.set(VIEW, VIEW);
  const geometry = new LineSegmentsGeometry().setPositions([0, -100, 0, 0, 100, 0]);
  const segment = new LineSegments2(geometry, material);
  segment.updateMatrixWorld();
  const raycaster = new THREE.Raycaster();
  raycaster.params.Line2 = { threshold: segmentPickThreshold(width) };
  raycaster.setFromCamera(new THREE.Vector2((2 * offset) / VIEW, 0), camera);
  return raycaster.intersectObject(segment).length > 0;
}

describe("the structure's segments in each built-in look", () => {
  const scenes = BUILT_IN_SETTINGS.map((name) => [name, builtInSettings(name).theme.scene] as const);

  it.each(scenes)("are hairlines in %s, as on symawe.com, with the selected part wider", (_, scene) => {
    expect(scene.line_width).toBe(1);
    expect(scene.highlight_width).toBeGreaterThan(scene.line_width);
  });

  it.each(scenes)("are picked by a click 4 px beside them in %s, but not 6 px", (_, scene) => {
    expect(picks(scene.line_width, 4)).toBe(true);
    expect(picks(scene.line_width, 6)).toBe(false);
  });
});

describe("picking a segment", () => {
  it("reaches as far beside it however wide it is drawn", () => {
    for (const width of [0.5, 1, 3, 5]) {
      expect(picks(width, 4.5)).toBe(true);
      expect(picks(width, 5.5)).toBe(false);
    }
  });
});
