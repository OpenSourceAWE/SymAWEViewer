// Screenshots of the built documentation site (`pnpm site`), written to site/dist/images/,
// after checking that the guide and each of its examples run without an error.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { preview } from "vite";

const OUTPUT = new URL("../site/dist/images/", import.meta.url);
// Tall enough that the page never scrolls under a gesture.
const VIEWPORT = { width: 1200, height: 1200 };
const WHEEL_STEP = 100;
// The orbit controls damp each gesture out over about this long.
const SETTLE_MS = 1500;

/**
 * Mouse gestures on the viewer, positions as fractions of its width and height:
 * `orbit` drags from the centre by [dx, dy], `pan` right-drags [from, to], `zoom`
 * turns the wheel in that many steps, and `click` clicks at [x, y].
 */
const FRONT_OF_KITE = [{ orbit: [0.5, 0] }, { orbit: [0.187, 0] }];
const BEAM_KITE = [
  ...FRONT_OF_KITE,
  { pan: [[0.5, 0.078], [0.5, 0.452]] },
  { zoom: 28 },
  { pan: [[0.6, 0.6], [0.544, 0.512]] },
  { zoom: 5 },
  { pan: [[0.4, 0.3], [0.4175, 0.3903]] },
  { zoom: 3 },
];

/** The V3 flight paused at 2 s, following the kite from where it starts, with line forces and aero arrows. */
async function flightWithForces(viewer) {
  await viewer.getByRole("button", { name: "follow kite" }).click();
  await viewer.getByRole("button", { name: "reset view" }).click();
  await viewer.getByLabel("time").fill("40");
  await viewer.getByLabel("colour").selectOption("force");
  await viewer.getByLabel("aero force arrows").check();
}

const FLIGHT_CLOSE = [{ zoom: 12 }];

/**
 * Each image: the run it shows, what is set through the viewer's controls first,
 * and the gestures that frame it.
 */
const SHOTS = [
  { file: "v3_beam_kite.png", run: "v3_beam_structure", gestures: BEAM_KITE },
  {
    file: "v3_beam_bridle.png",
    run: "v3_beam_structure",
    gestures: [...BEAM_KITE, { zoom: 2 }],
  },
  {
    file: "v3_psm_kite.png",
    run: "v3_psm_structure",
    gestures: [
      ...FRONT_OF_KITE,
      { pan: [[0.5, 0.106], [0.5, 0.48]] },
      { zoom: 18 },
      { pan: [[0.5, 0.5], [0.483, 0.455]] },
      { zoom: 5 },
    ],
  },
  {
    file: "v3_flight.png",
    run: "v3_psm_sim",
    prepare: flightWithForces,
    gestures: FLIGHT_CLOSE,
  },
  {
    file: "v3_inspect.png",
    run: "v3_psm_sim",
    prepare: flightWithForces,
    gestures: [...FLIGHT_CLOSE, { click: [0.345, 0.408] }],
  },
];

/** Each page of the site that runs code, and what it shows once it has run. */
const PAGES = [
  { path: "guide.html", shows: "#guide pre" },
  { path: "examples/react.html", shows: "canvas" },
  { path: "examples/bytes.html", shows: "canvas" },
  { path: "examples/plain.html", shows: "canvas" },
  { path: "examples/stream.html", shows: "canvas" },
  { path: "examples/three.html", shows: "#viewer canvas" },
];

/** Opens each of `PAGES` and throws on any that errors or never shows its content. */
async function checkPages(page, site) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const { path, shows } of PAGES) {
    await page.goto(new URL(path, site).href);
    await page.locator(shows).first().waitFor();
    if (errors.length) throw new Error(`${path}: ${errors.join("; ")}`);
  }
}

async function drag(page, from, to, button) {
  await page.mouse.move(...from);
  await page.mouse.down({ button });
  await page.mouse.move(...to, { steps: 20 });
  await page.mouse.up({ button });
}

async function perform(page, box, gesture) {
  const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
  const centre = [0.5, 0.5];
  if (gesture.orbit) {
    const [dx, dy] = gesture.orbit;
    await drag(page, at(centre), at([0.5 + dx, 0.5 + dy]), "left");
  } else if (gesture.pan) {
    await drag(page, at(gesture.pan[0]), at(gesture.pan[1]), "right");
  } else if (gesture.click) {
    await page.mouse.click(...at(gesture.click));
  } else {
    await page.mouse.move(...at(centre));
    for (let step = 0; step < gesture.zoom; step++) {
      await page.mouse.wheel(0, -WHEEL_STEP);
      await page.waitForTimeout(20);
    }
  }
  await page.waitForTimeout(SETTLE_MS);
}

/** A page of `VIEWPORT`'s size, waiting long enough for software rendering on a busy machine. */
async function openPage(browser, options = {}) {
  const page = await browser.newPage({ viewport: VIEWPORT, ...options });
  page.setDefaultTimeout(120_000);
  return page;
}

const server = await preview({
  configFile: new URL("../site/vite.config.ts", import.meta.url).pathname,
  preview: { port: 0 },
});
const browser = await chromium.launch();
try {
  mkdirSync(OUTPUT, { recursive: true });
  const site = server.resolvedUrls.local[0];
  await checkPages(await openPage(browser), site);
  // Paused on load, so a shot of a flight shows the frame it seeks to.
  const page = await openPage(browser, { reducedMotion: "reduce" });
  for (const shot of SHOTS) {
    await page.goto(new URL(`?run=${shot.run}`, site).href);
    const viewer = page.locator(".viewer");
    await viewer.getByText("click a point").waitFor();
    // The orbit controls ignore drags until the canvas has settled.
    await page.waitForTimeout(500);
    await shot.prepare?.(viewer);
    const box = await viewer.boundingBox();
    for (const gesture of shot.gestures) await perform(page, box, gesture);
    await viewer.screenshot({ path: new URL(shot.file, OUTPUT).pathname });
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
