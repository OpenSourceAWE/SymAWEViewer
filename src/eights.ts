import { GrowingArray, type Series } from "./series";
import type { Vec3 } from "./generated/structure";

/** A loop of a path, from the frame it opens in to the one where the path comes back across. */
export interface Loop {
  opened: number;
  closed: number;
}

const DEGREE = Math.PI / 180;

/** How far a path turns, seen from the ground [rad], before it is looked at again. */
const STEP = 0.5 * DEGREE;

/** The least a loop reaches from where it opens, seen from the ground [rad]. */
const SMALLEST_LOOP = 2 * DEGREE;

/** The cosine of the angle between `bearing` and bearing `i` of the flat `bearings`. */
const cosineTo = (bearings: Float64Array, i: number, bearing: Float64Array) =>
  bearings[i * 3] * bearing[0] +
  bearings[i * 3 + 1] * bearing[1] +
  bearings[i * 3 + 2] * bearing[2];

/** Whether `c` lies to the left of the great circle from `a` to `b`. */
const leftOf = (a: Float64Array, b: Float64Array, c: Float64Array) =>
  (a[1] * b[2] - a[2] * b[1]) * c[0] +
    (a[2] * b[0] - a[0] * b[2]) * c[1] +
    (a[0] * b[1] - a[1] * b[0]) * c[2] >
  0;

/**
 * The loops a path flies, seen from `station`, where it crosses itself. A loop holding
 * another is left out, so a lying eight is two loops, one a side, however closely it follows
 * the eight before it. Each frame is looked at once, when it is first asked for.
 */
export class Loops {
  /** The direction of the path from the station at each of `frames`. */
  private readonly bearings = new GrowingArray(Float64Array, 3);
  private readonly frames: number[] = [];
  private readonly found: Loop[] = [];
  private looked = 0;
  /** The bearing the last loop found opens at. */
  private opened = -1;
  /** The largest angle between two bearings in a row [rad]. */
  private longest = 0;

  constructor(
    /** Flat `[x, y, z, ...]` of the path in every frame so far. */
    private readonly path: Series,
    private readonly station: Vec3,
  ) {}

  /** The loops so far, in the order they close. */
  get all(): Loop[] {
    const positions = this.path.values;
    for (; this.looked * 3 < positions.length; this.looked++) {
      this.look(positions.subarray(this.looked * 3, this.looked * 3 + 3));
    }
    return this.found;
  }

  /** Takes in the path's next position, and the loop it closes, if any. */
  private look(position: Float64Array) {
    const away = position.map((along, axis) => along - this.station[axis]);
    const distance = Math.hypot(...away);
    const bearing = away.map((along) => along / distance);
    if (bearing.some(Number.isNaN)) return;
    const last = this.frames.length - 1;
    if (last >= 0) {
      const turned = Math.acos(Math.min(cosineTo(this.bearings.view, last, bearing), 1));
      if (turned < STEP) return;
      this.longest = Math.max(this.longest, turned);
    }
    this.bearings.push(bearing);
    this.frames.push(this.looked);
    this.close();
  }

  /** Records the loop the newest step of the path closes, if any. */
  private close() {
    const newest = this.frames.length - 1;
    if (newest < 1) return;
    const [from, to] = [this.bearings.entry(newest - 1), this.bearings.entry(newest)];
    const bearings = this.bearings.view;
    const near = Math.cos(Math.min(2 * this.longest, Math.PI / 2));
    for (let opened = newest - 3; opened > this.opened; opened--) {
      if (cosineTo(bearings, opened, from) < near) continue;
      const start = this.bearings.entry(opened);
      const end = this.bearings.entry(opened + 1);
      const crosses =
        leftOf(from, to, start) !== leftOf(from, to, end) &&
        leftOf(start, end, from) !== leftOf(start, end, to);
      if (!crosses || !this.reachesOut(opened, newest)) continue;
      this.found.push({ opened: this.frames[opened], closed: this.frames[newest] });
      this.opened = opened;
      return;
    }
  }

  /** Whether the path gets `SMALLEST_LOOP` away from bearing `opened` before bearing `closed`. */
  private reachesOut(opened: number, closed: number): boolean {
    const start = this.bearings.entry(opened);
    const bearings = this.bearings.view;
    for (let i = opened + 1; i < closed; i++) {
      if (cosineTo(bearings, i, start) < Math.cos(SMALLEST_LOOP)) return true;
    }
    return false;
  }
}

/** `loops` as a path flown the other way meets them, its frames counted down from zero. */
export function reversedLoops(loops: Loop[]): Loop[] {
  return loops.map(({ opened, closed }) => ({ opened: -closed, closed: -opened })).reverse();
}

/**
 * How many frames before `frame` the last eight reaches back, on a path from frame `first`:
 * as many as its last two of `loops` took, and the whole path before it has flown two. The
 * number glides to a new eight by an even ratio over about an eight, and never grows faster
 * than the frames go by.
 */
export function eightBehind(loops: Loop[], first: number, frame: number): number {
  let [since, reach, eight] = [first, 0, Infinity];
  const reachAt = (at: number) =>
    eight === Infinity
      ? at - first
      : reach * (eight / reach) ** (1 - Math.exp((since - at) / eight));
  for (let i = 1; i < loops.length && loops[i].closed <= frame; i++) {
    const { closed } = loops[i];
    [reach, since] = [reachAt(closed), closed];
    eight = closed - loops[i - 1].opened;
  }
  return reachAt(frame);
}
