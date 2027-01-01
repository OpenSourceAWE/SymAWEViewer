import { themeFont } from "./chrome";
import { PANEL_FIGURES, tickLabels, valueFormat, type ValueFormat } from "./format";
import type { VideoSize } from "./flightVideo";
import { displayUnit, quantityLabel, type Quantity } from "./quantities";
import { readoutLines, type ReadoutSource } from "./Readout";
import type { Theme } from "./settings";
import {
  DIGIT_WIDTH,
  fittingSize,
  LABEL_GAP,
  MARGIN,
  niceTicks,
  overlaidWithin,
  plotScales,
  rangesWithin,
  seriesColor,
  seriesPath,
  timeLabel,
  valueAxis,
  type PanelReference,
} from "./TimePanel";

/** Where a caption stands and the most room it takes, over a video's width and height, and its size over the shorter. */
const CAPTION = { left: 0.05, down: 0.1, widest: 0.9, size: 0.036 };

/** The size of the flight's numbers over a video's shorter side, and the height of a line over that size. */
const NUMBERS = { size: 0.03, line: 1.6 };

/** How many pixels of a video a pixel of a panel takes. */
export const PANEL_SCALE = 2.4;

/** The height of a panel and of the line its values stand on [panel px]. */
const PANEL = { height: 136, readout: 24 };

/** The space between a panel's edge and what it holds [panel px]. */
export const PADDING = 8;

/** The narrowest a panel is drawn [video px]. */
const NARROWEST = 540;

/** The most of a video's height that its panels take. */
const MOST_PANELS = 0.55;

/** One 2D panel of a video. */
export interface FilmPanel {
  /** The names of its quantities. */
  label: string;
  quantities: Quantity[];
  references: PanelReference[];
}

/** What is written and drawn over and under the scene of a video. */
export interface OverlayContent extends ReadoutSource {
  theme: Theme;
  /** The line at the top; null for none. */
  caption: string | null;
  /** Whether the flight's numbers stand under it. */
  numbers: boolean;
  panels: FilmPanel[];
  /** Times marked on every panel. */
  marks: number[];
  /** The first and last frame the video shows, which the panels span. */
  frames: [number, number];
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the padding leaves of a panel's `side` [video px], in panel px. */
const within = (side: number) => side / PANEL_SCALE - 2 * PADDING;

/** Where each of `count` panels stands at the foot of a picture of `size`, each row filled. */
export function panelBoxes(count: number, { width, height }: VideoSize): Box[] {
  const rows = Math.ceil(count / Math.floor(width / NARROWEST));
  const high = Math.min(PANEL.height * PANEL_SCALE, (height * MOST_PANELS) / rows);
  const top = Math.round(height - rows * high);
  return Array.from({ length: count }, (_, panel) => {
    const row = Math.floor((panel * rows) / count);
    const first = Math.ceil((row * count) / rows);
    const across = Math.ceil(((row + 1) * count) / rows) - first;
    const wide = width / across;
    return { x: (panel - first) * wide, y: top + row * high, width: wide, height: high };
  });
}

/** A value of a panel: how it is written, on what colour, and where. */
interface Badge {
  quantity: Quantity;
  format: ValueFormat;
  colour: string;
  left: number;
  width: number;
}

/** Draws one `panel` of `content` in `box`. */
class PanelDrawing {
  private readonly quantities: Quantity[];
  private readonly badges: Badge[];
  private readonly references: ReturnType<typeof overlaidWithin>;
  private readonly start: number;
  private readonly end: number;
  private readonly valueTicks: number[];
  private readonly scales: ReturnType<typeof plotScales>;
  private readonly width: number;
  private readonly height: number;

  constructor(
    panel: FilmPanel,
    private readonly box: Box,
    private readonly content: OverlayContent,
  ) {
    const { theme, times, frames } = content;
    const [first, last] = frames;
    const shown = displayUnit([...panel.quantities, ...panel.references.flatMap(({ quantities }) => quantities)]);
    this.quantities = panel.quantities.map(shown);
    this.start = times[first];
    this.end = last > first ? times[last] : this.start + 1;
    this.references = overlaidWithin(panel.references, this.start, this.end, shown);
    this.width = within(box.width);
    this.height = within(box.height);
    const lines = [{ quantities: this.quantities, frames }, ...this.references];
    const { range, ticks } = valueAxis(this.quantities, lines.flatMap(rangesWithin));
    this.valueTicks = ticks;
    this.scales = plotScales(this.width, [this.start, this.end], range, this.height - PANEL.readout);

    const slot = (this.width + MARGIN.right) / this.quantities.length;
    this.badges = this.quantities.map((quantity, line) => {
      const format = valueFormat(quantity.range, PANEL_FIGURES);
      const width = (format.width + 1) * theme.font.size * DIGIT_WIDTH;
      const left = (line + 1) * slot - MARGIN.right - width;
      const colour = this.quantities.length > 1 ? seriesColor(theme, line) : theme.text.ink;
      return { quantity, format, colour, left, width };
    });
  }

  /** Calls `paint` with the origin of `picture` within the panel's padding and its pixels the panel's. */
  private inPlace(picture: CanvasRenderingContext2D, paint: () => void) {
    picture.save();
    picture.translate(this.box.x, this.box.y);
    picture.scale(PANEL_SCALE, PANEL_SCALE);
    picture.translate(PADDING, PADDING);
    paint();
    picture.restore();
  }

  /** Draws what stays put: the card, the names, the axes and the lines. */
  drawStill(picture: CanvasRenderingContext2D) {
    this.inPlace(picture, () => {
      this.drawCard(picture);
      this.drawNames(picture);
      picture.translate(0, PANEL.readout);
      this.drawAxes(picture);
      this.drawLines(picture);
    });
  }

  /** Draws what moves: the time cursor and the values at `frame`. */
  drawAt(picture: CanvasRenderingContext2D, frame: number) {
    const { times, theme } = this.content;
    this.inPlace(picture, () => {
      this.drawValues(picture, frame);
      picture.translate(0, PANEL.readout);
      const { x, y } = this.scales;
      const at = x(times[frame]);
      picture.fillStyle = theme.text.accent;
      picture.fillRect(at - 1, MARGIN.top, 2, this.bottom - MARGIN.top);
      for (const { values } of this.quantities) {
        if (!Number.isFinite(values[frame])) continue;
        picture.beginPath();
        picture.arc(at, y(values[frame]), 4.5, 0, 2 * Math.PI);
        picture.fill();
      }
    });
  }

  /** Where the time axis stands under the plot's top [panel px]. */
  private get bottom(): number {
    return this.height - PANEL.readout - MARGIN.bottom;
  }

  private drawCard(picture: CanvasRenderingContext2D) {
    const { plots, surface } = this.content.theme;
    if (!plots.fill) return;
    const edge = surface.border_width - PADDING;
    picture.beginPath();
    picture.roundRect(edge, edge, this.width - 2 * edge, this.height - 2 * edge, surface.card_radius);
    picture.fillStyle = plots.fill;
    picture.fill();
    if (surface.border_width === 0) return;
    picture.strokeStyle = surface.border;
    picture.lineWidth = surface.border_width;
    picture.stroke();
  }

  private drawNames(picture: CanvasRenderingContext2D) {
    const { theme } = this.content;
    picture.font = themeFont(theme);
    picture.fillStyle = theme.text.ink;
    picture.textAlign = "left";
    this.badges.forEach(({ quantity, left }, line) => {
      const before = this.badges[line - 1];
      const from = before ? before.left + before.width + MARGIN.right : 0;
      const name = quantityLabel(quantity);
      const shown = theme.font.label_case === "upper" ? name.toUpperCase() : name;
      picture.fillText(`${shown} [${quantity.unit}]`, from, PANEL.readout * 0.7, left - from - LABEL_GAP);
    });
  }

  private drawValues(picture: CanvasRenderingContext2D, frame: number) {
    const { plots, surface, font } = this.content.theme;
    picture.font = themeFont(this.content.theme);
    picture.textAlign = "right";
    for (const { quantity, format, colour, left, width } of this.badges) {
      picture.fillStyle = colour;
      picture.beginPath();
      picture.roundRect(left, PANEL.readout * 0.7 - font.size * 1.05, width, font.size * 1.45, surface.radius / 2);
      picture.fill();
      picture.fillStyle = plots.fill ?? surface.strip;
      const right = left + width - (font.size * DIGIT_WIDTH) / 2;
      picture.fillText(format.write(quantity.values[frame]), right, PANEL.readout * 0.7);
    }
  }

  private drawAxes(picture: CanvasRenderingContext2D) {
    const { theme, timed } = this.content;
    const { x, y } = this.scales;
    const right = this.width - MARGIN.right;
    const size = theme.font.size * 0.85;
    const foot = this.bottom + MARGIN.bottom - 5;
    const timeTicks = niceTicks(this.start, this.end, 4);
    picture.strokeStyle = picture.fillStyle = theme.text.muted;
    picture.lineWidth = 1;
    picture.stroke(new Path2D(`M${MARGIN.left} ${MARGIN.top}V${this.bottom}H${right}`));
    picture.globalAlpha = 0.25;
    for (const tick of this.valueTicks) picture.stroke(new Path2D(`M${MARGIN.left} ${y(tick)}H${right}`));
    for (const tick of timeTicks) picture.stroke(new Path2D(`M${x(tick)} ${MARGIN.top}V${this.bottom}`));
    picture.globalAlpha = 1;

    picture.textAlign = "right";
    tickLabels(this.valueTicks).forEach((label, i) => {
      picture.font = `${fittingSize(label, size)}px ${theme.font.family}`;
      picture.fillText(label, MARGIN.left - LABEL_GAP, y(this.valueTicks[i]) + 3);
    });
    picture.font = `${size}px ${theme.font.family}`;
    picture.fillText(timeLabel(timed), MARGIN.left - size, foot);
    picture.textAlign = "center";
    tickLabels(timeTicks).forEach((label, i) => picture.fillText(label, x(timeTicks[i]), foot));
  }

  private drawLines(picture: CanvasRenderingContext2D) {
    const { theme, times, frames, marks } = this.content;
    const { x } = this.scales;
    picture.globalAlpha = 0.6;
    for (const mark of marks) {
      if (mark < this.start || mark > this.end) continue;
      picture.stroke(new Path2D(`M${x(mark)} ${MARGIN.top}V${this.bottom}`));
    }
    picture.globalAlpha = 1;
    picture.lineWidth = theme.plots.line_width;
    picture.lineJoin = "round";
    picture.setLineDash([4, 3]);
    for (const { quantities, times: own, frames: spanned, colour } of this.references) {
      for (const quantity of quantities) this.drawLine(picture, quantity, own, spanned, colour);
    }
    picture.setLineDash([]);
    this.quantities.forEach((quantity, line) =>
      this.drawLine(picture, quantity, times, frames, seriesColor(theme, line)),
    );
  }

  private drawLine(
    picture: CanvasRenderingContext2D,
    { values, periodic }: Quantity,
    times: Float64Array,
    [first, last]: [number, number],
    colour: string,
  ) {
    const { x, y } = this.scales;
    picture.strokeStyle = colour;
    picture.stroke(
      new Path2D(seriesPath(values.subarray(first, last + 1), times.subarray(first, last + 1), x, y, periodic)),
    );
  }
}

/**
 * What a video of `size` shows beside the 3D scene: the caption and the flight's numbers over it
 * and the 2D panels under it. What stays put is drawn once.
 */
export class Overlay {
  /** The part of the picture, from its top down, that the scene fills. */
  readonly scene: VideoSize;
  private readonly panels: PanelDrawing[];
  private readonly still: HTMLCanvasElement | null;

  constructor(
    private readonly content: OverlayContent,
    readonly size: VideoSize,
  ) {
    const boxes = panelBoxes(content.panels.length, size);
    this.scene = { width: size.width, height: boxes[0]?.y ?? size.height };
    this.panels = content.panels.map((panel, i) => new PanelDrawing(panel, boxes[i], content));
    this.still = boxes.length > 0 ? this.drawnStill() : null;
  }

  /** The panels without what moves, on a canvas as large as they are together. */
  private drawnStill(): HTMLCanvasElement {
    const { width, height } = this.size;
    const top = this.scene.height;
    const canvas = Object.assign(document.createElement("canvas"), { width, height: height - top });
    const picture = canvas.getContext("2d")!;
    picture.fillStyle = this.content.theme.surface.strip;
    picture.fillRect(0, 0, width, height - top);
    picture.translate(0, -top);
    for (const panel of this.panels) panel.drawStill(picture);
    return canvas;
  }

  /** Draws all of it at `frame` on a picture of the video's size. */
  draw(picture: CanvasRenderingContext2D, frame: number) {
    picture.textAlign = "left";
    this.drawWords(picture, frame);
    if (!this.still) return;
    picture.drawImage(this.still, 0, this.scene.height);
    for (const panel of this.panels) panel.drawAt(picture, frame);
  }

  /** Writes the caption and under it the flight's numbers, in the theme's font. */
  private drawWords(picture: CanvasRenderingContext2D, frame: number) {
    const { caption, numbers, theme } = this.content;
    const { width, height } = this.size;
    const { font, text } = theme;
    const shorter = Math.min(width, height);
    const left = width * CAPTION.left;
    const top = height * CAPTION.down;
    if (caption) {
      picture.font = `600 ${shorter * CAPTION.size}px ${font.family}`;
      picture.fillStyle = text.ink;
      picture.fillText(caption, left, top, width * CAPTION.widest);
    }
    if (!numbers) return;
    const size = shorter * NUMBERS.size;
    const lines = readoutLines(this.content, frame);
    picture.font = `${size}px ${font.family}`;
    const values = left + size + Math.max(...lines.map(({ label }) => picture.measureText(label).width));
    lines.forEach(({ label, unit, value }, line) => {
      const down = top + (line + (caption ? 1 : 0)) * size * NUMBERS.line;
      picture.fillStyle = text.muted;
      picture.fillText(label, left, down);
      picture.fillStyle = text.ink;
      picture.fillText(`${value} ${unit}`, values, down);
    });
  }
}
