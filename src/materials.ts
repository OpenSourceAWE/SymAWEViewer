import * as THREE from "three";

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
