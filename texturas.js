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
  [/Stone_Flagstone/i,              { w: 'pintura',  f: 'calle' }],
  [/Granite_Light_Gray_1/i,         { w: 'ladrillo', f: 'calle' }],
  [/Granite_Brown/i,                { w: 'calle',    f: 'calle' }],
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

// Separa los triángulos en dos grupos: caras horizontales hacia arriba (pisos) y el resto
function dividirPisoPared(mesh) {
  const g = mesh.geometry, pos = g.attributes.position;
  const idx = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const pared = [], piso = [];
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(pos, idx[i]); b.fromBufferAttribute(pos, idx[i + 1]); c.fromBufferAttribute(pos, idx[i + 2]);
    n.subVectors(b, a).cross(c.sub(a)).applyMatrix3(nm).normalize();
    (n.y > 0.85 ? piso : pared).push(idx[i], idx[i + 1], idx[i + 2]);
  }
  g.setIndex([...pared, ...piso]); g.clearGroups();
  if (pared.length) g.addGroup(0, pared.length, 0);
  if (piso.length) g.addGroup(pared.length, piso.length, 1);
}

export function texturizar(root) {
  root.updateMatrixWorld(true);
  const proc = { wood: wood(), stone: stone(), metal: corrugated(), wall: plaster() };
  for (const k in proc) proc[k].repeat.set(1 / CFG[k].tile, 1 / CFG[k].tile);
  const fotos = {}; const foto = n => fotos[n] || (fotos[n] = crearFoto(n));
  const hechos = new Set(), variantes = new Map();

  const regla = nombre => REGLAS.find(([re]) => re.test(nombre))?.[1];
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
      dividirPisoPared(o);
      o.material = [conFoto(mats[0], r.w), conFoto(mats[0], r.f ?? r.w)];
      return;
    }
    // material suelto con regla (mesh de varios materiales): se usa la textura de pared
    const nuevos = mats.map(m => { const rr = regla(m.name || ''); if (rr) return conFoto(m, rr.w); procedural(m); return m; });
    o.material = Array.isArray(o.material) ? nuevos : nuevos[0];
  });
}
