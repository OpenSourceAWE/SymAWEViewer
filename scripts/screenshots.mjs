// Screenshots of the built documentation site (`pnpm site`), written to site/dist/images/,
// after checking that the guide and each of its examples run without an error, that the
// flight can be made into a video, and that the ground's grid is drawn where it should be.
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview, runnerImport } from "vite";

const { FIELD_OF_VIEW } = (
  await runnerImport(fileURLToPath(new URL("../src/view.ts", import.meta.url)))
).module;

const OUTPUT = new URL("../site/dist/images/", import.meta.url);
const VIEWPORT = { width: 1200, height: 1200 };
// How long a page is watched for an error after it shows what it should.
const WATCH_MS = 2000;

/** The view of a structure at rest from `position`, towards `target`, both from the kite [m]. */
const beside = (position, target = [0, 0, 0]) => ({
  camera: { mode: "follow", position, target },
});

/** The V3 flight at 2 s, with line forces and aero arrows. */
const FLIGHT = {
  time: 2,
  lines: "force",
  forces: { aero: true },
  ...beside([-11, -9, 4], [0, 0, -2]),
};

/** Each image: the run it shows, the view it opens on, and what the page then holds. */
const SHOTS = [
  {
    file: "v3_beam_kite.png",
    run: "v3_beam_structure",
    view: beside([-13, -8, 2], [0, 0, -2]),
    shows: "canvas",
  },
  {
    file: "v3_beam_bridle.png",
    run: "v3_beam_structure",
    view: beside([-6, -4, -3], [0, 0, -4]),
    shows: "canvas",
  },
  {
    file: "v3_psm_kite.png",
    run: "v3_psm_structure",
    view: beside([-13, -8, 2], [0, 0, -2]),
    shows: "canvas",
  },
  { file: "v3_flight.png", run: "v3_psm_sim", view: FLIGHT, shows: "text=0:02.0 / 0:03.0" },
  {
    file: "v3_inspect.png",
    run: "v3_psm_sim",
    view: { ...FLIGHT, ...beside([-22, -18, 4], [-2.5, 3, -2]), selection: { kind: "segment", name: "1_seg_1" } },
    shows: '[data-inspector="segment 1_seg_1"]',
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

/**
 * Opens `path` of `site` and throws if it errors, never shows `shows`, or warns that the run
 * cannot show the view it asks for.
 */
async function open(page, site, path, shows) {
  const errors = [];
  const record = (error) => errors.push(error.message);
  const recordRefusal = (message) => {
    if (/dropped from the view|not JSON/.test(message.text())) errors.push(message.text());
  };
  page.on("pageerror", record);
  page.on("console", recordRefusal);
  await page.goto(new URL(path, site).href);
  await page.locator(shows).first().waitFor();
  await page.waitForTimeout(WATCH_MS);
  page.off("pageerror", record);
  page.off("console", recordRefusal);
  if (errors.length) throw new Error(`${path}: ${errors.join("; ")}`);
}

/** Throws if `page`, which gives its viewer no height, scrolls the panels inside the viewer. */
async function checkUnscrolled(page) {
  const scrolled = await page.locator('.viewer [aria-label="time"]').evaluateAll((scrubbers) =>
    scrubbers.some((scrubber) => {
      const strip = scrubber.parentElement.parentElement;
      return strip.scrollHeight > strip.clientHeight;
    }),
  );
  if (scrolled) throw new Error(`${page.url()}: the panels scroll inside the viewer`);
}

/**
 * Throws unless the flight `page` shows can be made into an upright H.264 video as long as it is,
 * with its numbers and a panel in it.
 */
async function checkVideo(page) {
  await page.locator('.viewer [aria-label="share video"]').click();
  await page.locator("dialog").getByRole("button", { name: "upright" }).click();
  await page.locator("dialog").getByRole("button", { name: "height" }).click();
  await page.locator("dialog").getByRole("button", { name: "flight numbers" }).click();
  await page.locator("dialog").getByRole("button", { name: "make video" }).click();
  const video = page.locator("dialog video, dialog [role=alert]");
  await video.waitFor();
  const { width, height, duration, text } = await video.evaluate(async (made) => {
    while (made.readyState === 0) await new Promise((resolve) => setTimeout(resolve, 50));
    const { videoWidth: width, videoHeight: height, duration } = made;
    return { width, height, duration, text: made.closest("dialog").textContent };
  });
  const found = `${width} × ${height}, ${duration} s: ${text}`;
  if (width !== 1080 || height !== 1920 || Math.abs(duration - 3) > 0.05 || /refuse/.test(text)) {
    throw new Error(`the video of the flight is ${found}`);
  }
}

/**
 * The grid lines across a row of pixels of the default ground, seen on `site` from `above` m
 * straight down, far from the kite: where each is and whether it is bold, and the `spacing` of
 * fine lines there [px]. A bold line darkens the red, a fine one only the blue.
 */
async function gridFrom(page, site, above) {
  const view = {
    camera: { mode: "free", position: [-1000, -1000, above], target: [-1000, -1000, 0] },
  };
  const query = new URLSearchParams({ run: "v3_psm_sim", view: JSON.stringify(view) });
  await open(page, site, `?${query}`, ".viewer canvas");
  const canvas = page.locator(".viewer canvas").first();
  const { x, y, width, height } = await canvas.boundingBox();
  const spacing = (25 * height) / (2 * above * Math.tan((FIELD_OF_VIEW * Math.PI) / 360));
  const row = { x, y: Math.round(y + height / 2 + spacing / 2), width, height: 1 };
  const png = (await page.screenshot({ clip: row })).toString("base64");
  const lines = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const context = new OffscreenCanvas(image.width, 1).getContext("2d");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, 1);
    const pixels = Array.from({ length: image.width }, (_, i) => data.subarray(4 * i, 4 * i + 3));
    const bare = [0, 2].map((i) => pixels.map((pixel) => pixel[i]).sort((a, b) => a - b)[image.width >> 1]);
    const found = [];
    pixels.forEach(([red, , blue], at) => {
      const bold = bare[0] - red > 10;
      if (!bold && bare[1] - blue < 6) return;
      const last = found.at(-1);
      if (last && at - last.at < 3) last.bold ||= bold;
      else found.push({ at, bold });
    });
    return found;
  }, png);
  return { lines, spacing };
}

/**
 * Throws unless the default ground has a line every 25 m, each fourth one bold, and none
 * beyond the 1600 m where they have faded out.
 */
async function checkGrid(page, site) {
  const { lines, spacing } = await gridFrom(page, site, 300);
  const look = lines.map(({ bold }) => (bold ? "|" : ".")).join("");
  const even = lines.every(({ at }, i) => i === 0 || Math.abs(at - lines[i - 1].at - spacing) < 2);
  if (!even || !/^\.{0,3}(\|\.{3}){2,}\|?\.{0,3}$/.test(look)) {
    const places = lines.map(({ at }) => at).join(", ");
    throw new Error(`the grid's lines are ${look} at ${places} px, not ${spacing.toFixed(1)} px apart`);
  }
  const far = await gridFrom(page, site, 1700);
  if (far.lines.length) {
    throw new Error(`${far.lines.length} grid lines show from 1700 m, past their fade`);
  }
}

/** A page of `VIEWPORT`'s size, waiting long enough for software rendering on a busy machine. */
async function openPage(browser, options = {}) {
  const page = await browser.newPage({ viewport: VIEWPORT, ...options });
  page.setDefaultTimeout(120_000);
  return page;
}

const server = await preview({
  configFile: fileURLToPath(new URL("../site/vite.config.ts", import.meta.url)),
  preview: { port: 0 },
});
const browser = await chromium.launch();
try {
  mkdirSync(OUTPUT, { recursive: true });
  const site = server.resolvedUrls.local[0];
  const visitor = await openPage(browser);
  for (const { path, shows } of PAGES) await open(visitor, site, path, shows);
  // Paused on load, so a shot of a flight shows the frame its view opens on.
  const page = await openPage(browser, { reducedMotion: "reduce" });
  for (const { file, run, view, shows } of SHOTS) {
    const query = new URLSearchParams({ run, view: JSON.stringify(view) });
    await open(page, site, `?${query}`, `.viewer >> ${shows}`);
    await checkUnscrolled(page);
    await page.locator(".viewer").screenshot({ path: fileURLToPath(new URL(file, OUTPUT)) });
  }
  await open(page, site, "?run=v3_psm_sim", ".viewer canvas");
  await checkVideo(page);
  await checkGrid(page, site);
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
