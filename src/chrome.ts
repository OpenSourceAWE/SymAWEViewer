import type { CSSProperties } from "react";

/** Colours of the viewer's own text, grid and plots, drawn over its dark scene. */
export const CHROME = {
  background: "#07070b",
  ink: "#d7dae1",
  muted: "#9aa0ad",
  warning: "#e0a44a",
  grid: "#1b2030",
  gridSection: "#2b3348",
  cursor: "#f2f3f5",
};

/** Colours of the lines sharing one plot, in the order they are drawn. */
export const SERIES_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500"];

/** The viewer's text at `size` [px] and `lineHeight`, as a CSS `font`. */
export function monospace(size: number, lineHeight: number): string {
  return `${size}px/${lineHeight} ui-monospace, SFMono-Regular, Menlo, monospace`;
}

/** The colours of a box of text drawn over the scene. */
export interface BoxColours {
  background: string;
  ink: string;
  muted: string;
}

/** A box of the viewer's text in `colours`, its background `opacity` opaque. */
export function boxOverScene(colours: BoxColours, opacity: number): CSSProperties {
  return {
    padding: "0.4rem 0.6rem",
    borderRadius: 4,
    background: `color-mix(in srgb, ${colours.background} ${opacity * 100}%, transparent)`,
    color: colours.muted,
    font: monospace(12, 1.5),
  };
}
