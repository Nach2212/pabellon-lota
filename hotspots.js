import * as THREE from 'three';

// Puntos de información (hotspots): íconos en el modelo que abren una imagen con texto.
// Datos en ./hotspots.json. Con ?editar en la URL aparece el editor (colocar, mover, exportar).
const CLAVE = 'pabellon.hotspots.v1';
const $ = id => document.getElementById(id);
const HIT = 30;          // px de tolerancia al tocar un ícono
const CERCA = 3.0;       // m: distancia a la que aparece el aviso "Ver"

function icono(color) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = color; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
  g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff';                                   // cámara
  g.beginPath(); g.roundRect(30, 46, 68, 44, 8); g.fill();
  g.fillRect(48, 38, 20, 12);
  g.fillStyle = color; g.beginPath(); g.arc(64, 68, 13, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 68, 7, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export async function crearHotspots(ctx) {
  const { scene, camera, dom, pick, toast, editable } = ctx;
  const texN = icono('#1f6fd1'), texS = icono('#e8590c');
  let items = [], lugares = [], sel = null, placing = false, editing = false, walk = false, imagenes = [];
  const sprites = new Map();
  const ray = new THREE.Raycaster();
  const _v = new THREE.Vector3();

  // ---------- datos ----------
  async function cargarArchivo() {
    try { const r = await fetch('./hotspots.json', { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); return { puntos: j.puntos || [], lugares: j.lugares || [] }; } } catch (_) {}
    return { puntos: [], lugares: [] };
  }
  try { const r = await fetch('./imagenes/lista.json'); if (r.ok) imagenes = await r.json(); } catch (_) {}
  { const a = await cargarArchivo(); items = a.puntos; lugares = a.lugares; }
  if (editable) {   // borrador local del editor (formato nuevo {puntos,lugares}; antes era solo la lista de puntos)
    try {
      const l = JSON.parse(localStorage.getItem(CLAVE) || 'null');
      if (Array.isArray(l) && l.length) items = l;
      else if (l && (l.puntos?.length || l.lugares?.length)) { items = l.puntos || []; lugares = l.lugares || []; }
    } catch (_) {}
  }
  function guardar() {
    if (!editable) return;
    try { localStorage.setItem(CLAVE, JSON.stringify({ puntos: items, lugares })); }
    catch (_) { toast('No pude guardar el borrador en el navegador (fotos muy pesadas). Exporta el JSON.'); }
  }
  // Pone la imagen; si el hosting no sirve el .jpg (p. ej. la versión dentro de Claude), usa el respaldo <archivo>.b64.txt
  function ponerImg(el, src) {
    el.onerror = null; el.removeAttribute('src');
    if (!src) return;
    if (!/^data:/.test(src)) el.onerror = async () => {
      el.onerror = null;
      try { const r = await fetch(src + '.b64.txt'); if (r.ok) el.src = 'data:image/jpeg;base64,' + (await r.text()).replace(/\s/g, ''); } catch (_) {}
    };
    el.src = src;
  }
  const rutaImg = s => !s ? '' : (/^(data:|https?:|\.\/|\/)/.test(s) ? s : './imagenes/' + s);

  // ---------- íconos 3D ----------
  function crearSprite(it) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texN, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false }));
    s.scale.set(0.07, 0.07, 1); s.renderOrder = 10; s.position.fromArray(it.pos);
    scene.add(s); sprites.set(it.id, s); return s;
  }
  function sync() {
    for (const [id, s] of sprites) if (!items.find(i => i.id === id)) { scene.remove(s); s.material.dispose(); sprites.delete(id); }
    for (const it of items) { const s = sprites.get(it.id) || crearSprite(it); s.position.fromArray(it.pos); s.material.map = it.id === sel ? texS : texN; }
  }

  // visibilidad: oculto si hay una pared en medio (se revisa cada rato, no en cada cuadro)
  const vis = new Map(); let tVis = 0;
  function calcVis() {
    for (const it of items) {
      _v.fromArray(it.pos).sub(camera.position); const d = _v.length(); _v.normalize();
      ray.set(camera.position, _v); ray.far = Math.max(0.01, d - 0.25);
      vis.set(it.id, pick(ray).length === 0);
    }
  }
  function aPantalla(p) { _v.fromArray(p).project(camera); return { x: (_v.x + 1) / 2 * innerWidth, y: (1 - _v.y) / 2 * innerHeight, z: _v.z }; }
  function bajoDedo(x, y) {
    let best = null, bd = HIT;
    for (const it of items) {
      if (!editing && vis.get(it.id) === false) continue;
      const s = aPantalla(it.pos); if (s.z > 1 || s.z < -1) continue;
      const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  // ---------- ventana con imagen ----------
  function abrir(it) {
    $('hs-img').style.display = it.imagen ? 'block' : 'none'; ponerImg($('hs-img'), rutaImg(it.imagen));
    $('hs-tit').textContent = it.titulo || ''; $('hs-txt').textContent = it.texto || '';
    $('hs').style.display = 'flex'; ctx.onModal?.(true);
  }
  function cerrar() { $('hs').style.display = 'none'; ponerImg($('hs-img'), ''); ctx.onModal?.(false); }
  $('hs-x').onclick = cerrar; $('hs').addEventListener('pointerdown', e => { if (e.target === $('hs')) cerrar(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') cerrar(); });

  // aviso "Ver" al estar cerca (modo recorrido)
  let cercano = null;
  $('cerca').onclick = () => cercano && abrir(cercano);
  function actualizarCerca() {
    let best = null, bd = CERCA;
    if (walk && !editing) for (const it of items) { if (vis.get(it.id) === false) continue; const d = camera.position.distanceTo(_v.fromArray(it.pos)); if (d < bd) { bd = d; best = it; } }
    if (best !== cercano) { cercano = best; $('cerca').style.display = best ? 'block' : 'none'; if (best) $('cerca').textContent = '📷 ' + (best.titulo || 'Ver imagen'); }
  }

  // ---------- editor ----------
  // confirmación en dos toques (confirm() está bloqueado dentro de Claude)
  function doble(btn, fn, texto = '¿Seguro?') {
    const orig = btn.textContent; let t = null;
    btn.onclick = () => {
      if (t) { clearTimeout(t); t = null; btn.textContent = orig; fn(); return; }
      btn.textContent = texto; t = setTimeout(() => { t = null; btn.textContent = orig; }, 3000);
    };
  }
  const nuevoId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const cur = () => items.find(i => i.id === sel);
  function select(id) { sel = id; sync(); pintarPanel(); }
  function pintarPanel() {
    const lista = $('ed-lista'); lista.innerHTML = '';
    items.forEach((it, n) => { const b = document.createElement('button'); b.textContent = `${n + 1}. ${it.titulo || '(sin título)'}`; b.className = it.id === sel ? 'on' : ''; b.onclick = () => select(it.id); lista.appendChild(b); });
    const lg = $('ed-lugares'); lg.innerHTML = '';
    lugares.forEach((l, n) => {
      const f = document.createElement('div'); f.className = 'lug';
      const a = document.createElement('button'); a.textContent = '📍 ' + l.nombre; a.onclick = () => ctx.irVista?.(l);
      const x = document.createElement('button'); x.textContent = '✕'; doble(x, () => { lugares.splice(n, 1); guardar(); pintarPanel(); }, '¿Seguro?');
      f.append(a, x); lg.appendChild(f);
    });
    const it = cur(); $('ed-det').style.display = it ? 'block' : 'none';
    if (!it) return;
    $('ed-tit').value = it.titulo || ''; $('ed-txt').value = it.texto || '';
    const s = $('ed-img'); s.innerHTML = '<option value="">(sin imagen)</option>' + imagenes.map(f => `<option value="${f}">${f}</option>`).join('') + (it.imagen && /^data:/.test(it.imagen) ? '<option value="__sub" selected>Foto subida</option>' : '');
    if (it.imagen && !/^data:/.test(it.imagen)) s.value = it.imagen;
    ponerImg($('ed-th'), rutaImg(it.imagen)); $('ed-th').style.display = it.imagen ? 'block' : 'none';
  }
  $('ed-tit').oninput = e => { const it = cur(); if (it) { it.titulo = e.target.value; guardar(); const b = $('ed-lista').children[items.indexOf(it)]; if (b) b.textContent = `${items.indexOf(it) + 1}. ${it.titulo || '(sin título)'}`; } };
  $('ed-txt').oninput = e => { const it = cur(); if (it) { it.texto = e.target.value; guardar(); } };
  $('ed-img').onchange = e => { const it = cur(); if (!it || e.target.value === '__sub') return; it.imagen = e.target.value; guardar(); pintarPanel(); };
  $('ed-file').onchange = e => {
    const f = e.target.files[0], it = cur(); if (!f || !it) return;
    const im = new Image(); im.onload = () => {
      const k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      it.imagen = c.toDataURL('image/jpeg', 0.82); guardar(); pintarPanel(); URL.revokeObjectURL(im.src);
    };
    im.src = URL.createObjectURL(f); e.target.value = '';
  };
  $('ed-add').onclick = () => { placing = true; minimizar(true); toast('Toca en el modelo el lugar donde va el punto'); document.body.classList.add('placing'); };
  $('ed-mira').onclick = () => {
    ray.setFromCamera(new THREE.Vector2(0, 0), camera); ray.far = Infinity;
    const h = pick(ray)[0]; if (!h) { toast('No hay nada en la mira'); return; } crear(h);
  };
  $('ed-arriba').onclick = () => mover(0.1); $('ed-abajo').onclick = () => mover(-0.1);
  function mover(dy) { const it = cur(); if (!it) return; it.pos[1] += dy; sync(); guardar(); }
  $('ed-ir').onclick = () => { const it = cur(); if (it) ctx.irA?.(new THREE.Vector3().fromArray(it.pos)); };
  doble($('ed-del'), () => { const it = cur(); if (!it) return; items = items.filter(i => i !== it); sel = null; sync(); guardar(); pintarPanel(); }, '¿Seguro? Toca otra vez');
  $('ed-ver').onclick = () => { const it = cur(); if (it) abrir(it); };
  $('ed-exp').onclick = () => {
    const json = JSON.stringify({ version: 2, puntos: items, lugares }, null, 2);
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = 'hotspots.json'; a.click(); } catch (_) {}
    const caja = $('ed-out'); caja.style.display = 'block'; caja.value = json; caja.select();
    (navigator.clipboard?.writeText(json) || Promise.reject()).then(() => toast('Copiado al portapapeles ✔ (también quedó el texto abajo). Mándaselo a Claude.'), () => toast('Copia el texto de abajo (Ctrl+A, Ctrl+C) y mándaselo a Claude.'));
  };
  doble($('ed-reset'), async () => { try { localStorage.removeItem(CLAVE); } catch (_) {} { const a = await cargarArchivo(); items = a.puntos; lugares = a.lugares; } sel = null; sync(); pintarPanel(); }, '¿Seguro? Toca otra vez');
  $('ed-lug').onclick = () => {
    const v = ctx.getVista?.(); if (!v) { toast('Entra en "Recorrido" y párate donde quieras guardar el lugar'); return; }
    const nombre = $('ed-lug-nom').value.trim(); if (!nombre) { toast('Escribe un nombre para el lugar (ej. Entrada, Segundo piso)'); $('ed-lug-nom').focus(); return; }
    $('ed-lug-nom').value = '';
    lugares.push({ nombre, pos: v.pos.map(n => +n.toFixed(2)), yaw: +v.yaw.toFixed(3) }); guardar(); pintarPanel(); toast('Lugar guardado: ' + nombre);
  };
  $('ed-x').onclick = () => setEditing(false);
  $('ed-min').onclick = () => { const m = $('ed').classList.toggle('min'); $('ed-min').textContent = m ? '▴' : '▾'; };
  const minimizar = v => { $('ed').classList.toggle('min', v); $('ed-min').textContent = v ? '▴' : '▾'; };

  function crear(h) {
    const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize() : new THREE.Vector3(0, 1, 0);
    const p = h.point.clone().addScaledVector(n, 0.08);
    const it = { id: nuevoId(), titulo: 'Nuevo punto', texto: '', imagen: imagenes[0] || '', pos: p.toArray().map(v => +v.toFixed(3)) };
    items.push(it); minimizar(false); placing = false; document.body.classList.remove('placing'); sel = it.id; sync(); guardar(); pintarPanel();
    toast('Punto creado. Arrástralo para afinarlo y completa los datos abajo.');
  }
  function setEditing(v) {
    editing = v; $('ed').style.display = v ? 'block' : 'none'; $('edit').classList.toggle('on', v);
    if (!v) { placing = false; sel = null; document.body.classList.remove('placing'); sync(); }
    else { pintarPanel(); toast(items.length ? 'Toca un punto para editarlo · "+ Añadir" para uno nuevo' : 'Pulsa "+ Añadir punto" y toca el modelo'); }
  }
  if (editable) { $('edit').style.display = 'inline-block'; $('edit').onclick = () => setEditing(!editing); }

  // ---------- gestos (capturados antes que el resto) ----------
  const xy = e => document.pointerLockElement ? { x: innerWidth / 2, y: innerHeight / 2 } : { x: e.clientX, y: e.clientY };
  let down = null, drag = null, nDown = 0;
  addEventListener('pointerdown', e => {
    if (e.target !== dom) return;
    nDown++;
    if (editing && sel && nDown === 1) {
      const it = cur(), s = aPantalla(it.pos);
      if (Math.hypot(s.x - e.clientX, s.y - e.clientY) < HIT + 6) { drag = { id: e.pointerId }; e.stopImmediatePropagation(); e.preventDefault(); try { dom.setPointerCapture(e.pointerId); } catch (_) {} down = null; return; }
    }
    const q = xy(e); down = nDown === 1 ? { x: q.x, y: q.y, t: e.timeStamp, id: e.pointerId } : null;
  }, true);
  addEventListener('pointermove', e => {
    if (down && !document.pointerLockElement && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) down = null;
    if (!drag || e.pointerId !== drag.id) return;
    const it = cur(); if (!it) return;
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera); ray.far = Infinity;
    const h = pick(ray)[0]; if (!h) return;
    const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize() : new THREE.Vector3(0, 1, 0);
    it.pos = h.point.clone().addScaledVector(n, 0.08).toArray().map(v => +v.toFixed(3)); sync();
  }, true);
  const fin = e => {
    nDown = Math.max(0, nDown - 1);
    if (drag && e.pointerId === drag.id) { drag = null; guardar(); return; }
    const d = down; down = null;
    if (!d || e.type === 'pointercancel' || e.timeStamp - d.t > 900) return;
    const q = xy(e), hit = bajoDedo(q.x, q.y);
    if (hit) { editing ? select(hit.id) : abrir(hit); return; }
    if (editing && placing) {
      ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera); ray.far = Infinity;
      const h = pick(ray)[0]; if (h) crear(h);
    }
  };
  addEventListener('pointerup', fin, true); addEventListener('pointercancel', fin, true);

  sync();
  if (new URLSearchParams(location.search).has('editar')) setEditing(true);

  return {
    get items() { return items; },
    get lugares() { return lugares; },
    setWalk(v) { walk = v; actualizarCerca(); },
    update(dt) {
      tVis += dt;
      if (tVis > 0.2) { tVis = 0; calcVis(); actualizarCerca(); }
      for (const it of items) { const s = sprites.get(it.id); if (!s) continue; const v = vis.get(it.id) !== false; s.material.opacity = v ? 1 : (editing ? 0.3 : 0); s.visible = v || editing; }
    },
    abrir, cerrar, select, crear, get editing() { return editing; }, setEditing,
  };
}
