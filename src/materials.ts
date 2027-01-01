import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import type { GridTheme } from "./settings";

/** How a structure's points look. */
export interface PointLook {
  color: string;
  /** Diameter on screen [px]. */
  size: number;
  /** The diameter in the scene [m] a point is never drawn larger than. */
  largest?: number;
  /** Whether what lies in front hides it. */
  hidden?: boolean;
}

/** Round points, `size` px across but never wider than `largest` m in the scene. */
export function roundPoints({ color, size, largest, hidden = true }: PointLook) {
  const material = new THREE.PointsMaterial({
    color,
    size,
    sizeAttenuation: false,
    transparent: true,
    depthTest: hidden,
    visible: size > 0,
  });
  const share = largest === undefined ? undefined : (largest / size).toFixed(6);
  const limit =
    share &&
    `if (isPerspectiveMatrix(projectionMatrix))
      gl_PointSize *= min(1.0, ${share} * scale * projectionMatrix[1][1] / -mvPosition.z);`;
  // The square three.js draws is a pixel wider than the disc, whose edge fades over it.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vAcross;")
      .replace(
        "#include <logdepthbuf_vertex>",
        `${limit ?? ""}
        gl_PointSize += 1.0;
        vAcross = gl_PointSize;
        #include <logdepthbuf_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAcross;")
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        diffuseColor.a *= clamp(vAcross * (0.5 - length(gl_PointCoord - 0.5)), 0.0, 1.0);
        if (diffuseColor.a < 0.01) discard;`,
      );
  };
  material.customProgramCacheKey = () => `round points ${share}`;
  return material;
}

/** `color` as a shader writes it to the canvas, which takes sRGB. */
const onCanvas = (color: string) => new THREE.Color(color).convertLinearToSRGB();

/**
 * The lines of `grid` on a flat plane, through the multiples of its two spacings along the
 * plane's own x and y [m]: one pixel wide, seen from both sides, a bold line in place of a fine one.
 */
export class GridMaterial extends THREE.ShaderMaterial {
  constructor(grid: GridTheme) {
    super({
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        cellSize: { value: grid.cell_size },
        cellColour: { value: onCanvas(grid.cell_colour) },
        sectionSize: { value: grid.section_size },
        sectionColour: { value: onCanvas(grid.section_colour) },
        sectionOpacity: { value: grid.section_opacity },
        fade: { value: grid.fade ?? 0 },
      },
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        varying vec2 vOnPlane;
        varying vec3 vSeen;
        void main() {
          #include <begin_vertex>
          #include <project_vertex>
          #include <fog_vertex>
          vOnPlane = position.xy;
          vSeen = mvPosition.xyz;
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform float cellSize;
        uniform vec3 cellColour;
        uniform float sectionSize;
        uniform vec3 sectionColour;
        uniform float sectionOpacity;
        uniform float fade;
        varying vec2 vOnPlane;
        varying vec3 vSeen;

        // The share of a pixel, covering pixel [m] of the plane, under lines size [m] apart.
        float covered(float size, vec2 pixel) {
          vec2 toLine = abs(vOnPlane - size * round(vOnPlane / size)) / pixel;
          return max(1.0 - min(toLine.x, toLine.y), 0.0);
        }

        void main() {
          vec2 along = dFdx(vOnPlane);
          vec2 up = dFdy(vOnPlane);
          vec2 pixel = vec2(length(vec2(along.x, up.x)), length(vec2(along.y, up.y)));
          float section = covered(sectionSize, pixel);
          float cell = max(covered(cellSize, pixel) - section, 0.0);
          section *= sectionOpacity;
          float alpha = mix(cell, 1.0, section);
          if (alpha == 0.0) discard;
          gl_FragColor = vec4(mix(cellColour, sectionColour, section / alpha), alpha);
          if (fade > 0.0) gl_FragColor.a *= 1.0 - smoothstep(0.0, fade, length(vSeen));
          #include <fog_fragment>
        }`,
      fog: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
}

/** How strongly a trail is drawn along its length, counted in frames behind the kite. */
export interface TrailFade {
  /** How far back it is drawn at full strength. */
  full: number;
  /** How far back it has faded to `faded`. */
  faint: number;
  /** The share of its strength it keeps from there on. */
  faded: number;
}

/**
 * A line `width` px wide whose segment `i` runs from `behind + i` to `behind + i + 1` frames
 * behind the kite, drawn as strongly as `fade` says and not at all ahead of the kite. Where
 * such lines overlap only the first one drawn shows, in a canvas with a stencil buffer.
 */
export class TrailMaterial extends LineMaterial {
  constructor(look: { color: string; linewidth: number }) {
    super({
      ...look,
      transparent: true,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    });
    for (const name of ["behind", "full", "faint", "faded"]) this.uniforms[name] = { value: 0 };
    this.vertexShader = this.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float behind;\nvarying float vBehind;")
      .replace(
        "gl_Position = clip;",
        `vBehind = behind + float(gl_InstanceID) + (position.y < 0.5 ? 0.0 : 1.0);
        gl_Position = behind + float(gl_InstanceID) < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : clip;`,
      );
    this.fragmentShader = this.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float full;
        uniform float faint;
        uniform float faded;
        varying float vBehind;`,
      )
      .replace(
        "float alpha = opacity;",
        "float alpha = mix(1.0, faded, smoothstep(full, faint, vBehind));",
      );
  }

  /** Draws the line from `behind` frames behind the kite on, as strongly as `fade` says. */
  place(behind: number, fade: TrailFade) {
    for (const [name, value] of Object.entries({ behind, ...fade })) {
      this.uniforms[name].value = value;
    }
  }
}
