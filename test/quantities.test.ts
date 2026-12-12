import { Table, vectorFromArray } from "apache-arrow";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  defaultPanels,
  inDisplayUnits,
  kiteAttitude,
  nearestFrame,
  partQuantities,
  pumpingPower,
  runQuantities,
  Quantity,
  runTimes,
} from "../src/quantities";
import { decodeRun, Run } from "../src/run";
import { Series } from "../src/series";
import {
  example,
  fixture,
  listColumn,
  loopingV3Run,
  runOf,
  runOfTable,
  V3_RUN,
  v3Table,
  withoutRows,
} from "./fixtures";

const run = decodeRun(fixture(V3_RUN));
const quantities = runQuantities(run);
const log = v3Table();
const raw = (name: string) => log.getChild(name)!;

/**
 * The V3 run with each value of the named columns, and each element of a list, set by
 * `value`, and those columns declaring `unit` where given.
 */
function withValues(names: string[], value: (element: number) => number, unit?: string) {
  const replaced = names.map((name) => {
    const column = raw(name);
    const rows = Array.from({ length: log.numRows }, (_, frame) => {
      const row = column.get(frame);
      return typeof row === "number" ? value(0) : Array.from(row, (_, i) => value(i));
    });
    return [name, vectorFromArray(rows, column.type)];
  });
  const table = log.assign(new Table(Object.fromEntries(replaced)));
  for (const field of table.schema.fields.filter(({ name }) => names.includes(name))) {
    if (unit) field.metadata.set("unit", unit);
  }
  return runOfTable(table);
}

function quantity(id: string): Quantity {
  const found = quantities.find((candidate) => candidate.id === id);
  const known = quantities.map((candidate) => candidate.id).join(" ");
  if (!found) throw new Error(`no quantity ${id}: ${known}`);
  return found;
}

describe("runQuantities", () => {
  it("shows every angle in degrees and every other column unscaled", () => {
    const heading = quantity("heading");
    expect(heading.unit).toBe("deg");
    expect(heading.values[60]).toBeCloseTo((raw("heading").get(60) * 180) / Math.PI, 3);
    expect(quantity("v_app").unit).toBe("m/s");
    expect(quantity("v_app").values[60]).toBeCloseTo(raw("v_app").get(60), 5);
  });

  it("holds heading and course within one turn on a flight that loops", () => {
    const looped = runQuantities(loopingV3Run(-6222, 1906));
    const [heading, course] = ["heading", "course"].map(
      (id) => looped.find((candidate) => candidate.id === id)!.values,
    );
    for (const values of [heading, course]) {
      expect(values.every((value) => value >= -180 && value <= 180)).toBe(true);
    }
    expect(heading[60]).toBeCloseTo(-6222 + 17 * 360, 6);
    expect(course[60]).toBeCloseTo(1906 - 5 * 360, 6);
  });

  it("reads an angle column declaring its unit as degrees as it is", () => {
    const degrees = withValues(["heading", "elevation"], () => 73.3, "deg");
    const read = runQuantities(degrees);
    for (const id of ["heading", "elevation"]) {
      expect(read.find((candidate) => candidate.id === id)!.values[60]).toBeCloseTo(73.3, 4);
    }
  });

  it("leaves out a column declaring a unit it cannot be read in, and says so", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const grads = withValues(["heading"], () => 81.4, "grad");
    const ids = runQuantities(grads).map(({ id }) => id);
    expect(ids).not.toContain("heading");
    expect(ids).toContain("course");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("heading"));
    warn.mockRestore();
  });

  it("leaves a winch force in a unit it cannot read out of the winch and the power too", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const kilonewtons = withValues(["winch_force"], () => 0.6, "kN");
    const winch = partQuantities(kilonewtons, { kind: "winch", name: "1" });
    expect(winch.map(({ id }) => id)).toContain("winch:1/v_reelout");
    expect(winch.map(({ id }) => id)).not.toContain("winch:1/winch_force");
    expect(winch.map(({ id }) => id)).not.toContain("winch:1/power");
    expect(pumpingPower(kilonewtons)).toBeUndefined();
    warn.mockRestore();
  });

  it("gives a column of one element one quantity, and a vector one per element", () => {
    expect(quantity("winch_force").values[60]).toBeCloseTo(609.8, 1);
    expect(quantity("vel_kite/x").values[60]).toBeCloseTo(-1.234, 3);
    expect(quantity("vel_kite/z").values[60]).toBeCloseTo(0.4807, 3);
  });

  it("leaves out a column every run carries but this one never filled", () => {
    const ids = quantities.map((candidate) => candidate.id);
    for (const unfilled of ["CL2", "CD2", "alpha3", "v_wind_200m/x", "var_01"]) {
      expect(ids).not.toContain(unfilled);
    }
  });

  it("keeps a default panel's line for a run flown without that control", () => {
    const unsteered = runQuantities(withValues(["steering"], () => 0));
    expect(defaultPanels(unsteered)).toContainEqual(["depower", "steering"]);
  });

  it("keeps a vector whole where only one of its elements is zero", () => {
    const flown = withValues(["vel_kite"], (element) => (element === 1 ? 0 : 1));
    expect(runQuantities(flown).map(({ id }) => id)).toContain("vel_kite/y");
  });

  it("offers a filled generic variable under the name its column carries", () => {
    expect(quantity("var_15").label).toBe("var_15");
  });

  it("offers any other number the run logs, named and with the unit its column gives", () => {
    const ramp = (step: number) =>
      vectorFromArray(Float64Array.from(run.frames, (_, frame) => frame * step));
    const slots = raw("X").get(0).length;
    const table = log.assign(new Table({
      height: ramp(10),
      mechanical_power: ramp(500),
      flight_phase: ramp(1),
      arm_twist: ramp(3),
      winch_temperature: ramp(2),
      point_drag: listColumn(Array.from(run.frames, () => Array(slots).fill(1))),
    }));
    const { metadata } = table.schema.fields.find(({ name }) => name === "winch_temperature")!;
    metadata.set("name", "winch heat").set("unit", "K");
    const found = runQuantities(runOfTable(table));
    const of = (id: string) => found.find((candidate) => candidate.id === id)!;
    expect(of("mechanical_power")).toMatchObject({ label: "mechanical power", unit: "W" });
    expect(of("flight_phase")).toMatchObject({ label: "flight phase", unit: "-" });
    expect(of("arm_twist")).toMatchObject({ label: "arm_twist", unit: "-" });
    expect(of("winch_temperature")).toMatchObject({ label: "winch heat", unit: "K" });
    expect(found.filter(({ id }) => id === "height")).toHaveLength(1);
    expect(of("height").values[60]).toBe(600);
    expect(found.map(({ column }) => column)).not.toContain("point_drag");
  });

  it("offers the KiteUtils columns it has no name for, but not the structure's", () => {
    const ids = quantities.map(({ id }) => id);
    expect(ids).toContain("turn_rate_x/1");
    for (const structural of ["time", "X", "VZ", "drag_force_x", "spring_force", "Qw"]) {
      expect(ids.filter((id) => id.split("/")[0] === structural)).toEqual([]);
    }
  });

  it("has only the kite's height for a run of positions only", () => {
    const positionsOnly = decodeRun(runOf(example("v3_psm_structure")));
    expect(runQuantities(positionsOnly).map(({ id }) => id)).toEqual(["height"]);
  });
});

describe("inDisplayUnits", () => {
  const of = (unit: string, ...values: number[]) =>
    new Quantity({ id: unit, label: unit, unit }, Series.of(values));

  it("shows forces from a thousand newtons in kN, and power from a thousand watts in kW", () => {
    const [force] = inDisplayUnits([of("N", 300, -3200)]);
    expect(force.unit).toBe("kN");
    expect(Array.from(force.values)).toEqual([0.3, -3.2]);
    expect(inDisplayUnits([of("W", 2.5e6)])[0]).toMatchObject({ unit: "MW" });
    expect(inDisplayUnits([of("N", 999, NaN)])[0].unit).toBe("N");
  });

  it("gives every line of a panel the prefix the largest of them needs", () => {
    const lines = inDisplayUnits([of("N", 10), of("N", 4000)]);
    expect(lines.map(({ unit }) => unit)).toEqual(["kN", "kN"]);
    expect(lines[0].values[0]).toBe(0.01);
  });

  it("moves a growing force to kN once it reaches a thousand newtons", () => {
    const frames = { length: 1 };
    const logged = [300, -3200];
    const force = new Quantity(
      { id: "N", label: "force", unit: "N" },
      new Series(frames, (frame) => logged[frame]),
    );
    expect(inDisplayUnits([force])[0].unit).toBe("N");
    frames.length = 2;
    const [shown] = inDisplayUnits([force]);
    expect(shown.unit).toBe("kN");
    expect(Array.from(shown.values)).toEqual([0.3, -3.2]);
  });

  it("leaves lengths, speeds and angles as they are", () => {
    for (const unit of ["m", "m/s", "deg", "-"]) {
      expect(inDisplayUnits([of(unit, 5000)])[0].unit).toBe(unit);
    }
  });
});

describe("kiteAttitude", () => {
  it("reads the identity KA orientation as level, facing west", () => {
    const { roll, pitch, yaw } = kiteAttitude(1, 0, 0, 0);
    expect(roll).toBeCloseTo(0, 12);
    expect(pitch).toBeCloseTo(0, 12);
    expect(yaw).toBeCloseTo(-Math.PI / 2, 12);
  });

  it("has zero yaw facing north and +90 degrees facing east", () => {
    const half = -Math.PI / 4;
    expect(kiteAttitude(Math.cos(half), 0, 0, Math.sin(half)).yaw).toBeCloseTo(0, 12);
    expect(kiteAttitude(0, 0, 0, 1).yaw).toBeCloseTo(Math.PI / 2, 12);
  });

  it("reads a rotation about the east-up plane's normal as pitching the nose up", () => {
    const half = Math.PI / 12;
    const { roll, pitch } = kiteAttitude(Math.cos(half), 0, Math.sin(half), 0);
    expect(roll).toBeCloseTo(0, 12);
    expect(pitch).toBeCloseTo(Math.PI / 6, 12);
  });

  it("has the V3 kite nosing into its wind from the west, pitched up", () => {
    expect(quantity("yaw").unit).toBe("deg");
    expect(quantity("yaw").values[0]).toBeCloseTo(-90, -1);
    expect(quantity("pitch").values[0]).toBeCloseTo(8.76, 1);
    expect(Math.abs(quantity("roll").values[0])).toBeLessThan(5);
  });
});

describe("aerodynamic quantities", () => {
  it("splits the whole aero force into drag along the apparent wind and lift across it", () => {
    for (const frame of [0, 30, 60]) {
      const total = Math.hypot(
        raw("aero_force_KA_x").get(frame).get(0),
        raw("aero_force_KA_y").get(frame).get(0),
        raw("aero_force_KA_z").get(frame).get(0),
      );
      const force = ["x", "y", "z"].map((axis) =>
        Array.from(raw(`aero_force_${axis}`).get(frame) as Iterable<number>).reduce(
          (sum, value) => sum + value,
        ),
      );
      const wind = new THREE.Vector3(...raw("v_wind_kite").get(frame)).sub(
        new THREE.Vector3(...raw("vel_kite").get(frame)),
      );
      const lift = quantity("lift").values[frame];
      const drag = quantity("drag").values[frame];
      expect(drag).toBeCloseTo(new THREE.Vector3(...force).dot(wind.normalize()), 3);
      expect(Math.hypot(lift, drag)).toBeCloseTo(total, 0);
    }
  });

  it("has L/D as lift over drag, and CL/CD agreeing with it", () => {
    const frame = 30;
    const ratio = quantity("lift_over_drag").values[frame];
    expect(ratio).toBeCloseTo(quantity("lift").values[frame] / quantity("drag").values[frame], 6);
    expect(quantity("CL").values[frame] / quantity("CD").values[frame]).toBeCloseTo(ratio, 6);
  });

  it("refers CL to the kite's projected canopy and dynamic pressure", () => {
    const frame = 60;
    const speed = raw("v_app").get(frame);
    const force = quantity("lift").values[frame];
    const area = force / (0.5 * 1.225 * speed * speed * quantity("CL").values[frame]);
    expect(area).toBeCloseTo(17.56, 1);
  });

  it("offers no aero quantity for a run that never filled its aero forces", () => {
    const unfilled = withValues(["aero_force_x", "aero_force_y", "aero_force_z"], () => 0);
    const ids = runQuantities(unfilled).map(({ id }) => id);
    for (const aero of ["lift", "drag", "lift_over_drag", "CL", "CD"]) {
      expect(ids).not.toContain(aero);
    }
  });

  it("labels CL and CD as the estimates their assumed density and area make them", () => {
    expect(quantity("CL").label).toBe("CL (estimate)");
    expect(quantity("CD").label).toBe("CD (estimate)");
  });

  it("has no CL or CD without canopy faces to take an area from, but keeps L/D", () => {
    const withoutCanopy = new Run(withoutRows(run.topology, "canopy_faces"));
    withoutCanopy.append(log);
    const ids = runQuantities(withoutCanopy).map((candidate) => candidate.id);
    expect(ids).toContain("lift_over_drag");
    expect(ids).not.toContain("CL");
    expect(ids).not.toContain("CD");
  });
});

describe("defaultPanels", () => {
  it("opens on winch force, v_app, AoA, heading/course, tether length, depower/steering", () => {
    expect(defaultPanels(quantities)).toEqual([
      ["winch_force"],
      ["v_app"],
      ["AoA"],
      ["heading", "course"],
      ["l_tether"],
      ["depower", "steering"],
    ]);
  });

  it("gives one line per winch, and no panel where nothing fills it", () => {
    const line = (id: string, column: string) =>
      new Quantity({ id, column, label: id, unit: "N" }, Series.of(new Float64Array(2)));
    const twoWinches = [line("winch_force/1", "winch_force"), line("winch_force/2", "winch_force")];
    expect(defaultPanels(twoWinches)).toEqual([["winch_force/1", "winch_force/2"]]);
  });
});

describe("the time cursor", () => {
  it("has the run's time column", () => {
    const times = runTimes(run).values;
    expect(times[0]).toBe(0);
    expect(times[60]).toBeCloseTo(3, 9);
  });

  it("falls back to frame numbers for a run with no time column", () => {
    const names = log.schema.fields.map(({ name }) => name).filter((name) => name !== "time");
    const untimed = runOfTable(log.select(names));
    expect([...runTimes(untimed).values]).toEqual(Array.from({ length: 61 }, (_, i) => i));
  });

  it("finds the frame nearest a time, clamped to the run", () => {
    const times = runTimes(run).values;
    expect(nearestFrame(times, 1.01)).toBe(20);
    expect(nearestFrame(times, 1.04)).toBe(21);
    expect(nearestFrame(times, -5)).toBe(0);
    expect(nearestFrame(times, 99)).toBe(60);
  });
});
