import * as THREE from 'three';

// Puertas del modelo (detectadas por su jerarquía en el GLB):
//  tipo A: hoja completa con bisagras ("Pin"), cerradura y tiradores
//  tipo B: marco + hoja (segundo hijo del grupo)
const TIPO_A = ['Group34', 'Group41', 'Group48', 'Group55'];
const TIPO_B = ['Group62', 'Group71', 'Group113', 'Group121', 'Group89'];
const ABIERTA = Math.PI * 0.5;

export function crearPuertas(model, scene, colliders, { abiertas = false, ocultarA = false } = {}) {
  model.updateMatrixWorld(true);
  const puertas = [];
  const add = (leaf, hinge) => {
    const b = new THREE.Box3().setFromObject(leaf);
    const c = b.getCenter(new THREE.Vector3());
    const s = b.getSize(new THREE.Vector3());
    // normal de la puerta = eje horizontal más delgado
    const n = s.x < s.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const h = hinge ?? (() => { // sin bisagras: extremo mínimo del lado largo
      const p = c.clone(); if (s.x >= s.z) p.x = b.min.x; else p.z = b.min.z; return p;
    })();
    h.y = b.min.y;
    const pivot = new THREE.Object3D();
    pivot.position.copy(h); scene.add(pivot); pivot.updateMatrixWorld(true);
    pivot.attach(leaf);
    if (!abiertas) colliders.push(pivot);   // abiertas: sin colisión, para no estorbar el paso
    const d = { pivot, hinge: h.clone(), center: c.clone(), n, base: b.min.y, ang: 0, target: 0, hold: false, i: puertas.length };
    pivot.userData.door = d;
    puertas.push(d);
  };

  for (const name of TIPO_A) {
    const g = model.getObjectByName(name); if (!g) continue;
    const pins = []; g.traverse(o => { if (/^Pin/.test(o.name)) pins.push(o); });
    let hinge = null;
    if (pins.length) {
      const pb = new THREE.Box3(); pins.forEach(p => pb.expandByObject(p));
      hinge = pb.getCenter(new THREE.Vector3());
    }
    add(g, hinge);
    if (ocultarA) g.visible = false;     // las hojas tipo A quedan mal giradas en este modelo: se ocultan y el vano queda libre
  }
  for (const name of TIPO_B) {
    const g = model.getObjectByName(name); const leaf = g && g.children[1]; if (!leaf) continue;
    add(leaf, null);
  }

  function abrir(d, desde) {
    const to = new THREE.Vector3().subVectors(desde, d.hinge);
    const s = Math.sign(to.dot(d.n)) || 1;
    const free = new THREE.Vector3().subVectors(d.center, d.hinge); // hacia el borde libre
    // rotación +90° en Y lleva (x,z) -> (z,-x); elige el signo que aleja la hoja de quien abre
    const probe = free.z * d.n.x + (-free.x) * d.n.z;
    d.target = (probe * s < 0) ? ABIERTA : -ABIERTA;
  }
  const cerrar = d => { d.target = 0; };

  function toggle(d, desde) { if (d.target === 0) abrir(d, desde); else cerrar(d); d.hold = true; }

  function update(camPos, dt) {
    if (abiertas) return;
    for (const d of puertas) {
      const dx = camPos.x - d.center.x, dz = camPos.z - d.center.z;
      const dist = Math.hypot(dx, dz), dy = Math.abs(camPos.y - 1.6 - d.base);
      const mismo = dy < 1.5;                                  // mismo piso
      if (d.hold) { if (dist > 4.5) d.hold = false; }
      else if (mismo && dist < 1.7 && d.target === 0) abrir(d, camPos);
      else if ((dist > 4 || !mismo) && d.target !== 0) cerrar(d);
      const k = Math.sign(d.target - d.ang) * 2.4 * dt;
      if (Math.abs(d.target - d.ang) <= Math.abs(k)) d.ang = d.target; else d.ang += k;
      d.pivot.rotation.y = d.ang;
      d.pivot.updateMatrixWorld(true);
    }
  }
  if (abiertas) {
    // todas abiertas de forma permanente (se abren hacia el lado opuesto al centro del edificio)
    const bb = new THREE.Box3().setFromObject(model), cc = bb.getCenter(new THREE.Vector3());
    for (const d of puertas) {
      abrir(d, cc); d.ang = d.target; d.hold = true;
      d.pivot.rotation.y = d.ang; d.pivot.updateMatrixWorld(true);
    }
  }
  return { puertas, update, toggle };
}
