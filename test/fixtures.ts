import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Field,
  Float64,
  List,
  Table,
  tableToIPC,
  vectorFromArray,
  type Vector,
} from "apache-arrow";
import { parse } from "yaml";
import {
  column,
  columnValues,
  decodeRun,
  type Run,
  type StructureDocument,
  type TopologyTable,
} from "../src/topology";
import type { Vec3 } from "../src/generated/structure";

/** The V3 PSM flight of 3 s: 61 frames, 44 points, 95 segments, every SysState column. */
export const V3_RUN = "v3_psm_sim.arrow";

export const EXAMPLES = ["v3_psm_structure", "v3_beam_structure"];

export function fixture(name: string): Uint8Array {
  return readFileSync(join(import.meta.dirname, "fixtures", name));
}

export function example(name: string): StructureDocument {
  return parse(new TextDecoder().decode(fixture(`${name}.yml`)));
}

/** A list column holding one row per entry of `rows`. */
export function listColumn(rows: number[][]) {
  return vectorFromArray(rows, new List(new Field("item", new Float64())));
}

/**
 * An uncompressed run of one frame holding `document` at its written positions,
 * or at `positions` when given, with each of `columns` as a list column of one row.
 */
export function runOf(
  document: StructureDocument,
  positions = columnValues<Vec3>(document.points, "pos_ENU"),
  columns: Record<string, number[]> = {},
): Uint8Array {
  const axis = (i: number) => listColumn([positions.map((position) => position[i])]);
  const table = new Table({
    X: axis(0),
    Y: axis(1),
    Z: axis(2),
    ...Object.fromEntries(
      Object.entries(columns).map(([name, row]) => [name, listColumn([row])]),
    ),
  });
  table.schema.metadata.set("topology", JSON.stringify(document));
  return tableToIPC(table, "file");
}

/** `table` with column `name` taken out of its headers, its units and every row. */
export function withoutColumn(table: TopologyTable, name: string) {
  const index = column(table, name);
  for (const row of [table.headers, table.units, ...table.data]) row.splice(index, 1);
}

/**
 * The V3 run flown as a loop: heading and course logged unwrapped, as a looping kite logs
 * them, running to `heading` and `course` [deg] by the last frame on a ±60° swing.
 */
export function loopingV3Run(heading = -6222, course = 1906): Run {
  const run = decodeRun(fixture(V3_RUN));
  const looping = (end: number) =>
    vectorFromArray(
      Float64Array.from({ length: run.table.numRows }, (_, i) => {
        const share = i / (run.table.numRows - 1);
        return (end * share + 60 * Math.sin(2 * Math.PI * share)) / DEGREES;
      }),
    );
  return withColumns(run, { heading: looping(heading), course: looping(course) });
}

/** `run` with each of `columns` added, or put in place of the column of that name. */
export function withColumns(run: Run, columns: Record<string, Vector>): Run {
  return { ...run, table: run.table.assign(new Table(columns)) };
}

/** The V3 run with its times made `retime` of them [s], as an Arrow file. */
export function retimedV3(retime: (time: number) => number): Uint8Array {
  const run = decodeRun(fixture(V3_RUN));
  const times = Float64Array.from(run.table.getChild("time")!.toArray(), retime);
  return tableToIPC(run.table.assign(new Table({ time: vectorFromArray(times) })), "file");
}

const DEGREES = 180 / Math.PI;

/** `run` with each of `lists` put in as a list column, one row per frame, decoded afresh. */
export function withLists(run: Run, lists: Record<string, number[][]>): Run {
  const columns = Object.fromEntries(
    run.table.schema.fields.map(({ name }) => [name, run.table.getChild(name)!]),
  );
  for (const [name, rows] of Object.entries(lists)) {
    columns[name] = vectorFromArray(rows, new List(new Field("item", new Float64())));
  }
  const table = new Table(columns);
  run.table.schema.metadata.forEach((value, key) => table.schema.metadata.set(key, value));
  return decodeRun(tableToIPC(table, "file"));
}

/**
 * The V3 run with its winch reeling out: every frame stretched about the winch point by a
 * factor growing from 1 to `stretch`, and `l_tether` growing with it from 150 m.
 */
export function reelingV3Run(stretch = 2): Run {
  const run = decodeRun(fixture(V3_RUN));
  const winch = run.pointIndex.get("39")!;
  const frames = run.table.numRows;
  const factor = (frame: number) => 1 + ((stretch - 1) * frame) / (frames - 1);
  const stretched = (name: string) =>
    Array.from({ length: frames }, (_, frame) => {
      const row: number[] = Array.from(run.table.getChild(name)!.get(frame).toArray());
      return row.map((value) => row[winch] + (value - row[winch]) * factor(frame));
    });
  return withLists(run, {
    X: stretched("X"),
    Y: stretched("Y"),
    Z: stretched("Z"),
    l_tether: Array.from({ length: frames }, (_, frame) => [150 * factor(frame)]),
  });
}
