// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  MARGIN,
  niceTicks,
  RunPanels,
  seriesPath,
  TimePanel,
  timeAtX,
  type PanelReference,
} from "../src/TimePanel";
import { defaultPanels, Quantity, runQuantities, runTimes } from "../src/quantities";
import { DEFAULT_SETTINGS, type Controls } from "../src/settings";
import { decodeRun, type Run } from "../src/run";
import { Series } from "../src/series";
import {
  example,
  fixture,
  loopingV3Run,
  runOf,
  runOfTable,
  V3_RUN,
  v3Table,
} from "./fixtures";

const run = decodeRun(fixture(V3_RUN));
const quantities = runQuantities(run);
const times = runTimes(run).values;
const identity = (value: number) => value;

function renderPanels(of: Run, frame: number, panels = defaultPanels(quantities)) {
  return renderToStaticMarkup(
    <RunPanels
      run={of}
      quantities={runQuantities(of)}
      frame={frame}
      onSeek={() => {}}
      panels={panels}
      onPanelsChange={() => {}}
    />,
  );
}

const render = (frame: number) => renderPanels(run, frame);

describe("RunPanels", () => {
  it("draws the six default panels of the V3 run, with a line per quantity", () => {
    const html = render(0);
    expect(html.match(/<svg/g)).toHaveLength(6);
    expect(html.match(/data-series/g)).toHaveLength(6);
    expect(html).toContain("winch force");
    expect(html).toContain("steering");
  });

  it("offers what no panel shows, including attitude and the aero coefficients", () => {
    const html = render(0);
    for (const label of ["roll", "pitch", "yaw", "CL (estimate)", "CD (estimate)", "L/D"]) {
      expect(html).toContain(`>${label} [`);
    }
    expect(html).not.toContain(">winch force [");
  });

  it("moves the scrubber and every panel's cursor with the frame", () => {
    expect(render(30)).toContain('value="30"');
    const cursors = (frame: number) =>
      [...render(frame).matchAll(/data-cursor="[^"]*" x1="([\d.]+)"/g)].map(([, x]) => Number(x));
    const [first, last] = [cursors(0), cursors(60)];
    expect(last).toHaveLength(6);
    last.forEach((x, panel) => expect(x).toBeGreaterThan(first[panel]));
    expect(render(60)).toContain(">610</output>");
  });

  it("heads a panel with its label, unit and value, and marks the value on the curve", () => {
    const html = renderToStaticMarkup(
      <TimePanel quantities={[quantities[0]]} times={times} frame={60} onSeek={() => {}} />,
    );
    expect(html).toMatch(/winch force <span[^>]*>\[N\]<\/span>/);
    const dot = html.match(/<circle data-cursor="winch_force" cx="([\d.]+)" cy="([\d.]+)"/)!;
    expect(dot[1]).toBe(html.match(/data-cursor="time" x1="([\d.]+)"/)![1]);
    expect(Number(dot[2])).toBeGreaterThan(0);
  });

  it("keeps a value as wide whatever it reads", () => {
    const widths = [0, 30, 60].map((frame) => {
      const html = renderToStaticMarkup(
        <TimePanel quantities={[quantities[0]]} times={times} frame={frame} onSeek={() => {}} />,
      );
      return html.match(/<output style="[^"]*min-width:(\d+)ch/)![1];
    });
    expect(new Set(widths).size).toBe(1);
  });

  it("reads the cursor as a clock, or as a frame number for a run with no time column", () => {
    expect(render(60)).toContain("0:03.0 / 0:03.0");
    const table = v3Table();
    const columns = table.schema.fields.map(({ name }) => name);
    const untimed = runOfTable(table.select(columns.filter((name) => name !== "time")));
    const html = renderPanels(untimed, 60);
    expect(html).toContain("frame 60 / 60");
    expect(html).not.toContain("0:03.0");
    expect(html).toMatch(/data-axis="x"[^>]*>frame</);
  });

  it("holds the cursor at the last frame of a run shorter than the frame it is given", () => {
    expect(render(1000)).toContain('value="60"');
  });
});

describe("a run of one frame", () => {
  const steady = runOfTable(v3Table().slice(0, 1));
  const html = renderPanels(steady, 0, defaultPanels(runQuantities(steady)));

  it("shows its numbers as a table instead of a scrubber and panels", () => {
    expect(html).toContain("<table");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain('type="range"');
  });

  it("gives every quantity a row with its value at that frame and its unit", () => {
    const rows = html.match(/<tr>.*?<\/tr>/g)!;
    expect(rows).toHaveLength(runQuantities(steady).length);
    const winch = rows.find((row) => row.includes(">winch force<"))!;
    expect(winch).toContain(`>${Number(quantities[0].values[0].toPrecision(4))}<`);
    expect(winch).toContain(">N<");
    expect(html).toContain(">roll<");
  });

  it("lists only the kite's height for a structure with no log columns", () => {
    const structure = decodeRun(runOf(example("v3_psm_structure")));
    const rows = renderPanels(structure, 0, []).match(/<tr>.*?<\/tr>/g)!;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(">height<");
  });

  it("folds the table behind a toggle when collapsed, and leaves it out when hidden", () => {
    const panels = (mode: Controls["panels"]) =>
      renderToStaticMarkup(
        <RunPanels
          run={steady}
          quantities={runQuantities(steady)}
          frame={0}
          onSeek={() => {}}
          panels={[]}
          onPanelsChange={() => {}}
          controls={{ ...DEFAULT_SETTINGS.controls, panels: mode }}
        />,
      );
    expect(panels("collapsed")).toContain('aria-expanded="false"');
    expect(panels("collapsed")).not.toContain("<table");
    expect(panels("hidden")).toBe("");
  });
});

describe("timeAtX", () => {
  it("is the time under the pointer, clamped to the plot", () => {
    const width = 400;
    const plotRight = width - 8;
    expect(timeAtX(44, width, 0, 3)).toBeCloseTo(0, 9);
    expect(timeAtX(plotRight, width, 0, 3)).toBeCloseTo(3, 9);
    expect(timeAtX((44 + plotRight) / 2, width, 0, 3)).toBeCloseTo(1.5, 9);
    expect(timeAtX(-20, width, 0, 3)).toBe(0);
    expect(timeAtX(width + 20, width, 0, 3)).toBe(3);
  });
});

describe("seriesPath", () => {
  const steps = Float64Array.from([0, 1, 2, 3]);

  it("joins finite values into one line", () => {
    const path = seriesPath(Float64Array.from([1, 2, 3, 4]), steps, identity, identity, false);
    expect(path).toBe("M0 1L1 2L2 3L3 4");
  });

  it("leaves a gap at a value that is not finite", () => {
    const path = seriesPath(Float64Array.from([1, NaN, 3, 4]), steps, identity, identity, false);
    expect(path).toBe("M0 1M2 3L3 4");
  });

  it("breaks a periodic angle where it wraps instead of drawing across the plot", () => {
    const wrapping = Float64Array.from([170, 179, -179, -170]);
    expect(seriesPath(wrapping, steps, identity, identity, true)).toBe(
      "M0 170L1 179M2 -179L3 -170",
    );
    expect(seriesPath(wrapping, steps, identity, identity, false)).toContain("L2 -179");
  });
});

describe("a heading/course panel of a looping flight", () => {
  const looped = runQuantities(loopingV3Run(-6222, 1906)).filter(
    ({ id }) => id === "heading" || id === "course",
  );
  const panel = renderToStaticMarkup(
    <TimePanel quantities={looped} times={times} frame={60} onSeek={() => {}} />,
  );

  it("reads each angle within one turn", () => {
    const read = [...panel.matchAll(/>(-?[\d.]+)<\/output>/g)].map(([, value]) => value);
    expect(read).toEqual(["-102", "106"]);
  });

  it("draws no line across the panel where an angle wraps", () => {
    const lines = [...panel.matchAll(/<g data-series="[^"]+">(.*?)<\/g>/g)];
    expect(lines).toHaveLength(2);
    for (const [, line] of lines) {
      const path = [...line.matchAll(/ d="([^"]+)"/g)].map(([, d]) => d).join("");
      const points = [...path.matchAll(/([ML])[\d.e-]+ ([\d.e-]+)/g)];
      expect(points.filter(([, move]) => move === "M").length).toBeGreaterThan(1);
      points.forEach(([, move, degrees], i) => {
        if (move === "L") expect(Math.abs(+degrees - +points[i - 1][2])).toBeLessThan(180);
      });
    }
  });

  it("spans one turn, with a gridline at each inner quarter of it", () => {
    const labels = [...panel.matchAll(/text-anchor="end"[^>]*>(-?\d+)</g)].map(
      ([, value]) => value,
    );
    expect(labels).toEqual(["-90", "0", "90"]);
  });

  it("labels its time axis in seconds", () => {
    expect(panel).toMatch(/data-axis="x"[^>]*>t \[s\]</);
  });
});

describe("niceTicks", () => {
  it("lands on round numbers inside the range", () => {
    expect(niceTicks(472, 1000, 3)).toEqual([600, 800, 1000]);
    expect(niceTicks(0, 3, 4)).toEqual([0, 1, 2, 3]);
  });
});

describe("a panel's value axis", () => {
  /** The value labels of a panel of the fixed `values`, and their font size [px]. */
  function valueLabels(...values: number[]) {
    const line = new Quantity(
      { id: "l_tether", label: "tether length", unit: "m" },
      Series.of(values),
    );
    const steps = Float64Array.from(values.keys());
    const html = renderToStaticMarkup(
      <TimePanel quantities={[line]} times={steps} frame={0} onSeek={() => {}} />,
    );
    const labels = html.matchAll(/text-anchor="end" font-size="([\d.]+)"[^>]*>(-?[\d.]+)</g);
    return [...labels].map(([, size, text]) => ({ size: Number(size), text }));
  }

  const valueTicks = (...values: number[]) => valueLabels(...values).map(({ text }) => text);

  it("labels each gridline with the value it lies at, however narrow the range", () => {
    expect(valueTicks(12341, 12349)).toEqual(["12345"]);
  });

  it("fits each label beside the plot, shrinking one of many digits", () => {
    const monospaceAdvance = 0.6;
    const long = valueLabels(Math.fround(0.25), Math.fround(0.25) + 3e-8);
    expect(Math.max(...long.map(({ text }) => text.length))).toBeGreaterThan(9);
    for (const { size, text } of long) {
      expect(text.length * size * monospaceAdvance).toBeLessThanOrEqual(MARGIN.left - 4);
    }
    const [short] = valueLabels(1, 3);
    expect(short.size).toBeGreaterThan(Math.min(...long.map(({ size }) => size)));
  });

  it("draws a value held but for rounding noise as held", () => {
    expect(valueTicks(200, 200 + 2 ** -45)).toEqual(["190", "200", "210"]);
  });
});

describe("a panel's lines", () => {
  const steps = Float64Array.of(0, 1, 2);
  const line = (id: string, unit: string, ...values: number[]) =>
    new Quantity({ id, label: id, unit }, Series.of(values));

  /** The panel of `lines` over `at`, beside `references`. */
  const panelOf = (lines: Quantity[], at = steps, references?: PanelReference[]) =>
    renderToStaticMarkup(
      <TimePanel
        quantities={lines}
        times={at}
        references={references}
        frame={0}
        onSeek={() => {}}
      />,
    );

  /** Where each line of `html` lies [px], its path through its transform. */
  const drawnAt = (html: string) =>
    [...html.matchAll(/matrix\(([^)]+)\)"><path d="([^"]+)"/g)].map(([, matrix, path]) => {
      const [sx, , , sy, left, top] = matrix.split(" ").map(Number);
      return [...path.matchAll(/[ML](\S+) ([^ML]+)/g)].map(([, time, value]) => [
        left + sx * Number(time),
        top + sy * Number(value),
      ]);
    });

  it("lays a reference holding the run's own values on the run's line, in kilonewtons too", () => {
    const values = [5000, 5030, 5060];
    const reference = {
      name: "same",
      colour: "#000000",
      times: steps,
      quantities: [line("force", "N", ...values)],
    };
    const html = panelOf([line("force", "N", ...values)], steps, [reference]);
    expect(html).toMatch(/force <span[^>]*>\[kN\]</);
    const [other, own] = drawnAt(html);
    expect(own).toHaveLength(3);
    expect(other).toEqual(own);
  });

  it("draws each frame at its own pixel, however large its time and value are", () => {
    const start = 1765500000;
    const at = steps.map((time) => start + time);
    const [drawn] = drawnAt(panelOf([line("l", "m", 345.12341, 345.12345, 345.12349)], at));
    const [left, middle, right] = drawn;
    expect(middle[0] - left[0]).toBeCloseTo((right[0] - left[0]) / 2, 3);
    expect(left[0]).toBeCloseTo(44, 3);
    expect(right[0]).toBeCloseTo(392, 3);
    expect(left[1] - middle[1]).toBeCloseTo((left[1] - right[1]) / 2, 2);
    expect(left[1] - right[1]).toBeGreaterThan(50);
  });

  it("reads each line in its own unit where they differ", () => {
    const html = panelOf([line("force", "N", 5000, 1, 1), line("speed", "m/s", 2, 2, 2)]);
    expect(html).toMatch(/force <span[^>]*>\[kN\]<\/span><\/span><output[^>]*>5.00</);
    expect(html).toMatch(/speed <span[^>]*>\[m\/s\]<\/span><\/span><output[^>]*>2.00</);
  });
});

describe("a panel's first paint", () => {
  it("draws at the width of its box rather than a guess", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <TimePanel quantities={[quantities[0]]} times={times} frame={0} onSeek={() => {}} />,
      ),
    );
    expect(container.querySelector("svg")!.getAttribute("width")).toBe("300");
    await act(async () => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});
