import * as THREE from 'three';

// Texturas procedurales (sin archivos): el modelo viene sin texturas, así que se pintan según el nombre del material.
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const gray = v => `rgb(${v | 0},${v | 0},${v | 0})`;

function wood() {
  return canvasTex(512, (g, S) => {
    const r = rng(7), rows = 8, h = S / rows;
    for (let i = 0; i < rows; i++) {
      g.fillStyle = gray(205 + r() * 45); g.fillRect(0, i * h, S, h);
      for (let k = 0; k < 40; k++) {
        g.strokeStyle = `rgba(90,60,30,${0.05 + r() * 0.12})`; g.lineWidth = 1;
        const y = i * h + r() * h; g.beginPath(); g.moveTo(0, y);
        g.bezierCurveTo(S * 0.3, y + r() * 6 - 3, S * 0.7, y + r() * 6 - 3, S, y + r() * 4 - 2); g.stroke();
      }
      g.fillStyle = 'rgba(40,25,10,0.55)'; g.fillRect(0, i * h, S, 2);
      g.fillRect(r() * S, i * h, 2, h);
    }
  });
}
function stone() {
  return canvasTex(512, (g, S) => {
    const r = rng(3); g.fillStyle = gray(150); g.fillRect(0, 0, S, S);
    const rows = 4, h = S / rows, bw = S / 2;
    for (let i = 0; i < rows; i++) for (let j = -1; j < 3; j++) {
      g.fillStyle = gray(175 + r() * 70); g.fillRect(j * bw + (i % 2) * bw / 2 + 2, i * h + 2, bw - 4, h - 4);
    }
    for (let k = 0; k < 5000; k++) {
      g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.14})` : `rgba(255,255,255,${r() * 0.14})`;
      g.fillRect(r() * S, r() * S, 2, 2);
    }
  });
}
function corrugated() {
  return canvasTex(256, (g, S) => {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const x = i * S / n, gr = g.createLinearGradient(x, 0, x + S / n, 0);
      gr.addColorStop(0, 'rgb(238,238,238)'); gr.addColorStop(0.5, 'rgb(150,150,150)'); gr.addColorStop(1, 'rgb(238,238,238)');
      g.fillStyle = gr; g.fillRect(x, 0, S / n, S);
    }
  });
}
function plaster() {
  return canvasTex(256, (g, S) => {
    const r = rng(11); g.fillStyle = gray(238); g.fillRect(0, 0, S, S);
    for (let k = 0; k < 4000; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.07})`; g.fillRect(r() * S, r() * S, 2, 2); }
  });
}

const isWhite = c => c.r > 0.98 && c.g > 0.98 && c.b > 0.98;

// ---------- texturas fotográficas (carpeta texturas/) ----------
// tile = metros que cubre una repetición de la imagen. Si una foto no se ve a escala, se cambia aquí.
const FOTOS = {
  tablas:   { file: 'texturas/tablas-verde.jpg',     tile: 0.9 },
  piso:     { file: 'texturas/piso-interior.jpg',    tile: 1.4 },
  lata:     { file: 'texturas/lata-techo.jpg',       tile: 1.6 },
  ladrillo: { file: 'texturas/ladrillos.jpg',        tile: 0.8 },
  pintura:  { file: 'texturas/pintura-exterior.jpg', tile: 2.0 },
  calle:    { file: 'texturas/calle.jpg',            tile: 1.4 },
};
// Regla por nombre de material: w = textura en paredes/techos, f = textura en superficies horizontales (pisos).
// Lo que no esté aquí usa las texturas procedurales de siempre.
const REGLAS = [
  [/Wood_Floor2/i,                  { w: 'tablas',   f: 'piso' }],
  [/Wood_Veneer/i,                  { w: 'tablas',   f: 'piso' }],
  [/Wood_Plastic/i,                 { w: 'tablas',   f: 'piso' }],
  [/Stone_Flagstone/i,              { w: 'pintura',  f: null }],
  [/Granite_Light_Gray_1/i,         { w: 'ladrillo', f: null, piezas: true }],   // ladrillo solo en el muro grande; puertas y ventanas aparte
  [/Granite_Brown/i,                { w: 'calle',    f: null }],                 // f: null = el suelo queda como antes (sin foto)
  [/Corrug|Metal_Seamed/i,          { w: 'lata',     f: 'lata' }],
];

// Carga una imagen; si el hosting no sirve el .jpg (versión dentro de Claude), usa el respaldo <archivo>.b64.txt
function cargarImagen(url) {
  return new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = async () => {
      try {
        const r = await fetch(url + '.b64.txt'); if (!r.ok) throw 0;
        const im2 = new Image(); im2.onload = () => ok(im2); im2.onerror = fail;
        im2.src = 'data:image/jpeg;base64,' + (await r.text()).replace(/\s/g, '');
      } catch (_) { fail(new Error('no se pudo cargar ' + url)); }
    };
    im.src = url;
  });
}
const cacheFotos = new Map();
export function crearFoto(nombre, tile) {
  const f = FOTOS[nombre];
  const t = new THREE.Texture();
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(1 / (tile ?? f.tile), 1 / (tile ?? f.tile));
  if (!cacheFotos.has(nombre)) cacheFotos.set(nombre, cargarImagen(f.file).catch(() => null));
  cacheFotos.get(nombre).then(img => { if (img) { t.image = img; t.needsUpdate = true; } });
  return t;
}

function categoria(name) {
  if (/glass/i.test(name)) return 'glass';
  if (/wood|veneer/i.test(name)) return 'wood';
  if (/granite|stone|flagstone/i.test(name)) return 'stone';
  if (/alumin/i.test(name)) return 'aluminio';
  if (/metal|corrug/i.test(name)) return 'metal';
  return 'wall';
}
const CFG = {
  wood: { tile: 1.6, color: 0xb98a58 },
  stone: { tile: 2.2, color: 0xa8a49c },
  metal: { tile: 1.4, color: 0xa9aeb3 },
  aluminio: { tile: 1, color: 0xc9ccd0 },
  wall: { tile: 3.0, color: 0xf1ede6 },
  glass: { tile: 1, color: 0x9fc4dc },
};

function boxUV(mesh) {   // UV en metros (cada textura ajusta su repetición con repeat)
  mesh.geometry = mesh.geometry.clone(); // la geometría puede estar compartida entre instancias
  const g = mesh.geometry;
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(nor, i).applyMatrix3(nm);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    let u, w;
    if (ay >= ax && ay >= az) { u = v.x; w = v.z; } else if (ax >= az) { u = v.z; w = v.y; } else { u = v.x; w = v.y; }
    uv[2 * i] = u; uv[2 * i + 1] = w;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// Clasifica cada triángulo: 'f' = cara horizontal hacia arriba (piso), 'w' = pared.
// Con piezas:true (material que el modelo usa a la vez en muros, puertas, ventanas, pilares y bordes),
// las caras verticales se agrupan por plano y se mide cada trozo:
//   muro alto y grande -> 'w' · rectángulo tipo puerta -> 'puerta' · tipo ventana -> 'ventana' · resto -> 'liso'
export const PIEZAS_STATS = {};
function clasificar(mesh, piezas) {
  const g = mesh.geometry, pos = g.attributes.position;
  const idx = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const N = idx.length / 3, M = mesh.matrixWorld, espejo = M.determinant() < 0;   // nodo espejado: el orden de los vértices se invierte
  const P = []; const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); P.push(v.clone()); }
  const clase = new Array(N), normales = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let t = 0; t < N; t++) {
    const A = P[idx[3 * t]], B = P[idx[3 * t + 1]], C = P[idx[3 * t + 2]];
    const n = a.subVectors(B, A).cross(b.subVectors(C, A)).clone();
    const area = n.length() / 2; n.normalize(); if (espejo) n.negate(); normales.push([n, area]);
    clase[t] = n.y > 0.85 ? 'f' : 'w';
  }
  if (!piezas) return { idx, clase };
  // vértices soldados por posición (1 cm) y trozos coplanares conectados
  const vid = new Map(), id = i => { const p = P[i], k = Math.round(p.x * 100) + ',' + Math.round(p.y * 100) + ',' + Math.round(p.z * 100); if (!vid.has(k)) vid.set(k, vid.size); return vid.get(k); };
  const plano = t => { const [n] = normales[t], A = P[idx[3 * t]]; const s = Math.sign(n.x || n.z || 1);
    return [Math.round(n.x * s * 20), Math.round(n.z * s * 20), Math.round(n.dot(A) * s * 50)].join(','); };
  const grupos = new Map();   // plano+vértice -> triángulo representante
  const par = Array.from({ length: N }, (_, i) => i), raiz = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < N; t++) {
    if (clase[t] === 'f') continue;
    const pk = plano(t);
    for (let j = 0; j < 3; j++) { const k = pk + '|' + id(idx[3 * t + j]); if (grupos.has(k)) par[raiz(t)] = raiz(grupos.get(k)); else grupos.set(k, t); }
  }
  const trozos = new Map();
  for (let t = 0; t < N; t++) {
    if (clase[t] === 'f') continue;
    const r = raiz(t); if (!trozos.has(r)) trozos.set(r, { box: new THREE.Box3(), area: 0, tris: [] });
    const z = trozos.get(r); z.tris.push(t); z.area += normales[t][1];
    for (let j = 0; j < 3; j++) z.box.expandByPoint(P[idx[3 * t + j]]);
  }
  for (const z of trozos.values()) {
    const s = z.box.getSize(new THREE.Vector3()), alto = s.y, ancho = Math.hypot(s.x, s.z);
    let c = 'liso';
    const lleno = z.area / Math.max(ancho * alto, 1e-6);   // muro macizo ≈ 1; pilar + borde en el mismo plano ≈ poco
    if (alto >= 3 && z.area >= 8 && lleno >= 0.6) c = 'w';
    else if (ancho >= 0.6 && ancho <= 2.2 && alto >= 1.7 && alto <= 2.9) c = 'puerta';
    else if (ancho >= 0.4 && ancho <= 2.2 && alto >= 0.4 && alto < 1.7) c = 'ventana';
    PIEZAS_STATS[c] = (PIEZAS_STATS[c] || 0) + 1;
    if (alto >= 3 && z.area >= 8) (PIEZAS_STATS.grandes ||= []).push([c, +ancho.toFixed(1), +alto.toFixed(1), +z.area.toFixed(1), +lleno.toFixed(2)]);
    for (const t of z.tris) clase[t] = c;
  }
  return { idx, clase };
}
// Reordena los triángulos por clase y crea un grupo (material) por clase, en el orden dado
function agrupar(mesh, { idx, clase }, orden) {
  const g = mesh.geometry, listas = orden.map(() => []);
  for (let t = 0; t < clase.length; t++) listas[orden.indexOf(clase[t])].push(idx[3 * t], idx[3 * t + 1], idx[3 * t + 2]);
  g.setIndex(listas.flat()); g.clearGroups();
  let ini = 0; listas.forEach((l, i) => { if (l.length) g.addGroup(ini, l.length, i); ini += l.length; });
}

export function texturizar(root) {
  root.updateMatrixWorld(true);
  const proc = { wood: wood(), stone: stone(), metal: corrugated(), wall: plaster() };
  for (const k in proc) proc[k].repeat.set(1 / CFG[k].tile, 1 / CFG[k].tile);
  const fotos = {}; const foto = n => fotos[n] || (fotos[n] = crearFoto(n));
  const hechos = new Set(), variantes = new Map();

  const regla = nombre => REGLAS.find(([re]) => re.test(nombre))?.[1];
  // puertas: tablas verdes en vertical, algo más oscuras · ventanas: vidrio oscuro
  const tablasV = crearFoto('tablas'); tablasV.rotation = Math.PI / 2;
  const puerta = new THREE.MeshStandardMaterial({ name: 'puerta', map: tablasV, color: 0x9a9a9a, roughness: 0.85 });
  const ventana = new THREE.MeshStandardMaterial({ name: 'ventana', color: 0x3b4954, roughness: 0.15, metalness: 0.2 });
  // material base -> material con una foto (se crea una vez por material y foto)
  function conFoto(m, nombreFoto) {
    const k = m.uuid + nombreFoto; if (variantes.has(k)) return variantes.get(k);
    const mm = m.clone(); mm.map = foto(nombreFoto); mm.color.set(0xffffff); mm.roughness = 0.9; mm.metalness = 0; mm.needsUpdate = true;
    variantes.set(k, mm); return mm;
  }
  function procedural(m) {
    if (hechos.has(m)) return; hechos.add(m);
    const c = categoria(m.name || '');
    if (c === 'glass') {
      m.transparent = true; m.opacity = 0.35; m.depthWrite = false; m.side = THREE.DoubleSide;
      if (isWhite(m.color)) m.color.set(CFG.glass.color);
      return;
    }
    if (c === 'aluminio') { m.map = null; if (isWhite(m.color)) m.color.set(CFG.aluminio.color); m.roughness = 0.45; m.metalness = 0.3; m.needsUpdate = true; return; }
    m.map = proc[c];
    if (isWhite(m.color)) {
      let col = CFG[c].color;
      if (/granite_brown/i.test(m.name)) col = 0x8a6a50;
      else if (/light_gray/i.test(m.name)) col = 0xbdbdb8;
      m.color.set(col);
    }
    m.roughness = c === 'metal' ? 0.5 : 0.9; m.metalness = c === 'metal' ? 0.15 : 0;
    m.needsUpdate = true;
  }

  root.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (categoria(mats[0].name || '') === 'glass') { mats.forEach(procedural); return; }
    boxUV(o);
    const r = mats.length === 1 ? regla(mats[0].name || '') : null;
    if (r) {
      const orden = ['w', 'f', 'puerta', 'ventana', 'liso'];
      agrupar(o, clasificar(o, r.piezas), orden);
      const liso = mats[0].clone(); procedural(liso);
      o.material = [conFoto(mats[0], r.w), r.f === null ? liso : conFoto(mats[0], r.f ?? r.w), puerta, ventana, liso];
      return;
    }
    // material suelto con regla (mesh de varios materiales): se usa la textura de pared
    const nuevos = mats.map(m => { const rr = regla(m.name || ''); if (rr) return conFoto(m, rr.w); procedural(m); return m; });
    o.material = Array.isArray(o.material) ? nuevos : nuevos[0];
  });
}
