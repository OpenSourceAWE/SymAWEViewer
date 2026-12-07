// Screenshots of the built documentation page (`pnpm site`), written to site/dist/images/.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { preview } from "vite";

const OUTPUT = new URL("../site/dist/images/", import.meta.url);
const VIEWPORT = { width: 1200, height: 1000 };
const WHEEL_STEP = 100;
// The orbit controls damp each gesture out over about this long.
const SETTLE_MS = 1500;

/**
 * Mouse gestures on the viewer, positions as fractions of its width and height:
 * `orbit` drags from the centre by [dx, dy], `pan` right-drags [from, to], and
 * `zoom` turns the wheel in that many steps.
 */
const FRONT_OF_KITE = [
  { orbit: [0.5, 0] },
  { pan: [[0.5, 0.08], [0.5, 0.5]] },
];
const BEAM_KITE = [
  ...FRONT_OF_KITE,
  { zoom: 28 },
  { pan: [[0.5, 0.75], [0.55, 0.66]] },
  { zoom: 5 },
];

const SHOTS = [
  { file: "v3_beam_kite.png", run: "v3_beam_structure", gestures: BEAM_KITE },
  {
    file: "v3_beam_bridle.png",
    run: "v3_beam_structure",
    gestures: [...BEAM_KITE, { pan: [[0.72, 0.7], [0.7, 0.62]] }, { zoom: 5 }],
  },
  {
    file: "v3_psm_kite.png",
    run: "v3_psm_structure",
    gestures: [
      ...FRONT_OF_KITE,
      { zoom: 20 },
      { pan: [[0.5, 0.75], [0.56, 0.62]] },
      { zoom: 3 },
    ],
  },
];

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
  } else {
    await page.mouse.move(...at(centre));
    for (let step = 0; step < gesture.zoom; step++) {
      await page.mouse.wheel(0, -WHEEL_STEP);
      await page.waitForTimeout(20);
    }
  }
  await page.waitForTimeout(SETTLE_MS);
}

const server = await preview({
  configFile: new URL("../site/vite.config.ts", import.meta.url).pathname,
  preview: { port: 0 },
});
const browser = await chromium.launch();
try {
  mkdirSync(OUTPUT, { recursive: true });
  const page = await browser.newPage({ viewport: VIEWPORT });
  for (const shot of SHOTS) {
    await page.goto(new URL(`?run=${shot.run}`, server.resolvedUrls.local[0]).href);
    const viewer = page.locator(".viewer");
    await viewer.getByText("click a point").waitFor();
    // The orbit controls ignore drags until the canvas has settled.
    await page.waitForTimeout(500);
    const box = await viewer.boundingBox();
    for (const gesture of shot.gestures) await perform(page, box, gesture);
    await viewer.screenshot({ path: new URL(shot.file, OUTPUT).pathname });
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
