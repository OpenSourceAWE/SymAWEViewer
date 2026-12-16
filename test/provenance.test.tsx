import { tableFromIPC, tableToIPC } from "apache-arrow";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, resolveSettings } from "../src/settings";
import { RunInfo } from "../src/RunInfo";
import { decodeRun } from "../src/run";
import { fixture, V3_RUN } from "./fixtures";

/** A `run` key as the job runner writes it: kind, kite, parameters, job, runner, wall time. */
const PROVENANCE = {
  kind: "steady",
  kite: "v3",
  parameters: { v_wind: 8.5, elevation: 30, model: "psm", axes: [6, 4] },
  job_key: "9f2c41",
  runner_version: {
    packages: { SymbolicAWEModels: "0.9.1" },
    commits: { "OpenSourceAWE/SymbolicAWEModels.jl": "1356f45e0c2b" },
  },
  wall_time: 41.2,
};

/** The V3 run with its `run` metadata key set to `raw`. */
function withRunKey(raw: string): Uint8Array {
  const table = tableFromIPC(fixture(V3_RUN));
  table.schema.metadata.set("run", raw);
  return tableToIPC(table, "file");
}

describe("a run's provenance", () => {
  it("is read from the run metadata key", () => {
    expect(decodeRun(withRunKey(JSON.stringify(PROVENANCE))).provenance).toEqual(PROVENANCE);
  });

  it("is absent from a run without the key", () => {
    expect(decodeRun(fixture(V3_RUN)).provenance).toBeUndefined();
  });

  it("refuses a run key that is not a JSON object, naming it", () => {
    for (const raw of ["kind=steady", "[1,2]", "null"]) {
      expect(() => decodeRun(withRunKey(raw), "v3.arrow")).toThrow(
        `v3.arrow carries "run" metadata that is not a JSON object: ${raw}`,
      );
    }
  });
});

/** The V3 run as produced by what `provenance` says. */
const producedBy = (provenance: object) => decodeRun(withRunKey(JSON.stringify(provenance)));

describe("RunInfo", () => {
  const html = renderToStaticMarkup(<RunInfo run={producedBy(PROVENANCE)} />);
  const row = (name: string, value: string) =>
    `>${name}</th><td style="color:${DEFAULT_THEME.text.ink};vertical-align:top">${value}<`;

  it("opens from an info button", () => {
    expect(html).toMatch(/^<details[^>]*><summary aria-label="about this run"/);
  });

  it("heads it with the kind and lists the plain entries", () => {
    expect(html).toContain(">steady</p>");
    expect(html).toContain(row("kite", "v3"));
    expect(html).toContain(row("wall_time", "41.2"));
  });

  it("lists each parameter with its value under parameters", () => {
    expect(html).toContain(">parameters</th>");
    expect(html).toContain(row("v_wind", "8.5"));
    expect(html).toContain(row("model", "psm"));
    expect(html).toContain(row("axes", "[6,4]"));
  });

  it("lists the commits the runner ran from, named by their path", () => {
    expect(html).toContain(">runner_version</th>");
    expect(html).toContain(row("commits/OpenSourceAWE/SymbolicAWEModels.jl", "1356f45e0c2b"));
    expect(html).toContain(row("packages/SymbolicAWEModels", "0.9.1"));
  });

  it("gives the run's name and size, and how to move the view where told", () => {
    const run = decodeRun(fixture(V3_RUN));
    const told = renderToStaticMarkup(<RunInfo run={run} help={["drag to orbit"]} />);
    const { metadata, points, segments } = run.topology;
    expect(told).toContain(`>${metadata.name}<`);
    expect(told).toContain(`${points.data.length} points · ${segments.data.length} segments`);
    expect(told).toContain(`${run.length} frames · sha ${metadata.connectivity_sha.slice(0, 12)}`);
    expect(told).toContain("<li>drag to orbit</li>");
  });

  it("shows only the kind of a run key that gives nothing else", () => {
    const bare = renderToStaticMarkup(<RunInfo run={producedBy({ kind: "sim" })} />);
    expect(bare).toContain(">sim</p>");
    expect(bare).not.toContain("<tbody");
  });
});

describe("RunInfo of a run's note", () => {
  const { note } = decodeRun(fixture(V3_RUN)).topology.metadata;

  it("opens the note from the info button, above what made the run", () => {
    const html = renderToStaticMarkup(<RunInfo run={producedBy(PROVENANCE)} />);
    expect(html).toMatch(/^<details[^>]*><summary aria-label="about this run"/);
    expect(html.indexOf(note!)).toBeLessThan(html.indexOf(">steady</p>"));
  });

  it("gives the note of a run with no run key", () => {
    const html = renderToStaticMarkup(<RunInfo run={decodeRun(fixture(V3_RUN))} />);
    expect(html).toContain(note);
    expect(html).not.toContain("<tbody");
  });
});

describe("RunInfo in another theme", () => {
  it("writes its entries in the theme's ink", () => {
    const { theme } = resolveSettings({
      theme: { text: { ink: "#123456" }, surface: { border: "#654321" } },
    });
    const html = renderToStaticMarkup(<RunInfo run={producedBy(PROVENANCE)} theme={theme} />);
    expect(html).toContain('>kite</th><td style="color:#123456;vertical-align:top">v3<');
    expect(html).not.toContain(DEFAULT_THEME.text.ink);
  });
});
