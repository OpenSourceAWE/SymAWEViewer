import {
  CompressionType,
  DataType,
  MessageReader,
  Precision,
  RecordBatchReader,
  tableFromIPC,
  type Field,
  type RecordBatch,
  type Schema,
  type Table,
  type Vector,
} from "apache-arrow";
import { blend, GrowingArray } from "./series";
import {
  columnValues,
  isRecord,
  readTopology,
  type StructureDocument,
  type Topology,
} from "./topology";

export interface Frame {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Flat `[x, y, z, ...]` origin of each wing of the `wings` block, in its row order. */
  wings: Float32Array;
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

/**
 * One frame as a host hands it to `Run.append`: each column of the log by name, a number
 * or a list of numbers, such as `time`, and `X`, `Y` and `Z` holding a position per point.
 */
export type RunRow = Record<string, number | ArrayLike<number>>;

/** One column of a run's log: a number per frame, or a list of `width` numbers per frame. */
export class RunColumn {
  private readonly store: GrowingArray<Float32Array | Float64Array>;

  constructor(
    readonly name: string,
    /** Whether a frame holds a list of numbers rather than one number. */
    readonly list: boolean,
    /** The numbers per frame: 1 for a number, the list's length for a list. */
    readonly width: number,
    storage: { new (length: number): Float32Array | Float64Array },
    /** What the column holds, as its producer names it. */
    readonly label = name,
    /** The unit its producer declares, if any. */
    readonly unit?: string,
  ) {
    this.store = new GrowingArray(storage, width);
  }

  /** Element `slot` of frame `frame`. */
  at(frame: number, slot = 0): number {
    return this.store.at(frame, slot);
  }

  /** Every element at `frame`, blended from two frames where it lies between them. */
  row(frame: number): Float32Array | Float64Array {
    return this.store.entry(frame);
  }

  /** Append frame `value`, already checked against the column's shape. */
  push(value: number | ArrayLike<number>) {
    this.store.push(value);
  }
}

interface RunOptions {
  provenance?: RunProvenance;
  /** Where the run comes from, such as its URL; labels error messages. */
  source?: string;
  /** The Arrow schema the frames will come in, naming and typing the columns. */
  schema?: Schema;
}

/**
 * A run: the structure it simulates and its log, one row per frame, which may still be
 * growing. `append` adds frames and `end` says no more will come; the viewer follows both.
 */
export class Run {
  readonly topology: Topology;
  /** Point name to its index into every frame's coordinate arrays. */
  readonly pointIndex: Map<string, number>;
  /** Where the run came from, when its producer says. */
  readonly provenance?: RunProvenance;
  readonly source: string;
  /** The positions of every frame so far. */
  readonly frames: Frame[] = [];
  /** Why the run ended before it was whole, if it did. */
  error?: Error;
  private readonly columns = new Map<string, RunColumn>();
  private wingSlots: number[] = [];
  private readonly schema?: Schema;
  private ended = false;
  private readonly listeners = new Set<() => void>();

  /**
   * An empty run of the structure `document`. Refuses an unknown major `awesIO_version`, a
   * document missing a required block, and a `connectivity_sha` that disagrees with the blocks.
   */
  constructor(
    document: StructureDocument,
    { provenance, source = "run", schema }: RunOptions = {},
  ) {
    this.source = source;
    this.topology = readTopology(document, source);
    this.provenance = provenance;
    this.schema = schema;
    const names = columnValues<string>(this.topology.points, "name");
    this.pointIndex = new Map(names.map((name, i) => [name, i]));
  }

  /** The number of frames so far. */
  get length(): number {
    return this.frames.length;
  }

  /** Whether every frame has arrived: `end` was called. */
  get complete(): boolean {
    return this.ended;
  }

  /** Whether the run is whole and holds one frame: a structure at rest rather than a flight. */
  get single(): boolean {
    return this.ended && this.length === 1;
  }

  /** The names of the log's columns, in the order they came; none before the first frame. */
  get columnNames(): string[] {
    return [...this.columns.keys()];
  }

  /** Column `name` of the log, or undefined where the run has none. */
  column(name: string): RunColumn | undefined {
    return this.columns.get(name);
  }

  /**
   * Add frames at the end: one row, a list of rows, or an Arrow record batch or table of
   * the run's schema. Refuses a frame whose columns or list lengths differ from the first
   * frame's, or that has fewer positions than the structure has points.
   */
  append(frames: Frames) {
    if (this.ended) throw new Error(`${this.source} has ended and takes no more frames`);
    const before = this.length;
    try {
      for (const row of rowsOf(frames)) this.appendRow(row);
    } finally {
      if (this.length > before) this.notify();
    }
  }

  /** Say that no more frames will come, or why they stopped with `error`. */
  end(error?: Error) {
    if (this.ended) return;
    this.ended = true;
    const empty = this.length === 0 ? new Error(`${this.source} contains no frames`) : undefined;
    this.error = error ?? empty;
    this.notify();
  }

  /** Call `listener` whenever frames arrive or the run ends; returns the unsubscriber. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Resolves with the run once it has ended whole; rejects with why, where it broke off. */
  whole(): Promise<Run> {
    return new Promise((resolve, reject) => {
      const settle = () => {
        if (!this.ended) return;
        stop();
        if (this.error) reject(this.error);
        else resolve(this);
      };
      const stop = this.subscribe(settle);
      settle();
    });
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private appendRow(row: RunRow) {
    if (this.columns.size === 0) this.declare(row);
    const frame = this.length;
    for (const [name, column] of this.columns) {
      const value = row[name];
      const fits = column.list
        ? typeof value === "object" && value?.length === column.width
        : typeof value === "number";
      if (!fits) {
        const shape = column.list ? `${column.width} numbers` : "a number";
        throw new Error(`${this.source} frame ${frame} needs ${shape} in column "${name}"`);
      }
    }
    const unknown = Object.keys(row).find((name) => !this.columns.has(name));
    if (unknown !== undefined) {
      throw new Error(
        `${this.source} frame ${frame} has column "${unknown}" the first frame lacks`,
      );
    }
    for (const [name, column] of this.columns) column.push(row[name]);
    this.frames.push(this.frameOf(row));
  }

  /**
   * Make the log's columns those of `first`, typed by the schema where there is one. Refuses
   * a first frame without X/Y/Z lists of a position per point, declaring nothing.
   */
  private declare(first: RunRow) {
    const columns = new Map<string, RunColumn>();
    for (const [name, value] of Object.entries(first)) {
      if (value === undefined || value === null) {
        throw new Error(`${this.source} frame 0 has no value in column "${name}"`);
      }
      const field = this.schema?.fields.find((candidate) => candidate.name === name);
      const list = typeof value !== "number";
      const width = list ? value.length : 1;
      const label = field?.metadata.get("name") ?? name;
      const unit = field?.metadata.get("unit");
      columns.set(name, new RunColumn(name, list, width, storageOf(field), label, unit));
    }
    const [x, y, z] = ["X", "Y", "Z"].map((name) => columns.get(name));
    if (!x?.list || !y?.list || !z?.list) {
      throw new Error(`${this.source} is missing X/Y/Z coordinate columns`);
    }
    const points = this.pointIndex.size;
    const positions = Math.min(x.width, y.width, z.width);
    if (positions < points) {
      throw new Error(
        `${this.source} frames carry ${positions} positions but its topology has ${points} points`,
      );
    }
    for (const [name, column] of columns) this.columns.set(name, column);
    this.wingSlots = wingOriginSlots(this);
  }

  /** The positions of `row`: its points' first, then each wing's origin. */
  private frameOf(row: RunRow): Frame {
    const [x, y, z] = ["X", "Y", "Z"].map((name) => row[name] as ArrayLike<number>);
    const points = this.pointIndex.size;
    const pointsOf = (axis: ArrayLike<number>) => Float32Array.from(axis).slice(0, points);
    const wings = new Float32Array(this.wingSlots.length * 3);
    this.wingSlots.forEach((slot, wing) => wings.set([x[slot], y[slot], z[slot]], wing * 3));
    return { x: pointsOf(x), y: pointsOf(y), z: pointsOf(z), wings };
  }
}

/** The positions of `run` at `frame`, blended from two frames where it lies between them. */
export function poseAt(run: Run, frame: number): Frame {
  const whole = Math.floor(frame);
  const before = run.frames[whole];
  if (whole === frame) return before;
  const after = run.frames[whole + 1];
  const between = (axis: keyof Frame) => blend(before[axis], after[axis], frame - whole);
  return { x: between("x"), y: between("y"), z: between("z"), wings: between("wings") };
}

type Frames = RunRow | RunRow[] | RecordBatch | Table;

function isArrow(frames: Frames): frames is RecordBatch | Table {
  return !Array.isArray(frames) && "schema" in frames && "numRows" in frames;
}

/** Each row of `frames`: one row, a list of rows, or an Arrow record batch or table. */
function* rowsOf(frames: Frames): Iterable<RunRow> {
  if (Array.isArray(frames)) {
    yield* frames;
  } else if (isArrow(frames)) {
    for (const batch of "batches" in frames ? frames.batches : [frames]) {
      for (let row = 0; row < batch.numRows; row++) yield arrowRow(batch, row);
    }
  } else {
    yield frames;
  }
}

/** Row `row` of `batch` as numbers and lists of numbers, by column name. */
function arrowRow(batch: RecordBatch, row: number): RunRow {
  const values: RunRow = {};
  for (const [i, field] of batch.schema.fields.entries()) {
    const value = batch.getChildAt(i)!.get(row);
    if (DataType.isList(field.type)) values[field.name] = value && listNumbers(value);
    else values[field.name] = value === null ? NaN : Number(value);
  }
  return values;
}

/** The elements of `list` as numbers, NaN where null. */
function listNumbers(list: Vector): ArrayLike<number> {
  const wide = DataType.isInt(list.type) && list.type.bitWidth === 64;
  if (list.nullCount === 0 && !wide) return list.toArray();
  return Array.from(list, (value) => (value === null ? NaN : Number(value)));
}

/** Single precision where the Arrow type of `field`, or its list's elements, fits in it. */
function storageOf(field?: Field) {
  const type = field && DataType.isList(field.type) ? field.type.children[0].type : field?.type;
  const narrow =
    (DataType.isFloat(type) && type.precision !== Precision.DOUBLE) ||
    (DataType.isInt(type) && type.bitWidth <= 16);
  return narrow ? Float32Array : Float64Array;
}

/**
 * The slot of each wing's origin in a frame of `run`: the origins of the wings, then of the
 * bodies, close each frame, one per orientation `Qw` holds. None where the log holds no
 * orientation for every wing.
 */
export function wingOriginSlots(run: Run): number[] {
  const wings = run.topology.wings.data.length;
  const orientations = run.column("Qw")?.width ?? 0;
  const slots = run.column("X")?.width ?? 0;
  if (orientations < wings) return [];
  return Array.from({ length: wings }, (_, wing) => slots - orientations + wing);
}

/** What `source` is refused with where `codec`, if known, compressed it. */
function compressedError(source: string, codec?: CompressionType): Error {
  const how = codec === undefined ? "compressed" : `${CompressionType[codec]}-compressed`;
  return new Error(
    `${source} is ${how}, and this viewer reads uncompressed Arrow only. ` +
      `Write the run again without compression.`,
  );
}

const ARROW_FILE_MAGIC = "ARROW1";

/** The compression of the first record batch in Arrow IPC `bytes`, or null. */
function bodyCompression(bytes: Uint8Array): CompressionType | null {
  const magic = new TextDecoder().decode(bytes.subarray(0, ARROW_FILE_MAGIC.length));
  // The file format is the stream format behind the magic, padded to 8 bytes.
  const reader = new MessageReader(magic === ARROW_FILE_MAGIC ? bytes.subarray(8) : bytes);
  for (let message = reader.readMessage(); message; message = reader.readMessage()) {
    if (message.isRecordBatch()) {
      return message.header().compression?.type ?? null;
    }
    reader.readMessageBody(message.bodyLength);
  }
  return null;
}

/**
 * An empty run of the structure an Arrow `schema` carries in its `topology` metadata, with
 * the `run` metadata as its provenance, ready for record batches of that schema. Refuses a
 * schema without a topology and `run` metadata that is not a JSON object.
 */
export function openRun(schema: Schema, source = "run"): Run {
  const raw = schema.metadata.get("topology");
  if (!raw) throw new Error(`${source} carries no "topology" metadata`);
  const document = JSON.parse(raw) as StructureDocument;
  return new Run(document, { provenance: runProvenance(schema, source), source, schema });
}

function runProvenance(schema: Schema, source: string): RunProvenance | undefined {
  const raw = schema.metadata.get("run");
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

/**
 * Decode a whole exported run from Arrow IPC `bytes`, file or stream format: the structure
 * document carried in the schema metadata, and every frame. Refuses a compressed file, a
 * file with no frames, and whatever `Run` refuses. `source` only labels error messages.
 */
export function decodeRun(bytes: ArrayBuffer | Uint8Array, source = "run"): Run {
  const ipc = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const compression = bodyCompression(ipc);
  if (compression !== null) throw compressedError(source, compression);
  const table = tableFromIPC(ipc);
  const run = openRun(table.schema, source);
  run.append(table);
  run.end();
  if (run.error) throw run.error;
  return run;
}

/**
 * Fetch a run whole: `streamRun`, resolving once every frame has arrived and rejecting
 * where the download broke off.
 */
export async function loadRun(url: string, init?: RequestInit): Promise<Run> {
  return (await streamRun(url, init)).whole();
}

/**
 * Fetch a run, appending its frames as they download: the run comes back once the schema
 * has arrived, and ends when the response does, with an error where it broke off or
 * `init.signal` aborted it. An Arrow stream is read record batch by record batch; a file
 * arrives whole. Pass `init` when the host gates the file, so the viewer never needs to
 * know how a deployment authenticates.
 */
export async function streamRun(url: string, init?: RequestInit): Promise<Run> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`could not fetch ${url}: ${response.status}`);
  const reader = await openReader(response, url, init?.signal);
  const run = openRun(reader.schema, url);
  void appendAll(run, reader, init?.signal);
  return run;
}

/**
 * A reader of the Arrow `response` from `url`, its schema read; throws the reason of `signal`
 * where it aborted first.
 */
async function openReader(response: Response, url: string, signal?: AbortSignal | null) {
  try {
    const reader = await RecordBatchReader.from(response);
    await reader.open();
    if (!reader.schema) throw new Error("it holds no schema");
    return reader;
  } catch (error) {
    signal?.throwIfAborted();
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`could not read ${url} as Arrow: ${why}`, { cause: error });
  }
}

/** What apache-arrow throws at a compressed batch it has no codec for. */
const NO_CODEC = "compressed but codec not found";

/** Append each record batch `reader` gives to `run`, then end it: with why, if `signal` aborted. */
async function appendAll(
  run: Run,
  reader: AsyncIterable<RecordBatch>,
  signal?: AbortSignal | null,
) {
  try {
    for await (const batch of reader) run.append(batch);
    run.end(signal?.aborted ? new Error(`${run.source}: ${signal.reason}`) : undefined);
  } catch (thrown) {
    const error = thrown instanceof Error ? thrown : new Error(String(thrown));
    run.end(error.message.includes(NO_CODEC) ? compressedError(run.source) : error);
  }
}
