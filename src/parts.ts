import {
  column,
  columnValues,
  pointIndexOf,
  type Topology,
  type TopologyTable,
} from "./topology";
import type { Frame, Run } from "./run";
import { Series } from "./series";
import type {
  NameList,
  NamePair,
  OptionalName,
  Vec3,
} from "./generated/structure";

/**
 * What a segment is in the system: part of a tether a winch reels (`power`), of a
 * tether no winch reels (`tether`), one of the pair a pulley trades length between
 * (`pulley`), or fixed bridle (`bridle`).
 */
export type SegmentRole = "power" | "tether" | "pulley" | "bridle";

/** The role of every row of the `segments` block, in row order. */
export function segmentRoles(topology: Topology): SegmentRole[] {
  const role = new Map<string, SegmentRole>();
  for (const pair of columnValues<NamePair>(topology.pulleys, "segments")) {
    for (const segment of pair) role.set(segment, "pulley");
  }
  const reeled = new Set(columnValues<NameList>(topology.winches, "tethers").flat());
  const tethers = columnValues<string>(topology.tethers, "name");
  columnValues<NameList>(topology.tethers, "segments").forEach((segments, i) => {
    for (const segment of segments) {
      role.set(segment, reeled.has(tethers[i]) ? "power" : "tether");
    }
  });
  return columnValues<string>(topology.segments, "name").map(
    (name) => role.get(name) ?? "bridle",
  );
}

/** The blocks whose rows group points: the points fixed to a body, or a station's. */
export type PointGroupBlock = "bodies" | "spanwise_stations";

/** A body's or a station's points, named by the block and row they come from. */
export interface PointGroup {
  block: PointGroupBlock;
  name: string;
}

/**
 * Each body's or each station's name to the indices of its points, in the order
 * the document lists them. A body no point is fixed to has no entry.
 */
export function pointGroups(run: Run, block: PointGroupBlock): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  const { points, spanwise_stations: stations } = run.topology;
  if (block === "bodies") {
    columnValues<OptionalName>(points, "body").forEach((body, point) => {
      if (body === null) return;
      const group = groups.get(body) ?? [];
      group.push(point);
      groups.set(body, group);
    });
    return groups;
  }
  const names = columnValues<string>(stations, "name");
  columnValues<NameList>(stations, "points").forEach((members, i) => {
    groups.set(
      names[i],
      members.map((point) => pointIndexOf(run, point, `station ${names[i]}`)),
    );
  });
  return groups;
}

/** A clicked point, with the body and the stations it belongs to. */
export interface PointPick {
  point: string;
  groups: PointGroup[];
}

/** The point at `index` with the groups it belongs to, its body first. */
export function pointPick(run: Run, index: number): PointPick {
  const body = columnValues<OptionalName>(run.topology.points, "body")[index];
  const groups: PointGroup[] = body === null ? [] : [{ block: "bodies", name: body }];
  for (const [name, members] of pointGroups(run, "spanwise_stations")) {
    if (members.includes(index)) groups.push({ block: "spanwise_stations", name });
  }
  return { point: columnValues<string>(run.topology.points, "name")[index], groups };
}

/**
 * The group after `current` among those of `pick`: its body, then each station, then
 * its body again; the first of them when `current` is not one of them.
 */
export function nextGroup(
  pick: PointPick,
  current: PointGroup | null,
): PointGroup | null {
  const at = pick.groups.findIndex(
    (group) => group.block === current?.block && group.name === current?.name,
  );
  return pick.groups[(at + 1) % pick.groups.length] ?? null;
}

/** The indices of the points held in the world: the ground anchors. */
export function anchorPoints(topology: Topology): number[] {
  return columnValues<boolean>(topology.points, "fixed").flatMap((fixed, point) =>
    fixed ? [point] : [],
  );
}

/** Each body's name to its row in the `bodies` block. */
function bodyRows(run: Run): Map<string, number> {
  return new Map(
    columnValues<string>(run.topology.bodies, "name").map((name, i) => [name, i]),
  );
}

/** The mean of `vectors`, or null when there are none. */
function mean(vectors: Vec3[]): Vec3 | null {
  if (vectors.length === 0) return null;
  const sum: Vec3 = [0, 0, 0];
  for (const vector of vectors) {
    for (let axis = 0; axis < 3; axis++) sum[axis] += vector[axis];
  }
  return sum.map((value) => value / vectors.length) as Vec3;
}

/**
 * Flat `[x, y, z, ...]` positions of every body in `frame`: its document position
 * moved by the mean displacement of the points fixed to it, or, for a body with
 * none, by the mean displacement of the bodies its tubes join it to.
 */
export function bodyPositions(run: Run, frame: Frame): Float32Array {
  const { points, bodies, tubes } = run.topology;
  const names = columnValues<string>(bodies, "name");
  const fixed = pointGroups(run, "bodies");
  const reference = columnValues<Vec3>(points, "pos_ENU");
  const own = names.map((name) =>
    mean(
      (fixed.get(name) ?? []).map((i): Vec3 => [
        frame.x[i] - reference[i][0],
        frame.y[i] - reference[i][1],
        frame.z[i] - reference[i][2],
      ]),
    ),
  );

  const row = bodyRows(run);
  const neighbours: Vec3[][] = names.map(() => []);
  for (const [a, b] of columnValues<NamePair>(tubes, "bodies")) {
    const [i, j] = [row.get(a)!, row.get(b)!];
    if (own[j]) neighbours[i].push(own[j]);
    if (own[i]) neighbours[j].push(own[i]);
  }

  const out = new Float32Array(names.length * 3);
  columnValues<Vec3>(bodies, "pos_ENU").forEach((position, i) => {
    const displacement = own[i] ?? mean(neighbours[i]) ?? [0, 0, 0];
    position.forEach((value, axis) => {
      out[i * 3 + axis] = value + displacement[axis];
    });
  });
  return out;
}

/**
 * The indices of the kite's points: those of a spanwise station, fixed to a body, or at a
 * corner of a canopy face.
 */
export function kitePoints(run: Run): number[] {
  const members = new Set<number>();
  for (const block of ["spanwise_stations", "bodies"] as const) {
    for (const group of pointGroups(run, block).values()) group.forEach((i) => members.add(i));
  }
  for (const corner of columnValues<NameList>(run.topology.canopy_faces, "points").flat()) {
    members.add(pointIndexOf(run, corner, "canopy face"));
  }
  return [...members].sort((a, b) => a - b);
}

/**
 * Flat `[x, y, z, ...]` position of the kite in every frame, the mean of its points;
 * undefined for a run with no station, body or canopy face.
 */
export function kitePath(run: Run): Series | undefined {
  const members = kitePoints(run);
  if (members.length === 0) return undefined;
  return new Series(
    run,
    (frame) => {
      const { x, y, z } = run.frames[frame];
      const mean = [0, 0, 0];
      for (const point of members) {
        mean[0] += x[point] / members.length;
        mean[1] += y[point] / members.length;
        mean[2] += z[point] / members.length;
      }
      return mean;
    },
    3,
  );
}

/** Where the run's ground anchors are in its first frame, their mean; the origin without any. */
export function groundStation(run: Run): Vec3 {
  const { x, y, z } = run.frames[0];
  return mean(anchorPoints(run.topology).map((i): Vec3 => [x[i], y[i], z[i]])) ?? [0, 0, 0];
}

/** Flat `[x, y, z, ...]` positions in `frame` of each tube's two bodies, in row order. */
export function tubeEnds(run: Run, frame: Frame): Float32Array {
  const placed = bodyPositions(run, frame);
  const row = bodyRows(run);
  const ends = columnValues<NamePair>(run.topology.tubes, "bodies").flat();
  const out = new Float32Array(ends.length * 3);
  ends.forEach((body, i) => {
    const at = row.get(body)! * 3;
    out.set(placed.subarray(at, at + 3), i * 3);
  });
  return out;
}

/** What `segmentRoles` calls each role, in words. */
export const ROLE_LABELS: Record<SegmentRole, string> = {
  power: "tether, reeled by a winch",
  tether: "tether",
  pulley: "bridle over a pulley",
  bridle: "fixed bridle",
};

/** The kinds of part someone can select, each a block of the structure document. */
export type PartKind = "point" | "segment" | "wing" | "winch" | "tether";

/** A selected part: its kind, and its name in that kind's block. */
export interface Part {
  kind: PartKind;
  name: string;
}

/** What the structure document says about a part: a label, and a value or the parts it names. */
export interface PartFact {
  label: string;
  value?: string;
  parts?: Part[];
}

const BLOCK_OF = {
  point: "points",
  segment: "segments",
  wing: "wings",
  winch: "winches",
  tether: "tethers",
} as const satisfies Record<PartKind, keyof Topology>;

/** The row of `part` in its block, or -1 where the block names no such part. */
export function partRow(run: Run, part: Part): number {
  return columnValues<string>(run.topology[BLOCK_OF[part.kind]], "name").indexOf(part.name);
}

/** The value in row `row` of column `name` of `block` to six digits, with the column's unit. */
function withUnit(block: TopologyTable, name: string, row: number): string {
  const index = column(block, name);
  const value = String(Number(Number(block.data[row][index]).toPrecision(6)));
  return block.units[index] === "-" ? value : `${value} ${block.units[index]}`;
}

/** Column `of` of the rows of `block` whose column `name` holds or is `member`. */
function holders(block: TopologyTable, name: string, member: string, of = "name"): string[] {
  const values = columnValues<string>(block, of);
  return columnValues<string | string[]>(block, name).flatMap((held, i) =>
    [held].flat().includes(member) ? [values[i]] : [],
  );
}

const parts = (kind: PartKind, names: string[]): Part[] =>
  [...new Set(names)].map((name) => ({ kind, name }));

/** A part's name and its row in its block of `topology`. */
interface FactSource {
  topology: Topology;
  name: string;
  row: number;
}

function pointFacts({ topology, name, row }: FactSource): PartFact[] {
  const { points, segments, spanwise_stations: stations, winches } = topology;
  const fixed = columnValues<boolean>(points, "fixed")[row];
  return [
    { label: "role", value: fixed ? "fixed in the world" : "free" },
    { label: "body", value: columnValues<OptionalName>(points, "body")[row] ?? "" },
    { label: "extra mass", value: withUnit(points, "extra_mass", row) },
    { label: "stations", value: holders(stations, "points", name).join(", ") },
    { label: "wing", parts: parts("wing", holders(stations, "points", name, "wing")) },
    { label: "segments", parts: parts("segment", holders(segments, "points", name)) },
    { label: "winch", parts: parts("winch", holders(winches, "winch_point", name)) },
  ];
}

function segmentFacts({ topology, name, row }: FactSource): PartFact[] {
  const { segments, tethers, pulleys } = topology;
  const ends = columnValues<NamePair>(segments, "points")[row];
  return [
    { label: "role", value: ROLE_LABELS[segmentRoles(topology)[row]] },
    { label: "points", parts: parts("point", ends) },
    { label: "diameter", value: withUnit(segments, "diameter", row) },
    { label: "tether", parts: parts("tether", holders(tethers, "segments", name)) },
    { label: "pulley", value: holders(pulleys, "segments", name).join(", ") },
  ];
}

function wingFacts({ topology, name }: FactSource): PartFact[] {
  const { spanwise_stations: stations, canopy_faces: faces } = topology;
  return [
    { label: "stations", value: String(holders(stations, "wing", name).length) },
    { label: "canopy faces", value: String(holders(faces, "wing", name).length) },
  ];
}

function winchFacts({ topology, row }: FactSource): PartFact[] {
  const { winches } = topology;
  const point = columnValues<string>(winches, "winch_point")[row];
  return [
    { label: "tethers", parts: parts("tether", columnValues<NameList>(winches, "tethers")[row]) },
    { label: "winch point", parts: parts("point", [point]) },
    { label: "drum radius", value: withUnit(winches, "drum_radius", row) },
    { label: "gear ratio", value: withUnit(winches, "gear_ratio", row) },
  ];
}

function tetherFacts({ topology, name, row }: FactSource): PartFact[] {
  const { tethers, winches } = topology;
  const ends = ["start_point", "end_point"].map((end) => columnValues<string>(tethers, end)[row]);
  const segments = columnValues<NameList>(tethers, "segments")[row];
  return [
    { label: "ends", parts: parts("point", ends) },
    { label: "segments", value: String(segments.length) },
    { label: "winch", parts: parts("winch", holders(winches, "tethers", name)) },
  ];
}

const FACTS: Record<PartKind, (source: FactSource) => PartFact[]> = {
  point: pointFacts,
  segment: segmentFacts,
  wing: wingFacts,
  winch: winchFacts,
  tether: tetherFacts,
};

/** What the structure document says about `part`, leaving out what it leaves empty. */
export function partFacts(run: Run, part: Part): PartFact[] {
  const row = partRow(run, part);
  if (row < 0) return [];
  return FACTS[part.kind]({ topology: run.topology, name: part.name, row }).filter(
    ({ value, parts }) => (value ?? "") !== "" || (parts?.length ?? 0) > 0,
  );
}

/** The rows of the segments `part` is drawn as: its own, or each of a tether's. */
export function partSegments(run: Run, part: Part): number[] {
  const row = partRow(run, part);
  if (row < 0 || (part.kind !== "segment" && part.kind !== "tether")) return [];
  if (part.kind === "segment") return [row];
  const names = columnValues<string>(run.topology.segments, "name");
  const members = columnValues<NameList>(run.topology.tethers, "segments")[row];
  return members.map((member) => names.indexOf(member));
}

/** The indices of the points `part` is drawn as: its own, or a winch's winch point. */
export function partPoints(run: Run, part: Part): number[] {
  const row = partRow(run, part);
  if (row < 0 || (part.kind !== "point" && part.kind !== "winch")) return [];
  if (part.kind === "point") return [row];
  const point = columnValues<string>(run.topology.winches, "winch_point")[row];
  return [pointIndexOf(run, point, `winch ${part.name}`)];
}
