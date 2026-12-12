// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import {
  BUILT_IN_SETTINGS,
  builtInSettings,
  DEFAULT_SETTINGS,
  loadSettings,
  resolveSettings,
  settingsProblems,
} from "../src/settings";
import { defaultPanels, runQuantities } from "../src/quantities";
import { Legend } from "../src/Legend";
import { gridLines } from "../src/Scene";
import {
  SymAWEViewer,
  Toolbar,
  type ViewerAction,
} from "../src/SymAWEViewer";
import { decodeRun } from "../src/run";
import { fixture, V3_RUN } from "./fixtures";

const settingsFile = (name: string) =>
  parse(readFileSync(`settings/${name}.yml`, "utf8"));

describe("the built-in settings", () => {
  it("default to symawe.com's look, as its settings file says", () => {
    expect(DEFAULT_SETTINGS).toEqual(settingsFile("symawe"));
    expect(DEFAULT_SETTINGS.theme.scene.sky).toBe("#d6d6e4");
  });

  it("ship symawe.com's look and a dark one, by name", () => {
    expect(BUILT_IN_SETTINGS).toEqual(expect.arrayContaining(["symawe", "dark"]));
    expect(builtInSettings("dark").theme.scene.sky).toBe("#07070b");
  });

  it("take every field a built-in leaves out from the default", () => {
    expect(settingsFile("dark").controls).toBeUndefined();
    expect(builtInSettings("dark").controls).toEqual(DEFAULT_SETTINGS.controls);
  });

  it("refuse a name no built-in has, listing the names there are", () => {
    expect(() => builtInSettings("sepia")).toThrow(/"sepia".*symawe/);
  });
});

describe("settings a host gives", () => {
  it("take each field left out from the default, however deep", () => {
    const settings = resolveSettings({ theme: { scene: { sky: "#ffffff" } } });
    expect(settings.theme.scene.sky).toBe("#ffffff");
    expect(settings.theme.scene.grid).toEqual(DEFAULT_SETTINGS.theme.scene.grid);
    expect(settings.theme.text).toEqual(DEFAULT_SETTINGS.theme.text);
    expect(settings.controls).toEqual(DEFAULT_SETTINGS.controls);
  });

  it("replace a list, and switch off what null switches off", () => {
    const settings = resolveSettings({
      theme: { scene: { fog: null, ground: null }, forces: { tension: ["#00ff00"] } },
    });
    expect(settings.theme.scene.fog).toBeNull();
    expect(settings.theme.scene.ground).toBeNull();
    expect(settings.theme.forces.tension).toEqual(["#00ff00"]);
  });

  it("refuse a field the schema does not define, by its name", () => {
    expect(settingsProblems({ theme: { scene: { fogg: null } } })).toEqual([
      "theme.scene.fogg is not a settings field",
    ]);
    expect(() => resolveSettings({ colours: {} })).toThrow("colours is not a settings field");
  });

  it("refuse a malformed value, naming the field and what it must be", () => {
    expect(settingsProblems({ theme: { text: { ink: "red" } } })).toEqual([
      'theme.text.ink is "red", but must be a colour as #rrggbb',
    ]);
    expect(settingsProblems({ theme: { scene: { lighting: "shiny" } } })).toEqual([
      'theme.scene.lighting is "shiny", but must be one of flat, lit',
    ]);
    expect(settingsProblems({ theme: { surface: { opacity: 2 } } })).toEqual([
      "theme.surface.opacity is 2, but must be <= 1",
    ]);
    expect(settingsProblems({ controls: { play: "yes" } })).toEqual([
      'controls.play is "yes", but must be boolean',
    ]);
  });

  it("refuse a field that contradicts another, counting the default for one left out", () => {
    expect(settingsProblems({ theme: { scene: { fog: { far: 500 } } } })).toEqual([
      "theme.scene.fog.near is 700, but must be below far, 500",
    ]);
    expect(settingsProblems({ theme: { scene: { grid: { section_size: 110 } } } })).toEqual([
      "theme.scene.grid.section_size is 110, but must be a multiple of cell_size, 25",
    ]);
  });

  it("refuse every field that is wrong at once", () => {
    expect(settingsProblems({ theme: { text: { ink: 1, muted: "x" } } })).toHaveLength(2);
  });
});

describe("loadSettings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads a built-in by name and settings as given", async () => {
    expect(await loadSettings("dark")).toEqual(builtInSettings("dark"));
    expect((await loadSettings({ controls: { csv: false } })).controls.csv).toBe(false);
  });

  it("fetches a YAML settings file by URL and checks it", async () => {
    const file = "theme:\n  scene:\n    sky: '#123456' # the sky\n";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(file)));
    expect((await loadSettings("/look.yml")).theme.scene.sky).toBe("#123456");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("theme: {skye: 1}")));
    await expect(loadSettings("https://example.org/look.yml")).rejects.toThrow(
      "theme.skye is not a settings field",
    );
  });
});

describe("the panels a run opens on", () => {
  const run = decodeRun(fixture(V3_RUN));

  it("are the settings' open_panels, each column the run has", () => {
    const openPanels = [["v_app"], ["no_such_column"], ["heading", "course"]];
    expect(defaultPanels(runQuantities(run, openPanels), openPanels)).toEqual([
      ["v_app"],
      ["heading", "course"],
    ]);
  });
});

describe("the toolbar", () => {
  const theme = DEFAULT_SETTINGS.theme;
  const toolbar = (
    actions: ViewerAction[],
    narrow = false,
    press: (action: ViewerAction) => void = () => {},
  ) => (
    <Toolbar
      actions={actions}
      press={press}
      theme={theme}
      narrow={narrow}
    />
  );
  const share: ViewerAction = { label: "share", icon: "M0 0h24v24H0z", onClick: () => {} };

  it("draws each action in the theme's outline, with its icon and label", () => {
    const html = renderToStaticMarkup(toolbar([share]));
    expect(html).toContain('aria-label="share"');
    expect(html).toContain('<path d="M0 0h24v24H0z"');
    expect(html).toContain(`border:2px solid ${theme.surface.border}`);
    expect(html).toContain(">share</button>");
  });

  it("shows an action's icon alone on a narrow viewer, and its label where it has none", () => {
    const narrow = (actions: ViewerAction[]) => renderToStaticMarkup(toolbar(actions, true));
    expect(narrow([share])).not.toContain(">share</button>");
    expect(narrow([{ label: "save", onClick: () => {} }])).toContain(">save</button>");
  });

  it("reports the action pressed", async () => {
    const pressed: ViewerAction[] = [];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const action = { label: "save", onClick: () => {} };
    await act(async () => root.render(toolbar([action], false, (at) => pressed.push(at))));
    const button = container.querySelector('[aria-label="save"]')!;
    await act(async () => button.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(pressed).toEqual([action]);
    await act(async () => root.unmount());
  });

  it("is left out with no action and no button of the viewer's own", () => {
    expect(renderToStaticMarkup(toolbar([]))).toBe("");
  });
});

describe("the legend", () => {
  const run = decodeRun(fixture(V3_RUN));
  const legend = (band: boolean, graded = false) =>
    renderToStaticMarkup(
      <Legend
        run={run}
        theme={DEFAULT_SETTINGS.theme}
        highlight={null}
        graded={graded}
        band={band}
        references={[]}
        hiddenReferences={[]}
        onToggleReference={() => {}}
      />,
    );

  it("names the line colours alone, in a view's corner or as a band beside it", () => {
    for (const band of [false, true]) {
      expect(legend(band)).toContain("tether, reeled by a winch");
      expect(legend(band)).not.toContain("segments");
      expect(legend(band)).not.toContain("A short flight");
    }
    expect(legend(false)).toContain("position:absolute");
    expect(legend(true)).not.toContain("position:absolute");
  });

  it("leaves the roles out where the lines are coloured by a grade", () => {
    expect(legend(false, true)).not.toContain("tether");
  });
});

describe("the viewer given settings it refuses", () => {
  it("says which field is wrong instead of drawing the run, and reports it", async () => {
    const errors: Error[] = [];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <SymAWEViewer
          data={fixture(V3_RUN)}
          settings={{ theme: { text: { ink: "ink" } } as never }}
          onError={(error) => errors.push(error)}
        />,
      ),
    );
    expect(container.textContent).toContain("failed to load settings");
    expect(container.textContent).toContain('theme.text.ink is "ink"');
    expect(errors.map(({ message }) => message)).toEqual([
      'settings refused: theme.text.ink is "ink", but must be a colour as #rrggbb',
    ]);
    await act(async () => root.unmount());
  });
});

describe("the ground grid", () => {
  const scene = DEFAULT_SETTINGS.theme.scene;
  const { cells, sections } = gridLines(scene, 250);
  const pieces = (ends: Float32Array) =>
    Array.from({ length: ends.length / 6 }, (_, i) => Array.from(ends.subarray(i * 6, i * 6 + 6)));

  it("draws bold lines every section and fine lines every cell between them", () => {
    const boldAt = new Set(pieces(sections).map(([x, , , x2]) => (x === x2 ? x : undefined)));
    const fineAt = new Set(pieces(cells).map(([x, , , x2]) => (x === x2 ? x : undefined)));
    expect([...boldAt].filter((x) => x !== undefined).sort((a, b) => a! - b!)).toEqual([
      -300, -200, -100, 0, 100, 200, 300,
    ]);
    expect(fineAt.has(25)).toBe(true);
    expect(fineAt.has(100)).toBe(false);
  });

  it("lies on the ground, cut into pieces no longer than a section so fog reaches along it", () => {
    for (const [x, y, z, x2, y2, z2] of pieces(cells).concat(pieces(sections))) {
      expect([y, y2]).toEqual([0, 0]);
      expect(Math.hypot(x2 - x, z2 - z)).toBeLessThanOrEqual(scene.grid.section_size);
    }
  });
});
