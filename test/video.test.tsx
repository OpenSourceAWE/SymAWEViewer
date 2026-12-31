// @vitest-environment happy-dom
import { act } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { flightParts, flightShots, FRAME_RATE, LONGEST_VIDEO, spedUp } from "../src/flightVideo";
import { growingV3Run, growTo } from "./fixtures";
import { mountedViewer } from "./mounted";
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

describe("the video button", () => {
  const viewer = mountedViewer();
  /** A live page's viewer, with no player. */
  const settings = { controls: { timeline: false, video_caption: "example.org" } };
  let written: string[];

  beforeEach(() => {
    vi.stubGlobal("isSecureContext", true);
    Object.assign(encoder, { codec: "avc", times: [], cancelled: false });
    written = [];
    const context = {
      clearRect: () => {},
      drawImage: () => {},
      fillText: (text: string) => written.push(text),
      isContextLost: () => false,
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  });

  const button = (label: string) =>
    [...viewer.container().querySelectorAll("dialog button")].find(
      ({ textContent }) => textContent === label,
    ) ?? null;
  const open = () => viewer.click(viewer.find('[aria-label="video"]'));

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
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    await viewer.settle();
    expect(drawn.canvases[0].content).toBe(content);
    await viewer.click(button("close"));
    expect(drawn.canvases[0].content).not.toBe(content);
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

  it("is left out where the settings say so", async () => {
    await viewer.show({ run: growingV3Run(3, true), settings: { controls: { video: false } } });
    expect(viewer.find('[aria-label="video"]')).toBeNull();
  });
});
