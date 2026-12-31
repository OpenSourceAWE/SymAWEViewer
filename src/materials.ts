import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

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

/** One pixel wide lines of `color` at `opacity`, faded out `fade` m from the camera if given. */
export function fadingLines(color: string, opacity: number, fade: number | null) {
  const material = new THREE.LineBasicMaterial({
    color,
    opacity,
    transparent: opacity < 1 || fade !== null,
  });
  if (fade === null) return material;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSeen;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nvSeen = mvPosition.xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSeen;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.a *= 1.0 - smoothstep(0.0, ${fade.toFixed(1)}, length(vSeen));`,
      );
  };
  material.customProgramCacheKey = () => `lines faded at ${fade}`;
  return material;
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
 * behind the kite, drawn as strongly as `fade` says and only from the kite on. Where such
 * lines overlap only the first one drawn shows, in a canvas with a stencil buffer.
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
        `vBehind = max(first + (position.y < 0.5 ? 0.0 : 1.0), 0.0);
        gl_Position = first <= -1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : clip;`,
      )
      .replace(
        "vec4 start = modelViewMatrix * vec4( instanceStart, 1.0 );",
        `float first = behind + float(gl_InstanceID);
        vec3 nearest = mix(instanceStart, instanceEnd, clamp(-first, 0.0, 1.0));
        vec4 start = modelViewMatrix * vec4( nearest, 1.0 );`,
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
