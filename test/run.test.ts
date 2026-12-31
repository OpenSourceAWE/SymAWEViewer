import {
  Field,
  Float64,
  Int64,
  List,
  RecordBatchStreamWriter,
  Table,
  tableToIPC,
  vectorFromArray,
  type DataType,
} from "apache-arrow";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LineGrades } from "../src/lines";
import { arrowScale, partQuantities, runForces, runQuantities, runTimes } from "../src/quantities";
import { decodeRun, loadRun, openRun, streamRun, type Run, type RunRow } from "../src/run";
import { fixture, growingV3Run, growTo, runOfTable, V3_RUN, v3Table } from "./fixtures";

const whole = decodeRun(fixture(V3_RUN));
const log = v3Table();
const FRAMES = log.numRows;
/** The bytes before the stream an Arrow file holds: its magic, padded. */
const ARROW_MAGIC = 8;

/** Frame `frame` of the V3 log as a host hands it over: plain numbers and arrays. */
function rowOf(frame: number): RunRow {
  return Object.fromEntries(
    log.schema.fields.map(({ name }) => {
      const value = log.getChild(name)!.get(frame);
      return [name, typeof value === "number" ? value : Array.from(value as Iterable<number>)];
    }),
  );
}

/** Every value of every quantity of `run`, by id. */
const valuesOf = (run: Run) =>
  Object.fromEntries(runQuantities(run).map(({ id, values }) => [id, Array.from(values)]));

/** The range and colour scale of the line force of `run`. */
function springOf(run: Run) {
  const { min, max, low, high } = new LineGrades(run).get("force")!;
  return { min, max, low, high };
}

/** A stream of `table` in record batches of one frame each. */
function frameStream(table: Table): Uint8Array {
  const writer = new RecordBatchStreamWriter();
  for (let frame = 0; frame < table.numRows; frame++) {
    writer.write(table.slice(frame, frame + 1).batches[0]);
  }
  return writer.finish().toUint8Array(true);
}

/** Where the schema message opening the Arrow stream `bytes` ends. */
const schemaEnd = (bytes: Uint8Array) =>
  8 + new DataView(bytes.buffer, bytes.byteOffset).getInt32(4, true);

/** A stream of the V3 log's schema, then the LZ4-compressed batches of another file. */
function compressedStream(): Blob {
  const schema = tableToIPC(log, "stream");
  const batches = fixture("lz4_compressed.arrow").slice(ARROW_MAGIC);
  return new Blob([schema.slice(0, schemaEnd(schema)), batches.slice(schemaEnd(batches))]);
}

/** Resolves once `run` has ended, whole or not. */
const ended = (run: Run) => run.whole().catch(() => run);

afterEach(() => vi.unstubAllGlobals());

describe("a run grown frame by frame", () => {
  const run = growingV3Run(FRAMES, true);

  it("ends as the same run as the file decoded whole", () => {
    expect(run.length).toBe(whole.length);
    expect(run.frames).toEqual(whole.frames);
    expect(run.columnNames).toEqual(whole.columnNames);
    expect(runTimes(run).values).toEqual(runTimes(whole).values);
  });

  it("has the same quantities, panels and inspector values as the whole run", () => {
    expect(valuesOf(run)).toEqual(valuesOf(whole));
    for (const part of [
      { kind: "segment", name: "1_seg_6" },
      { kind: "tether", name: "1" },
      { kind: "wing", name: "1" },
      { kind: "winch", name: "1" },
    ] as const) {
      const values = (of: Run) => partQuantities(of, part).map(({ values }) => Array.from(values));
      expect(values(run)).toEqual(values(whole));
    }
  });

  it("has the same force ranges, colour scale and arrow scale as the whole run", () => {
    expect(springOf(run)).toEqual(springOf(whole));
    const largest = (of: Run) => runForces(of).map((arrows) => arrows.largest);
    expect(largest(run)).toEqual(largest(whole));
    const scales = (of: Run) => runForces(of).map((arrows) => arrowScale(arrows, 3));
    expect(scales(run)).toEqual(scales(whole));
  });

  it("holds at every length what the whole run holds in those frames", () => {
    const full = valuesOf(whole);
    for (const frames of [1, 2, 30]) {
      for (const [id, values] of Object.entries(valuesOf(growingV3Run(frames)))) {
        expect(values, id).toEqual(full[id].slice(0, frames));
      }
    }
  });

  it("extends a quantity made before the frames arrived", () => {
    const growing = growingV3Run(1);
    const winch = runQuantities(growing).find(({ id }) => id === "winch_force")!;
    const force = new LineGrades(growing).get("force")!;
    growTo(growing, FRAMES);
    expect(Array.from(winch.values)).toEqual(valuesOf(whole).winch_force);
    expect(force.high).toBe(springOf(whole).high);
  });

  it("widens its force colour scale to the 98th percentile of the forces so far", () => {
    for (const frames of [1, 5, 40]) {
      const forces = Array.from({ length: frames }, (_, frame) =>
        Array.from(whole.column("spring_force")!.row(frame)),
      )
        .flat()
        .sort((a, b) => a - b);
      const share = forces[Math.floor(0.98 * (forces.length - 1))];
      expect(springOf(growingV3Run(frames)).high).toBe(share);
    }
  });
});

describe("a run a host fills with plain frames", () => {
  it("is the same run as the one decoded from the file", () => {
    const run = openRun(log.schema);
    run.append(rowOf(0));
    run.append(Array.from({ length: FRAMES - 1 }, (_, frame) => rowOf(frame + 1)));
    expect(valuesOf(run)).toEqual(valuesOf(whole));
    expect(springOf(run)).toEqual(springOf(whole));
  });

  it("refuses a frame whose columns or list lengths differ from the first frame's", () => {
    const run = openRun(log.schema, "sim");
    run.append(rowOf(0));
    const { time: _, ...timeless } = rowOf(1);
    expect(() => run.append(timeless)).toThrow('sim frame 1 needs a number in column "time"');
    expect(() => run.append({ ...rowOf(1), X: [1, 2, 3] })).toThrow(
      'sim frame 1 needs 334 numbers in column "X"',
    );
    expect(() => run.append({ ...rowOf(1), lift: 3 })).toThrow(
      'sim frame 1 has column "lift" the first frame lacks',
    );
    expect(run.length).toBe(1);
  });

  it("takes a good first frame after refusing one without positions", () => {
    const run = openRun(log.schema, "sim");
    const { X: _, ...unplaced } = rowOf(0);
    expect(() => run.append(unplaced)).toThrow("sim is missing X/Y/Z coordinate columns");
    expect(run.columnNames).toEqual([]);
    run.append(rowOf(0));
    expect(run.length).toBe(1);
  });

  it("refuses a frame with fewer positions on any axis than the structure has points", () => {
    for (const axis of ["X", "Y", "Z"]) {
      const run = openRun(log.schema, "sim");
      expect(() => run.append({ ...rowOf(0), [axis]: [1, 2] })).toThrow(
        "sim frames carry 2 positions but its topology has 44 points",
      );
    }
  });

  it("keeps and announces the frames before one it refuses", () => {
    const run = openRun(log.schema, "sim");
    const heard = vi.fn();
    run.subscribe(heard);
    expect(() => run.append([rowOf(0), rowOf(1), { ...rowOf(2), X: [] }])).toThrow();
    expect(run.length).toBe(2);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("refuses frames once it has ended, and an end with no frames", () => {
    const run = openRun(log.schema, "sim");
    run.end();
    expect(run.error?.message).toBe("sim contains no frames");
    expect(() => run.append(rowOf(0))).toThrow("sim has ended and takes no more frames");
  });

  it("tells its listeners of each append and of its end, until they unsubscribe", () => {
    const run = openRun(log.schema);
    const [heard, gone] = [vi.fn(), vi.fn()];
    run.subscribe(heard);
    run.subscribe(gone)();
    run.append(rowOf(0));
    run.append([rowOf(1), rowOf(2)]);
    run.end();
    expect(heard).toHaveBeenCalledTimes(3);
    expect(gone).not.toHaveBeenCalled();
  });
});

describe("a log with lists other than plain numbers", () => {
  /** The V3 log with `extra`, a list of two `type`s per frame, its first rows as `rows`. */
  function withExtra(type: DataType, ...rows: unknown[]): Run {
    const all = Array.from({ length: FRAMES }, (_, frame) => rows[Math.min(frame, rows.length - 1)]);
    const extra = vectorFromArray(all, new List(new Field("item", type)));
    return runOfTable(log.assign(new Table({ extra })));
  }

  it("reads a list of 64-bit integers as the numbers they are", () => {
    expect(Array.from(withExtra(new Int64(), [3n, 4n]).column("extra")!.row(5))).toEqual([3, 4]);
  });

  it("reads an element the log left null as not a number", () => {
    const gapped = withExtra(new Float64(), [1, null]);
    expect(Array.from(gapped.column("extra")!.row(5))).toEqual([1, NaN]);
  });

  it("names the column and frame of a list the log left null", () => {
    expect(() => withExtra(new Float64(), null, [1, 2])).toThrow(
      'run frame 0 has no value in column "extra"',
    );
    expect(() => withExtra(new Float64(), [1, 2], null)).toThrow(
      'run frame 1 needs 2 numbers in column "extra"',
    );
  });
});

describe("a run streamed from a URL", () => {
  /**
   * A fetch serving `bytes` in `chunks` pieces, each only once `release` lets it go, whose
   * body fails as a real one does when the request's signal aborts.
   */
  function servedSlowly(bytes: Uint8Array, chunks: number) {
    const size = Math.ceil(bytes.length / chunks);
    let released = 0;
    let wake = () => {};
    const release = (count: number) => {
      released += count;
      wake();
    };
    let sent = 0;
    let fail = (_: unknown) => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        fail = (reason) => controller.error(reason);
      },
      async pull(controller) {
        while (sent >= released) await new Promise<void>((resolve) => (wake = resolve));
        controller.enqueue(bytes.subarray(sent * size, (sent + 1) * size));
        sent += 1;
        if (sent * size >= bytes.length) controller.close();
      },
    });
    vi.stubGlobal("fetch", async (_: string, init?: RequestInit) => {
      init?.signal?.addEventListener("abort", () => fail(init.signal!.reason));
      return new Response(body);
    });
    return release;
  }

  it("opens before its last frame has arrived, and ends as the whole run", async () => {
    const release = servedSlowly(frameStream(log), 8);
    release(2);
    const run = await streamRun("https://example.org/live.arrows");
    expect(run.complete).toBe(false);
    expect(run.length).toBeLessThan(FRAMES);
    release(Infinity);
    await ended(run);
    expect(run.error).toBeUndefined();
    expect(valuesOf(run)).toEqual(valuesOf(whole));
  });

  it("keeps the frames that arrived when the stream breaks off, and says why", async () => {
    const bytes = frameStream(log);
    const broken = bytes.subarray(0, Math.floor(bytes.length / 2) + 7);
    vi.stubGlobal("fetch", async () => new Response(broken));
    const run = await streamRun("https://example.org/live.arrows");
    await ended(run);
    expect(run.error).toBeInstanceOf(Error);
    expect(run.length).toBeGreaterThan(10);
    expect(run.length).toBeLessThan(FRAMES);
  });

  it("loads whole, waiting for the last frame", async () => {
    vi.stubGlobal("fetch", async () => new Response(frameStream(log)));
    const run = await loadRun("https://example.org/whole.arrows");
    expect(run.complete).toBe(true);
    expect(valuesOf(run)).toEqual(valuesOf(whole));
  });

  it("loads nothing where the download breaks off", async () => {
    const bytes = frameStream(log);
    vi.stubGlobal("fetch", async () => new Response(bytes.subarray(0, bytes.length >> 1)));
    await expect(loadRun("https://example.org/broken.arrows")).rejects.toThrow();
  });

  it("says in plain words that a compressed run cannot be read", async () => {
    vi.stubGlobal("fetch", async () => new Response(compressedStream()));
    await expect(loadRun("https://example.org/lz4.arrows")).rejects.toThrow(
      /lz4\.arrows is compressed.*uncompressed Arrow only/,
    );
  });

  it("names the URL of a response that holds no Arrow at all", async () => {
    for (const body of ["", "<!doctype html><p>not found, though the status says 200</p>"]) {
      vi.stubGlobal("fetch", async () => new Response(body));
      await expect(loadRun("https://example.org/missing.arrow")).rejects.toThrow(
        "could not read https://example.org/missing.arrow as Arrow",
      );
    }
  });

  it("rejects with the signal's own reason when aborted before the schema arrives", async () => {
    servedSlowly(frameStream(log), 8);
    const download = new AbortController();
    const opening = streamRun("https://example.org/live.arrows", { signal: download.signal });
    setTimeout(() => download.abort());
    await expect(opening).rejects.toMatchObject({ name: "AbortError" });
  });

  it("stops downloading and ends when its signal aborts", async () => {
    const release = servedSlowly(frameStream(log), 8);
    release(2);
    const download = new AbortController();
    const run = await streamRun("https://example.org/live.arrows", { signal: download.signal });
    download.abort();
    await ended(run);
    expect(run.error).toBeInstanceOf(Error);
    expect(run.length).toBeLessThan(FRAMES);
  });
});
