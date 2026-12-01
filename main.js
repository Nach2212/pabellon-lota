import * as THREE from 'three';
import { OrbitControls } from './libs/OrbitControls.js';
import { GLTFLoader } from './libs/GLTFLoader.js';
import { texturizar } from './texturas.js';
import { crearPuertas } from './puertas.js';

// El GLB trae escala 0.227 en el nodo raíz; 1/0.227 devuelve las unidades originales (supuestas metros).
// Si el pabellón se ve muy grande/chico, ajusta este número.
const MODEL_SCALE = 1 / 0.22698;
const EYE = 1.6;          // altura de los ojos
const $ = id => document.getElementById(id);
const touch = matchMedia('(pointer:coarse)').matches;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const dom = renderer.domElement;
document.body.appendChild(dom);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9bfd1);
scene.add(new THREE.HemisphereLight(0xffffff, 0x70706a, 1.0));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.5);
sun.position.set(10, 20, 8);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 600);
const orbit = new OrbitControls(camera, dom);
orbit.enableDamping = true;
orbit.minDistance = 0.5;

let model, box, size, center, doors;
const colliders = [];
let mode = 'orbit';
let yaw = 0, pitch = 0;
let glide = null, orbitTween = null;
const ray = new THREE.Raycaster();
const isGlass = o => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return !!(m && m.transparent); };
const pick = (r) => r.intersectObjects(colliders, true).filter(h => !isGlass(h.object));

let toastTimer;
function toast(t) { const el = $('toast'); el.textContent = t; el.style.opacity = 1; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.style.opacity = 0, 4500); }

// ---------- carga ----------
async function cargarBuffer() {
  $('fill').style.width = '35%';
  let res = await fetch('./modelo/pabellon.glb').catch(() => null);
  if (res && res.ok) { const b = await res.arrayBuffer(); $('fill').style.width = '80%'; return b; }
  // alternativa: modelo como texto base64 (cuando el hosting no sirve .glb)
  res = await fetch('./modelo/pabellon.b64.txt');
  if (!res.ok) throw new Error('no se encontró el modelo');
  const bin = atob(await res.text());
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  $('fill').style.width = '80%';
  return buf.buffer;
}

cargarBuffer().then(buf => new Promise((ok, fail) => new GLTFLoader().parse(buf, '', ok, fail))).then(gltf => {
  model = gltf.scene;
  model.scale.setScalar(MODEL_SCALE);
  model.updateMatrixWorld(true);
  texturizar(model);
  scene.add(model);
  colliders.push(model);
  doors = crearPuertas(model, scene, colliders);
  box = new THREE.Box3().setFromObject(model);
  size = box.getSize(new THREE.Vector3());
  center = box.getCenter(new THREE.Vector3());
  // piso de referencia para que no flote en el vacío
  const ground = new THREE.Mesh(new THREE.CircleGeometry(300, 48), new THREE.MeshBasicMaterial({ color: 0x8c9a78 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(center.x, box.min.y - 0.05, center.z);
  scene.add(ground);
  resetView();
  $('load').style.display = 'none';
  let tris = 0; colliders.forEach(c => c.traverse(o => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }));
  window.__info = { tris: Math.round(tris), size: size.toArray().map(v => +v.toFixed(2)) };
  toast(touch ? 'Gira con el dedo · toca dos veces un lugar para acercarte' : 'Arrastra para girar · doble clic para acercarte');
}).catch(err => { $('load').textContent = 'Error cargando el modelo: ' + err.message; });

function resetView() {
  camera.fov = 60; camera.updateProjectionMatrix();
  const d = Math.max(size.x, size.y, size.z) * 1.4;
  camera.position.set(center.x + d * 0.7, center.y + d * 0.5, center.z + d * 0.7);
  orbit.target.copy(center);
  orbit.update();
}
$('reset').onclick = () => { glide = null; if (mode !== 'orbit') setMode('orbit'); else resetView(); };
$('mode').onclick = () => setMode(mode === 'orbit' ? 'walk' : 'orbit');

// ---------- modo recorrido ----------
function groundAt(x, z, fromY) {
  ray.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0)); ray.far = Infinity;
  const h = pick(ray)[0];
  return h ? h.point.y : null;
}

function spawn() {
  // busca un punto al aire libre (nada encima) sobre el piso exterior, lo más cerca posible del frente del terreno
  const half = size.x / 2;
  for (let z = box.max.z; z > center.z; z -= 1) {
    for (let k = 0; k <= half; k += 1) {
      for (const sgn of (k === 0 ? [1] : [1, -1])) {
        const x = center.x + sgn * k;
        ray.set(new THREE.Vector3(x, box.max.y + 2, z), new THREE.Vector3(0, -1, 0)); ray.far = Infinity;
        const h = pick(ray)[0];
        if (h && h.point.y < box.min.y + 1.5) {
          camera.position.set(x, h.point.y + EYE, z);
          const dx = center.x - x, dz = center.z - z;
          yaw = Math.atan2(-dx, -dz); pitch = 0; applyLook(); return;
        }
      }
    }
  }
  const g = groundAt(center.x, center.z, box.max.y + 2);
  camera.position.set(center.x, (g ?? box.min.y) + EYE, center.z); yaw = 0; pitch = 0; applyLook();
}
function applyLook() { camera.rotation.set(pitch, yaw, 0, 'YXZ'); }

function setMode(m) {
  if (!model) return;
  const prev = mode; mode = m; glide = null; orbitTween = null;
  orbit.enabled = m === 'orbit';
  $('mode').textContent = m === 'orbit' ? 'Recorrido' : 'Vista exterior';
  $('doors').style.display = m === 'walk' ? 'inline-block' : 'none';
  vel.set(0, 0, 0); stick.x = stick.y = 0;
  if (m === 'walk') {
    camera.fov = 70; camera.updateProjectionMatrix();
    spawn();
    toast(touch ? 'Joystick: dedo en la mitad izquierda · mirar: mitad derecha · toca una puerta para abrirla' : 'WASD para moverte · arrastra para mirar · clic en una puerta para abrirla');
  } else if (prev === 'walk') resetView();
}

// ir hacia un punto (la cámara se desliza)
const marker = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.22, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }));
marker.renderOrder = 10; marker.visible = false; scene.add(marker);

function glideTo(x, y, z, lookAt) {
  const from = camera.position.clone(), to = new THREE.Vector3(x, y, z);
  const dist = from.distanceTo(to);
  let yawTo = null;
  if (lookAt) { const dx = lookAt.x - x, dz = lookAt.z - z; yawTo = Math.atan2(-dx, -dz); }
  glide = { from, to, t: 0, dur: Math.min(3, Math.max(0.5, dist / 3)), yaw0: yaw, yawTo, pitch0: pitch };
  marker.position.set(x, y - EYE + 0.03, z); marker.visible = true;
}
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function onTapWalk(cx, cy) {
  const ndc = new THREE.Vector2(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera); ray.far = Infinity;
  const h = pick(ray)[0];
  if (!h || !h.face) return;
  for (let o = h.object; o; o = o.parent) if (o.userData.door) { doors.toggle(o.userData.door, camera.position); return; }   // toque en una puerta
  const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
  if (n.y < -0.6) return;                 // techos / parte de abajo
  if (n.y > 0.6) { glideTo(h.point.x, h.point.y + EYE, h.point.z, null); return; }   // piso
  // pared o puerta: te paras 2 m al frente mirándola
  n.y = 0; n.normalize();
  const px = h.point.x + n.x * 2.0, pz = h.point.z + n.z * 2.0;
  const gy = groundAt(px, pz, h.point.y + 0.3);
  if (gy === null || h.point.y - gy > 5) return;
  glideTo(px, gy + EYE, pz, h.point);
}

// salta frente a la siguiente puerta (del lado más alejado del centro del edificio)
let puertaIdx = -1;
function saltarAPuerta(i) {
  const list = doors.puertas; if (!list.length) return;
  puertaIdx = i ?? (puertaIdx + 1) % list.length;
  const d = list[puertaIdx];
  const toC = new THREE.Vector3(d.center.x - center.x, 0, d.center.z - center.z);
  const side = Math.sign(toC.dot(d.n)) || 1;
  const x = d.center.x + d.n.x * side * 2.2, z = d.center.z + d.n.z * side * 2.2;
  const gy = groundAt(x, z, d.base + 1.2);
  if (gy === null) { puertaIdx = (puertaIdx + 1) % list.length; return; }
  glide = null;
  glideTo(x, gy + EYE, z, d.center);
  toast(`Puerta ${puertaIdx + 1} de ${list.length}`);
}
$('doors').onclick = () => saltarAPuerta();

function focusOn(point) {
  const nd = Math.max(1.5, camera.position.distanceTo(point) * 0.4);
  const dir = camera.position.clone().sub(point).normalize();
  orbitTween = { t: 0, fromT: orbit.target.clone(), toT: point.clone(), fromP: camera.position.clone(), toP: point.clone().addScaledVector(dir, nd) };
}
function onDoubleTapOrbit(cx, cy) {
  const ndc = new THREE.Vector2(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera); ray.far = Infinity;
  const h = pick(ray)[0]; if (h) focusOn(h.point);
}

// ---------- gestos (toque y mouse) ----------
// Recorrido en celular: el dedo en la mitad izquierda es un joystick flotante (moverse),
// el dedo en la mitad derecha mira alrededor. Toque corto: abre/cierra una puerta o camina hasta ese punto.
const ptrs = new Map();
let lastTap = { t: 0, x: 0, y: 0 };
const stick = { x: 0, y: 0 };
const joy = $('joy'), knob = $('knob');
const JR = 55;   // radio del joystick (px)

dom.addEventListener('pointerdown', e => {
  let role = 'look';
  if (mode === 'walk' && e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.5 && ![...ptrs.values()].some(q => q.role === 'move')) role = 'move';
  ptrs.set(e.pointerId, { role, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp, moved: false });
  try { dom.setPointerCapture(e.pointerId); } catch (_) {}
  if (role === 'move') { joy.style.left = e.clientX - 60 + 'px'; joy.style.top = e.clientY - 60 + 'px'; }
  if (glide) glide.yawTo = null;
});
dom.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (Math.hypot(p.x - p.sx, p.y - p.sy) > 8) p.moved = true;
  if (mode !== 'walk') return;
  if (p.role === 'move') {
    if (!p.moved) return;
    let vx = p.x - p.sx, vy = p.y - p.sy; const l = Math.hypot(vx, vy);
    if (l > JR) { vx *= JR / l; vy *= JR / l; }
    stick.x = vx / JR; stick.y = vy / JR;
    glide = null; marker.visible = false;
    joy.style.display = 'block'; knob.style.transform = `translate(${vx}px,${vy}px)`;
  } else if (p.moved) {
    // arrastrar = "agarrar" el panorama: el dedo a la derecha gira la vista a la izquierda
    yaw += dx * 0.005; pitch = THREE.MathUtils.clamp(pitch + dy * 0.005, -1.3, 1.3);
    if (glide) glide.yawTo = null;
    applyLook();
  }
});
const endPtr = e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId);
  if (p.role === 'move') { stick.x = stick.y = 0; joy.style.display = 'none'; knob.style.transform = ''; }
  if (e.type === 'pointercancel' || p.moved || e.timeStamp - p.t > 450 || !model) return;
  if (mode === 'walk') onTapWalk(p.x, p.y);
  else {
    const now = e.timeStamp;
    if (now - lastTap.t < 400 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) { onDoubleTapOrbit(p.x, p.y); lastTap.t = 0; }
    else lastTap = { t: now, x: p.x, y: p.y };
  }
};
dom.addEventListener('pointerup', endPtr);
dom.addEventListener('pointercancel', endPtr);

// teclado (PC)
const keys = {};
addEventListener('keydown', e => keys[e.code] = true);
addEventListener('keyup', e => keys[e.code] = false);

// ---------- movimiento con colisiones ----------
const RADIO = 0.32;
const vel = new THREE.Vector3();
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3();

function wallHit(dir, dist) {
  const feet = camera.position.y - EYE;
  let best = null;
  for (const h of [0.45, 1.0, 1.5]) {
    _o.set(camera.position.x, feet + h, camera.position.z);
    ray.set(_o, dir); ray.far = dist;
    const hit = pick(ray)[0];
    if (hit && hit.face && (!best || hit.distance < best.distance)) best = hit;
  }
  return best;
}
function moveBy(vx, vz) {
  const len = Math.hypot(vx, vz); if (len < 1e-6) return;
  _d.set(vx / len, 0, vz / len);
  for (let i = 0; i < 2; i++) {
    const hit = wallHit(_d, len + RADIO);
    if (!hit) break;
    _n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld); _n.y = 0;
    if (_n.lengthSq() < 1e-6) return;
    _n.normalize();
    const dot = _d.dot(_n);
    if (dot >= 0) break;
    _d.addScaledVector(_n, -dot);                    // desliza a lo largo de la pared
    if (_d.lengthSq() < 1e-4) return;
    _d.normalize();
  }
  const nx = camera.position.x + _d.x * len, nz = camera.position.z + _d.z * len;
  const feet = camera.position.y - EYE;
  const g = groundAt(nx, nz, feet + 0.5);            // sube escalones de hasta 0.5 m
  if (g === null || feet - g > 1.0) return;          // sin piso / caída muy grande
  camera.position.set(nx, g + EYE, nz);
}

function walkInput(dt) {
  let sx = stick.x, sy = stick.y;
  sx += (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  sy += (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
  const mag = Math.min(1, Math.hypot(sx, sy));
  if (mag > 0.01) { glide = null; marker.visible = false; }
  const speed = (keys.ShiftLeft ? 4.5 : 3.2) * mag * (mag > 0.15 ? 1 : 0);
  const hyp = Math.hypot(sx, sy) || 1, f = -sy / hyp, r = sx / hyp;   // f = adelante, r = derecha
  const tx = mag > 0.01 ? (-Math.sin(yaw) * f + Math.cos(yaw) * r) * speed : 0;
  const tz = mag > 0.01 ? (-Math.cos(yaw) * f - Math.sin(yaw) * r) * speed : 0;
  const k = 1 - Math.exp(-10 * dt);                   // aceleración suave
  vel.x += (tx - vel.x) * k; vel.z += (tz - vel.z) * k;
  if (Math.hypot(vel.x, vel.z) > 0.02) moveBy(vel.x * dt, vel.z * dt);
}

// ---------- loop ----------
const clock = new THREE.Clock();
let frames = 0, acc = 0;
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (model && mode === 'walk') {
    if (glide) {
      glide.t = Math.min(1, glide.t + dt / glide.dur);
      const e = glide.t * glide.t * (3 - 2 * glide.t);
      camera.position.lerpVectors(glide.from, glide.to, e);
      if (glide.yawTo !== null) { yaw = glide.yaw0 + angDiff(glide.yaw0, glide.yawTo) * e; pitch = glide.pitch0 * (1 - e); applyLook(); }
      if (glide.t >= 1) { glide = null; marker.visible = false; }
    }
    if (marker.visible) marker.material.opacity = 0.5 + 0.4 * Math.sin(performance.now() / 150);
    walkInput(dt);
    doors.update(camera.position, dt);
  } else {
    if (doors) doors.update(new THREE.Vector3(1e6, 1e6, 1e6), dt);   // puertas se cierran en la vista exterior
    if (orbitTween) {
      orbitTween.t = Math.min(1, orbitTween.t + dt / 0.7);
      const e = orbitTween.t * orbitTween.t * (3 - 2 * orbitTween.t);
      orbit.target.lerpVectors(orbitTween.fromT, orbitTween.toT, e);
      camera.position.lerpVectors(orbitTween.fromP, orbitTween.toP, e);
      if (orbitTween.t >= 1) orbitTween = null;
    }
    orbit.update();
  }
  renderer.render(scene, camera);
  frames++; acc += dt;
  if (acc >= 1) { $('stats').textContent = `${Math.round(frames / acc)} fps` + (window.__info ? ` · ${window.__info.tris.toLocaleString('es-CL')} triángulos` : ''); frames = 0; acc = 0; }
}
tick();
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
window.__dbg = {
  camera, stick, get box() { return [box.min.toArray(), box.max.toArray()]; }, get mode() { return mode; },
  get doors() { return doors.puertas.map(d => ({ i: d.i, c: d.center.toArray().map(v => +v.toFixed(2)), n: d.n.toArray(), ang: +d.ang.toFixed(2), target: d.target })); },
  setPos(x, y, z, yw) { camera.position.set(x, y, z); yaw = yw ?? yaw; pitch = 0; applyLook(); },
  gotoDoor: (i) => saltarAPuerta(i),
};
