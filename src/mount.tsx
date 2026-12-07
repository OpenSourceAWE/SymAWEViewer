import { createRoot } from "react-dom/client";
import { SymAWEViewer, type SymAWEViewerProps } from "./SymAWEViewer";

/** A viewer `mount` placed in an element. */
export interface MountedViewer {
  /** Replaces the viewer's props; a changed `src` or `data` loads that run. */
  update(props: SymAWEViewerProps): void;
  /** Removes the viewer and frees its canvas. */
  unmount(): void;
}

/**
 * Draws a SymAWEViewer into `element`, for hosts that are not React. It fills
 * the element, so give the element a size.
 */
export function mount(element: Element, props: SymAWEViewerProps): MountedViewer {
  const root = createRoot(element);
  const render = (next: SymAWEViewerProps) => root.render(<SymAWEViewer {...next} />);
  render(props);
  return { update: render, unmount: () => root.unmount() };
}
