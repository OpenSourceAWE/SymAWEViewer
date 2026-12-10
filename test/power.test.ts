import { describe, expect, it } from "vitest";
import { Table } from "apache-arrow";
import { pumpingCycles, pumpingPower, runQuantities } from "../src/quantities";
import { readoutValues } from "../src/Readout";
import { decodeRun, type Run } from "../src/topology";
import { fixture, listColumn, V3_RUN } from "./fixtures";

/** The V3 run reeling at `speed` [m/s] in each frame, its logged winch force kept. */
function reelingV3(speed: (frame: number) => number): Run {
  const run = decodeRun(fixture(V3_RUN));
  const rows = Array.from({ length: run.table.numRows }, (_, frame) => [speed(frame)]);
  return { ...run, table: run.table.assign(new Table({ v_reelout: listColumn(rows) })) };
}

/** Reel-out at 2 m/s for frames 0 to 19 and from 40, reel-in at 3 m/s between. */
const pumping = (frame: number) => (frame < 20 || frame >= 40 ? 2 : -3);

/** Reel-in at 3 m/s, then one complete cycle from frame 5 to 35 reeling out at 2 m/s. */
const oneCycle = (frame: number) => ((frame >= 5 && frame < 20) || frame >= 35 ? 2 : -3);

describe("pumping power", () => {
  it("averages a cycle of known force and speed to the hand-computed power", () => {
    const times = Float64Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const speed = Float64Array.from([-1, 2, 2, 2, -1, -1, 2, 2, 2]);
    const power = speed.map((value) => value * 1000);
    // trapezoids from t = 1 to 6: 2000 + 2000 + 500 - 1000 + 500 = 4000 J over 5 s
    expect(pumpingCycles(times, speed, power)).toEqual([{ start: 1, end: 6, power: 800 }]);
  });

  it("counts only complete cycles, from one reel-out start to the next", () => {
    const times = Float64Array.from([0, 1, 2, 3, 4, 5]);
    const speed = Float64Array.from([1, 1, 0, -1, -1, 0]);
    expect(pumpingCycles(times, speed, speed)).toEqual([]);
  });

  it("is winch force times reel-out speed in every frame of a run", () => {
    const run = reelingV3(pumping);
    const force = run.table.getChild("winch_force")!;
    const quantities = runQuantities(run);
    const power = quantities.find(({ id }) => id === "power")!;
    expect(power.unit).toBe("W");
    power.values.forEach((value, frame) =>
      expect(value).toBeCloseTo(force.get(frame).get(0) * pumping(frame), 6),
    );
  });

  it("gives each complete cycle's average to its frames and none outside", () => {
    const run = reelingV3(oneCycle);
    const { cycles } = pumpingPower(run)!;
    expect(cycles.map(({ start, end }) => [start, end])).toEqual([[5, 35]]);
    const average = runQuantities(run).find(({ id }) => id === "cycle_power")!;
    average.values.forEach((value, frame) =>
      expect(value).toBe(frame >= 5 && frame < 35 ? cycles[0].power : NaN),
    );
  });

  it("reads out the power at the cursor, and the cycle's average only inside a cycle", () => {
    const quantities = runQuantities(reelingV3(oneCycle));
    const labels = (frame: number) => readoutValues(quantities, frame).map(({ label }) => label);
    expect(labels(0)).toContain("power");
    expect(labels(0)).not.toContain("cycle average");
    expect(labels(10)).toContain("cycle average");
    expect(readoutValues(quantities, 10).find(({ label }) => label === "power")!.unit).toBe("kW");
  });

  it("leaves a run whose winch never reels without power", () => {
    const quantities = runQuantities(decodeRun(fixture(V3_RUN)));
    expect(quantities.map(({ id }) => id)).not.toContain("power");
    expect(quantities.map(({ id }) => id)).not.toContain("cycle_power");
  });
});
