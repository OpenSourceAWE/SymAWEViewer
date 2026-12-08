import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  CompressionType,
  MessageReader,
  tableFromIPC,
  type Table as ArrowTable,
} from "apache-arrow";
import {
  BLOCK_COLUMNS,
  REQUIRED_BLOCKS,
  type AWESystemStructureSchema,
  type Table,
} from "./generated/structure";

/** A `headers`/`data` block of the structure document. */
export type TopologyTable = Table;

/** A structure document as `structure_schema.yml` defines it. */
export type StructureDocument = AWESystemStructureSchema;

/** A decoded structure document, with every block it left out present and empty. */
export type Topology = Required<StructureDocument>;

/** The `metadata` block of a structure document. */
export type TopologyMetadata = Topology["metadata"];

export interface Frame {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Flat `[x, y, z, ...]` origin of each wing of the `wings` block, in its row order. */
  wings: Float32Array;
}

export interface Run {
  topology: Topology;
  frames: Frame[];
  /** Point name to its index into every frame's coordinate arrays. */
  pointIndex: Map<string, number>;
  /** The whole log, one row per frame, for its columns beyond the positions. */
  table: ArrowTable;
  /** Where the run came from, when its file says. */
  provenance?: RunProvenance;
}

/**
 * The `run` key of a run's Arrow schema metadata: what kind of job produced it, and
 * whatever else its producer records, such as its parameters and the commits it ran from.
 */
export interface RunProvenance {
  /** The kind of job, such as a steady state, a simulation or a sweep point. */
  kind?: string;
  [entry: string]: unknown;
}

/** The `awesIO_version` of the vendored `structure_schema.yml`. */
export const AWESIO_VERSION = "0.1.0";

const ARROW_FILE_MAGIC = "ARROW1";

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

/** The compression of the first record batch in Arrow IPC `bytes`, or null. */
function bodyCompression(bytes: Uint8Array): CompressionType | null {
  const magic = new TextDecoder().decode(bytes.subarray(0, ARROW_FILE_MAGIC.length));
  // The file format is the stream format behind the magic, padded to 8 bytes.
  const reader = new MessageReader(
    magic === ARROW_FILE_MAGIC ? bytes.subarray(8) : bytes,
  );
  for (let message = reader.readMessage(); message; message = reader.readMessage()) {
    if (message.isRecordBatch()) {
      return message.header().compression?.type ?? null;
    }
    reader.readMessageBody(message.bodyLength);
  }
  return null;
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
 * Decode both halves of an exported run: the structure document carried in the
 * Arrow schema metadata, and the world-frame coordinate columns.
 *
 * Refuses a compressed file, an unknown major `awesIO_version`, a document missing
 * a required block, a `connectivity_sha` that disagrees with the blocks, frames with
 * fewer positions than points, and `run` metadata that is not a JSON object. A frame
 * holds its points in its first slots, then panel corners, then wing and body origins;
 * the corners are not read. `source` only labels error messages.
 */
export function decodeRun(
  bytes: ArrayBuffer | Uint8Array,
  source = "run",
): Run {
  const ipc = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const compression = bodyCompression(ipc);
  if (compression !== null) {
    throw new Error(
      `${source} is ${CompressionType[compression]}-compressed, and this viewer ` +
        `reads uncompressed Arrow only. Write the run again without compression.`,
    );
  }

  const table = tableFromIPC(ipc);
  const raw = table.schema.metadata.get("topology");
  if (!raw) {
    throw new Error(`${source} carries no "topology" metadata`);
  }

  const document = JSON.parse(raw) as StructureDocument;
  const provenance = runProvenance(table, source);
  const topology = readBlocks(document, source);
  checkVersion(topology.metadata.awesIO_version, source);
  const sha = connectivitySha(topology, source);
  if (sha !== topology.metadata.connectivity_sha) {
    throw new Error(
      `${source} declares connectivity_sha ${topology.metadata.connectivity_sha} ` +
        `but its blocks hash to ${sha}: they are not the structure it was written for.`,
    );
  }

  const xs = table.getChild("X");
  const ys = table.getChild("Y");
  const zs = table.getChild("Z");
  if (!xs || !ys || !zs) {
    throw new Error(`${source} is missing X/Y/Z coordinate columns`);
  }

  if (table.numRows === 0) {
    throw new Error(`${source} contains no frames`);
  }
  const pointCount = topology.points.data.length;
  if (xs.get(0).length < pointCount) {
    throw new Error(
      `${source} frames carry ${xs.get(0).length} positions but its topology ` +
        `has ${pointCount} points`,
    );
  }
  const pointsOf = (row: ArrayLike<number>) => Float32Array.from(row).slice(0, pointCount);
  const wingSlots = wingOriginSlots(table, topology.wings.data.length);
  const frames: Frame[] = [];
  for (let i = 0; i < table.numRows; i++) {
    const [x, y, z] = [xs, ys, zs].map((axis) => axis.get(i).toArray() as ArrayLike<number>);
    const wings = new Float32Array(wingSlots.length * 3);
    wingSlots.forEach((slot, wing) => wings.set([x[slot], y[slot], z[slot]], wing * 3));
    frames.push({ x: pointsOf(x), y: pointsOf(y), z: pointsOf(z), wings });
  }

  const names = columnValues<string>(topology.points, "name");
  const pointIndex = new Map(names.map((name, i) => [name, i]));

  return { topology, frames, pointIndex, table, provenance };
}

function runProvenance(table: ArrowTable, source: string): RunProvenance | undefined {
  const raw = table.schema.metadata.get("run");
  if (raw === undefined) return undefined;
  let provenance: unknown;
  try {
    provenance = JSON.parse(raw);
  } catch {
    provenance = undefined;
  }
  if (!isRecord(provenance)) {
    throw new Error(
      `${source} carries "run" metadata that is not a JSON object: ${raw.slice(0, 80)}`,
    );
  }
  return provenance;
}

/** Whether `value` is a JSON object rather than an array, a scalar or null. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The slot of each of `wings` wing origins in a frame of `table`: the origins of the
 * wings, then of the bodies, close each frame, one per orientation `Qw` holds. None
 * where the log holds no orientation for every wing.
 */
export function wingOriginSlots(table: ArrowTable, wings: number): number[] {
  const orientations = table.getChild("Qw")?.get(0)?.length ?? 0;
  const slots = table.getChild("X")?.get(0)?.length ?? 0;
  if (orientations < wings) return [];
  return Array.from({ length: wings }, (_, wing) => slots - orientations + wing);
}

/**
 * Fetch and decode a run. Pass `init` when the host gates the file, so the
 * viewer never needs to know how a deployment authenticates.
 */
export async function loadRun(url: string, init?: RequestInit): Promise<Run> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`could not fetch ${url}: ${response.status}`);
  }
  return decodeRun(await response.arrayBuffer(), url);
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
