import * as THREE from "three";
import type { InflatedWing, StructureColours } from "./generated/settings";
import type { Frame, Run } from "./run";
import { columnValues, pointIndexOf } from "./topology";

/** Triangles with a colour at each corner, both flat, three values a corner. */
export interface ColouredTriangles {
  positions: Float32Array;
  colors: Float32Array;
}

/** Steps along the span between two stations, along the chord, and around a tube. */
const SPAN_STEPS = 5;
const CHORD_STEPS = 8;
const AROUND = 10;

/** The width of a strut's end at the trailing edge, over that at the leading edge. */
const STRUT_END = 0.3;

/** The width of the leading edge's very ends, over that at the outermost stations. */
const ROUNDED_END = 0.5;

/** The share of its colour that a surface facing away from the light keeps. */
const IN_SHADE = 0.68;

/** Where the light comes from, in the simulation frame. */
const LIGHT = new THREE.Vector3(-0.45, 0.3, 0.84).normalize();

/** The points of a station by row: at its leading and its trailing edge. */
interface Station {
  leading: number;
  trailing: number;
}

/** The stations of each wing with two or more, by the wing's name, in the order of the structure. */
function wingStations(run: Run): [string, Station[]][] {
  const { spanwise_stations: table } = run.topology;
  const wings = columnValues<string>(table, "wing");
  const stations = new Map<string, Station[]>();
  columnValues<string[]>(table, "points").forEach((points, i) => {
    const [leading, trailing] = points.map((name) => pointIndexOf(run, name, "spanwise station"));
    stations.set(wings[i], [...(stations.get(wings[i]) ?? []), { leading, trailing }]);
  });
  return [...stations].filter(([, members]) => members.length > 1);
}

/** The rows of the points and segments of `run`, without those of its stations and between them where `inflated`. */
export function partsBeside(run: Run, inflated: boolean): { points: number[]; segments: number[] } {
  const { points, segments } = run.topology;
  const members = new Set(
    inflated
      ? wingStations(run).flatMap(([, all]) => all.flatMap((station) => Object.values(station)))
      : [],
  );
  const ends = columnValues<string[]>(segments, "points");
  return {
    points: [...points.data.keys()].filter((row) => !members.has(row)),
    segments: [...segments.data.keys()].filter(
      (row) => !ends[row].every((name) => members.has(pointIndexOf(run, name, "segment"))),
    ),
  };
}

/** The row and place of each corner of a cell's two triangles, from the cell's first point. */
const CORNERS = [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]];

/** Collects triangles, each side of a surface shaded by how it faces the light. */
class Triangles {
  private readonly surfaces: { grid: THREE.Vector3[][]; color: THREE.Color }[] = [];

  /** Add the surface through a `grid` of rows of points as many each, in `color`. */
  add(grid: THREE.Vector3[][], color: THREE.Color) {
    this.surfaces.push({ grid, color });
  }

  get coloured(): ColouredTriangles {
    const size = this.surfaces.reduce(
      (sum, { grid }) => sum + (grid.length - 1) * (grid[0].length - 1) * CORNERS.length * 3,
      0,
    );
    const positions = new Float32Array(size);
    const colors = new Float32Array(size);
    let filled = 0;
    for (const { grid, color } of this.surfaces) {
      const shades = grid.map((_, i) => rowShades(grid, i));
      for (let i = 0; i + 1 < grid.length; i++) {
        for (let j = 0; j + 1 < grid[i].length; j++) {
          for (let corner = 0; corner < CORNERS.length; corner++) {
            const row = i + CORNERS[corner][0];
            const place = j + CORNERS[corner][1];
            const point = grid[row][place];
            const shade = shades[row][place];
            positions[filled] = point.x;
            positions[filled + 1] = point.y;
            positions[filled + 2] = point.z;
            colors[filled] = color.r * shade;
            colors[filled + 1] = color.g * shade;
            colors[filled + 2] = color.b * shade;
            filled += 3;
          }
        }
      }
    }
    return { positions, colors };
  }
}

/** How bright the surface through `grid` is at each place of row `i`, whose front its order gives. */
function rowShades(grid: THREE.Vector3[][], i: number): Float64Array {
  const row = grid[i];
  const [before, after] = [grid[i - 1] ?? row, grid[i + 1] ?? row];
  const end = row.length - 1;
  // The last point of a ring is its first again.
  const closed = row[0].distanceToSquared(row[end]) < 1e-12;
  const [along, across] = [new THREE.Vector3(), new THREE.Vector3()];
  const shades = new Float64Array(row.length);
  for (let j = 0; j <= end; j++) {
    const next = row[j < end ? j + 1 : closed ? 1 : j];
    const last = row[j > 0 ? j - 1 : closed ? end - 1 : j];
    along.subVectors(after[j], before[j]);
    const facing = along.cross(across.subVectors(next, last)).normalize().dot(LIGHT);
    shades[j] = IN_SHADE + (1 - IN_SHADE) * Math.max(0, facing);
  }
  return shades;
}

/** The rings around a `centre` line, of the radius at each of its points, seen from outside. */
function tubeGrid(centre: THREE.Vector3[], radii: number[]): THREE.Vector3[][] {
  const tangents = centre.map((_, i) =>
    new THREE.Vector3()
      .subVectors(centre[Math.min(i + 1, centre.length - 1)], centre[Math.max(i - 1, 0)])
      .normalize(),
  );
  const start = Math.abs(tangents[0].x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  let side = start;
  return centre.map((point, i) => {
    side = side.clone().addScaledVector(tangents[i], -side.dot(tangents[i])).normalize();
    const other = new THREE.Vector3().crossVectors(tangents[i], side);
    return Array.from({ length: AROUND + 1 }, (_, j) => {
      const angle = (-2 * Math.PI * j) / AROUND;
      return point
        .clone()
        .addScaledVector(side, radii[i] * Math.cos(angle))
        .addScaledVector(other, radii[i] * Math.sin(angle));
    });
  });
}

/** How high an airfoil's camber line is at `share` of the chord, over its highest. */
function arch(share: number): number {
  const highest = 0.35;
  const away = share < highest ? 1 - share / highest : (share - highest) / (1 - highest);
  return 1 - away * away;
}

/**
 * The wings of `run` in `frame` as inflated ones: a tube along the leading edge and one along
 * each station's chord, as thick as `look` gives them over the chord there, and a canopy over
 * them that arches between, with the wing of each of its triangles.
 */
export function inflatedWing(
  run: Run,
  frame: Frame,
  colours: Pick<StructureColours, "tube" | "canopy">,
  look: NonNullable<InflatedWing>,
): { tubes: ColouredTriangles; canopy: ColouredTriangles; wings: string[] } {
  const [tube, canopy, tips] = [colours.tube, colours.canopy, look.tips ?? colours.canopy].map(
    (hex) => new THREE.Color(hex),
  );
  const [tubes, faces] = [new Triangles(), new Triangles()];
  const at = (row: number) => new THREE.Vector3(frame.x[row], frame.y[row], frame.z[row]);
  const middle = frame.x.reduce((sum, _, row) => sum.add(at(row)), new THREE.Vector3());
  middle.divideScalar(frame.x.length);

  const wings = wingStations(run).flatMap(([name, stations]) => {
    const bays = stations.length - 1;
    const curve = (edge: keyof Station) =>
      new THREE.CatmullRomCurve3(stations.map((station) => at(station[edge])), false, "centripetal");
    const [leading, trailing] = [curve("leading"), curve("trailing")];
    /** The chord `along` stations from the first one, and the way up from it, off the lines. */
    const sectionAt = (along: number) => {
      const front = leading.getPoint(along / bays);
      const chord = trailing.getPoint(along / bays).sub(front);
      const up = leading.getTangent(along / bays).cross(chord).normalize();
      return { front, chord, length: chord.length(), up };
    };
    const centre = sectionAt(bays / 2);
    const upwards = Math.sign(centre.up.dot(centre.front.clone().sub(middle)));
    /** A point `share` along a chord, on the canopy where `under` is 0 and else that far below it. */
    const surface = ({ front, chord, length, up }: ReturnType<typeof sectionAt>, share: number, under = 0) => {
      const onTube = (look.leading_edge / 2) * (1 - share) ** 2;
      const height = (look.camber * arch(share) + onTube) * length - under;
      return front.clone().addScaledVector(chord, share).addScaledVector(up, upwards * height);
    };
    const chordwise = Array.from({ length: CHORD_STEPS + 1 }, (_, step) => step / CHORD_STEPS);

    const spanwise = Array.from({ length: bays * SPAN_STEPS + 1 }, (_, step) => sectionAt(step / SPAN_STEPS));
    const radii = spanwise.map(({ length }, i) => {
      const end = i === 0 || i === spanwise.length - 1;
      return (look.leading_edge / 2) * length * (end ? ROUNDED_END : 1);
    });
    tubes.add(tubeGrid(spanwise.map(({ front }) => front), radii), tube);
    stations.forEach((_, i) => {
      const section = spanwise[i * SPAN_STEPS];
      const radius = chordwise.map((share) => (look.strut / 2) * section.length * (1 - (1 - STRUT_END) * share));
      tubes.add(tubeGrid(chordwise.map((share, j) => surface(section, share, radius[j])), radius), tube);
    });
    for (let bay = 0; bay < bays; bay++) {
      const sections = spanwise.slice(bay * SPAN_STEPS, (bay + 1) * SPAN_STEPS + 1);
      const grid = sections.map((section) => chordwise.map((share) => surface(section, share)));
      // seen from above, where the light is
      faces.add(upwards > 0 ? grid : grid.reverse(), bay === 0 || bay === bays - 1 ? tips : canopy);
    }
    return Array<string>(bays * SPAN_STEPS * CHORD_STEPS * 2).fill(name);
  });
  return { tubes: tubes.coloured, canopy: faces.coloured, wings };
}
