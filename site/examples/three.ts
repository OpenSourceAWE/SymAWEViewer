import * as THREE from "three";
import { mount, type SymAWEViewerProps } from "@symawe/viewer/standalone";

// The host's own three.js scene, in the left half of the page.
const scene = new THREE.Scene();
scene.add(new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.3), new THREE.MeshNormalMaterial()));
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 0, 6);
const renderer = new THREE.WebGLRenderer({ antialias: true });
document.getElementById("scene")!.append(renderer.domElement);

function resize() {
  const parent = renderer.domElement.parentElement!;
  renderer.setSize(parent.clientWidth, parent.clientHeight);
  camera.aspect = parent.clientWidth / parent.clientHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
renderer.setAnimationLoop((time) => {
  scene.rotation.y = time / 2000;
  renderer.render(scene, camera);
});

// The viewer in the right half: it brings its own canvas, camera and controls.
const propsFor = (run: string): SymAWEViewerProps => ({
  src: `../runs/${run}.arrow`,
  settings: "dark",
  onError: (error) => console.error(error),
});
const viewer = mount(document.getElementById("viewer")!, propsFor("v3_beam_structure"));

document.getElementById("other-run")!.addEventListener("click", () =>
  viewer.update(propsFor("v3_psm_structure")),
);
