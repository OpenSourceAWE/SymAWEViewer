import { describe, expect, it } from "vitest";
import { clock, INSPECTOR_FIGURES, PANEL_FIGURES, tickLabels, valueFormat } from "../src/format";

describe("valueFormat", () => {
  it("gives every value of a quantity the decimals of its largest", () => {
    const { write } = valueFormat([6.9, 19.7], PANEL_FIGURES);
    expect([11, 11.001, 11.0499, 9.96].map(write)).toEqual(["11.0", "11.0", "11.0", "10.0"]);
    expect(valueFormat([0, 3.05], PANEL_FIGURES).write(0.4)).toBe("0.40");
    expect(valueFormat([0, 384], PANEL_FIGURES).write(95.4)).toBe("95");
    expect(valueFormat([0, 384], INSPECTOR_FIGURES).write(95.44)).toBe("95.4");
  });

  it("reserves the width of the widest value", () => {
    const { write, width } = valueFormat([-61.2, 30], PANEL_FIGURES);
    expect(width).toBe(5);
    for (const value of [-61.2, -0.5, 0, 30]) expect(write(value).length).toBeLessThanOrEqual(width);
  });

  it("writes no minus zero, a dash for no value, and a tiny quantity with an exponent", () => {
    expect(valueFormat([-20, 20], PANEL_FIGURES).write(-0.01)).toBe("0.0");
    expect(valueFormat([0, 5], PANEL_FIGURES).write(NaN)).toBe("–");
    expect(valueFormat([0, 4e-6], PANEL_FIGURES).write(1.234e-6)).toBe("1.23e-6");
  });

  it("writes a quantity that is zero throughout, or has no values, without decimals", () => {
    expect(valueFormat([0, 0], PANEL_FIGURES).write(0)).toBe("0");
    expect(valueFormat(undefined, PANEL_FIGURES).write(NaN)).toBe("–");
  });
});

describe("tickLabels", () => {
  it("gives every tick the decimals their spacing needs", () => {
    expect(tickLabels([0, 0.5, 1])).toEqual(["0.0", "0.5", "1.0"]);
    expect(tickLabels([-90, 0, 90])).toEqual(["-90", "0", "90"]);
    expect(tickLabels([0, 0.02, 0.04])).toEqual(["0.00", "0.02", "0.04"]);
    expect(tickLabels([200])).toEqual(["200"]);
  });

  it("writes a tick standing alone in full", () => {
    expect(tickLabels([1.5])).toEqual(["1.5"]);
    expect(tickLabels([12345])).toEqual(["12345"]);
    expect(tickLabels([0.25000002])).toEqual(["0.25000002"]);
  });
});

describe("clock", () => {
  it("counts whole seconds into minutes, and tenths in a run under a minute", () => {
    expect([0, 59.99, 60, 208.17].map((time) => clock(time, 208.17))).toEqual([
      "0:00", "0:59", "1:00", "3:28",
    ]);
    expect(clock(3.05, 3.1)).toBe("0:03.0");
    expect(clock(0.3, 3.1)).toBe("0:00.3");
  });
});
