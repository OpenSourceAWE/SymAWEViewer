// @vitest-environment happy-dom
import { tableToIPC } from "apache-arrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  MARGIN,
  niceTicks,
  panelsOfRun,
  PLOT_HEIGHT,
  RunPanels,
  seriesPath,
  TimePanel,
  timeAtX,
} from "../src/TimePanel";
import { defaultPanels, runQuantities, runTimes } from "../src/quantities";
import { DEFAULT_SETTINGS, type Controls } from "../src/settings";
import { decodeRun, type Run } from "../src/topology";
import { example, fixture, loopingV3Run, runOf, V3_RUN } from "./fixtures";

const run = decodeRun(fixture(V3_RUN));
const quantities = runQuantities(run);
const times = runTimes(run);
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
    expect(html.match(/data-series/g)).toHaveLength(8);
    expect(html).toContain("winch force");
    expect(html).toContain("AoA");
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
    const panel = (frame: number) =>
      renderToStaticMarkup(
        <TimePanel quantities={[quantities[0]]} times={times} frame={frame} onSeek={() => {}} />,
      );
    const cursorAt = (html: string) => Number(html.match(/data-cursor="[^"]*" x1="([\d.]+)"/)![1]);
    expect(cursorAt(panel(60))).toBeGreaterThan(cursorAt(panel(0)));
    expect(panel(60)).toContain("609.8");
  });

  it("reads the cursor in seconds, or as a frame number for a run with no time column", () => {
    expect(render(60)).toContain("3.00 s");
    const columns = run.table.schema.fields.map(({ name }) => name);
    const untimed = { ...run, table: run.table.select(columns.filter((name) => name !== "time")) };
    const html = renderPanels(untimed, 60);
    expect(html).toContain("frame 60");
    expect(html).not.toContain("60.00 s");
  });

  it("holds the cursor at the last frame of a run shorter than the frame it is given", () => {
    expect(render(1000)).toContain('value="60"');
  });
});

describe("a run of one frame", () => {
  const steady = decodeRun(tableToIPC(run.table.slice(0, 1), "file"));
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

describe("panelsOfRun", () => {
  const other = decodeRun(runOf(example("v3_psm_structure")));

  it("keeps the panels chosen on a run for that run", () => {
    const panels = [["steering"]];
    expect(panelsOfRun({ run, panels }, run, quantities)).toBe(panels);
  });

  it("opens another run on its own defaults, not on panels it may have no column for", () => {
    const choice = { run, panels: [["steering"]] };
    expect(panelsOfRun(choice, other, [])).toEqual([]);
    expect(panelsOfRun(null, run, quantities)).toEqual(defaultPanels(quantities));
  });
});

describe("clicking a panel", () => {
  it("seeks to the time under the pointer, clamped to the plot", () => {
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
    expect(path).toBe("M0.0 1.0L1.0 2.0L2.0 3.0L3.0 4.0");
  });

  it("leaves a gap at a value that is not finite", () => {
    const path = seriesPath(Float64Array.from([1, NaN, 3, 4]), steps, identity, identity, false);
    expect(path).toBe("M0.0 1.0M2.0 3.0L3.0 4.0");
  });

  it("breaks a periodic angle where it wraps instead of drawing across the plot", () => {
    const wrapping = Float64Array.from([170, 179, -179, -170]);
    expect(seriesPath(wrapping, steps, identity, identity, true)).toBe(
      "M0.0 170.0L1.0 179.0M2.0 -179.0L3.0 -170.0",
    );
    expect(seriesPath(wrapping, steps, identity, identity, false)).toContain("L2.0 -179.0");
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
    expect(panel).toContain("heading</span> -102<");
    expect(panel).toContain("course</span> 106<");
  });

  it("draws no line across the panel where an angle wraps", () => {
    const plotHeight = PLOT_HEIGHT - MARGIN.top - MARGIN.bottom;
    for (const [, path] of panel.matchAll(/<path data-series="[^"]+" d="([^"]+)"/g)) {
      const points = [...path.matchAll(/([ML])[\d.-]+ ([\d.-]+)/g)];
      expect(points.filter(([, move]) => move === "M").length).toBeGreaterThan(1);
      points.forEach(([, move, y], i) => {
        if (move === "L") expect(Math.abs(+y - +points[i - 1][2])).toBeLessThan(plotHeight / 2);
      });
    }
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
