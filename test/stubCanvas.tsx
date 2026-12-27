import { useEffect, useRef, type ReactNode, type Ref } from "react";
import type * as THREE from "three";
import type { RootState } from "@react-three/fiber";

/**
 * A canvas the viewer rendered: what it holds, when it draws, whether it is still mounted,
 * and its scene and three.js state once drawn.
 */
export interface StubCanvas {
  content: ReactNode;
  camera?: object;
  frameloop?: string;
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
  function Canvas({ ref, children, camera, frameloop, onDoubleClick }: {
    ref?: Ref<HTMLDivElement>;
    children: ReactNode;
    camera?: object;
    frameloop?: string;
    onDoubleClick?: () => void;
  }) {
    const canvas = useRef<StubCanvas>({ content: null, camera, frameloop, mounted: true });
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
    return <div ref={ref} data-canvas onDoubleClick={onDoubleClick} />;
  }
  return { ...fiber, Canvas };
}
