import { useEffect, useRef, useState, type RefObject } from "react";
import { Playhead } from "./playhead";
import { nearestFrame } from "./quantities";

/** The playback speeds offered, as multiples of real time, slowest backwards first. */
export const SPEEDS = [-4, -2, -1, -0.5, -0.25, 0.25, 0.5, 1, 2, 4];

/** How far an arrow key moves the time cursor [s]. */
export const STEP_SECONDS = 1;

/**
 * `time` moved on by `step` [s] through the run's `times`: wrapping from one end to the other
 * where the run is `complete`, else held between its first and newest frames.
 */
export function advanceTime(
  times: Float64Array,
  time: number,
  step: number,
  complete = true,
): number {
  const start = times[0];
  const duration = times[times.length - 1] - start;
  if (!complete) return Math.min(Math.max(time + step, start), start + Math.max(duration, 0));
  if (!(duration > 0)) return start;
  const elapsed = (time - start + step) % duration;
  return start + (elapsed < 0 ? elapsed + duration : elapsed);
}

/**
 * The far end of the trail drawn behind `frame`: `seconds` [s] before it, or after it when
 * playing `backwards`, but never beyond `cleared`, the frame of the last seek, unless the
 * cursor has since passed back over it; where `seconds` is null, the run's first frame, or
 * its last when playing backwards.
 */
export function trailStart(
  times: Float64Array,
  cleared: number,
  frame: number,
  seconds: number | null,
  backwards = false,
): number {
  if (seconds === null) return backwards ? times.length - 1 : 0;
  const reach = nearestFrame(times, times[frame] + (backwards ? seconds : -seconds));
  if (backwards) return cleared >= frame ? Math.min(cleared, reach) : frame;
  return cleared <= frame ? Math.max(cleared, reach) : frame;
}

/**
 * The frame `STEP_SECONDS` on from `frame` towards `direction`, 1 or -1, at least on to the
 * next time logged and kept within the run.
 */
export function stepFrame(times: Float64Array, frame: number, direction: 1 | -1): number {
  let next = nearestFrame(times, times[frame] + direction * STEP_SECONDS);
  while (times[next] === times[frame] && times[next + direction] !== undefined) next += direction;
  return nearestFrame(times, times[next]);
}

/** The speed of `SPEEDS` next to `speed` towards `direction`, 1 or -1, stopping at either end. */
export function nextSpeed(speed: number, direction: 1 | -1): number {
  return SPEEDS[SPEEDS.indexOf(speed) + direction] ?? speed;
}

/** Whether the user asked the system for less motion. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface PlaybackOptions {
  times: Float64Array;
  /** Whether every frame has arrived; playback holds at the newest frame until then. */
  complete: boolean;
  /** Whether the time cursor stays on the newest frame, playing or not. */
  live: boolean;
  /** Whether the picture stands still, whatever plays or arrives. */
  still: boolean;
  frame: number;
  playing: boolean;
  /** Multiple of real time; negative plays backwards. */
  speed: number;
  /** Called with the frame playback moved the cursor to; `wrapped` when it looped. */
  onFrame: (frame: number, wrapped: boolean) => void;
}

/**
 * Moves the time cursor through `times` at `speed` times real time while `playing`,
 * backwards where `speed` is negative, and gives where the picture is drawn: at the time
 * played, between two frames. Playing on at the newest frame of a run still growing, the
 * cursor stays at the newest frame as more arrive and the picture glides after it.
 */
export function usePlayback(options: PlaybackOptions): Playhead {
  const { times, live, still, frame, playing } = options;
  const [playhead] = useState(() => new Playhead(times, times[frame]));
  const newest = times.length - 1;
  const cursor = useRef({ frame, following: frame === newest });
  if (cursor.current.frame !== frame) {
    cursor.current = { frame, following: frame === newest };
    if (!live) playhead.place(times, times[frame]);
  }
  const latest = useRef(options);
  latest.current = options;
  const wake = useRef(() => {});

  useEffect(() => {
    if (still) return;
    let request = 0;
    let last = 0;
    const tick = (now: number) => {
      const { times, complete, live, playing, speed, onFrame } = latest.current;
      const elapsed = Math.max(now - last, 0) / 1000;
      last = now;
      const newest = times.length - 1;
      const { frame, following } = cursor.current;
      const follows = live || (following && speed > 0 && !(complete && playing));
      if (follows) {
        const next = live || playing ? newest : frame;
        playhead.follow(times, times[next], elapsed, now / 1000);
        cursor.current.frame = next;
        if (!live && next !== frame) onFrame(next, false);
      } else if (playing) {
        const step = elapsed * speed;
        const before = playhead.time;
        playhead.moveTo(times, advanceTime(times, before, step, complete));
        const next = nearestFrame(times, playhead.time);
        cursor.current = { frame: next, following: next === newest };
        if (next !== frame) onFrame(next, (playhead.time - before) * step < 0);
      }
      const settled = !follows || playhead.time === times[cursor.current.frame];
      request = settled && (live || !playing) ? 0 : requestAnimationFrame(tick);
    };
    wake.current = () => {
      if (request) return;
      last = performance.now();
      request = requestAnimationFrame(tick);
    };
    return () => {
      wake.current = () => {};
      cancelAnimationFrame(request);
    };
  }, [still, playhead]);
  useEffect(() => {
    if (playing) cursor.current.following = cursor.current.frame === latest.current.times.length - 1;
  }, [playing]);
  useEffect(() => wake.current(), [still, playing, live, newest]);
  return playhead;
}

/** What the playback keys do; a key whose action is left out is left to the page. */
export interface TransportKeys {
  /** Space: play or pause. */
  toggle?: () => void;
  /** The left or right arrow: step back or on. */
  step?: (direction: 1 | -1) => void;
  /** Shift with the left or right arrow: slower or faster. */
  speed?: (direction: 1 | -1) => void;
}

/** Where a key belongs to the element that has it rather than to playback. */
const KEEPS_KEYS = "input, select, textarea, [contenteditable]";

/** The action `event` asks of `keys`, if any. */
function transportAction(event: KeyboardEvent, keys: TransportKeys) {
  if (event.altKey || event.ctrlKey || event.metaKey) return undefined;
  const target = event.target as HTMLElement | null;
  if (target?.closest?.(KEEPS_KEYS)) return undefined;
  if (event.code === "Space") {
    const { toggle } = keys;
    return toggle && !event.repeat && !target?.closest?.("button") ? toggle : undefined;
  }
  const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.code] as 1 | -1 | undefined;
  const act = event.shiftKey ? keys.speed : keys.step;
  return direction && act ? () => act(direction) : undefined;
}

/** The boxes of the viewers on the page. */
const viewers = new Set<RefObject<HTMLElement | null>>();

/** The box of the viewer the user last pressed or focused, if any. */
let chosen: RefObject<HTMLElement | null> | null = null;

/** Whether the viewer in `box` takes the keys: it was chosen, or it is alone and none was. */
function takesKeys(box: RefObject<HTMLElement | null>): boolean {
  return chosen === box || (chosen === null && viewers.size === 1);
}

/**
 * Runs the action of `keys` each key pressed on the page asks for, while the viewer in `box`
 * is the one last pressed or focused, or the only one on the page with none chosen.
 */
export function useTransportKeys(keys: TransportKeys, box: RefObject<HTMLElement | null>) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    viewers.add(box);
    const choose = (event: Event) => {
      if (box.current?.contains(event.target as Node)) chosen = box;
      else if (chosen === box) chosen = null;
    };
    const press = (event: KeyboardEvent) => {
      const action = takesKeys(box) && transportAction(event, latest.current);
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("pointerdown", choose, true);
    window.addEventListener("focusin", choose, true);
    window.addEventListener("keydown", press);
    return () => {
      viewers.delete(box);
      if (chosen === box) chosen = null;
      window.removeEventListener("pointerdown", choose, true);
      window.removeEventListener("focusin", choose, true);
      window.removeEventListener("keydown", press);
    };
  }, [box]);
}
