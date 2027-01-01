// @vitest-environment happy-dom
import { act } from "react";
import { expect, it, vi } from "vitest";
import * as THREE from "three";
import TestRenderer from "@react-three/test-renderer";
import { useThree, type RootState } from "@react-three/fiber";
import type { Guide } from "../src/guides";
import { CameraRig } from "../src/Scene";
import { SymAWEViewer } from "../src/SymAWEViewer";
import { orthographicZoom, type CameraView, type ViewerView } from "../src/view";
import { mountedViewer } from "./mounted";
import { growingV3Run } from "./fixtures";
import { drawn } from "./stubCanvas";

vi.mock("@react-three/fiber", async (original) =>
  (await import("./stubCanvas")).stubFiber(await original()),
);

const viewer = mountedViewer();

async function press(key: string, target: EventTarget = document.body) {
  await act(async () => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  await viewer.settle();
}

it("works the camera and the arrows by the letters printed on them, where the settings say so", async () => {
  const seen: ViewerView[] = [];
  const show = (shortcuts: boolean) =>
    viewer.show({ run: growingV3Run(5, true), settings: { controls: { shortcuts } }, onViewChange: (view) => seen.push(view) });
  await show(false);
  await press("f");
  expect(viewer.container().querySelector("kbd")).toBeNull();
  expect(seen.some(({ camera }) => camera.mode === "follow")).toBe(false);

  await viewer.remount();
  await show(true);
  const button = [...viewer.container().querySelectorAll("button")].find((each) => each.textContent === "follow kiteF");
  expect(button).toBeDefined();
  await press("f");
  expect(seen.at(-1)!.camera.mode).toBe("follow");
  await press("g");
  expect(seen.at(-1)!.camera.mode).toBe("free");
  await press("x", viewer.container().querySelector("input[type=checkbox]")!);
  expect(seen.at(-1)!.forces.aero).toBe(true);

  const field = document.body.appendChild(document.createElement("input"));
  await press("x", field);
  expect(seen.at(-1)!.forces.aero).toBe(true);
  field.remove();
});

it("leaves a letter typed in a focused list to the list", async () => {
  const seen: ViewerView[] = [];
  await viewer.show({
    run: growingV3Run(5, true),
    settings: { controls: { shortcuts: true } },
    onViewChange: (view) => seen.push(view),
  });
  await press("x", viewer.find("select")!);
  expect(seen).toEqual([]);
});

it("leaves Space to a focused checkbox, which takes no letters", async () => {
  const seen: ViewerView[] = [];
  await viewer.show({ run: growingV3Run(5, true), onViewChange: (view) => seen.push(view) });
  const space = () => new KeyboardEvent("keydown", { code: "Space", bubbles: true });
  await act(async () => viewer.find("input[type=checkbox]")!.dispatchEvent(space()));
  expect(seen).toEqual([]);
  await act(async () => document.body.dispatchEvent(space()));
  expect(seen).toHaveLength(1);
});

it("sends the letters only to the viewer last pressed on a page with two", async () => {
  const seen: string[] = [];
  const settings = { controls: { shortcuts: true } };
  const run = growingV3Run(5, true);
  await viewer.render(
    ["first", "second"].map((id) => (
      <div id={id} key={id}>
        <SymAWEViewer run={run} settings={settings} onViewChange={() => seen.push(id)} />
      </div>
    )),
  );
  await press("x");
  expect(seen).toEqual([]);
  const down = new PointerEvent("pointerdown", { bubbles: true });
  await act(async () => viewer.find('#second [aria-label="time"]')!.dispatchEvent(down));
  await press("x");
  expect(seen).toEqual(["second"]);
});

it("goes back to where the host put the camera when the whole flight is asked for", async () => {
  const camera = { mode: "free", position: [-100, 0, 40], target: [0, 0, 40] } as const;
  const seen: ViewerView[] = [];
  await viewer.show({
    run: growingV3Run(5, true),
    settings: { controls: { shortcuts: true } },
    initialView: { camera: camera as unknown as CameraView },
    onViewChange: (view) => seen.push(view),
  });
  await press("f");
  expect(seen.at(-1)!.camera.mode).toBe("follow");
  await press("g");
  expect(seen.at(-1)!.camera).toEqual(camera);
});

it("draws the lines of the host in the world view", async () => {
  const guides: Guide[] = [{ points: [[1, 2, 3], [4, 5, 6]], colour: "#ff0000", width: 2 }];
  const lines = () => {
    const found: THREE.Object3D[] = [];
    drawn.scene!.traverse((each) => (each as { isLine2?: boolean }).isLine2 && found.push(each));
    return found.length;
  };
  const run = growingV3Run(5, true);
  await viewer.show({ run });
  const before = lines();
  await viewer.show({ run, guides });
  expect(lines()).toBe(before + 1);
});

it("shows as much through an orthographic lens, and tells its zoom as a distance", async () => {
  let state!: RootState;
  const reports: CameraView[] = [];
  const Probe = () => ((state = useThree()), null);
  const camera: CameraView = { mode: "free", position: [-100, 0, 40], target: [0, 0, 40] };
  const renderer = await TestRenderer.create(
    <>
      <CameraRig camera={camera} kite={null} onCamera={(moved) => reports.push(moved)} />
      <Probe />
    </>,
    { orthographic: true, width: 1200, height: 800 } as never,
  );
  const lens = state.camera as THREE.OrthographicCamera;
  expect(lens.isOrthographicCamera).toBe(true);
  expect(lens.zoom).toBeCloseTo(orthographicZoom({ width: 1200, height: 800 }, 100), 6);
  await act(async () => {
    lens.zoom *= 2;
    (state.controls as unknown as THREE.EventDispatcher<{ change: object }>).dispatchEvent({ type: "change" });
  });
  expect(reports.at(-1)!.position[0]).toBeCloseTo(-50, 2);
  await renderer.unmount();
});
