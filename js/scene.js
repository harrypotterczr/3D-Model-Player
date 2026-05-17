import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const state = { isLightOn: true, activeCamera: null };

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xeeeeee);
const lightOnColor = new THREE.Color(0xeeeeee);
const lightOffColor = new THREE.Color(0x000000);

const perspectiveCamera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 10000);
const orthographicCamera = new THREE.OrthographicCamera(
  window.innerWidth / -2, window.innerWidth / 2,
  window.innerHeight / 2, window.innerHeight / -2, 0.1, 10000
);
state.activeCamera = perspectiveCamera;

const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(state.activeCamera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.touchAction = 'none';

const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
hemiLight.position.set(0, 20, 0);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
keyLight.position.set(10, 10, 10);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xffffff, 0.5);
fillLight.position.set(-10, 5, -5);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 0.7);
rimLight.position.set(0, 5, -10);
scene.add(rimLight);

const allLights = [hemiLight, keyLight, fillLight, rimLight];
const modelGroup = new THREE.Group();
scene.add(modelGroup);
const clock = new THREE.Clock();

// 生成环境贴图用于 PBR 材质反射
let envMap = null;
function generateEnvMap() {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  // 用一个简单的渐变环境场景
  const envScene = new THREE.Scene();
  const envLight1 = new THREE.DirectionalLight(0xffffff, 2.0);
  envLight1.position.set(5, 10, 7);
  envScene.add(envLight1);
  const envLight2 = new THREE.DirectionalLight(0xddeeff, 1.0);
  envLight2.position.set(-7, 3, -5);
  envScene.add(envLight2);
  const envLight3 = new THREE.HemisphereLight(0xffffff, 0x444444, 1.5);
  envScene.add(envLight3);
  envMap = pmremGenerator.fromScene(envScene).texture;
  pmremGenerator.dispose();
  envScene.clear();
  console.log('✅ 环境贴图已生成');
}
generateEnvMap();

export function getEnvMap() { return envMap; }

export function getActiveCamera() { return state.activeCamera; }
export function setIsLightOn(val) { state.isLightOn = val; }
export function getIsLightOn() { return state.isLightOn; }
export function setActiveCamera(cam) {
  state.activeCamera = cam;
  controls.object = cam;
  controls.update();
}

export {
  scene, renderer, perspectiveCamera, orthographicCamera,
  controls, modelGroup, clock, lightOnColor, lightOffColor,
  keyLight, fillLight, rimLight, allLights,
};
