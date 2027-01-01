import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { GridMaterial, roundPoints, TrailMaterial } from "../src/materials";
import { DEFAULT_SETTINGS } from "../src/settings";

/** The shaders three.js compiles for a `material` of points. */
function compiled(material: THREE.PointsMaterial) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.points;
  const shader = { vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
}

describe("roundPoints", () => {
  it("cuts each point to a disc, its size limited in metres only where asked", () => {
    const limited = compiled(roundPoints({ color: "#505880", size: 4, largest: 0.2 }));
    const free = compiled(roundPoints({ color: "#505880", size: 4 }));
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

describe("GridMaterial", () => {
  const { grid } = DEFAULT_SETTINGS.theme.scene;
  const values = (material: THREE.ShaderMaterial) =>
    Object.fromEntries(Object.entries(material.uniforms).map(([name, { value }]) => [name, value]));

  it("takes both spacings, colours and the fade from the theme, whatever the spacings are", () => {
    expect(values(new GridMaterial({ ...grid, cell_size: 30, section_size: 100 }))).toMatchObject({
      cellSize: 30,
      cellColour: new THREE.Color(grid.cell_colour).convertLinearToSRGB(),
      sectionSize: 100,
      sectionColour: new THREE.Color(grid.section_colour).convertLinearToSRGB(),
      sectionOpacity: grid.section_opacity,
      fade: grid.fade,
    });
    expect(values(new GridMaterial({ ...grid, fade: null })).fade).toBe(0);
  });

  it("fades the lines out with distance from the camera, unless fade is 0", () => {
    const { vertexShader, fragmentShader } = new GridMaterial(grid);
    expect(vertexShader).toContain("vSeen = mvPosition.xyz;");
    expect(fragmentShader).toContain(
      "if (fade > 0.0) gl_FragColor.a *= 1.0 - smoothstep(0.0, fade, length(vSeen));",
    );
  });

  it("is seen from both sides in one pass, and hides nothing behind it", () => {
    expect(new GridMaterial(grid)).toMatchObject({
      side: THREE.DoubleSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: false,
    });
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
