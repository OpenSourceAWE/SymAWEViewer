import { describe, expect, it } from "vitest";
import { Table, vectorFromArray } from "apache-arrow";
import { pumpingCycles, pumpingPower, runQuantities } from "../src/quantities";
import { readoutValues } from "../src/Readout";
import { decodeRun, openRun, type Run } from "../src/run";
import { fixture, listColumn, runOfTable, V3_RUN, v3Table } from "./fixtures";

/** The V3 log one second a frame, reeling at `speed` [m/s] in each, its winch force kept. */
function reelingV3Log(speed: (frame: number) => number): Table {
  const table = v3Table();
  const frames = Array.from({ length: table.numRows }, (_, frame) => frame);
  const columns = new Table({
    time: vectorFromArray(Float64Array.from(frames)),
    v_reelout: listColumn(frames.map((frame) => [speed(frame)])),
  });
  return table.assign(columns);
}

/** The V3 run one second a frame, reeling at `speed` [m/s] in each, its winch force kept. */
const reelingV3 = (speed: (frame: number) => number): Run => runOfTable(reelingV3Log(speed));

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

  it("finds each cycle of a measured log whose speed jitters around zero", () => {
    const rate = 20;
    const times = Float64Array.from({ length: 170 * rate }, (_, i) => i / rate);
    // 40 s cycles: reel out at 2 m/s for 25 s, reel in at -4 m/s for 13 s, 1 s near zero
    // at each change; noise of up to 0.4 m/s throughout, from a fixed linear congruence
    let seed = 7;
    const noise = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31 - 0.5) * 0.8;
    const ideal = (time: number) => {
      const phase = time % 40;
      if (phase < 25) return 2;
      if (phase < 26 || phase >= 39) return 0;
      return -4;
    };
    const speed = times.map((time) => ideal(time) + noise());
    const cycles = pumpingCycles(times, speed, speed);
    expect(cycles).toHaveLength(3);
    cycles.forEach(({ start, end }, i) => {
      expect(times[start]).toBeGreaterThan(40 * (i + 1) - 1.05);
      expect(times[start]).toBeLessThan(40 * (i + 1) + 0.25);
      expect(Math.abs(times[end] - times[start] - 40)).toBeLessThan(1.1);
    });
  });

  it("is winch force times reel-out speed in every frame of a run", () => {
    const run = reelingV3(pumping);
    const force = run.column("winch_force")!;
    const quantities = runQuantities(run);
    const power = quantities.find(({ id }) => id === "power")!;
    expect(power.unit).toBe("W");
    power.values.forEach((value, frame) =>
      expect(value).toBeCloseTo(force.at(frame, 0) * pumping(frame), 6),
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

  it("extends a growing run's power, and averages its cycles once it has ended", () => {
    const log = reelingV3Log(oneCycle);
    const run = openRun(log.schema, "growing");
    const ids = () => runQuantities(run).map(({ id }) => id);
    for (let frame = 0; frame < log.numRows; frame++) run.append(log.slice(frame, frame + 1));
    expect(ids()).toContain("power");
    expect(ids()).not.toContain("cycle_power");
    run.end();
    const average = (of: Run) => runQuantities(of).find(({ id }) => id === "cycle_power")!;
    const whole = runOfTable(log);
    expect(Array.from(average(run).values)).toEqual(Array.from(average(whole).values));
  });

  it("leaves a run whose winch never reels without power", () => {
    const quantities = runQuantities(decodeRun(fixture(V3_RUN)), []);
    expect(quantities.map(({ id }) => id)).not.toContain("power");
    expect(quantities.map(({ id }) => id)).not.toContain("cycle_power");
  });
});
