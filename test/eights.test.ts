import { describe, expect, it } from "vitest";
import { eightBehind, Loops, reversedLoops } from "../src/eights";
import { Series } from "../src/series";
import type { Vec3 } from "../src/generated/structure";
import { eightAt, FRAMES_PER_EIGHT } from "./fixtures";

const STATION: Vec3 = [0, 0, 0];

/** The loops of the path at `at` in each of `frames`, seen from the origin. */
function loopsOf(frames: number, at: (frame: number) => number[]) {
  return new Loops(new Series({ length: frames }, at, 3), STATION).all;
}

/** A repeatable number between -1 and 1 for each `seed`. */
const noise = (seed: number) => 2 * ((Math.abs(Math.sin(seed * 12.9898) * 43758.5453)) % 1) - 1;

/** How far the bright trail reaches back in each frame from `from`, in eights. */
const reaches = (loops: ReturnType<typeof loopsOf>, from: number, frames: number) =>
  Array.from(
    { length: frames - from },
    (_, i) => eightBehind(loops, 0, from + i) / FRAMES_PER_EIGHT,
  );

describe("the loops of a path", () => {
  it("are the two sides of each eight, from one pass of its middle to the next", () => {
    const loops = loopsOf(10 * FRAMES_PER_EIGHT + 20, eightAt);
    expect(loops).toHaveLength(20);
    loops.forEach(({ opened, closed }, i) => {
      expect(Math.abs(opened - 10 - (i * FRAMES_PER_EIGHT) / 2)).toBeLessThan(5);
      expect(Math.abs(closed - 10 - ((i + 1) * FRAMES_PER_EIGHT) / 2)).toBeLessThan(5);
    });
  });

  it("are found while the tether reels out, and in each frame as it arrives", () => {
    const frames = 5 * FRAMES_PER_EIGHT + 20;
    const reeling = (frame: number) => eightAt(frame).map((along) => along * (1 + frame / frames));
    const whole = loopsOf(frames, reeling);
    expect(whole).toHaveLength(10);
    const growing = { length: 0 };
    const loops = new Loops(new Series(growing, reeling, 3), STATION);
    while (growing.length < frames) {
      growing.length += 1;
      const soFar = whole.filter(({ closed }) => closed < growing.length);
      expect(loops.all).toEqual(soFar);
    }
  });

  it.each([1, 2, 3, 4, 5])("last about an eight for two in a row in gusts (%i)", (seed) => {
    const drift = [1, 2, 3].map((axis) => noise(seed * 10 + axis));
    const gusty = (frame: number) =>
      eightAt(frame).map((along, axis) => {
        const turns = (frame / FRAMES_PER_EIGHT) * (0.37 + 0.1 * axis);
        const swing = Math.sin(2 * Math.PI * turns + seed);
        const drifted = 4 * drift[axis] * (frame / FRAMES_PER_EIGHT);
        return along + 8 * swing + drifted + 0.3 * noise(frame * 3 + axis + seed);
      });
    const frames = 10 * FRAMES_PER_EIGHT;
    const reached = reaches(loopsOf(frames, gusty), 2 * FRAMES_PER_EIGHT, frames);
    expect(Math.min(...reached)).toBeGreaterThan(0.75);
    expect(Math.max(...reached)).toBeLessThan(1.6);
  });

  it("are none for a kite that hangs still, or never crosses its path", () => {
    const hanging = (frame: number) =>
      [0, 0.3, 0.6].map((apart, axis) => [200, 0, 150][axis] + noise(frame + apart));
    expect(loopsOf(2000, hanging)).toEqual([]);
    expect(loopsOf(2000, (frame) => [200, frame / 10, 150])).toEqual([]);
    expect(loopsOf(10, () => [0, 0, 0])).toEqual([]);
  });

  it("are each circle of a kite that flies circles", () => {
    const circle = (frame: number) => {
      const angle = (2 * Math.PI * frame) / 100;
      return [200, 40 * Math.cos(angle) + frame / 50, 150 + 40 * Math.sin(angle)];
    };
    const loops = loopsOf(1000, circle);
    expect(loops.length).toBeGreaterThan(7);
    for (const { opened, closed } of loops) expect(closed - opened).toBeLessThan(120);
  });
});

describe("eightBehind", () => {
  const frames = 6 * FRAMES_PER_EIGHT + 10;
  const loops = loopsOf(frames, eightAt);

  it("reaches back over the whole path until it has crossed itself twice", () => {
    expect(loops[1].closed).toBeGreaterThan(FRAMES_PER_EIGHT - 5);
    expect(eightBehind(loops, 0, loops[1].closed)).toBe(loops[1].closed);
    expect(eightBehind([], 0, 5000)).toBe(5000);
  });

  it("then reaches back over one eight, moving on with the kite and never back", () => {
    const slower = [
      { opened: 100, closed: 200 },
      { opened: 200, closed: 300 },
      { opened: 300, closed: 340 },
      { opened: 340, closed: 380 },
      { opened: 380, closed: 700 },
      { opened: 700, closed: 1000 },
    ];
    for (const flown of [loops, slower]) {
      const starts = Array.from({ length: 1000 }, (_, at) => at - eightBehind(flown, 0, at));
      starts.slice(1).forEach((start, i) => {
        expect(start - starts[i]).toBeGreaterThan(-1e-9);
        expect(start - starts[i]).toBeLessThan(6);
      });
    }
    expect(eightBehind(loops, 0, frames) / FRAMES_PER_EIGHT).toBeCloseTo(1, 1);
  });

  it("lets go of a long launch within three eights", () => {
    const launch = 50 * FRAMES_PER_EIGHT;
    const flown = loops.map(({ opened, closed }) => ({
      opened: opened + launch,
      closed: closed + launch,
    }));
    const at = flown[1].closed + 3 * FRAMES_PER_EIGHT;
    expect(eightBehind(flown, 0, at) / FRAMES_PER_EIGHT).toBeLessThan(1.3);
  });

  it("reaches over the eight ahead for a path flown backwards", () => {
    const ahead = (frame: number) => eightBehind(reversedLoops(loops), -(frames - 1), -frame);
    expect(ahead(frames - 50)).toBe(49);
    expect(ahead(FRAMES_PER_EIGHT) / FRAMES_PER_EIGHT).toBeCloseTo(1, 1);
  });
});
