import { tableFromIPC, tableToIPC } from "apache-arrow";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { INSPECTOR_WIDTH } from "../src/Inspector";
import { DEFAULT_THEME, resolveSettings } from "../src/settings";
import { RunInfo, Toolbar } from "../src/SymAWEViewer";
import { decodeRun } from "../src/topology";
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

describe("RunInfo", () => {
  const html = renderToStaticMarkup(<RunInfo provenance={PROVENANCE} />);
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

  it("sits in the toolbar, left of an open inspector rather than over its header", () => {
    const toolbar = (besideInspector: boolean) =>
      renderToStaticMarkup(
        <Toolbar
          actions={[]}
          state={() => {
            throw new Error("no action to call");
          }}
          provenance={PROVENANCE}
          theme={DEFAULT_THEME}
          narrow={false}
          besideInspector={besideInspector}
        />,
      );
    const right = (markup: string) =>
      markup.match(/^<div role="toolbar" style="[^"]*right:([^;"]*)/)![1];
    expect(toolbar(false)).toContain("about this run");
    expect(right(toolbar(false))).toBe("0.75rem");
    expect(right(toolbar(true))).toBe(`calc(${INSPECTOR_WIDTH} + 1.5rem)`);
  });

  it("shows only the kind of a run key that gives nothing else", () => {
    const bare = renderToStaticMarkup(<RunInfo provenance={{ kind: "sim" }} />);
    expect(bare).toContain(">sim</p>");
    expect(bare).not.toContain("<tbody");
  });
});

describe("RunInfo of a run's note", () => {
  const note = "A short flight of the V3 kite.";

  it("opens the note from the info button, above what made the run", () => {
    const html = renderToStaticMarkup(<RunInfo note={note} provenance={PROVENANCE} />);
    expect(html).toMatch(/^<details[^>]*><summary aria-label="about this run"/);
    expect(html.indexOf(note)).toBeLessThan(html.indexOf(">steady</p>"));
  });

  it("puts the info button in the toolbar for a run with a note and no run key", () => {
    const toolbar = renderToStaticMarkup(
      <Toolbar
        actions={[]}
        state={() => {
          throw new Error("no action to call");
        }}
        note={note}
        theme={DEFAULT_THEME}
        narrow={false}
        besideInspector={false}
      />,
    );
    expect(toolbar).toContain(note);
    expect(toolbar).not.toContain("<tbody");
  });
});

describe("RunInfo in another theme", () => {
  it("writes its entries in the theme's ink", () => {
    const { theme } = resolveSettings({ theme: { text: { ink: "#123456" } } });
    const html = renderToStaticMarkup(<RunInfo provenance={PROVENANCE} theme={theme} />);
    expect(html).toContain('>kite</th><td style="color:#123456;vertical-align:top">v3<');
    expect(html).not.toContain(DEFAULT_THEME.text.ink);
  });
});
