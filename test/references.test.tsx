// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { kitePath } from "../src/parts";
import { runTimes } from "../src/quantities";
import { decodeRun } from "../src/run";
import { columnValues } from "../src/topology";
import type { ViewerView } from "../src/view";
import { fixture, retimedV3, V3_RUN } from "./fixtures";
import { mountedViewer } from "./mounted";
import { drawn } from "./stubCanvas";

vi.mock("@react-three/fiber", async (original) =>
  (await import("./stubCanvas")).stubFiber(await original()),
);

const v3 = fixture(V3_RUN);
const v3Run = decodeRun(v3);

/** The V3 run flown a second later: its frames from 1 s to 4 s. */
const later = retimedV3((time) => time + 1);

/** The V3 kite's path alone, flown at half speed: its frames from 0 s to 6 s. */
const slower = {
  times: runTimes(v3Run).values.map((time) => time * 2),
  positions: kitePath(v3Run)!.values,
};

const references = [
  { name: "a second later", data: later },
  { name: "half speed", path: slower },
];

const { show, find, click, scrubTo, container } = mountedViewer();

/** The objects of the scene drawn last that `match`. */
function drawnObjects(match: (object: THREE.Object3D) => boolean): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  drawn.scene!.traverse((object) => {
    if (match(object)) found.push(object);
  });
  return found;
}

const segmentCount = v3Run.topology.segments.data.length;

/** The start of every segment of each structure drawn, the run's first; forces are off. */
const segmentStarts = () =>
  drawnObjects((object) => object instanceof LineSegments2)
    .map((line) => (line as LineSegments2).geometry.getAttribute("instanceStart"))
    .filter((starts) => starts.count === segmentCount)
    .map((starts) => Array.from(starts.array));

/** How many structures the scene draws. */
const structures = () => segmentStarts().length;

/** The number of points of each whole path drawn, the trail behind the kite among them. */
const pathLengths = () =>
  drawnObjects((object) => object.type === "Line2" && object.visible).map(
    (line) => (line as THREE.Mesh).geometry.getAttribute("instanceStart").count + 1,
  );

/** Where the marker at the bare path's kite stands, in the simulation frame. */
const marker = () =>
  drawnObjects(
    (object) => object instanceof THREE.Mesh && object.geometry instanceof THREE.SphereGeometry,
  ).map((mesh) => mesh.position.toArray());

const referenceSeries = (name: string) =>
  [...container().querySelectorAll(`[data-reference="${name}"]`)].map((path) =>
    path.getAttribute("data-series"),
  );

describe("references beside a run", () => {
  it("draws each reference's whole path, and its kite only where its times reach", async () => {
    await show({ data: v3, references });
    expect(pathLengths()).toEqual([61, 61]);
    expect(structures()).toBe(1);
    expect(marker()).toEqual([Array.from(slower.positions.subarray(0, 3))]);

    await scrubTo(40);
    expect(structures()).toBe(2);
    const [kite] = marker();
    kite.forEach((along, axis) => expect(along).toBeCloseTo(slower.positions[20 * 3 + axis], 9));
  });

  it("stands a reference run at its own frame for the cursor's time", async () => {
    await show({ data: v3, references: [references[0]] });
    await scrubTo(40);
    const [ownAtTwoSeconds] = segmentStarts();
    await scrubTo(60);
    const [, referenceAtThreeSeconds] = segmentStarts();
    expect(referenceAtThreeSeconds).toEqual(ownAtTwoSeconds);
  });

  it("names each reference in the legend, where it hides and shows it", async () => {
    const views: ViewerView[] = [];
    await show({ data: v3, references, onViewChange: (view) => views.push(view) });
    await scrubTo(40);
    expect(pathLengths()).toEqual([61, 61, 61]);
    await click(find('[title="hide a second later"]'));
    expect(views.at(-1)!.hiddenReferences).toEqual(["a second later"]);
    expect(structures()).toBe(1);
    expect(pathLengths()).toEqual([61, 61]);
    expect(referenceSeries("a second later")).toEqual([]);

    await click(find('[title="show a second later"]'));
    expect(views.at(-1)!.hiddenReferences).toEqual([]);
    expect(structures()).toBe(2);
  });

  it("plots a reference run's quantities on the panels holding the same ones", async () => {
    await show({ data: v3, references });
    const own = [...container().querySelectorAll("[data-series]:not([data-reference])")].map(
      (path) => path.getAttribute("data-series"),
    );
    expect(own.length).toBeGreaterThan(0);
    expect(referenceSeries("a second later")).toEqual(own);
    expect(referenceSeries("half speed")).toEqual([]);
  });

  it("plots a reference run's quantities on a selected part's panels", async () => {
    const segment = columnValues<string>(v3Run.topology.segments, "name")[3];
    await show({
      data: v3,
      references: [references[0]],
      view: { selection: { kind: "segment", name: segment }, panels: [], panelsOpen: true },
    });
    expect(referenceSeries("a second later")).toEqual([
      `segment:${segment}/force`,
      `segment:${segment}/stretch`,
    ]);
  });

  it("drops a hidden reference the host does not give, with a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await show({ data: v3, references, initialView: { hiddenReferences: ["gone", "half speed"] } });
    expect(warn.mock.calls.map(([message]) => String(message)).join()).toContain("reference gone");
    expect(find('[title="show half speed"]')).not.toBeNull();
  });

  it("tells the host of a reference it cannot draw, and draws the others", async () => {
    const errors: string[] = [];
    await show({
      data: v3,
      references: [
        { name: "broken", path: { times: [0, 1], positions: [0, 0, 0] } },
        references[1],
      ],
      onError: (error) => errors.push(error.message),
    });
    expect(errors).toEqual([
      "reference broken has 2 times and 3 position values, but needs three values per time",
    ]);
    expect(find('[title="hide half speed"]')).not.toBeNull();
  });
});
