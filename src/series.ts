type NumberArray = Float32Array | Float64Array;

/** The numbers `share` of the way from `before` to `after`, of the same length. */
export function blend<T extends NumberArray>(before: T, after: T, share: number): T {
  return before.map((value, i) => value + share * (after[i] - value)) as T;
}

/** A typed array that grows at its end, `width` numbers per entry. */
export class GrowingArray<T extends NumberArray = Float64Array> {
  private buffer: T;
  private filled = 0;

  constructor(
    private readonly kind: { new (length: number): T },
    readonly width = 1,
  ) {
    this.buffer = new kind(16 * Math.max(width, 1));
  }

  /** The number of entries. */
  get length(): number {
    return this.filled;
  }

  /** Every entry so far, flat. */
  get view(): T {
    return this.buffer.subarray(0, this.filled * this.width) as T;
  }

  /** Entry `index`, `width` numbers, blended from two entries where it lies between them. */
  entry(index: number): T {
    const whole = Math.floor(index);
    const entry = this.buffer.subarray(whole * this.width, (whole + 1) * this.width) as T;
    return whole === index ? entry : blend(entry, this.entry(whole + 1), index - whole);
  }

  /** Number `slot` of entry `index`. */
  at(index: number, slot = 0): number {
    return this.buffer[index * this.width + slot];
  }

  /** Append one entry: a number where `width` is 1, else `width` numbers. */
  push(entry: number | ArrayLike<number>) {
    const end = (this.filled + 1) * this.width;
    if (end > this.buffer.length) {
      const grown = new this.kind(Math.max(end, this.buffer.length * 2));
      grown.set(this.buffer);
      this.buffer = grown;
    }
    if (typeof entry === "number") this.buffer[this.filled * this.width] = entry;
    else this.buffer.set(entry, this.filled * this.width);
    this.filled += 1;
  }
}

/**
 * Numbers derived from each frame of a run that may still be growing, `width` of them per
 * frame, each frame computed once, when it is first read after it arrived.
 */
export class Series {
  private readonly store: GrowingArray;
  private min = Infinity;
  private max = -Infinity;
  private telling = false;

  constructor(
    /** What the frames belong to, its `length` the number of frames so far. */
    private readonly run: { readonly length: number },
    private readonly compute: (frame: number) => number | ArrayLike<number>,
    width = 1,
  ) {
    this.store = new GrowingArray(Float64Array, width);
  }

  /** The series of the fixed `values`, one per frame. */
  static of(values: ArrayLike<number>): Series {
    return new Series(values, (frame) => values[frame]);
  }

  /** The values of every frame so far, flat. */
  get values(): Float64Array {
    this.extend();
    return this.store.view;
  }

  /** Value `slot` of frame `frame`, which has arrived. */
  at(frame: number, slot = 0): number {
    this.extend();
    return this.store.at(frame, slot);
  }

  /** The `width` values of frame `frame`, which has arrived. */
  row(frame: number): Float64Array {
    this.extend();
    return this.store.entry(frame);
  }

  /** `transform` of each frame's first value, as a series of its own. */
  map(transform: (value: number) => number): Series {
    return new Series(this.run, (frame) => transform(this.at(frame)));
  }

  /** Value `slot` of each frame, as a series of its own. */
  component(slot: number): Series {
    return new Series(this.run, (frame) => this.at(frame, slot));
  }

  /** The smallest and largest finite value so far, or undefined while there is none. */
  get range(): [number, number] | undefined {
    this.extend();
    return this.min <= this.max ? [this.min, this.max] : undefined;
  }

  /** Whether a value so far is something other than zero and NaN. */
  get informative(): boolean {
    this.extend();
    return this.telling;
  }

  private extend() {
    for (let frame = this.store.length; frame < this.run.length; frame++) {
      this.store.push(this.compute(frame));
      for (const value of this.store.entry(frame)) {
        if (value !== 0 && !Number.isNaN(value)) this.telling = true;
        if (!Number.isFinite(value)) continue;
        this.min = Math.min(this.min, value);
        this.max = Math.max(this.max, value);
      }
    }
  }
}

/** Frames per piece of a line; a piece is drawn once it is whole, however the run grows. */
const PIECE_FRAMES = 256;

/**
 * The first and last frame of each piece of a line from frame `from` to frame `until`, in
 * either order, cut at the multiples of `PIECE_FRAMES`, each joining the next.
 */
export function framePieces(from: number, until: number): [number, number][] {
  const pieces: [number, number][] = [];
  let start = from;
  do {
    const end =
      until < from
        ? Math.max((Math.ceil(start / PIECE_FRAMES) - 1) * PIECE_FRAMES, until)
        : Math.min((Math.floor(start / PIECE_FRAMES) + 1) * PIECE_FRAMES, until);
    pieces.push([start, end]);
    start = end;
  } while (start !== until);
  return pieces;
}

/** A binary heap of numbers, with on top the one `above` puts above every other. */
class Heap {
  private readonly items: number[] = [];

  constructor(private readonly above: (a: number, b: number) => boolean) {}

  get size(): number {
    return this.items.length;
  }

  get top(): number {
    return this.items[0];
  }

  push(value: number) {
    const { items } = this;
    items.push(value);
    for (let i = items.length - 1; i > 0; ) {
      const parent = (i - 1) >> 1;
      if (!this.above(items[i], items[parent])) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }

  pop(): number {
    const { items } = this;
    const top = items[0];
    const last = items.pop()!;
    if (items.length === 0) return top;
    items[0] = last;
    for (let i = 0; ; ) {
      const [left, right] = [2 * i + 1, 2 * i + 2];
      let first = i;
      if (left < items.length && this.above(items[left], items[first])) first = left;
      if (right < items.length && this.above(items[right], items[first])) first = right;
      if (first === i) break;
      [items[i], items[first]] = [items[first], items[i]];
      i = first;
    }
    return top;
  }
}

/**
 * The value at `share` of the numbers added so far, sorted ascending: entry
 * `floor(share * (count - 1))`. Adding a number costs a logarithm of the count.
 */
export class RunningQuantile {
  /** The smallest `floor(share * (count - 1)) + 1` numbers, the largest of them on top. */
  private readonly lower = new Heap((a, b) => a > b);
  /** The rest, the smallest of them on top. */
  private readonly upper = new Heap((a, b) => a < b);

  constructor(private readonly share: number) {}

  /** The number of values added. */
  get count(): number {
    return this.lower.size + this.upper.size;
  }

  /** The quantile, or undefined before any number was added. */
  get value(): number | undefined {
    return this.lower.size > 0 ? this.lower.top : undefined;
  }

  add(value: number) {
    if (this.lower.size > 0 && value > this.lower.top) this.upper.push(value);
    else this.lower.push(value);
    const wanted = Math.floor(this.share * (this.count - 1)) + 1;
    while (this.lower.size > wanted) this.upper.push(this.lower.pop());
    while (this.lower.size < wanted) this.lower.push(this.upper.pop());
  }
}
