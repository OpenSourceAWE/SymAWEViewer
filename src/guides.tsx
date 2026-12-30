import { useMemo } from "react";
import { Line } from "@react-three/drei";
import { threePoint, type ViewPoint } from "./view";

/** A line of the host's in the world view, such as the path a kite is to fly. */
export interface Guide {
  points: ViewPoint[];
  /** A CSS colour. */
  colour: string;
  /** [px] */
  width: number;
  /** The length of its dashes and of the gaps between them [m]; left out for a line without gaps. */
  dash?: number;
}

function GuideLine({ points, colour, width, dash }: Guide) {
  const drawn = useMemo(() => points.map(threePoint), [points]);
  return (
    <Line
      points={drawn}
      color={colour}
      lineWidth={width}
      dashed={dash !== undefined}
      dashSize={dash}
      gapSize={dash}
    />
  );
}

/** The `guides` of the host, each drawn where it has a length. */
export function Guides({ guides }: { guides: Guide[] }) {
  return guides.map((guide, index) => guide.points.length > 1 && <GuideLine key={index} {...guide} />);
}
