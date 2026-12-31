import { useEffect, useRef, useState } from "react";
import { kitePath } from "./parts";
import { betweenFrames, runQuantities, runTimes, type Quantity } from "./quantities";
import { decodeRun, loadRun, type Run } from "./run";

/** A kite's path alone, such as an optimiser's output, with no run behind it. */
export interface ReferencePath {
  /** The time of each position [s], ascending. */
  times: ArrayLike<number>;
  /** Flat `[x, y, z, ...]` kite position at each time: east, north and up [m]. */
  positions: ArrayLike<number>;
}

/**
 * A run or a kite path to compare the viewer's run against, drawn faded beside it: one of
 * `src`, `data` or `path`.
 */
export interface Reference {
  /** Its name in the legend, unique among the viewer's references. */
  name: string;
  /** URL of an exported `.arrow` run. */
  src?: string;
  /** Already-fetched run bytes. */
  data?: ArrayBuffer | Uint8Array;
  path?: ReferencePath;
}

/** A reference ready to draw. */
export interface LoadedReference {
  name: string;
  /** The time of each of its frames [s]. */
  times: Float64Array;
  /** The kite's position in each frame, flat, in the simulation frame. */
  path: Float64Array;
  /** The run, where the reference is one; absent for a bare path. */
  run?: Run;
  /** What of the run can be plotted, as `runQuantities` gives it; empty for a bare path. */
  quantities: Quantity[];
}

/** `path` as a reference named `name`; refused where its lengths or times do not fit. */
function pathReference(name: string, { times, positions }: ReferencePath): LoadedReference {
  if (times.length === 0 || positions.length !== times.length * 3) {
    throw new Error(
      `reference ${name} has ${times.length} times and ${positions.length} position ` +
        `values, but needs three values per time`,
    );
  }
  const ordered = Float64Array.from(times);
  if (ordered.some((time, i) => !Number.isFinite(time) || (i > 0 && time < ordered[i - 1]))) {
    throw new Error(`reference ${name} has times that are not finite and ascending`);
  }
  return { name, times: ordered, path: Float64Array.from(positions), quantities: [] };
}

/** `run` as a reference named `name`; refused where it has no kite. */
function runReference(name: string, run: Run): LoadedReference {
  const path = kitePath(run);
  if (!path) throw new Error(`reference ${name} is a run with no kite to follow`);
  const times = runTimes(run).values;
  return { name, times, path: path.values, run, quantities: runQuantities(run) };
}

/** `reference` fetched or decoded where it needs to be, ready to draw. */
async function loadReference(
  reference: Reference,
  fetchOptions?: RequestInit,
): Promise<LoadedReference> {
  const { name, src, data, path } = reference;
  if (path) return pathReference(name, path);
  if (data) return runReference(name, decodeRun(data, `reference ${name}`));
  if (src) return runReference(name, await loadRun(src, fetchOptions));
  throw new Error(`reference ${name} needs a src, data or path`);
}

/** The frame at `time` in `times`, which may lie between two, or undefined where `time` lies outside them. */
export function frameAt(times: Float64Array, time: number): number | undefined {
  if (time < times[0] || time > times[times.length - 1]) return undefined;
  return betweenFrames(times, time);
}

/**
 * The first frame of ascending `times` at or after `start`, and the one past the last
 * at or before `end`.
 */
export function framesWithin(times: Float64Array, start: number, end: number): [number, number] {
  const first = times.findIndex((time) => time >= start);
  if (first < 0) return [times.length, times.length];
  let last = first;
  while (last < times.length && times[last] <= end) last++;
  return [first, last];
}

/** The source of `reference`: its path, its bytes or its URL. */
function sourceOf({ path, data, src }: Reference): unknown {
  return path ?? data ?? src;
}

const sourceIds = new WeakMap<object, number>();
let sourcesSeen = 0;

/** A string naming `source`: the URL itself, or a number for the object it is. */
function sourceKey(source: unknown): string {
  if (typeof source !== "object" || source === null) return String(source);
  if (!sourceIds.has(source)) sourceIds.set(source, ++sourcesSeen);
  return `#${sourceIds.get(source)}`;
}

/** The references of `references` whose name no earlier one has; `onError` hears of the rest. */
function uniquelyNamed(references: Reference[], onError: (error: Error) => void): Reference[] {
  const names = new Set<string>();
  return references.filter(({ name }) => {
    if (names.has(name)) {
      onError(new Error(`reference ${name} is named twice; the first is shown`));
      return false;
    }
    names.add(name);
    return true;
  });
}

/**
 * `references` loaded, in the order given, once each has loaded or failed; one that fails
 * or repeats an earlier name goes to `onError` and is left out. A source loaded before is
 * not loaded again.
 */
export function useReferences(
  references: Reference[],
  fetchOptions: RequestInit | undefined,
  onError: (error: Error) => void,
): LoadedReference[] {
  const cache = useRef(new Map<unknown, Promise<LoadedReference>>());
  const [loaded, setLoaded] = useState<LoadedReference[]>([]);
  const latest = useRef({ references, fetchOptions, onError });
  latest.current = { references, fetchOptions, onError };
  const key = JSON.stringify(
    references.map((reference) => [reference.name, sourceKey(sourceOf(reference))]),
  );

  useEffect(() => {
    let live = true;
    const tell = (error: Error) => {
      if (live) latest.current.onError(error);
    };
    const pending = uniquelyNamed(latest.current.references, tell).map((reference) => {
      const source = sourceOf(reference);
      const loading =
        cache.current.get(source) ?? loadReference(reference, latest.current.fetchOptions);
      cache.current.set(source, loading);
      return loading.then(
        (done) => ({ ...done, name: reference.name }),
        (error: Error) => {
          cache.current.delete(source);
          tell(error);
          return undefined;
        },
      );
    });
    Promise.all(pending).then((all) => {
      if (live) setLoaded(all.filter((done) => done !== undefined));
    });
    return () => {
      live = false;
    };
  }, [key]);

  return loaded;
}
