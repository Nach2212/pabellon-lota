import * as THREE from 'three';
import { OrbitControls } from './libs/OrbitControls.js';
import { GLTFLoader } from './libs/GLTFLoader.js';

const MODEL = './modelo/pabellon.glb';
// El GLB trae escala 0.227 en el nodo raíz; 1/0.227 devuelve las unidades originales (supuestas metros).
// Si el pabellón se ve muy grande/chico, ajusta este número.
const MODEL_SCALE = 1 / 0.22698;
const $ = id => document.getElementById(id);
const touch = matchMedia('(pointer:coarse)').matches;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c7);
scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.3);
sun.position.set(10, 20, 8);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 500);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;

let model, box, size, center, home;
let mode = 'orbit';
const floorRay = new THREE.Raycaster();

new GLTFLoader().load(MODEL, gltf => {
  model = gltf.scene;
  model.scale.setScalar(MODEL_SCALE);
  model.updateMatrixWorld(true);
  scene.add(model);
  box = new THREE.Box3().setFromObject(model);
  size = box.getSize(new THREE.Vector3());
  center = box.getCenter(new THREE.Vector3());
  resetView();
  $('load').style.display = 'none';
  const tris = (() => { let n = 0; model.traverse(o => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return Math.round(n); })();
  window.__info = { tris, size: size.toArray().map(v => +v.toFixed(2)) };
  setMode('orbit');
}, e => { if (e.total) $('fill').style.width = (e.loaded / e.total * 100) + '%'; },
err => { $('load').textContent = 'Error cargando el modelo: ' + err.message; });

function resetView() {
  const d = Math.max(size.x, size.y, size.z) * 1.4;
  camera.position.set(center.x + d * 0.7, center.y + d * 0.5, center.z + d * 0.7);
  orbit.target.copy(center);
  orbit.update();
}
$('reset').onclick = () => { setMode('orbit'); resetView(); };
$('mode').onclick = () => setMode(mode === 'orbit' ? 'walk' : 'orbit');

// --- modo recorrido (primera persona) ---
const keys = {};
let yaw = 0, pitch = 0, stick = { x: 0, y: 0 };
const EYE = 1.6;
addEventListener('keydown', e => keys[e.code] = true);
addEventListener('keyup', e => keys[e.code] = false);

function groundAt(x, z, fromY) {
  floorRay.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0));
  const hit = floorRay.intersectObject(model, true)[0];
  return hit ? hit.point.y : null;
}

function setMode(m) {
  mode = m;
  orbit.enabled = m === 'orbit';
  $('mode').textContent = m === 'orbit' ? 'Modo recorrido' : 'Vista exterior';
  $('joy').style.display = m === 'walk' && touch ? 'block' : 'none';
  $('hint').textContent = m === 'walk' ? (touch ? 'Joystick para moverte · arrastra para mirar' : 'WASD / flechas para moverte · arrastra para mirar · Shift corre') : 'Arrastra para rotar · rueda para zoom';
  if (m === 'walk') {
    // arranca en el borde del terreno mirando hacia el centro
    const x = center.x, z = box.max.z - size.z * 0.06;
    floorRay.set(new THREE.Vector3(x, box.max.y + 1, z), new THREE.Vector3(0, -1, 0));
    const hits = floorRay.intersectObject(model, true);
    const g = hits.length ? hits[hits.length - 1].point.y : box.min.y;
    camera.position.set(x, g + EYE, z);
    yaw = 0; pitch = 0;
    camera.rotation.set(0, 0, 0, 'YXZ');
  }
}

let drag = null;
renderer.domElement.addEventListener('pointerdown', e => { if (mode === 'walk') drag = { x: e.clientX, y: e.clientY }; });
addEventListener('pointerup', () => drag = null);
addEventListener('pointermove', e => {
  if (!drag || mode !== 'walk') return;
  yaw -= (e.clientX - drag.x) * 0.004;
  pitch = Math.max(-1.3, Math.min(1.3, pitch - (e.clientY - drag.y) * 0.004));
  drag = { x: e.clientX, y: e.clientY };
});

// joystick táctil
const joy = $('joy'), knob = $('knob');
joy.addEventListener('pointerdown', e => { joy.setPointerCapture(e.pointerId); e.stopPropagation(); });
joy.addEventListener('pointermove', e => {
  if (!joy.hasPointerCapture(e.pointerId)) return;
  const r = joy.getBoundingClientRect();
  let dx = (e.clientX - r.left - r.width / 2) / 55, dy = (e.clientY - r.top - r.height / 2) / 55;
  const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  stick = { x: dx, y: dy };
  knob.style.transform = `translate(${dx * 35}px,${dy * 35}px)`;
});
const joyEnd = () => { stick = { x: 0, y: 0 }; knob.style.transform = ''; };
joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);

const clock = new THREE.Clock();
let frames = 0, acc = 0;
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (model && mode === 'walk') {
    const speed = (keys.ShiftLeft ? 4.5 : 2.2) * dt;
    let f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - stick.y;
    let s = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stick.x;
    const nx = camera.position.x + (-Math.sin(yaw) * f + Math.cos(yaw) * s) * speed;
    const nz = camera.position.z + (-Math.cos(yaw) * f - Math.sin(yaw) * s) * speed;
    const g = groundAt(nx, nz, camera.position.y + 0.5);
    if (g !== null && Math.abs((g + EYE) - camera.position.y) < 0.6) {
      camera.position.set(nx, g + EYE, nz);
    }
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  } else orbit.update();
  renderer.render(scene, camera);
  frames++; acc += dt;
  if (acc >= 1) { $('stats').textContent = `${Math.round(frames / acc)} fps` + (window.__info ? ` · ${window.__info.tris.toLocaleString('es-CL')} triángulos` : ''); frames = 0; acc = 0; }
}
tick();
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
