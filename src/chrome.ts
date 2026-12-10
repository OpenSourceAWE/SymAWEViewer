import type { CSSProperties } from "react";
import type { Theme } from "./settings";

/** The theme's font at `scale` times its size and `lineHeight`, as a CSS `font`. */
export function themeFont(theme: Theme, scale = 1, lineHeight = 1.5): string {
  return `${theme.font.size * scale}px/${lineHeight} ${theme.font.family}`;
}

/** The theme's outline of boxes, buttons and panels, as a CSS `border`. */
export function themeBorder(theme: Theme): string {
  return `${theme.surface.border_width}px solid ${theme.surface.border}`;
}

/** A box over the scene: the theme's fill, outline and corners, around its muted text. */
export function boxStyle(theme: Theme): CSSProperties {
  const { fill, opacity, radius } = theme.surface;
  return {
    padding: "0.4rem 0.6rem",
    borderRadius: radius,
    border: themeBorder(theme),
    background: `color-mix(in srgb, ${fill} ${opacity * 100}%, transparent)`,
    color: theme.text.muted,
    font: themeFont(theme),
  };
}

/**
 * A button in the theme's outline: filled in ink while `on`, else in the box fill; greyed
 * out unless `enabled`.
 */
export function buttonStyle(theme: Theme, on = false, enabled = true): CSSProperties {
  const { ink } = theme.text;
  const { fill, radius } = theme.surface;
  return {
    background: on ? ink : fill,
    color: on ? fill : ink,
    border: themeBorder(theme),
    borderRadius: radius,
    padding: "0.1rem 0.6rem",
    cursor: enabled ? "pointer" : "default",
    opacity: enabled ? 1 : 0.5,
    font: "inherit",
    whiteSpace: "nowrap",
  };
}

/** A drop-down list outlined as a button. */
export function selectStyle(theme: Theme): CSSProperties {
  return { ...buttonStyle(theme), padding: "0.1rem 0.3rem" };
}

/** A borderless button in the text colour around it, such as a close × or a link. */
export const plainButton: CSSProperties = {
  background: "none",
  border: 0,
  padding: 0,
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
};
