// @vitest-environment happy-dom
import { act, Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { flightParts, flightShots, FRAME_RATE, LONGEST_VIDEO, spedUp, VIDEO_SHAPES } from "../src/flightVideo";
import { PADDING, panelBoxes, PANEL_SCALE } from "../src/overlay";
import { RunScene, type RunPicture } from "../src/RunCanvas";
import { MARGIN } from "../src/TimePanel";
import { growingV3Run, growTo } from "./fixtures";
import { animationFrames, mountedViewer } from "./mounted";
import { drawn } from "./stubCanvas";

vi.mock("@react-three/fiber", async (original) =>
  (await import("./stubCanvas")).stubFiber(await original()),
);

/** What the browser can encode, and what the video written last was given. */
const encoder = vi.hoisted(() => ({
  codec: "avc" as string | null,
  times: [] as number[],
  size: [0, 0],
  cancelled: false,
}));

vi.mock("mediabunny", () => ({
  BufferTarget: class {
    buffer = new ArrayBuffer(8);
  },
  CanvasSource: class {
    constructor({ width, height }: HTMLCanvasElement) {
      encoder.size = [width, height];
    }
    async add(time: number) {
      encoder.times.push(time);
    }
  },
  getFirstEncodableVideoCodec: async () => encoder.codec,
  Mp4OutputFormat: class {},
  Output: class {
    addVideoTrack() {}
    async start() {}
    async finalize() {}
    async cancel() {
      encoder.cancelled = true;
    }
  },
  Quality: class {},
}));

describe("what a video shows of a flight", () => {
  const part = (seconds: number, speed = 1) => ({ label: "", seconds, speed });

  it("holds every logged frame equally long, so an even log plays evenly", () => {
    const times = Float64Array.from({ length: 201 }, (_, frame) => 7 + frame / 20);
    const shots = flightShots(times, 9, part(5));
    expect(shots[0].frame).toBe(40);
    expect(shots.slice(1, -1).every(({ pictures }) => pictures === FRAME_RATE / 20)).toBe(true);
    expect(shots.reduce((sum, { pictures }) => sum + pictures, 0)).toBe(5 * FRAME_RATE);
  });

  it("never lasts longer than the longest video, a longer flight playing faster", () => {
    const parts = flightParts(600);
    expect(parts.map(({ label }) => label)).toEqual(["15 s", "30 s", "60 s", "whole flight"]);
    for (const { seconds, speed } of parts) expect(seconds / speed).toBeLessThanOrEqual(LONGEST_VIDEO);
    expect(parts.at(-1)!.seconds).toBe(600);
    expect(flightParts(3)).toEqual([{ label: "whole flight", seconds: 3, speed: 1 }]);
  });

  it("is said to play faster only where that shows in the speed given", () => {
    expect([1, 1.01, 1.05, 10].map(spedUp)).toEqual([null, null, "1.1×", "10.0×"]);
  });
});

describe("the panels of a video", () => {
  it.each(Object.entries(VIDEO_SHAPES))("fill the foot of a %s one and leave the scene room", (_, size) => {
    for (let count = 1; count <= 9; count++) {
      const boxes = panelBoxes(count, size);
      const top = boxes[0].y;
      expect(top).toBeGreaterThanOrEqual(0.44 * size.height);
      const area = boxes.reduce((sum, { width, height }) => sum + width * height, 0);
      expect(Math.abs(area / (size.width * (size.height - top)) - 1)).toBeLessThan(0.01);
      for (const { x, y, width, height } of boxes) {
        expect(x + width).toBeLessThanOrEqual(size.width + 1);
        expect(y + height).toBeLessThanOrEqual(size.height + 1);
      }
    }
  });
});

describe("the share button", () => {
  const viewer = mountedViewer();
  /** A live page's viewer, with no player. */
  const settings = { controls: { timeline: false, video_caption: "example.org" } };
  let written: string[];
  /** Where the time cursor of a panel was drawn [panel px]. */
  let cursors: number[];

  beforeEach(() => {
    vi.stubGlobal("isSecureContext", true);
    Object.assign(encoder, { codec: "avc", times: [], cancelled: false });
    written = [];
    cursors = [];
    const told: Record<string, unknown> = {
      fillText: (text: string) => written.push(text),
      fillRect: (left: number, _: number, width: number) => width === 2 && cursors.push(left + 1),
      measureText: () => ({ width: 10 }),
      isContextLost: () => false,
    };
    const context = new Proxy(told, { get: (given, name: string) => given[name] ?? (() => {}) });
    vi.stubGlobal("Path2D", class {});
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  });

  const button = (label: string) =>
    [...viewer.container().querySelectorAll("dialog button")].find(
      ({ textContent }) => textContent === label,
    ) ?? null;
  /** The button over the scene that opens the dialog. */
  const opener = () => viewer.find<HTMLButtonElement>('[role="toolbar"] [aria-label^="share"]');
  const open = () => viewer.click(opener());

  const toggle = (label: string) => viewer.click(button(label));
  /** What the picture in the dialog draws of the run. */
  const filmed = (): RunPicture => {
    const nodes: ReactNode[] = [drawn.canvases[1].content];
    for (let node = nodes.pop(); node !== undefined; node = nodes.pop()) {
      if (!isValidElement(node)) continue;
      if (node.type === RunScene) return (node as ReactElement<{ picture: RunPicture }>).props.picture;
      nodes.push(...Children.toArray((node.props as { children?: ReactNode }).children));
    }
    throw new Error("no run is filmed");
  };

  /** Lets the video be drawn until the dialog holds `selector`. */
  async function until(selector: string) {
    for (let round = 0; round < 50 && !viewer.find(selector); round++) await viewer.settle();
    expect(viewer.find(selector)).not.toBeNull();
  }

  it("makes a video of a live flight so far, without having recorded it", async () => {
    const run = growingV3Run(5);
    await viewer.show({ run, settings });
    await open();
    await act(async () => growTo(run, 12));
    await viewer.click(button("upright"));
    await viewer.click(button("make video"));
    await until("dialog video");
    const seconds = 4 / 20;
    expect(encoder.times).toHaveLength(seconds * FRAME_RATE);
    expect(encoder.times.at(-1)).toBeCloseTo(seconds - 1 / FRAME_RATE, 9);
    expect(encoder.size).toEqual([1080, 1920]);
    expect(written.filter((text) => text === "example.org").length).toBeGreaterThanOrEqual(5);
    expect(viewer.find("dialog a[download]")!.getAttribute("download")).toMatch(/\.mp4$/);
  });

  it("shows in the video what is switched on, and opens on what the scene shows", async () => {
    const initialView = { forces: { aero: true, drag: false } };
    await viewer.show({ run: growingV3Run(5, true), settings, initialView });
    await open();
    expect(filmed()).toMatchObject({ trail: true, shownForces: { aero: true, drag: false } });
    expect(filmed().marks.segmentColors).toBeUndefined();
    await toggle("trail");
    await toggle("aero force arrows");
    await toggle("line colours");
    expect(filmed()).toMatchObject({ trail: false, shownForces: { aero: false, drag: false } });
    expect(filmed().marks.segmentColors).toBeDefined();
  });

  it("writes the flight's numbers and the caption where they are switched on", async () => {
    await viewer.show({ run: growingV3Run(5, true), settings });
    await open();
    expect(written).toContain("example.org");
    expect(written).not.toContain("height");
    written = [];
    await toggle("caption");
    await toggle("flight numbers");
    expect(written).toContain("height");
    written = [];
    await viewer.click(button("make video"));
    await until("dialog video");
    expect(written.filter((text) => text === "time").length).toBeGreaterThanOrEqual(5);
    expect(written).not.toContain("example.org");
  });

  it("draws the panels switched on, their cursor crossing them once as the video plays", async () => {
    await viewer.show({ run: growingV3Run(9, true), settings });
    await open();
    expect(cursors).toHaveLength(0);
    await toggle("height");
    expect(written.some((text) => /^height \[m\]$/i.test(text))).toBe(true);
    cursors = [];
    await viewer.click(button("make video"));
    await until("dialog video");
    expect(Math.min(...cursors)).toBeCloseTo(MARGIN.left, 6);
    expect(Math.max(...cursors)).toBeCloseTo(VIDEO_SHAPES.upright.width / PANEL_SCALE - 2 * PADDING - MARGIN.right, 6);
    expect(new Set(cursors).size).toBe(9);
  });

  it("gives the run's link to copy, and none where the page has none", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await viewer.show({ run: growingV3Run(3, true), settings, link: "https://example.org/run/7" });
    await open();
    await viewer.click(button("copy link"));
    expect(writeText).toHaveBeenCalledWith("https://example.org/run/7");
    expect(button("copied")).not.toBeNull();
    await viewer.remount();
    await viewer.show({ run: growingV3Run(3, true), settings });
    await open();
    expect(button("copy link")).toBeNull();
  });

  it("gives the link alone for a run at rest, and is left out where that has none", async () => {
    await viewer.show({ run: growingV3Run(1, true), settings, link: "https://example.org/run/9" });
    await open();
    expect(viewer.find<HTMLInputElement>('[aria-label="link to this run"]')!.value).toBe("https://example.org/run/9");
    expect(button("make video")).toBeNull();
    await viewer.remount();
    await viewer.show({ run: growingV3Run(1, true), settings });
    expect(opener()).toBeNull();
  });

  it("asks the page for a link where the run has none yet, handing it the video made", async () => {
    const link = vi.fn(async (_: File | null): Promise<string | null> => null);
    await viewer.show({ run: growingV3Run(3, true), settings, link });
    await open();
    await viewer.click(button("get a link to this run"));
    expect(link).toHaveBeenLastCalledWith(null);
    link.mockResolvedValue("https://example.org/run/8");
    await viewer.click(button("make video"));
    await until("dialog video");
    await viewer.click(button("get a link to this run"));
    expect(link.mock.lastCall![0]!.type).toBe("video/mp4");
    expect(viewer.find<HTMLInputElement>('[aria-label="link to this run"]')!.value).toBe("https://example.org/run/8");
  });

  it("hands the file to the phone's share menu where the browser has one", async () => {
    const share = vi.fn(async (_: ShareData) => {});
    Object.assign(navigator, { canShare: () => true, share });
    onTestFinished(() => ["canShare", "share"].forEach((name) => Reflect.deleteProperty(navigator, name)));
    await viewer.show({ run: growingV3Run(3, true), settings });
    await open();
    await viewer.click(button("make video"));
    await until("dialog video");
    await viewer.click(button("share"));
    const [file] = share.mock.calls[0][0].files!;
    expect(file.type).toBe("video/mp4");
  });

  it("says so where the browser cannot make videos", async () => {
    encoder.codec = null;
    await viewer.show({ run: growingV3Run(3, true), settings });
    await open();
    await viewer.click(button("make video"));
    await until("dialog [role=alert]");
    expect(viewer.find("dialog [role=alert]")!.textContent).toContain("cannot make videos");
  });

  it("says so where the page is not served securely", async () => {
    encoder.codec = null;
    vi.stubGlobal("isSecureContext", false);
    await viewer.show({ run: growingV3Run(3, true), settings });
    await open();
    await viewer.click(button("make video"));
    await until("dialog [role=alert]");
    expect(viewer.find("dialog [role=alert]")!.textContent).toContain("HTTPS");
  });

  it("holds the views behind its dialog still, and lets them catch up once it closes", async () => {
    const run = growingV3Run(5);
    await viewer.show({ run, settings });
    const { content } = drawn.canvases[0];
    await open();
    await act(async () => growTo(run, 12));
    await viewer.settle();
    expect(drawn.canvases[0].content).toBe(content);
    await viewer.click(button("close"));
    expect(drawn.canvases[0].content).not.toBe(content);
  });

  it("holds playback while its dialog is open, and plays on from there once it closes", async () => {
    const tick = animationFrames();
    const seen = vi.fn();
    const initialView = { playing: true, time: 0 };
    await viewer.show({ run: growingV3Run(61, true), initialView, onViewChange: seen });
    await tick(500);
    expect(viewer.scrubberFrame()).toBe(10);
    await open();
    seen.mockClear();
    await tick(1500);
    expect(seen).not.toHaveBeenCalled();
    await viewer.click(button("close"));
    await tick(2000);
    expect(viewer.scrubberFrame()).toBe(20);
  });

  it("is at the newest frame of a live flight again once its dialog closes", async () => {
    const tick = animationFrames();
    const run = growingV3Run(1);
    await viewer.show({ run, initialView: { playing: true } });
    await tick(0);
    await act(async () => growTo(run, 5));
    await tick(50);
    await open();
    await act(async () => growTo(run, 12));
    await tick(100);
    await viewer.click(button("close"));
    await tick(200);
    expect(viewer.scrubberFrame()).toBe(11);
  });

  it("stops the video when it is cancelled", async () => {
    await viewer.show({ run: growingV3Run(40, true), settings });
    await open();
    await viewer.click(button("make video"));
    await viewer.settle();
    await viewer.click(button("cancel"));
    await viewer.settle();
    expect(encoder.cancelled).toBe(true);
    expect(viewer.find("dialog")).toBeNull();
    const made = encoder.times.length;
    await viewer.settle();
    expect(encoder.times).toHaveLength(made);
  });

  it("keeps the keys pressed in its dialog from the flight behind it", async () => {
    const seen = vi.fn();
    await viewer.show({ run: growingV3Run(5, true), onViewChange: seen });
    await open();
    seen.mockClear();
    await act(async () =>
      viewer.find("dialog")!.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", bubbles: true })),
    );
    expect(seen).not.toHaveBeenCalled();
  });

  it("says in words what it shares, also where the other buttons are icons", async () => {
    await viewer.show({ run: growingV3Run(3, true), settings });
    expect(opener()!.textContent).toBe("share video");
    expect(opener()!.style.borderColor).not.toBe("");
    await viewer.remount();
    await viewer.show({ run: growingV3Run(1, true), settings, link: "https://example.org/run/9" });
    expect(opener()!.textContent).toBe("share link");
  });

  it("is left out where the settings say so", async () => {
    await viewer.show({ run: growingV3Run(3, true), settings: { controls: { video: false } } });
    expect(opener()).toBeNull();
  });
});
