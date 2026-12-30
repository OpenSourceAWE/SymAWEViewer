// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { inflatedWing, partsBeside } from "../src/inflated";
import { fixture, V3_RUN } from "./fixtures";
import { decodeRun } from "../src/run";
import { columnValues } from "../src/topology";
import { mountedViewer } from "./mounted";
import { drawn } from "./stubCanvas";

vi.mock("@react-three/fiber", async (original) =>
  (await import("./stubCanvas")).stubFiber(await original()),
);

const run = decodeRun(fixture(V3_RUN));
const [frame] = run.frames;
const LOOK = { leading_edge: 0.1, strut: 0.06, camber: 0.08, tips: "#0000ff" };
const COLOURS = { tube: "#ffffff", canopy: "#ff0000" };
const stations = columnValues<string[]>(run.topology.spanwise_stations, "points");

const { show, settle } = mountedViewer();

/** The corners of flat `positions`. */
function corners(positions: ArrayLike<number>): THREE.Vector3[] {
  return Array.from({ length: positions.length / 3 }, (_, i) => new THREE.Vector3().fromArray(positions, 3 * i));
}

describe("an inflated wing", () => {
  const { tubes, canopy, wings } = inflatedWing(run, frame, COLOURS, LOOK);

  it("has a tube around each station's leading edge, as thick as the look says", () => {
    const names = columnValues<string>(run.topology.points, "name");
    const at = (name: string) => {
      const row = names.indexOf(name);
      return new THREE.Vector3(frame.x[row], frame.y[row], frame.z[row]);
    };
    // The struts come after the leading edge.
    const leadingEdge = corners(tubes.positions).slice(0, tubes.positions.length / 9);
    for (const [leading, trailing] of stations.slice(1, -1).map((ends) => ends.map(at))) {
      const nearest = Math.min(...leadingEdge.map((corner) => corner.distanceTo(leading)));
      expect(nearest).toBeCloseTo((LOOK.leading_edge / 2) * leading.distanceTo(trailing), 2);
    }
  });

  it("arches its canopy away from the bridle, the tips in their own colour, each triangle of its wing", () => {
    const height = (points: THREE.Vector3[]) => Math.max(...points.map(({ z }) => z));
    const top = Math.max(...frame.z);
    expect(height(corners(canopy.positions))).toBeGreaterThan(top);
    const [red, , blue] = [0, 1, 2].map((channel) => canopy.colors.filter((_, i) => i % 3 === channel));
    expect(red[0]).toBe(0);
    expect(blue[0]).toBeGreaterThan(0);
    expect(red[red.length >> 1]).toBeGreaterThan(0);
    expect(wings).toHaveLength(canopy.positions.length / 9);
    expect(new Set(wings)).toEqual(new Set(columnValues<string>(run.topology.wings, "name")));
  });

  it("stands for the wing's points and segments, and for none of the bridle's", () => {
    const beside = partsBeside(run, true);
    const members = new Set(stations.flat());
    const names = columnValues<string>(run.topology.points, "name");
    expect(beside.points.map((row) => names[row])).toEqual(names.filter((name) => !members.has(name)));
    const ends = columnValues<string[]>(run.topology.segments, "points");
    expect(beside.segments.length).toBeLessThan(ends.length);
    for (const [row, pair] of ends.entries()) {
      expect(beside.segments.includes(row)).toBe(!pair.map(String).every((name) => members.has(name)));
    }
  });

  it("is drawn where the settings ask for it", async () => {
    await show({ run, settings: { theme: { structure: { inflated: LOOK } } } });
    await settle();
    const points = drawn.scene!.getObjectByProperty("type", "Points") as THREE.Points;
    expect(points.geometry.getAttribute("position").count).toBe(partsBeside(run, true).points.length);
  });
});

