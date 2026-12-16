import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  BLOCK_COLUMNS,
  REQUIRED_BLOCKS,
  type AWESystemStructureSchema,
  type Table,
} from "./generated/structure";
import type { Frame, Run } from "./run";

/** A `headers`/`data` block of the structure document. */
export type TopologyTable = Table;

/** A structure document as `structure_schema.yml` defines it. */
export type StructureDocument = AWESystemStructureSchema;

/** A decoded structure document, with every block it left out present and empty. */
export type Topology = Required<StructureDocument>;

/** The `metadata` block of a structure document. */
export type TopologyMetadata = Topology["metadata"];

/** The `awesIO_version` of the vendored `structure_schema.yml`. */
export const AWESIO_VERSION = "0.1.0";

/** Column `name` of `table` as an index, throwing when the column is absent. */
export function column(table: TopologyTable, name: string): number {
  const index = table.headers.indexOf(name);
  if (index < 0) {
    throw new Error(
      `topology block is missing required column "${name}" ` +
        `(has: ${table.headers.join(", ")})`,
    );
  }
  return index;
}

/** Values of column `name` for every row of `table`. */
export function columnValues<T>(table: TopologyTable, name: string): T[] {
  const index = column(table, name);
  return table.data.map((row) => row[index] as T);
}

/** Values of optional column `name` for every row of `table`; undefined without it. */
export function optionalColumnValues<T>(
  table: TopologyTable,
  name: string,
): T[] | undefined {
  return table.headers.includes(name) ? columnValues<T>(table, name) : undefined;
}

/** Refuse a document of an unknown major awesIO version, and warn on an unknown minor. */
function checkVersion(version: string, source: string) {
  const [major, minor] = version.split(".").map(Number);
  const [knownMajor, knownMinor] = AWESIO_VERSION.split(".").map(Number);
  if (major !== knownMajor) {
    throw new Error(
      `${source} is written against awesIO ${version}; this viewer reads the ` +
        `awesIO ${AWESIO_VERSION} schema, and so awesIO ${knownMajor}.x only`,
    );
  }
  if (minor > knownMinor) {
    console.warn(
      `${source} is written against awesIO ${version}, newer than the ` +
        `${AWESIO_VERSION} this viewer implements; what it added is ignored`,
    );
  }
}

/** `document` with its required blocks checked and every absent block read as empty. */
function readBlocks(document: StructureDocument, source: string): Topology {
  for (const name of REQUIRED_BLOCKS) {
    if (!document[name]) {
      throw new Error(`${source} topology is missing required block "${name}"`);
    }
  }
  const topology: Record<string, unknown> = { ...document };
  for (const [name, { headers, units }] of Object.entries(BLOCK_COLUMNS)) {
    topology[name] ??= { headers: [...headers], units: [...units], data: [] };
  }
  return topology as Topology;
}

/**
 * One section of the connectivity preimage: `count`, then the one-based rows of
 * `nodes` each `elements` row joins in `joinColumn`.
 */
function connectivitySection(
  count: number,
  nodes: TopologyTable,
  elements: TopologyTable,
  joinColumn: string,
  label: string,
) {
  const rowNumber = new Map(
    columnValues<string>(nodes, "name").map((name, i) => [name, i + 1]),
  );
  let section = `${count};`;
  for (const joined of columnValues<string[]>(elements, joinColumn)) {
    const rows = joined.map((name) => rowNumber.get(name));
    if (rows.includes(undefined)) {
      throw new Error(`${label} names an unknown row in [${joined.join(", ")}]`);
    }
    section += `${rows.join(",")};`;
  }
  return section;
}

/**
 * The `connectivity_sha` `structure_schema.yml` defines, computed from the blocks.
 * `source` only labels error messages.
 */
export function connectivitySha(topology: Topology, source = "topology"): string {
  const { points, segments, bodies, tubes, canopy_faces: faces } = topology;
  const label = (block: string) => `${source} ${block}`;
  const preimage =
    connectivitySection(points.data.length, points, segments, "points", label("segments")) +
    connectivitySection(bodies.data.length, bodies, tubes, "bodies", label("tubes")) +
    connectivitySection(faces.data.length, points, faces, "points", label("canopy_faces"));
  return bytesToHex(sha256(utf8ToBytes(preimage)));
}

/**
 * The structure `document` with every block it leaves out present and empty. Refuses an
 * unknown major `awesIO_version`, a document missing a required block, and a
 * `connectivity_sha` that disagrees with the blocks. `source` only labels error messages.
 */
export function readTopology(document: StructureDocument, source: string): Topology {
  const topology = readBlocks(document, source);
  checkVersion(topology.metadata.awesIO_version, source);
  const sha = connectivitySha(topology, source);
  if (sha !== topology.metadata.connectivity_sha) {
    throw new Error(
      `${source} declares connectivity_sha ${topology.metadata.connectivity_sha} ` +
        `but its blocks hash to ${sha}: they are not the structure it was written for.`,
    );
  }
  return topology;
}

/** Whether `value` is a JSON object rather than an array, a scalar or null. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The index of point `name` into every frame, throwing where `referrer` names none. */
export function pointIndexOf(run: Run, name: string, referrer: string): number {
  const index = run.pointIndex.get(name);
  if (index === undefined) {
    throw new Error(`${referrer} references unknown point "${name}"`);
  }
  return index;
}

/**
 * Flat `[x, y, z, ...]` line-segment endpoints for every structural segment,
 * ready for a `LineSegments` buffer.
 *
 * Segments reference points by name; an unresolvable name is a hard error
 * rather than a silently dropped line.
 */
export function segmentPositions(run: Run, frame: Frame): Float32Array {
  const endpoints = columnValues<[string, string]>(run.topology.segments, "points");
  const out = new Float32Array(endpoints.length * 6);

  endpoints.forEach((pair, i) => {
    pair.forEach((name, end) => {
      const index = pointIndexOf(run, name, "segment");
      out[i * 6 + end * 3] = frame.x[index];
      out[i * 6 + end * 3 + 1] = frame.y[index];
      out[i * 6 + end * 3 + 2] = frame.z[index];
    });
  });

  return out;
}

/**
 * Flat `[x, y, z, ...]` triangle corners for every canopy face, a quadrilateral split
 * along its first diagonal, ready for a mesh's position buffer.
 */
export function canopyPositions(run: Run, frame: Frame): Float32Array {
  const triangles = columnValues<string[]>(run.topology.canopy_faces, "points").flatMap(
    (corners) => {
      const [a, b, c, d] = corners.map((name) => pointIndexOf(run, name, "canopy face"));
      return d === undefined ? [a, b, c] : [a, b, c, a, c, d];
    },
  );
  return pointPositions(frame, triangles);
}

/**
 * The wing of each triangle `canopyPositions` gives, by name: the only wing where there is
 * one, whatever its faces call it, as SymbolicAWEModels names it apart from the wing's row.
 */
export function canopyWings(run: Run): string[] {
  const [only, ...others] = columnValues<string>(run.topology.wings, "name");
  const named = columnValues<string>(run.topology.canopy_faces, "wing");
  const wings = only !== undefined && others.length === 0 ? named.map(() => only) : named;
  return columnValues<string[]>(run.topology.canopy_faces, "points").flatMap((corners, face) =>
    corners.length > 3 ? [wings[face], wings[face]] : [wings[face]],
  );
}

/** Flat `[x, y, z, ...]` positions in `frame` of the points at `indices`, or of all. */
export function pointPositions(frame: Frame, indices?: number[]): Float32Array {
  const count = indices?.length ?? frame.x.length;
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const point = indices ? indices[i] : i;
    out[i * 3] = frame.x[point];
    out[i * 3 + 1] = frame.y[point];
    out[i * 3 + 2] = frame.z[point];
  }
  return out;
}
