import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { kitePath, kitePoints } from "../src/parts";
import {
  advanceTime,
  nextSpeed,
  SPEEDS,
  stepFrame,
  trailStart,
} from "../src/playback";
import {
  defaultPanels,
  partQuantities,
  Quantity,
  runForces,
  runQuantities,
  runTimes,
} from "../src/quantities";
import { ForceControls, NO_FORCES_SHOWN } from "../src/ForceControls";
import { LineGrades } from "../src/lines";
import { Inspector } from "../src/Inspector";
import { FlightReadout, readoutValues } from "../src/Readout";
import { DEFAULT_SETTINGS, resolveSettings, type Controls } from "../src/settings";
import { Series } from "../src/series";
import { RunPanels } from "../src/TimePanel";
import { decodeRun } from "../src/run";
import { fixture, runOfTable, V3_RUN, v3Table } from "./fixtures";

const run = decodeRun(fixture(V3_RUN));
const times = runTimes(run).values;
const quantities = runQuantities(run);
const valueOf = (id: string, frame: number) =>
  quantities.find((quantity) => quantity.id === id)!.values[frame];

describe("advanceTime", () => {
  it("moves on by the step it is given, in seconds", () => {
    expect(advanceTime(times, 1, 0.5)).toBeCloseTo(1.5);
    expect(advanceTime(times, 1, 0.4 * 4)).toBeCloseTo(2.6);
  });

  it("loops from the end of the run back to its start", () => {
    expect(advanceTime(times, 2.9, 0.2)).toBeCloseTo(0.1);
    expect(advanceTime(times.slice(0, 1), 0, 0.2)).toBe(0);
  });

  it("moves back by a negative step, looping from the start of the run to its end", () => {
    expect(advanceTime(times, 1, -0.5)).toBeCloseTo(0.5);
    expect(advanceTime(times, 0.1, -0.2)).toBeCloseTo(2.9);
  });
});

describe("stepFrame", () => {
  it("steps a second either way, stopping at the run's ends", () => {
    expect(stepFrame(times, 20, 1)).toBe(40);
    expect(stepFrame(times, 20, -1)).toBe(0);
    expect(stepFrame(times, 50, 1)).toBe(60);
    expect(stepFrame(times, 0, -1)).toBe(0);
  });

  it("moves at least one frame where frames lie further apart than a step", () => {
    const sparse = Float64Array.of(0, 5, 10);
    expect(stepFrame(sparse, 0, 1)).toBe(1);
    expect(stepFrame(sparse, 2, -1)).toBe(1);
  });

  it("steps past frames logged at the same time", () => {
    const repeated = Float64Array.of(0, 5, 5, 10);
    expect(stepFrame(repeated, 3, -1)).toBe(2);
    expect(stepFrame(repeated, 2, -1)).toBe(0);
    expect(stepFrame(repeated, 0, 1)).toBe(2);
    expect(stepFrame(repeated, 2, 1)).toBe(3);
  });
});

describe("nextSpeed", () => {
  it("steps through the speeds into reverse, stopping at either end", () => {
    expect(SPEEDS.filter((speed) => speed < 0).map(Math.abs).reverse()).toEqual(
      SPEEDS.filter((speed) => speed > 0),
    );
    expect(nextSpeed(1, -1)).toBe(0.5);
    expect(nextSpeed(0.25, -1)).toBe(-0.25);
    expect(nextSpeed(-0.25, 1)).toBe(0.25);
    expect(nextSpeed(-4, -1)).toBe(-4);
    expect(nextSpeed(4, 1)).toBe(4);
  });
});

describe("trailStart", () => {
  const frameAt = (time: number) => times.findIndex((at) => at >= time - 1e-9);

  it("reaches the trail's seconds behind the cursor", () => {
    expect(trailStart(times, 0, 60, 2)).toBe(frameAt(1));
    const longRun = Float64Array.from({ length: 201 }, (_, i) => i * 0.05);
    expect(longRun[trailStart(longRun, 0, 200, 3)]).toBeCloseTo(7);
  });

  it("starts again at the frame of the last seek", () => {
    expect(trailStart(times, 40, 50, 3)).toBe(40);
    expect(trailStart(times, 40, 40, 3)).toBe(40);
  });

  it("starts at the cursor once it is back before the last seek", () => {
    expect(trailStart(times, 40, 10, 3)).toBe(10);
  });

  it("reaches the trail's seconds ahead of the cursor playing backwards, to the last seek", () => {
    expect(trailStart(times, 60, 0, 2, true)).toBe(frameAt(2));
    expect(trailStart(times, 40, 30, 3, true)).toBe(40);
    expect(trailStart(times, 10, 30, 3, true)).toBe(30);
  });

  it("reaches over the whole flight played, through a seek, with no seconds set", () => {
    expect(trailStart(times, 0, 60, null)).toBe(0);
    expect(trailStart(times, 40, 50, null)).toBe(0);
    expect(trailStart(times, 40, 30, null, true)).toBe(times.length - 1);
  });
});

describe("the kite's path", () => {
  it("is the mean of the wing's station points in every frame", () => {
    const path = kitePath(run)!.values;
    const members = kitePoints(run);
    expect(members).toHaveLength(20);
    expect(path).toHaveLength(run.frames.length * 3);
    run.frames.forEach((frame, i) => {
      [frame.x, frame.y, frame.z].forEach((axis, j) => {
        const mean = members.reduce((sum, point) => sum + axis[point], 0) / members.length;
        expect(path[i * 3 + j]).toBeCloseTo(mean, 3);
      });
    });
  });

  it("gives the kite's height and speed as quantities", () => {
    expect(valueOf("height", 30)).toBeCloseTo(kitePath(run)!.values[30 * 3 + 2], 3);
    const velocity = ["x", "y", "z"].map((axis) => valueOf(`vel_kite/${axis}`, 60));
    expect(valueOf("kite_speed", 60)).toBeCloseTo(Math.hypot(...velocity));
  });
});

describe("FlightReadout", () => {
  it("reads speed, height, the winch force in kN and the time at the cursor", () => {
    const lines = readoutValues(quantities, 60);
    expect(lines.map(({ label }) => label)).toEqual(["speed", "height", "force", "power"]);
    expect(lines[2]).toEqual({ label: "force", unit: "kN", value: "0.61" });
    const html = renderToStaticMarkup(
      <FlightReadout
        quantities={quantities}
        times={times}
        timed
        frame={60}
        theme={resolveSettings({ theme: { text: { ink: "#505880" } } }).theme}
      />,
    );
    expect(html).toContain("0:03.0");
    expect(html).toContain(`${valueOf("kite_speed", 60).toFixed(1)} m/s`);
    expect(html).toContain("color:#505880");
  });

  it("reads the force of every winch together, as the power beside it does", () => {
    const winches = [1000, 9000].map(
      (force, i) =>
        new Quantity(
          { id: `winch_force/${i}`, column: "winch_force", label: "winch force", unit: "N" },
          Series.of([force]),
        ),
    );
    expect(readoutValues(winches, 0)).toEqual([{ label: "force", unit: "kN", value: "10.00" }]);
  });

  it("leaves out what the run does not carry", () => {
    const table = v3Table();
    const columns = table.schema.fields.map(({ name }) => name);
    const kept = columns.filter((name) => name !== "vel_kite" && name !== "winch_force");
    const bare = runOfTable(table.select(kept));
    expect(readoutValues(runQuantities(bare), 0).map(({ label }) => label)).toEqual(["height"]);
  });
});

describe("RunPanels' modes", () => {
  const quantities = runQuantities(run);
  const theme = resolveSettings({ theme: { text: { accent: "#505880" } } }).theme;
  const render = (mode: Controls["panels"]) =>
    renderToStaticMarkup(
      <RunPanels
        run={run}
        quantities={quantities}
        frame={0}
        onSeek={() => {}}
        panels={defaultPanels(quantities)}
        onPanelsChange={() => {}}
        controls={{ ...DEFAULT_SETTINGS.controls, panels: mode }}
        transport={<button type="button">play</button>}
        theme={theme}
      />,
    );

  it("draws the panels when open, and folds them behind a toggle when collapsed", () => {
    expect(render("open").match(/<svg/g)).toHaveLength(6);
    expect(render("open")).toContain('aria-expanded="true"');
    expect(render("collapsed")).not.toContain("<svg");
    expect(render("collapsed")).toContain('aria-expanded="false"');
  });

  it("keeps the controls and the scrubber with the panels hidden, and no toggle", () => {
    const hidden = render("hidden");
    expect(hidden).not.toContain("<svg");
    expect(hidden).not.toContain("aria-expanded");
    expect(hidden).not.toContain("add a panel");
    expect(hidden).toContain(">play</button>");
    expect(hidden).toContain('aria-label="time"');
    expect(hidden).toContain("accent-color:#505880");
  });
});

describe("the boxes over the scene", () => {
  const { theme } = resolveSettings({
    theme: { surface: { fill: "#d6d6e4" }, text: { ink: "#505880", muted: "#8f95b8" } },
  });
  const part = { kind: "segment", name: "1_seg_6" } as const;
  const lines = new LineGrades(run);
  const boxes = {
    forces: (
      <ForceControls
        grades={lines.offered}
        lines={lines.get("force")!}
        arrows={runForces(run)}
        shown={NO_FORCES_SHOWN}
        theme={theme}
        onLines={() => {}}
        onChange={() => {}}
      />
    ),
    inspector: (
      <Inspector
        run={run}
        part={part}
        quantities={partQuantities(run, part)}
        frame={0}
        pinned={new Set()}
        onSelect={() => {}}
        onClose={() => {}}
        theme={theme}
      />
    ),
  };

  it.each(Object.entries(boxes))("draw the %s in the theme's colours", (_, box) => {
    const html = renderToStaticMarkup(box);
    expect(html).toMatch(/(color-mix\(in srgb, |background:)#d6d6e4/);
    expect(html).toContain("color:#8f95b8");
    expect(html).toContain("color:#505880");
  });
});
