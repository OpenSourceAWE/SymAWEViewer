import { renderToStaticMarkup } from "react-dom/server";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ForceControls, lineGradient, NO_FORCES_SHOWN } from "../src/ForceControls";
import { LineGrades, type LineGrade, type LineGradeId } from "../src/lines";
import { segmentLengthAt } from "../src/quantities";
import { lineColors } from "../src/Structure";
import { DEFAULT_THEME, resolveSettings, type ForceColours } from "../src/settings";
import { decodeRun, type Run } from "../src/run";
import { columnValues } from "../src/topology";
import type { NamePair } from "../src/generated/structure";
import {
  example,
  fixture,
  growingV3Run,
  growTo,
  reelingV3Run,
  runOf,
  V3_RUN,
  withLists,
} from "./fixtures";

const run = decodeRun(fixture(V3_RUN));
const colours = DEFAULT_THEME.forces;
const mostTensile = colours.tension[colours.tension.length - 1];
const mostCompressive = colours.compression[colours.compression.length - 1];
const names = columnValues<string>(run.topology.segments, "name");

/** Each row of list column `name`, as the log holds it. */
function rows(name: string): ArrayLike<number>[] {
  const column = run.column(name)!;
  return Array.from({ length: run.length }, (_, frame) => column.row(frame));
}

const runGrades = (of: Run) => new LineGrades(of).offered;
const lineGrade = (of: Run, id: LineGradeId) => new LineGrades(of).get(id);

/** Every frame's values of `grade` of `of`. */
const gradeRows = (grade: LineGrade, of: Run = run) =>
  Array.from({ length: of.length }, (_, frame) => Array.from(grade.row(frame)));

function expectRgb(actual: ArrayLike<number>, hex: string) {
  const { r, g, b } = new THREE.Color(hex);
  [r, g, b].forEach((channel, i) => expect(actual[i]).toBeCloseTo(channel, 4));
}

const document = example("v3_psm_structure");
const segmentCount = document.segments.data.length;

/** The one-frame run of `document` with `columns` added. */
function oneFrameWith(columns: Record<string, number[]>): Run {
  return decodeRun(runOf(document, undefined, columns));
}

const filled = (count: number, value = 0) => new Array<number>(count).fill(value);

/** Every finite value of `grade`, sorted. */
function sorted(grade: LineGrade): number[] {
  return gradeRows(grade).flat().filter(Number.isFinite).sort((a, b) => a - b);
}

describe("the grades of the V3 run", () => {
  it("offers every grade its log holds what it needs for, in order", () => {
    expect(runGrades(run)).toEqual(["force", "stress", "strain", "peak", "slack"]);
  });

  it("gives the force of a segment as spring_force logs it", () => {
    const force = lineGrade(run, "force")!;
    expect(force.row(60)).toHaveLength(95);
    const at = names.indexOf("1_seg_6");
    expect(force.row(30)[at]).toBe(rows("spring_force")[30][at]);
    expect(force.unit).toBe("kN");
    expect(force.min).toBeCloseTo(-5593.36, 1);
    expect(force.max).toBeCloseTo(700.93, 1);
  });

  it("tops the scale where 98 % of the run stays under, from the lowest not below zero", () => {
    const force = lineGrade(run, "force")!;
    const values = sorted(force);
    expect(force.high).toBe(values[Math.floor(0.98 * (values.length - 1))]);
    expect(force.high).toBeLessThan(force.max);
    expect(force.low).toBe(0);
  });

  it("divides the force by the cross-section of the segment's diameter for stress", () => {
    const at = names.indexOf("1_seg_3");
    const diameter = columnValues<number>(run.topology.segments, "diameter")[at];
    const stress = lineGrade(run, "stress")!;
    const force = rows("spring_force")[30][at];
    expect(stress.row(30)[at]).toBeCloseTo(force / (Math.PI * (diameter / 2) ** 2), 0);
    expect(stress.unit).toBe("MPa");
  });

  it("gives each segment its tension as a share of its own peak, reaching 1 at that peak", () => {
    const peak = lineGrade(run, "peak")!;
    const at = names.indexOf("1_seg_6");
    const forces = rows("spring_force").map((row) => row[at]);
    const top = forces.indexOf(Math.max(...forces));
    expect(peak.row(top)[at]).toBe(1);
    expect(Math.max(...sorted(peak))).toBe(1);
    expect(Math.min(...sorted(peak))).toBe(0);
  });

  it("keeps a segment's peak through a frame whose force the log does not know", () => {
    const at = names.indexOf("1_seg_6");
    const forces = rows("spring_force").map((row) => Array.from(row));
    const before = lineGrade(run, "peak")!.row(30)[at];
    forces[3][at] = NaN;
    const gapped = withLists({ spring_force: forces });
    expect(lineGrade(gapped, "peak")!.row(30)[at]).toBeCloseTo(before, 9);
  });

  it("marks a segment slack where it carries no tension", () => {
    const slack = lineGrade(run, "slack")!;
    const forces = rows("spring_force")[30];
    Array.from(forces).forEach((force, i) => expect(slack.row(30)[i]).toBe(force <= 0 ? 1 : 0));
    expect(slack.ends).toEqual(["taut", "slack"]);
  });
});

describe("the grades of a run still growing", () => {
  const scaleOf = ({ low, high, min, max }: LineGrade) => ({ low, high, min, max });

  it("keep the shares of the peaks up to a frame as they were when asked for up to it", () => {
    const growing = growingV3Run(10);
    const peak = new LineGrades(growing).get("peak")!;
    const before = Array.from(peak.row(4));
    growTo(growing, run.length);
    expect(Array.from(peak.row(4))).not.toEqual(before);
    expect(Array.from(peak.row(4, 9))).toEqual(before);
  });

  it("match the run loaded whole once every frame is in, read part way through", () => {
    const growing = growingV3Run(10);
    const grown = new LineGrades(growing);
    grown.offered.forEach((id) => grown.get(id)!.high);
    growTo(growing, run.length);
    const whole = new LineGrades(run);
    expect(grown.offered).toEqual(whole.offered);
    for (const id of whole.offered) {
      const [part, all] = [grown.get(id)!, whole.get(id)!];
      expect(gradeRows(part, growing)).toEqual(gradeRows(all));
      expect(scaleOf(part)).toEqual(scaleOf(all));
    }
  });
});

describe("strain of a tether the winch reels", () => {
  const reeling = reelingV3Run(2);
  const tether = columnValues<string[]>(run.topology.tethers, "segments")[0].map((name) =>
    names.indexOf(name),
  );
  const last = run.frames.length - 1;

  it("stays where it was as the tether reels out to twice its length", () => {
    const before = lineGrade(run, "strain")!;
    const after = lineGrade(reeling, "strain")!;
    for (const segment of tether) {
      expect(Math.abs(after.row(last)[segment])).toBeLessThan(0.01);
      expect(after.row(last)[segment]).toBeCloseTo(before.row(last)[segment], 4);
    }
  });

  it("still counts a bridle line stretched with it against its own rest length", () => {
    const bridle = names.findIndex((_, i) => !tether.includes(i));
    expect(lineGrade(reeling, "strain")!.row(last)[bridle]).toBeGreaterThan(0.9);
  });
});

describe("drag of the lines", () => {
  const points = run.pointIndex.size;
  const drag = Array.from({ length: run.frames.length }, (_, frame) =>
    Array.from({ length: points }, (_, point) => frame + point),
  );
  const dragged = withLists({ point_drag: drag });

  it("is offered once the log holds a drag per point", () => {
    expect(runGrades(dragged)).toContain("drag");
  });

  it("gives each segment the mean drag of its two ends", () => {
    const [a, b] = columnValues<NamePair>(run.topology.segments, "points")[7].map(
      (name) => run.pointIndex.get(name)!,
    );
    expect(lineGrade(dragged, "drag")!.row(12)[7]).toBe((12 + a + 12 + b) / 2);
  });

  it("is not offered where a row holds fewer values than the points", () => {
    const short = withLists({ point_drag: drag.map((row) => row.slice(1)) });
    expect(runGrades(short)).not.toContain("drag");
  });
});

describe("what a run without forces offers", () => {
  it("offers strain alone on a run with only positions", () => {
    expect(runGrades(decodeRun(runOf(document)))).toEqual(["strain"]);
  });

  it("offers no force grade for a spring force holding only zeros", () => {
    expect(runGrades(oneFrameWith({ spring_force: filled(segmentCount) }))).toEqual(["strain"]);
  });

  it("offers no force grade for a spring force whose rows do not match the segments", () => {
    const short = oneFrameWith({ spring_force: filled(segmentCount - 1, 5) });
    expect(runGrades(short)).toEqual(["strain"]);
  });

  it("scales a one-frame run whose segments all carry the same force", () => {
    const steady = lineGrade(oneFrameWith({ spring_force: filled(segmentCount, 5) }), "force")!;
    expect([steady.low, steady.high]).toEqual([5, 5]);
    expectRgb(lineColors(steady.row(0), steady, colours).subarray(0, 3), colours.unloaded);
  });
});

describe("a run whose lines only push", () => {
  const pushed = filled(segmentCount).map((_, i) => -100 - i);
  const force = lineGrade(oneFrameWith({ spring_force: pushed }), "force")!;

  it("tops its scale at the largest compression, coloured as the most compressive", () => {
    const largest = 100 + segmentCount - 1;
    expect([force.low, force.high]).toEqual([0, largest]);
    const colors = lineColors(force.row(0), force, colours);
    expectRgb(colors.subarray((segmentCount - 1) * 6), mostCompressive);
  });
});

describe("a winch that never logged its tether's length", () => {
  it("leaves the segments' strain against their own rest length", () => {
    const unfilled = withLists({ l_tether: rows("l_tether").map(() => [0]) });
    const at = names.indexOf("1_seg_6");
    const rest = columnValues<number>(run.topology.segments, "rest_length")[at];
    const length = segmentLengthAt(run, at)(30);
    expect(lineGrade(unfilled, "strain")!.row(30)[at]).toBeCloseTo(length / rest - 1, 9);
  });

  it("leaves a gap, not a strain, where one frame's length is missing", () => {
    const gappy = withLists({
      l_tether: rows("l_tether").map((row, frame) => (frame === 30 ? [NaN] : Array.from(row))),
    });
    const strain = lineGrade(gappy, "strain")!;
    const at = names.indexOf("1_seg_6");
    expect(strain.row(30)[at]).toBeNaN();
    expect(strain.row(29)[at]).not.toBeNaN();
  });
});

describe("lineColors", () => {
  const scale = { low: 0, high: 650 };

  it("runs from compression through zero to tension, and saturates beyond the top", () => {
    const colors = lineColors([-650, 0, 650, -5593, 5593], scale, colours);
    const segment = (i: number) => colors.subarray(i * 6, i * 6 + 3);
    expectRgb(segment(0), mostCompressive);
    expectRgb(segment(1), colours.unloaded);
    expectRgb(segment(2), mostTensile);
    expectRgb(segment(3), mostCompressive);
    expectRgb(segment(4), mostTensile);
  });

  it("starts the tension colours at the bottom of the scale", () => {
    const colors = lineColors([10, 20], { low: 20, high: 40 }, colours);
    expectRgb(colors.subarray(0, 3), colours.unloaded);
    expectRgb(colors.subarray(6, 9), colours.unloaded);
  });

  it("passes each colour of the scale at its even share of the scale", () => {
    const even: ForceColours = {
      ...colours,
      unloaded: "#000000",
      tension: ["#ff0000", "#00ff00"],
      compression: ["#0000ff"],
    };
    const colors = lineColors([100, 200], { low: 0, high: 200 }, even);
    expectRgb(colors.subarray(0, 3), "#ff0000");
    expectRgb(colors.subarray(6, 9), "#00ff00");
  });

  it("gives equal values of either sign the same share of the scale", () => {
    const poles: ForceColours = {
      ...colours,
      compression: ["#ff0000"],
      unloaded: "#000000",
      tension: ["#00ff00"],
    };
    const colors = lineColors([-100, 100], { low: 0, high: 200 }, poles);
    expect(colors[0]).toBeGreaterThan(0);
    expect(colors[0]).toBeCloseTo(colors[7], 6);
  });

  it("colours both ends of a segment alike", () => {
    const colors = lineColors([123], scale, colours);
    expect(Array.from(colors.subarray(0, 3))).toEqual(Array.from(colors.subarray(3, 6)));
  });

  it("draws a value the log does not know as unloaded rather than black", () => {
    expectRgb(lineColors([Number.NaN], scale, colours).subarray(0, 3), colours.unloaded);
  });

  it("honours settings that override the scale's colours", () => {
    const custom = resolveSettings({ theme: { forces: { tension: ["#00ff00"] } } }).theme.forces;
    expectRgb(lineColors([650], scale, custom).subarray(0, 3), "#00ff00");
    expect(mostTensile).not.toBe("#00ff00");
  });

  it("draws its legend from most compressive through unloaded to most tensile", () => {
    const legend: ForceColours = {
      ...colours,
      unloaded: "#000000",
      tension: ["#111111", "#222222"],
      compression: ["#333333", "#444444"],
    };
    expect(lineGradient(legend, true)).toBe(
      "linear-gradient(to right, #444444, #333333, #000000, #111111, #222222)",
    );
    expect(lineGradient(legend, false)).toBe(
      "linear-gradient(to right, #000000, #111111, #222222)",
    );
  });
});

describe("ForceControls' line colours", () => {
  const render = (lines: LineGrade | null) =>
    renderToStaticMarkup(
      <ForceControls
        grades={runGrades(run)}
        lines={lines}
        arrows={[]}
        shown={NO_FORCES_SHOWN}
        onLines={() => {}}
        onChange={() => {}}
      />,
    );

  it("offers the role colours and every grade of the run, on role colours by default", () => {
    const html = render(null);
    expect(html.match(/<option/g)).toHaveLength(6);
    expect(html).toContain('<option value="" selected="">role</option>');
    for (const label of ["line force", "line stress", "line strain", "slack lines"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("run ");
  });

  it("gives the scale in kN, with compression below zero, and the run's range", () => {
    const force = lineGrade(run, "force")!;
    const html = render(force);
    const top = (force.high / 1000).toFixed(1);
    expect(html).toContain(`-${top}`);
    expect(html).toContain(`${top} kN`);
    expect(html).toContain("run -5.6 to 0.7 kN");
  });

  it("names the ends of the slack scale in words", () => {
    const html = render(lineGrade(run, "slack")!);
    expect(html).toContain("taut");
    expect(html).toContain("slack</span>");
    expect(html).not.toContain("run ");
  });
});
