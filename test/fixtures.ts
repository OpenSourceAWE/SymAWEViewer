import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Field,
  Float64,
  List,
  Table,
  tableFromIPC,
  tableToIPC,
  vectorFromArray,
  type Vector,
} from "apache-arrow";
import { parse } from "yaml";
import { decodeRun, openRun, type Run } from "../src/run";
import {
  column,
  columnValues,
  connectivitySha,
  type StructureDocument,
  type Topology,
  type TopologyTable,
} from "../src/topology";
import type { Vec3 } from "../src/generated/structure";

/** The V3 PSM flight of 3 s: 61 frames, 44 points, 95 segments, every SysState column. */
export const V3_RUN = "v3_psm_sim.arrow";

export const EXAMPLES = ["v3_psm_structure", "v3_beam_structure"];

export function fixture(name: string): Uint8Array {
  return readFileSync(join(import.meta.dirname, "fixtures", name));
}

/** The log of the V3 flight as an Arrow table, one row per frame. */
export function v3Table(): Table {
  return tableFromIPC(fixture(V3_RUN));
}

/** The V3 log the growing runs are appended from, read once. */
const v3Log = v3Table();

/** The V3 run's first `frames` frames, appended one at a time; open unless `ended`. */
export function growingV3Run(frames: number, ended = false): Run {
  const run = openRun(v3Log.schema, "growing");
  growTo(run, frames);
  if (ended) run.end();
  return run;
}

/** `run`, a growing V3 run, with its next frames appended one at a time up to `frames`. */
export function growTo(run: Run, frames: number) {
  for (let frame = run.length; frame < frames; frame++) run.append(v3Log.slice(frame, frame + 1));
}

/** The run an exported file of `table` decodes to. */
export function runOfTable(table: Table): Run {
  return decodeRun(tableToIPC(table, "file"));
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

/** `topology` with the rows of each of `blocks` taken out, and its hash to match. */
export function withoutRows(
  topology: Topology,
  ...blocks: ("spanwise_stations" | "canopy_faces")[]
): Topology {
  const document = { ...topology };
  for (const block of blocks) document[block] = { ...document[block], data: [] };
  document.metadata = { ...document.metadata, connectivity_sha: connectivitySha(document) };
  return document;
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
  const table = v3Table();
  const looping = (end: number) =>
    vectorFromArray(
      Float64Array.from({ length: table.numRows }, (_, i) => {
        const share = i / (table.numRows - 1);
        return (end * share + 60 * Math.sin(2 * Math.PI * share)) / DEGREES;
      }),
    );
  return withColumns({ heading: looping(heading), course: looping(course) });
}

/** The V3 run with each of `columns` added, or put in place of the column of that name. */
export function withColumns(columns: Record<string, Vector>): Run {
  return runOfTable(v3Table().assign(new Table(columns)));
}

/** The V3 run with its times made `retime` of them [s], as an Arrow file. */
export function retimedV3(retime: (time: number) => number): Uint8Array {
  const table = v3Table();
  const times = Float64Array.from(table.getChild("time")!.toArray(), retime);
  return tableToIPC(table.assign(new Table({ time: vectorFromArray(times) })), "file");
}

const DEGREES = 180 / Math.PI;

/** The V3 run with each of `lists` put in as a list column, one row per frame. */
export function withLists(lists: Record<string, number[][]>): Run {
  const added = Object.entries(lists).map(([name, rows]) => [name, listColumn(rows)]);
  return withColumns(Object.fromEntries(added));
}

/** The V3 log one second a frame, reeling at `speed` [m/s] in each, its winch force kept. */
export function reelingV3Log(speed: (frame: number) => number): Table {
  const table = v3Table();
  const frames = Array.from({ length: table.numRows }, (_, frame) => frame);
  const columns = new Table({
    time: vectorFromArray(Float64Array.from(frames)),
    v_reelout: listColumn(frames.map((frame) => [speed(frame)])),
  });
  return table.assign(columns);
}

/** Reel-in at 3 m/s, then one complete cycle from frame 5 to 35 reeling out at 2 m/s. */
export const oneCycle = (frame: number) => ((frame >= 5 && frame < 20) || frame >= 35 ? 2 : -3);

/**
 * The V3 run with its winch reeling out: every frame stretched about the winch point by a
 * factor growing from 1 to `stretch`, and `l_tether` growing with it from 150 m.
 */
export function reelingV3Run(stretch = 2): Run {
  const winch = decodeRun(fixture(V3_RUN)).pointIndex.get("39")!;
  const frames = v3Log.numRows;
  const factor = (frame: number) => 1 + ((stretch - 1) * frame) / (frames - 1);
  const stretched = (name: string) =>
    Array.from({ length: frames }, (_, frame) => {
      const row: number[] = Array.from(v3Log.getChild(name)!.get(frame).toArray());
      return row.map((value) => row[winch] + (value - row[winch]) * factor(frame));
    });
  return withLists({
    X: stretched("X"),
    Y: stretched("Y"),
    Z: stretched("Z"),
    l_tether: Array.from({ length: frames }, (_, frame) => [150 * factor(frame)]),
  });
}

/** The frames an eight of `eightAt` takes. */
export const FRAMES_PER_EIGHT = 240;

/**
 * Where a kite flying lying eights 250 m from the origin is in frame `frame` [m], first at
 * their middle in frame 10. It flies each eight just where it flew the one before.
 */
export function eightAt(frame: number): Vec3 {
  const phase = (2 * Math.PI * (frame - 9.5)) / FRAMES_PER_EIGHT;
  const azimuth = 0.35 * Math.sin(phase);
  const elevation = 0.6 + 0.12 * Math.sin(2 * phase);
  return [
    250 * Math.cos(elevation) * Math.cos(azimuth),
    250 * Math.cos(elevation) * Math.sin(azimuth),
    250 * Math.sin(elevation),
  ];
}
