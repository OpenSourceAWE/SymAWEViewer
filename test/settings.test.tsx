// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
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
import { gridLines, gridTiles, tilesInView } from "../src/Scene";
import {
  SymAWEViewer,
  Toolbar,
  type ViewerAction,
  type SymAWEViewerProps,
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
    for (const name of ["sepia", "toString"]) {
      expect(() => builtInSettings(name)).toThrow(new RegExp(`"${name}".*symawe`));
    }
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
    expect(settingsProblems({ theme: { scene: { trail: { faded: 0 } } } })).toEqual([
      "theme.scene.trail.faded is 0, but must be > 0",
    ]);
    expect(settingsProblems({ controls: { play: "yes" } })).toEqual([
      'controls.play is "yes", but must be boolean',
    ]);
    expect(settingsProblems({ theme: { plots: { series: ["#505880", "red"] } } })).toEqual([
      'theme.plots.series.1 is "red", but must be a colour as #rrggbb',
    ]);
  });

  it("refuse a field that contradicts another, counting the default for one left out", () => {
    expect(settingsProblems({ theme: { scene: { fog: { far: 500 } } } })).toEqual([
      "theme.scene.fog.near is 700, but must be below far, 500",
    ]);
    expect(settingsProblems({ theme: { scene: { grid: { section_size: 110 } } } })).toEqual([
      "theme.scene.grid.section_size is 110, but must be a multiple of cell_size, 25",
    ]);
    const tooFine = { cell_size: 0.01, section_size: 100 };
    expect(settingsProblems({ theme: { scene: { grid: tooFine } } })).toEqual([
      "theme.scene.grid.cell_size is 0.01, but must fit at most 1000 times in section_size, 100",
    ]);
    const tooCoarse = { cell_size: 1000, section_size: 0.0005 };
    expect(settingsProblems({ theme: { scene: { grid: tooCoarse } } })).toHaveLength(1);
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
      "settings https://example.org/look.yml: settings refused: theme.skye is not a settings field",
    );
  });

  it("takes a file of comments alone as the default settings", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("# nothing set yet\n")));
    expect(await loadSettings("/look.yml")).toEqual(DEFAULT_SETTINGS);
  });
});

describe("the panels a run opens on", () => {
  const run = decodeRun(fixture(V3_RUN));

  it("are the settings' open_panels, each column the run has", () => {
    const openPanels = [
      ["v_app"],
      ["no_such_column"],
      ["heading", "course"],
      ["v_app", "no_such_column"],
    ];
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
    const none = (
      <Toolbar actions={[]} press={() => {}} theme={theme} narrow={false}>
        {false}
        {false}
      </Toolbar>
    );
    expect(renderToStaticMarkup(toolbar([])) + renderToStaticMarkup(none)).toBe("");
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

describe("the viewer given another settings file", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps showing the run where it stood while the file downloads", async () => {
    let arrive = (_: Response) => {};
    const second = new Promise<Response>((resolve) => (arrive = resolve));
    vi.stubGlobal("fetch", (url: string) =>
      url === "/one.yml" ? Promise.resolve(new Response("{}")) : second,
    );
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const data = fixture(V3_RUN);
    const show = (settings: string) =>
      act(async () =>
        root.render(
          <SymAWEViewer
            data={data}
            settings={settings}
            initialView={{ time: 1.5, playing: false }}
          />,
        ),
      );
    const scrubber = () => container.querySelector<HTMLInputElement>('input[type="range"]');
    await show("/one.yml");
    const before = scrubber();
    expect(before).not.toBeNull();
    await show("/two.yml");
    expect(scrubber()).toBe(before);
    await act(async () => arrive(new Response("controls: {csv: false}")));
    expect(scrubber()).toBe(before);
    expect(container.textContent).not.toContain("CSV");
    await act(async () => root.unmount());
  });
});

describe("the viewer given the panels to open", () => {
  it("opens a run on them", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const settings: SymAWEViewerProps["settings"] = { controls: { open_panels: [["v_app"]] } };
    await act(async () =>
      root.render(
        <SymAWEViewer
          data={fixture(V3_RUN)}
          settings={settings}
          initialView={{ playing: false }}
        />,
      ),
    );
    const series = [...container.querySelectorAll("[data-series]")];
    expect(series.map((line) => line.getAttribute("data-series"))).toEqual(["v_app"]);
    await act(async () => root.unmount());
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
  const lines = (ends: Float32Array) =>
    Array.from({ length: ends.length / 6 }, (_, i) => Array.from(ends.subarray(i * 6, i * 6 + 6)));
  const acrossX = (ends: Float32Array) => [
    ...new Set(lines(ends).flatMap(([x, , , x2]) => (x === x2 ? [x] : []))),
  ];

  it("draws bold lines every section and fine lines every cell between them", () => {
    expect(acrossX(sections)).toEqual([-300, -200, -100, 0, 100, 200, 300]);
    expect(acrossX(cells)).toContain(25);
    expect(acrossX(cells)).not.toContain(100);
  });

  it("lies on the ground, each line reaching across the whole grid in pieces that join", () => {
    for (const [, y, , , y2] of lines(cells).concat(lines(sections))) {
      expect([y, y2]).toEqual([0, 0]);
    }
    for (const [ends, at] of [[cells, 25], [sections, 100]] as const) {
      const alongZ = lines(ends).filter(([x, , , x2]) => x === at && x2 === at);
      const alongX = lines(ends).filter(([, , z, , , z2]) => z === at && z2 === at);
      const joined = [-300, -200, -100, 0, 100, 200].map((from) => [from, from + 100]);
      expect(alongZ.map(([, , z, , , z2]) => [z, z2])).toEqual(joined);
      expect(alongX.map(([x, , , x2]) => [x, x2])).toEqual(joined);
    }
  });

  it("stays drawable however fine it is set and however far it reaches", () => {
    const fine = gridLines({ ...scene, grid: { ...scene.grid, cell_size: 1, section_size: 1 } }, 1e6);
    expect(acrossX(fine.sections)).toHaveLength(10001);
  });

  it("is whole in its tiles, each line in one of them", () => {
    const tiled = gridTiles(cells).flatMap(({ ends }) => lines(ends));
    expect(tiled.map(String).sort()).toEqual(lines(cells).map(String).sort());
  });

  it("draws every line the camera can see before it fades out, and few it cannot", () => {
    const fade = 200;
    const place = new THREE.Matrix4().makeTranslation(40, 0, -70);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10_000);
    camera.position.set(-200, 50, -200);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const tiles = gridTiles(cells);
    const inView = tilesInView(tiles, place, camera, fade);
    /** Whether an end or the middle of a line is seen. */
    const isSeen = ([x, y, z, x2, y2, z2]: number[]) =>
      [0, 0.5, 1].some((along) => {
        const at = new THREE.Vector3(x, y, z).lerp(new THREE.Vector3(x2, y2, z2), along);
        const near = at.applyMatrix4(place).distanceTo(camera.position) < fade;
        const { x: across, y: up, z: depth } = at.project(camera);
        return near && Math.max(Math.abs(across), Math.abs(up), Math.abs(depth)) < 1;
      });
    expect(inView.some(({ ends }) => lines(ends).some(isSeen))).toBe(true);
    for (const tile of tiles) {
      if (!inView.includes(tile)) expect(lines(tile.ends).filter(isSeen)).toEqual([]);
    }
    expect(inView.length).toBeLessThan(tiles.length / 2);
    expect(tilesInView(tiles, place, camera, null).length).toBeGreaterThan(inView.length);
  });
});
