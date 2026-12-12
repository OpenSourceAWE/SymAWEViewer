import { renderToStaticMarkup } from "react-dom/server";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ForceControls, NO_FORCES_SHOWN } from "../src/ForceControls";
import { arrowParts, framing } from "../src/Structure";
import { arrowEnds, arrowScale, runForces, type ForceArrows } from "../src/quantities";
import { kitePoints } from "../src/parts";
import { decodeRun, type Run } from "../src/run";
import { columnValues } from "../src/topology";
import type { Vec3 } from "../src/generated/structure";
import { example, fixture, runOf, V3_RUN } from "./fixtures";

const run = decodeRun(fixture(V3_RUN));
const arrows = runForces(run);

/** Each row of list column `name`, as the log holds it. */
function rows(name: string): ArrayLike<number>[] {
  const column = run.column(name)!;
  return Array.from({ length: run.length }, (_, frame) => column.row(frame));
}

const document = example("v3_psm_structure");
const pointCount = document.points.data.length;

/** The one-frame run of `document` with `columns` added. */
function oneFrameWith(columns: Record<string, number[]>): Run {
  return decodeRun(runOf(document, undefined, columns));
}

const filled = (count: number, value = 0) => new Array<number>(count).fill(value);

describe("force arrows of the V3 run", () => {
  const [aero, drag] = arrows;
  const scale = 0.1;

  it("offers the aero and the drag force, in that order", () => {
    expect(arrows.map(({ key }) => key)).toEqual(["aero", "drag"]);
  });

  it("draws one arrow per slot holding a force", () => {
    expect(arrowEnds(run, aero, 30, scale).length / 6).toBe(20);
    expect(arrowEnds(run, drag, 30, scale).length / 6).toBe(pointCount);
  });

  it("starts each arrow on its point and points it along the logged force", () => {
    const [x, y, z] = ["x", "y", "z"].map((axis) => rows(`drag_force_${axis}`)[30]);
    const ends = arrowEnds(run, drag, 30, scale);
    const frame = run.frames[30];
    for (let point = 0; point < pointCount; point++) {
      const at = point * 6;
      expect(ends[at]).toBeCloseTo(frame.x[point], 3);
      expect(ends[at + 1]).toBeCloseTo(frame.y[point], 3);
      expect(ends[at + 2]).toBeCloseTo(frame.z[point], 3);
      expect(ends[at + 3] - ends[at]).toBeCloseTo(x[point] * scale, 3);
      expect(ends[at + 4] - ends[at + 1]).toBeCloseTo(y[point] * scale, 3);
      expect(ends[at + 5] - ends[at + 2]).toBeCloseTo(z[point] * scale, 3);
    }
  });

  it("knows the largest force of each over the run [N]", () => {
    expect(aero.largest).toBeCloseTo(179, 0);
    expect(drag.largest).toBeCloseTo(58.3, 0);
  });
});

describe("arrows of any run", () => {
  it("makes the longest arrow of a run half the span of its kite", () => {
    expect(arrowScale(arrows, 10) * arrows[0].largest).toBeCloseTo(5, 6);
  });

  it("sizes the V3 run's arrows to its kite, not to its tether", () => {
    const kite = framing(run.frames[0], kitePoints(run)).span;
    expect(kite).toBeCloseTo(8.9, 1);
    expect(framing(run.frames[0]).span).toBeGreaterThan(10 * kite);
  });

  it("gives a run without arrows no scale", () => {
    expect(arrowScale([], 100)).toBe(0);
  });

  it("draws a force on a slot behind the points from that slot's position", () => {
    const positions = columnValues<Vec3>(document.points, "pos_ENU");
    const slots: Vec3[] = [...positions, [1, 2, 3]];
    const axis = [...filled(pointCount), 10];
    const behind = decodeRun(
      runOf(document, slots, { drag_force_x: axis, drag_force_y: axis, drag_force_z: axis }),
    );
    const [drag] = runForces(behind);
    expect(Array.from(arrowEnds(behind, drag, 0, 0.5))).toEqual([1, 2, 3, 6, 7, 8]);
  });
});

describe("arrowParts", () => {
  const tipOfCone = new THREE.Vector3(0, 0.5, 0);
  const baseOfCone = new THREE.Vector3(0, -0.5, 0);
  const ends = new Float32Array([1, 2, 3, 1, 2, 13]);

  it("runs the shaft from the arrow's start to its head and puts the head's tip on its end", () => {
    const { shafts, heads } = arrowParts(ends, 1);
    const base = baseOfCone.clone().applyMatrix4(heads[0]).toArray();
    const tip = tipOfCone.clone().applyMatrix4(heads[0]).toArray();
    expect(Array.from(shafts)).toEqual([1, 2, 3, ...base.map((value) => Math.fround(value))]);
    [1, 2, 12].forEach((value, i) => expect(base[i]).toBeCloseTo(value, 5));
    [1, 2, 13].forEach((value, i) => expect(tip[i]).toBeCloseTo(value, 5));
  });

  it("keeps a short arrow's head inside the arrow", () => {
    const short = new Float32Array([0, 0, 0, 0, 0, 0.5]);
    const { heads } = arrowParts(short, 1);
    const base = baseOfCone.clone().applyMatrix4(heads[0]);
    expect(base.z).toBeCloseTo(0.25, 5);
  });
});

describe("what a run offers", () => {
  it("offers no arrow on a run without the columns, and no box with no grade either", () => {
    const none = runForces(decodeRun(runOf(document)));
    expect(none).toEqual([]);
    expect(
      renderToStaticMarkup(
        <ForceControls
          grades={[]}
          lines={null}
          arrows={none}
          shown={NO_FORCES_SHOWN}
          onLines={() => {}}
          onChange={() => {}}
        />,
      ),
    ).toBe("");
  });

  it("does not offer an arrow missing an axis, and finds no force in one of only zeros", () => {
    const partial = oneFrameWith({
      aero_force_x: filled(pointCount, 1),
      aero_force_y: filled(pointCount, 1),
      drag_force_x: filled(pointCount),
      drag_force_y: filled(pointCount),
      drag_force_z: filled(pointCount),
    });
    expect(runForces(partial).map(({ key, largest }) => [key, largest])).toEqual([["drag", 0]]);
  });

  it("does not offer an arrow with more slots than the frames have positions", () => {
    const axis = filled(pointCount + 1, 1);
    const long = oneFrameWith({ drag_force_x: axis, drag_force_y: axis, drag_force_z: axis });
    expect(runForces(long)).toEqual([]);
  });
});

describe("ForceControls' arrows", () => {
  const render = (shown: Partial<typeof NO_FORCES_SHOWN>, offered: ForceArrows[] = arrows) =>
    renderToStaticMarkup(
      <ForceControls
        grades={[]}
        lines={null}
        arrows={offered}
        shown={{ ...NO_FORCES_SHOWN, ...shown }}
        onLines={() => {}}
        onChange={() => {}}
      />,
    );

  it("offers a toggle per force arrow of the run, all off by default", () => {
    const html = render({});
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).not.toContain("checked");
    for (const label of ["aero force arrows", "drag force arrows"]) expect(html).toContain(label);
    expect(html).not.toContain("longest");
  });

  it("names the longest arrow in N with arrows on", () => {
    expect(render({ aero: true })).toContain("longest 179 N");
    expect(render({ drag: true })).toContain("longest 58 N");
  });

  it("leaves out a toggle the run has nothing for", () => {
    const html = render({}, arrows.slice(0, 1));
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    expect(html).not.toContain("drag force arrows");
  });
});
