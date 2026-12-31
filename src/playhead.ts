import { useSyncExternalStore } from "react";
import { betweenFrames } from "./quantities";

/** The time constant of the glide to the newest frame, as a share of the time between arrivals. */
const GLIDE = 0.5;

/** The share of the newest wait in the mean time between arrivals. */
const NEWEST_SHARE = 0.15;

/** The most a wait counts for, in mean waits, so a paused run is not taken for a slow one. */
const LONGEST_WAIT = 3;

/** How far behind the newest frame the picture may glide [s]; from farther it jumps there. */
const FARTHEST_BEHIND = 1;

/** How near to the newest frame the picture has arrived [s]. */
const ARRIVED = 1e-4;

/**
 * Where in a run its picture is drawn, at any time between two frames. `follow` moves it
 * evenly towards the newest frame however unevenly frames arrive, never past it.
 */
export class Playhead {
  private drawnFrame: number;
  /** How fast it glides [s/s]. */
  private velocity = 0;
  private target: number;
  private arrivedAt = 0;
  /** The mean time between arrivals [s]. */
  private spacing = 0.05;
  private readonly listeners = new Set<() => void>();

  constructor(
    times: Float64Array,
    /** [s] */
    public time: number,
  ) {
    this.target = time;
    this.drawnFrame = betweenFrames(times, time);
  }

  /** The frame drawn, such as 12.4 for a time 40 % of the way from frame 12 to frame 13. */
  get frame(): number {
    return this.drawnFrame;
  }

  /** Stands at `time` [s] of a run logged at `times`, without telling those who draw it. */
  place(times: Float64Array, time: number) {
    this.time = time;
    this.velocity = 0;
    this.drawnFrame = betweenFrames(times, time);
  }

  /** Moves to `time` [s]. */
  moveTo(times: Float64Array, time: number) {
    this.place(times, time);
    this.tell();
  }

  /** Glides for `elapsed` [s] until `now` [s] towards `target`, one of `times`. */
  follow(times: Float64Array, target: number, elapsed: number, now: number) {
    if (target !== this.target) {
      const wait = Math.min(now - this.arrivedAt, LONGEST_WAIT * this.spacing);
      this.spacing += NEWEST_SHARE * (wait - this.spacing);
      this.arrivedAt = now;
      this.target = target;
    }
    const behind = target - this.time;
    if (behind === 0) return;
    if (behind < 0 || behind > FARTHEST_BEHIND) return this.moveTo(times, target);
    // A critically damped spring, solved over the time elapsed.
    const rate = 1 / (GLIDE * this.spacing);
    const push = (this.velocity - rate * behind) * elapsed;
    const decay = Math.exp(-rate * elapsed);
    const left = (behind - push) * decay;
    if (left < ARRIVED) return this.moveTo(times, target);
    this.velocity = (this.velocity - rate * push) * decay;
    this.time = target - left;
    this.drawnFrame = betweenFrames(times, this.time);
    this.tell();
  }

  /** Calls `listener` whenever the picture moves; returns the unsubscriber. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private tell() {
    for (const listener of this.listeners) listener();
  }
}

/** The frame `playhead` draws, rendering again each time it moves. */
export function useDrawnFrame(playhead: Playhead): number {
  return useSyncExternalStore(playhead.subscribe, () => playhead.frame);
}
