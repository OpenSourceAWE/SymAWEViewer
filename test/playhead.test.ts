import { describe, expect, it } from "vitest";
import { Playhead } from "../src/playhead";

/** Flight per step [s], and time between screen refreshes [s]. */
const STEP = 0.05;
const REFRESH = 1 / 60;

/** The time a step arrives after the one before it [s]: `slower` than real time, and uneven. */
const waits = (slower: number) => (step: number) => STEP * slower * [0.6, 1.4, 1, 0.7, 1.3][step % 5];

/** How a run of `steps` steps is drawn at each refresh, the next arriving after `wait(step)`. */
function watch(steps: number, wait: (step: number) => number) {
  const times = Float64Array.from({ length: steps }, (_, step) => step * STEP);
  const playhead = new Playhead(times, 0);
  const drawn: { now: number; time: number; newest: number }[] = [];
  let newest = 0;
  let due = wait(0);
  for (let now = 0; newest < steps - 1; now += REFRESH) {
    while (due <= now && newest < steps - 1) due += wait(++newest);
    playhead.follow(times.subarray(0, newest + 1), times[newest], REFRESH, now);
    drawn.push({ now, time: playhead.time, newest: times[newest] });
  }
  return { playhead, times, drawn };
}

/** How far the picture moved at each refresh, once `drawn` has settled in. */
const moves = (drawn: { time: number }[]) =>
  drawn.map(({ time }, i) => time - (drawn[i - 1]?.time ?? 0)).slice(Math.round(2 / REFRESH));

describe("Playhead", () => {
  it.each([1, 2, 4])("moves at every refresh, without a stop or a jump, %i times slower than real time", (slower) => {
    const { drawn } = watch(200, waits(slower));
    const even = REFRESH / slower;
    for (const move of moves(drawn)) {
      expect(move).toBeGreaterThan(0.25 * even);
      expect(move).toBeLessThan(2 * even);
    }
  });

  it.each([1, 2, 4])("stays within two steps of the newest frame and never passes it, %i times slower", (slower) => {
    for (const { time, newest } of watch(200, waits(slower)).drawn) {
      expect(time).toBeLessThanOrEqual(newest);
      expect(newest - time).toBeLessThan(2 * STEP);
    }
  });

  it("comes to rest on the newest frame, and goes on after a pause as evenly as before", () => {
    const pausedAt = 100;
    const { drawn } = watch(200, (step) => (step === pausedAt ? 10 : STEP));
    const waiting = drawn.filter(({ newest }) => newest === pausedAt * STEP);
    expect(waiting.at(-1)!.time).toBe(pausedAt * STEP);
    const after = moves(drawn.filter(({ newest }) => newest > pausedAt * STEP));
    for (const move of after) expect(move).toBeCloseTo(REFRESH, 2);
  });

  it("jumps to a newest frame more than a second ahead", () => {
    const { playhead, times } = watch(200, waits(1));
    playhead.place(times, 0);
    playhead.follow(times, times[199], REFRESH, 100);
    expect(playhead.time).toBe(times[199]);
    expect(playhead.frame).toBe(199);
  });

  it("tells those who draw it of every move, and nothing once at rest", () => {
    const { playhead, times } = watch(20, waits(1));
    let told = 0;
    const stop = playhead.subscribe(() => told++);
    for (let refresh = 0; refresh < 100; refresh++) playhead.follow(times, times[19], REFRESH, 10);
    expect(playhead.frame).toBe(19);
    const moved = told;
    playhead.follow(times, times[19], REFRESH, 10);
    expect(told).toBe(moved);
    stop();
    playhead.moveTo(times, 0);
    expect(told).toBe(moved);
  });
});
