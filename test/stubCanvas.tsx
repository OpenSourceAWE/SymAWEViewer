import { useEffect, useRef, type ReactNode } from "react";
import type * as THREE from "three";
import type { RootState } from "@react-three/fiber";

/**
 * A canvas the viewer rendered: what it holds, whether it is still mounted, and its scene
 * and three.js state once drawn.
 */
export interface StubCanvas {
  content: ReactNode;
  camera?: object;
  mounted: boolean;
  scene?: THREE.Scene;
  state?: RootState;
}

/**
 * The canvases the viewer rendered, in the order they mounted, drawn by the test renderer
 * when a test settles, and the scene and three.js state of the first: the main view.
 */
export const drawn = {
  canvases: [] as StubCanvas[],
  scene: null as THREE.Scene | null,
  state: null as RootState | null,
};

/**
 * `fiber` with its `Canvas` holding its content for the test renderer to draw, for
 * `vi.mock("@react-three/fiber", ...)`, as no DOM test environment has WebGL.
 */
export function stubFiber(fiber: typeof import("@react-three/fiber")) {
  function Probe({ canvas }: { canvas: StubCanvas }) {
    canvas.state = fiber.useThree();
    return null;
  }

  /** A canvas holding its content for the test renderer to draw, and taking double-clicks. */
  function Canvas({ children, camera, onDoubleClick }: {
    children: ReactNode;
    camera?: object;
    onDoubleClick?: () => void;
  }) {
    const canvas = useRef<StubCanvas>({ content: null, camera, mounted: true });
    canvas.current.content = (
      <>
        {children}
        <Probe canvas={canvas.current} />
      </>
    );
    useEffect(() => {
      drawn.canvases.push(canvas.current);
      return () => {
        canvas.current.mounted = false;
      };
    }, []);
    return <div data-canvas onDoubleClick={onDoubleClick} />;
  }
  return { ...fiber, Canvas };
}
