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

function categoria(name) {
  if (/glass/i.test(name)) return 'glass';
  if (/wood|veneer/i.test(name)) return 'wood';
  if (/granite|stone|flagstone/i.test(name)) return 'stone';
  if (/metal|alumin|corrug/i.test(name)) return 'metal';
  return 'wall';
}
const CFG = {
  wood: { tile: 1.6, color: 0xb98a58 },
  stone: { tile: 2.2, color: 0xa8a49c },
  metal: { tile: 1.4, color: 0xa9aeb3 },
  wall: { tile: 3.0, color: 0xf1ede6 },
  glass: { tile: 1, color: 0x9fc4dc },
};

function boxUV(mesh, tile) {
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
    uv[2 * i] = u / tile; uv[2 * i + 1] = w / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export function texturizar(root) {
  root.updateMatrixWorld(true);
  const T = { wood: wood(), stone: stone(), metal: corrugated(), wall: plaster() };
  const hechos = new Set();
  root.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const cat = categoria(mats[0].name || '');
    if (cat !== 'glass') boxUV(o, CFG[cat].tile);
    for (const m of mats) {
      if (hechos.has(m)) continue; hechos.add(m);
      const c = categoria(m.name || '');
      if (c === 'glass') {
        m.transparent = true; m.opacity = 0.35; m.depthWrite = false; m.side = THREE.DoubleSide;
        if (isWhite(m.color)) m.color.set(CFG.glass.color);
        continue;
      }
      m.map = T[c];
      if (isWhite(m.color)) {
        let col = CFG[c].color;
        if (/granite_brown/i.test(m.name)) col = 0x8a6a50;
        else if (/light_gray/i.test(m.name)) col = 0xbdbdb8;
        m.color.set(col);
      }
      m.roughness = c === 'metal' ? 0.5 : 0.9; m.metalness = c === 'metal' ? 0.15 : 0;
      m.needsUpdate = true;
    }
  });
}
