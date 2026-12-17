import * as THREE from 'three';
import { OrbitControls } from './libs/OrbitControls.js';
import { GLTFLoader } from './libs/GLTFLoader.js';
import { texturizar, crearFoto } from './texturas.js';
import { crearPuertas } from './puertas.js';
import { crearHotspots } from './hotspots.js';

// El GLB trae escala 0.227 en el nodo raíz; 1/0.227 devuelve las unidades originales (supuestas metros).
// Si el pabellón se ve muy grande/chico, ajusta este número.
const MODEL_SCALE = 1 / 0.22698;
const EYE = 1.6;            // altura de los ojos
const VEL = 2.6;            // m/s con el joystick al máximo
const VEL_LIBRE = 4.0;      // m/s en modo libre
const MIRAR = 0.005;
const MIRAR_PC = 0.0024;      // sensibilidad del mouse (rad/px)        // sensibilidad al arrastrar para mirar (rad/px)
const $ = id => document.getElementById(id);
const touch = matchMedia('(pointer:coarse)').matches;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const dom = renderer.domElement;
document.body.appendChild(dom);
dom.addEventListener('contextmenu', e => e.preventDefault());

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

let model, box, size, center, doors, hs;
const EDITABLE = new URLSearchParams(location.search).has('editar');
const colliders = [];
let mode = 'orbit';
let yaw = 0, pitch = 0;
let libre = false;                   // modo libre: sin colisiones y se puede volar
let glide = null, orbitTween = null;
const ray = new THREE.Raycaster();
const isGlass = o => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return !!(m && m.transparent); };
const pick = r => r.intersectObjects(colliders, true).filter(h => !isGlass(h.object));

let toastTimer;
function toast(t) { const el = $('toast'); el.textContent = t; el.style.opacity = 1; clearTimeout(toastTimer); toastTimer = setTimeout(() => el.style.opacity = 0, 5000); }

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

cargarBuffer().then(buf => new Promise((ok, fail) => new GLTFLoader().parse(buf, '', ok, fail))).then(async gltf => {
  model = gltf.scene;
  model.scale.setScalar(MODEL_SCALE);
  model.updateMatrixWorld(true);
  texturizar(model);
  model.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (!m.transparent) m.side = THREE.DoubleSide; });   // paredes sólidas desde ambos lados
  scene.add(model);
  colliders.push(model);
  doors = crearPuertas(model, scene, colliders, { abiertas: true, ocultarA: true });   // puertas siempre abiertas y sin colisión (las hojas mal giradas se ocultan)
  box = new THREE.Box3().setFromObject(model);
  size = box.getSize(new THREE.Vector3());
  center = box.getCenter(new THREE.Vector3());
  // piso de referencia para que no flote en el vacío
  const calle = crearFoto('calle', 1.4 / 600);   // el disco mide 600 m en UV 0..1: una repetición cada ~1,4 m
  const ground = new THREE.Mesh(new THREE.CircleGeometry(300, 48), new THREE.MeshStandardMaterial({ map: calle, color: 0xcfcfcf, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(center.x, box.min.y - 0.05, center.z);
  scene.add(ground);
  resetView();
  hs = await crearHotspots({ scene, camera, dom, pick, toast, editable: EDITABLE, irA, getVista: () => mode === 'walk' ? { pos: camera.position.toArray(), yaw } : null, irVista, onModal: v => { if (v) { stick.x = stick.y = 0; knob.style.transform = ''; } } });
  $('load').style.display = 'none';
  let tris = 0;
  scene.traverse(o => { if (o.isMesh && o !== ground) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  window.__info = { tris: Math.round(tris), size: size.toArray().map(v => +v.toFixed(2)) };
  toast(touch ? 'Gira con el dedo · doble toque en un lugar para acercarte · "Recorrido" para entrar' : 'Arrastra para girar · doble clic para acercarte');
}).catch(err => { $('load').textContent = 'Error cargando el modelo: ' + err.message; });

function resetView() {
  camera.fov = 60; camera.updateProjectionMatrix();
  const d = Math.max(size.x, size.y, size.z) * 1.4;
  camera.position.set(center.x + d * 0.7, center.y + d * 0.5, center.z + d * 0.7);
  orbit.target.copy(center);
  orbit.update();
}
$('reset').onclick = () => { glide = null; if (mode !== 'orbit') setMode('orbit'); else resetView(); };
$('mode').onclick = () => {
  setMode(mode === 'orbit' ? 'walk' : 'orbit');
  if (mode === 'walk' && !touch && !hs?.editing) { try { dom.requestPointerLock?.()?.catch?.(() => {}); } catch (_) {} }   // PC: captura el mouse de una vez
};
$('libre').onclick = () => setLibre(!libre);

// ---------- modo recorrido ----------
function groundAt(x, z, fromY) {
  ray.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0)); ray.far = Infinity;
  const h = pick(ray)[0];
  return h ? h.point.y : null;
}

function irVista(l) {
  if (!model) return;
  if (mode !== 'walk') setMode('walk');
  glide = null; feetTarget = null; vel.set(0, 0, 0);
  camera.position.fromArray(l.pos); yaw = l.yaw || 0; pitch = 0; applyLook();
  toast('📍 ' + l.nombre);
}
function spawn() {
  if (hs?.lugares?.length) { const l = hs.lugares[0]; camera.position.fromArray(l.pos); yaw = l.yaw || 0; pitch = 0; applyLook(); return; }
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

function setLibre(v) {
  libre = v; vel.set(0, 0, 0); feetTarget = null;
  $('libre').textContent = v ? 'Modo libre: sí' : 'Modo libre: no';
  $('libre').classList.toggle('on', v);
  $('vert').style.display = v && mode === 'walk' ? 'flex' : 'none';
  if (!v && model) {   // al salir del modo libre, vuelve al piso más cercano hacia abajo
    const g = groundAt(camera.position.x, camera.position.z, camera.position.y) ?? groundAt(camera.position.x, camera.position.z, box.max.y + 2);
    if (g !== null) camera.position.y = g + EYE;
  }
  if (v) toast('Modo libre: atraviesas paredes y puedes subir/bajar con ▲ ▼');
}

function setMode(m) {
  if (!model) return;
  const prev = mode; mode = m; glide = null; orbitTween = null; feetTarget = null;
  orbit.enabled = m === 'orbit';
  const walk = m === 'walk';
  $('mode').textContent = walk ? 'Vista exterior' : 'Recorrido';
  for (const id of ['lugares', 'libre']) $(id).style.display = walk ? 'inline-block' : 'none';
  $('joy').style.display = walk && touch ? 'block' : 'none';
  $('vert').style.display = walk && libre ? 'flex' : 'none';
  vel.set(0, 0, 0); stick.x = stick.y = 0; hs?.setWalk(walk); $('menu-lug').style.display = 'none'; if (!walk) soltarMouse(); $('mira').style.display = 'none';
  if (walk) {
    camera.fov = 70; camera.updateProjectionMatrix();
    spawn();
    toast(touch ? 'Joystick (abajo a la izquierda) para moverte · arrastra en el resto de la pantalla para mirar' : 'Clic en la pantalla para mirar con el mouse · WASD mover · Shift correr · Esc suelta el mouse · Q/E suben/bajan en modo libre');
  } else if (prev === 'walk') resetView();
}

const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
function glideTo(x, y, z, lookAt) {
  const from = camera.position.clone(), to = new THREE.Vector3(x, y, z);
  const dist = from.distanceTo(to);
  let yawTo = null;
  if (lookAt) { const dx = lookAt.x - x, dz = lookAt.z - z; yawTo = Math.atan2(-dx, -dz); }
  glide = { from, to, t: 0, dur: Math.min(2.5, Math.max(0.5, dist / 4)), yaw0: yaw, yawTo, pitch0: pitch };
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
$('lugares').onclick = () => {
  const mn = $('menu-lug');
  if (mn.style.display === 'flex') { mn.style.display = 'none'; return; }
  mn.innerHTML = '';
  const ls = hs?.lugares || [];
  if (!ls.length) mn.textContent = 'Aún no hay lugares guardados';
  ls.forEach(l => { const b = document.createElement('button'); b.textContent = '📍 ' + l.nombre; b.onclick = () => { irVista(l); mn.style.display = 'none'; }; mn.appendChild(b); });
  mn.style.display = 'flex';
};

// lleva la cámara frente a un punto (editor: "Ir al punto")
function irA(p) {
  if (mode === 'orbit') { focusOn(p); return; }
  const dir = new THREE.Vector3().subVectors(camera.position, p); dir.y = 0;
  if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
  dir.normalize();
  const x = p.x + dir.x * 2, z = p.z + dir.z * 2;
  const gy = groundAt(x, z, p.y + 0.6) ?? (p.y - 0.5);
  glide = null; glideTo(x, gy + EYE, z, p);
}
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

// ---------- gestos ----------
// Recorrido: joystick fijo abajo a la izquierda (moverse). Cualquier otro dedo arrastrando = mirar.
const ptrs = new Map();
let lastTap = { t: 0, x: 0, y: 0 };
const stick = { x: 0, y: 0 };
const joy = $('joy'), knob = $('knob');
const JR = 55;      // radio del recorrido del joystick (px)
let sube = 0;       // -1 baja, +1 sube (modo libre)

function dentroJoystick(x, y) {
  const r = joy.getBoundingClientRect();
  return Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) < r.width * 0.75;
}
function ponerStick(x, y) {
  const r = joy.getBoundingClientRect();
  let vx = x - (r.left + r.width / 2), vy = y - (r.top + r.height / 2);
  const l = Math.hypot(vx, vy); if (l > JR) { vx *= JR / l; vy *= JR / l; }
  stick.x = vx / JR; stick.y = vy / JR;
  knob.style.transform = `translate(${vx}px,${vy}px)`;
}

dom.addEventListener('pointerdown', e => {
  let role = 'look';
  if (mode === 'walk' && e.pointerType !== 'mouse' && dentroJoystick(e.clientX, e.clientY) && ![...ptrs.values()].some(q => q.role === 'move')) role = 'move';
  ptrs.set(e.pointerId, { role, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp, moved: false });
  try { dom.setPointerCapture(e.pointerId); } catch (_) {}
  if (role === 'move') { ponerStick(e.clientX, e.clientY); glide = null; }
  if (glide) glide.yawTo = null;
  // PC: clic en el recorrido = captura el mouse (mirar moviéndolo, Esc para soltar)
  if (e.pointerType === 'mouse' && e.button === 0 && mode === 'walk' && !hs?.editing && !document.pointerLockElement) {
    try { dom.requestPointerLock?.()?.catch?.(() => {}); } catch (_) {}
  }
});
dom.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (Math.hypot(p.x - p.sx, p.y - p.sy) > 8) p.moved = true;
  if (mode !== 'walk') return;
  if (e.pointerType === 'mouse') {          // sin captura de mouse (p. ej. en el editor): arrastrar gira como en un juego
    if (e.buttons && p.moved && !document.pointerLockElement) { yaw -= dx * MIRAR_PC; pitch = THREE.MathUtils.clamp(pitch - dy * MIRAR_PC, -1.4, 1.4); if (glide) glide.yawTo = null; applyLook(); }
    return;
  }
  if (p.role === 'move') { ponerStick(p.x, p.y); glide = null; }
  else if (p.moved) {
    // arrastrar = "agarrar" el panorama: el dedo a la derecha gira la vista a la izquierda
    yaw += dx * MIRAR; pitch = THREE.MathUtils.clamp(pitch + dy * MIRAR, -1.4, 1.4);
    if (glide) glide.yawTo = null;
    applyLook();
  }
});
const endPtr = e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId);
  if (p.role === 'move') { stick.x = stick.y = 0; knob.style.transform = ''; }
  if (mode !== 'orbit' || e.type === 'pointercancel' || p.moved || e.timeStamp - p.t > 450 || !model) return;
  const now = e.timeStamp;
  if (now - lastTap.t < 400 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) { onDoubleTapOrbit(p.x, p.y); lastTap.t = 0; }
  else lastTap = { t: now, x: p.x, y: p.y };
};
dom.addEventListener('pointerup', endPtr);
dom.addEventListener('pointercancel', endPtr);

// mouse capturado: mirar moviéndolo
const soltarMouse = () => { if (document.pointerLockElement) document.exitPointerLock(); };
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement !== dom || mode !== 'walk') return;
  yaw -= e.movementX * MIRAR_PC; pitch = THREE.MathUtils.clamp(pitch - e.movementY * MIRAR_PC, -1.4, 1.4);
  if (glide) glide.yawTo = null;
  applyLook();
});
document.addEventListener('pointerlockchange', () => {
  const on = document.pointerLockElement === dom;
  $('mira').style.display = on ? 'block' : 'none';
  if (!on && mode === 'walk' && !touch) toast('Clic en la pantalla para volver a mirar con el mouse');
});

// botones subir / bajar (modo libre)
for (const [id, v] of [['up', 1], ['down', -1]]) {
  const b = $(id);
  b.addEventListener('pointerdown', e => { sube = v; b.setPointerCapture(e.pointerId); e.preventDefault(); });
  const fin = () => { if (sube === v) sube = 0; };
  b.addEventListener('pointerup', fin); b.addEventListener('pointercancel', fin);
}

// teclado (PC)
const keys = {};
const escribiendo = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
addEventListener('keydown', e => { if (escribiendo()) return; keys[e.code] = true; if (mode === 'walk' && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); });
addEventListener('keyup', e => keys[e.code] = false);
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// ---------- movimiento con colisiones ----------
const RADIO = 0.32;
const STEP = 0.5;            // escalón máximo que sube
const DROP = 1.0;            // caída máxima
const _up = new THREE.Vector3(0, 1, 0);
let falla = '';
let feetTarget = null;       // altura objetivo de los pies (se suaviza para que las escaleras no den saltos)
const vel = new THREE.Vector3();
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3();

// Calcula el siguiente paso desde (px,feetY,pz) hacia (dx,dz) con deslizamiento en paredes.
// Devuelve {x,y,z} (y = altura de los pies) o null si no se puede avanzar.
function wallHit(px, feetY, pz, dir, dist) {
  let best = null;
  for (const h of [0.5, 1.0, 1.5]) {
    _o.set(px, feetY + h, pz);
    ray.set(_o, dir); ray.far = dist;
    const hit = pick(ray)[0];
    if (hit && hit.face && (!best || hit.distance < best.distance)) best = hit;
  }
  return best;
}
function paso(px, feetY, pz, vx, vz) {
  const len = Math.hypot(vx, vz); if (len < 1e-6) return null;
  _d.set(vx / len, 0, vz / len);
  for (let i = 0; i < 2; i++) {
    const hit = wallHit(px, feetY, pz, _d, len + RADIO);
    if (!hit) break;
    _n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld); _n.y = 0;
    if (_n.lengthSq() < 1e-6) { falla = 'pared'; return null; }
    _n.normalize();
    const dot = _d.dot(_n);
    if (dot >= 0) break;
    _d.addScaledVector(_n, -dot);                    // desliza a lo largo de la pared
    if (_d.lengthSq() < 1e-4) { falla = 'pared'; return null; }
    _d.normalize();
  }
  const nx = px + _d.x * len, nz = pz + _d.z * len;
  const g = groundAt(nx, nz, feetY + STEP);          // sube escalones de hasta STEP m
  if (g === null || feetY - g > DROP) { falla = g === null ? 'sin piso' : 'caída'; return null; }   // sin piso / caída muy grande
  // cabeza libre: no entrar donde el techo queda a menos de la altura de los ojos
  ray.set(_o.set(nx, g + 0.3, nz), _up); ray.far = EYE - 0.3 + 0.15;
  if (pick(ray).length) { falla = 'techo'; return null; }
  return { x: nx, y: g, z: nz };
}
function moveBy(vx, vz) {
  if (Math.hypot(vx, vz) < 1e-6) return;
  if (libre) { camera.position.x += vx; camera.position.z += vz; return; }
  const r = paso(camera.position.x, camera.position.y - EYE, camera.position.z, vx, vz);
  if (r) { camera.position.x = r.x; camera.position.z = r.z; feetTarget = r.y; }
}

function walkInput(dt) {
  let sx = stick.x, sy = stick.y;
  sx += (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  sy += (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
  const giro = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);      // flechas ← → giran
  if (giro) { yaw += giro * 1.8 * dt; applyLook(); if (glide) glide.yawTo = null; }
  const mag = Math.min(1, Math.hypot(sx, sy));
  if (mag > 0.01) glide = null;
  const dead = mag > 0.12 ? (mag - 0.12) / 0.88 : 0;  // zona muerta
  const speed = (keys.ShiftLeft ? 1.8 : 1) * (libre ? VEL_LIBRE : VEL) * dead;
  const hyp = Math.hypot(sx, sy) || 1, f = -sy / hyp, r = sx / hyp;   // f = adelante, r = derecha
  const tx = (-Math.sin(yaw) * f + Math.cos(yaw) * r) * speed;
  const tz = (-Math.cos(yaw) * f - Math.sin(yaw) * r) * speed;
  const k = 1 - Math.exp(-10 * dt);                   // aceleración suave
  vel.x += (tx - vel.x) * k; vel.z += (tz - vel.z) * k;
  if (Math.hypot(vel.x, vel.z) > 0.02) moveBy(vel.x * dt, vel.z * dt);
  if (!libre && feetTarget !== null) {
    const fy = camera.position.y - EYE, kk = 1 - Math.exp(-18 * dt);
    camera.position.y = EYE + fy + (feetTarget - fy) * kk;
    if (Math.abs(feetTarget - fy) < 0.002) feetTarget = null;
  }
  if (libre) {
    const v = sube + (keys.KeyE || keys.Space ? 1 : 0) - (keys.KeyQ ? 1 : 0);
    camera.position.y += v * VEL_LIBRE * dt;
  }
}

// ---------- loop ----------
const clock = new THREE.Clock();
let frames = 0, acc = 0;
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (model && mode === 'walk') {
    if (glide) {
      feetTarget = null;
      glide.t = Math.min(1, glide.t + dt / glide.dur);
      const e = glide.t * glide.t * (3 - 2 * glide.t);
      camera.position.lerpVectors(glide.from, glide.to, e);
      if (glide.yawTo !== null) { yaw = glide.yaw0 + angDiff(glide.yaw0, glide.yawTo) * e; pitch = glide.pitch0 * (1 - e); applyLook(); }
      if (glide.t >= 1) glide = null;
    }
    walkInput(dt);
  } else {
    if (orbitTween) {
      orbitTween.t = Math.min(1, orbitTween.t + dt / 0.7);
      const e = orbitTween.t * orbitTween.t * (3 - 2 * orbitTween.t);
      orbit.target.lerpVectors(orbitTween.fromT, orbitTween.toT, e);
      camera.position.lerpVectors(orbitTween.fromP, orbitTween.toP, e);
      if (orbitTween.t >= 1) orbitTween = null;
    }
    orbit.update();
  }
  hs?.update(dt);
  renderer.render(scene, camera);
  frames++; acc += dt;
  if (acc >= 1) { $('stats').textContent = `${Math.round(frames / acc)} fps` + (window.__info ? ` · ${window.__info.tris.toLocaleString('es-CL')} triángulos` : ''); frames = 0; acc = 0; }
}
tick();
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
window.__dbg = {
  camera, stick, get mode() { return mode; }, get libre() { return libre; },
  get doors() { return doors.puertas.map(d => ({ i: d.i, c: d.center.toArray().map(v => +v.toFixed(2)), ang: +d.ang.toFixed(2) })); },
  paso, get falla() { return falla; }, groundAt, EYE, THREE, colliders, get box() { return { min: box.min.toArray(), max: box.max.toArray() }; },
  pisos() {   // histograma de superficies horizontales (rejilla de 1 m)
    const h = {}, R = new THREE.Raycaster();
    for (let x = box.min.x; x < box.max.x; x += 1) for (let z = box.min.z; z < box.max.z; z += 1) {
      R.set(new THREE.Vector3(x, box.max.y + 1, z), new THREE.Vector3(0, -1, 0)); R.far = Infinity;
      for (const hit of R.intersectObjects(colliders, true)) { if (!hit.face || isGlass(hit.object)) continue; const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); if (n.y > 0.7) { const k = Math.round(hit.point.y * 2) / 2; h[k] = (h[k] || 0) + 1; } }
    }
    return h;
  },
  setPos(x, y, z, yw) { feetTarget = null; camera.position.set(x, y, z); yaw = yw ?? yaw; pitch = 0; applyLook(); },
  gotoDoor: i => saltarAPuerta(i),
  doorsFull: () => doors.puertas.map(d => ({ i: d.i, c: d.center.toArray(), n: d.n.toArray(), base: d.base })),
  get hs() { return hs; },
};
