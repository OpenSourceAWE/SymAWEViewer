import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { fadingLines, roundPoints } from "../src/materials";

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
