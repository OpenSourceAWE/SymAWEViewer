import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { fadingLines, roundPoints, TrailMaterial } from "../src/materials";

/** The shaders three.js compiles for `material`, whose own sources are `name`'s. */
function compiled(material: THREE.Material, name: "points" | "basic") {
  const { vertexShader, fragmentShader } = THREE.ShaderLib[name];
  const shader = { vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
}

describe("roundPoints", () => {
  it("cuts each point to a disc, its size limited in metres only where asked", () => {
    const limited = compiled(roundPoints({ color: "#505880", size: 4, largest: 0.2 }), "points");
    const free = compiled(roundPoints({ color: "#505880", size: 4 }), "points");
    for (const { vertexShader, fragmentShader } of [limited, free]) {
      expect(vertexShader).toContain("vAcross = gl_PointSize;");
      expect(fragmentShader).toContain("length(gl_PointCoord - 0.5)");
    }
    expect(limited.vertexShader).toContain("min(1.0, 0.050000 * scale");
    expect(free.vertexShader).not.toContain("min(1.0");
  });

  it("draws nothing at size 0", () => {
    expect(roundPoints({ color: "#505880", size: 0 }).visible).toBe(false);
  });
});

describe("fadingLines", () => {
  it("fades the lines out with distance, or leaves them as they are", () => {
    const faded = compiled(fadingLines("#505880", 1, 900), "basic");
    expect(faded.vertexShader).toContain("vSeen = mvPosition.xyz;");
    expect(faded.fragmentShader).toContain("smoothstep(0.0, 900.0, length(vSeen))");
    expect(compiled(fadingLines("#505880", 1, null), "basic").fragmentShader).toBe(
      THREE.ShaderLib.basic.fragmentShader,
    );
  });
});

describe("TrailMaterial", () => {
  it("fades with the frames behind the kite, leaving out those ahead and drawing overlaps once", () => {
    const trail = new TrailMaterial({ color: "#e06d2a", linewidth: 2 });
    trail.place(-3, { full: 200, faint: 300, faded: 0.2 });
    const values = Object.entries(trail.uniforms).map(([name, { value }]) => [name, value]);
    expect(Object.fromEntries(values)).toMatchObject({ behind: -3, full: 200, faint: 300, faded: 0.2 });
    expect(trail.vertexShader).toContain("uniform float behind;");
    expect(trail.vertexShader).toContain("gl_Position = behind + float(gl_InstanceID) < 0.0");
    expect(trail.fragmentShader).toContain("varying float vBehind;");
    expect(trail.fragmentShader).toContain("mix(1.0, faded, smoothstep(full, faint, vBehind))");
    expect(trail).toMatchObject({ stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc });
  });
});
