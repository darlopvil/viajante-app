/* =====================================================================
   App web del problema del viajante — Grupo L · MATI
   Todo se calcula en el navegador; el servidor solo sirve archivos.
   Distancias: en línea recta (Haversine, como Sage) o por calles (OSRM).
   ===================================================================== */
'use strict';

const VERSION = 'v1.7';
const CFG = Object.assign({ DISTANCIA_INICIAL: 'recta', OSRM_URLS: ['https://router.project-osrm.org'], OSRM_PERFIL: 'driving'}, window.CONFIG || {});
if (CFG.OSRM_URL) CFG.OSRM_URLS = [CFG.OSRM_URL];           // compatibilidad con config.js antiguos
const esPublico = (base) => /^https?:\/\//.test(base) && !base.includes(location.host);
const MAX_CIRCUITOS_EXACTO = 2.1e7;   // 12 vértices simétrico (19.958.400) · 11 dirigido (3.628.800)
const MAX_PUNTOS = 41;

const ESCENARIOS = {
  defecto: [
    ['Cartuja (almacén)', 37.4115, -6.0012], ['Alameda', 37.3990, -5.9935], ['Macarena', 37.4025, -5.9870],
    ['Nervión', 37.3861, -5.9734], ['Triana', 37.3838, -6.0068], ['Los Remedios', 37.3765, -6.0021],
    ['Prado', 37.3812, -5.9865], ['Viapol', 37.3758, -5.9782], ['Reina Mercedes', 37.3585, -5.9869],
    ['Los Bermejales', 37.3482, -5.9825],
  ],
};
ESCENARIOS.contra = [0, 1, 2, 4, 8].map((i) => ESCENARIOS.defecto[i]);
ESCENARIOS.vacio = [ESCENARIOS.defecto[0]];

const ALG = {
  nn:      { nombre: 'Vecino más cercano', desc: 'Voraz: siempre a la parada pendiente más cercana', color: '#e8590c' },
  dosopt:  { nombre: 'Vecino + 2-opt', desc: 'Mejora local: quita 2 aristas e invierte el tramo', color: '#2b8a3e' },
  kruskal: { nombre: 'Kruskal ida y vuelta', desc: 'Árbol mínimo recorrido con atajos (≤ 2 × óptimo)', descDir: 'Árbol mínimo recorrido con atajos (sin garantía en dirigido)', color: '#7048e8' },
  exacto:  { nombre: 'Exacto', desc: 'Enumera los (n−1)!/2 ciclos hamiltonianos', descDir: 'Enumera los (n−1)! ciclos dirigidos', color: '#1971c2' },
};
const ORDEN_ALG = ['nn', 'dosopt', 'kruskal', 'exacto'];

const S = {
  puntos: [], escenario: null, algoritmo: 'nn', modo: 'anadir', verArbol: false,
  modoDist: CFG.DISTANCIA_INICIAL === 'calles' ? 'calles' : 'recta',
  D: null, T: null, dirigido: false, cargandoCalles: false, errorCalles: null,
  res: {}, exacto: null, exactoEstado: 'nada', tarea: 0,
  pasos: null, paso: 0, play: null, ultimoNuevo: -1,
};

/* ---------------- Utilidades de formato ---------------- */
const fmtKm = (m) => (m / 1000).toLocaleString('es-ES', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmtPct = (x) => Math.abs(x) < 0.005 ? '0,00 %' : (x >= 0 ? '+' : '−') + Math.abs(x).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %';
const fmtEnt = (x) => x.toLocaleString('es-ES', { useGrouping: 'always' });
const fmtMin = (s) => Math.round(s / 60).toLocaleString('es-ES') + ' min';
function fmtMs(ms) {
  if (ms == null) return '—';
  const dig = ms < 0.01 ? 4 : ms < 1 ? 3 : ms < 100 ? 2 : 0;
  return ms.toLocaleString('es-ES', { minimumFractionDigits: dig, maximumFractionDigits: dig });
}
function fmtGrande(x) {
  if (x < 1e10) return fmtEnt(x);
  const e = Math.floor(Math.log10(x)), m = x / 10 ** e;
  const sup = String(e).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
  return `≈ ${m.toLocaleString('es-ES', { maximumFractionDigits: 1 })} · 10${sup}`;
}
const $ = (id) => document.getElementById(id);
/** Escapa texto para meterlo en HTML (los nombres de las paradas los escribe el usuario). */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nom = (k) => `${esc(S.puntos[k].nombre)} (${k})`;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const usarCalles = () => S.modoDist === 'calles' && !S.errorCalles;
const esDirigido = () => (S.D ? S.dirigido : S.modoDist === 'calles');

/** Mide una función rápida repitiéndola (los relojes del navegador tienen poca resolución). */
function medir(fn) {
  fn(); // calentamiento
  let reps = 0; const t0 = performance.now(); let t = 0;
  do { fn(); reps++; t = performance.now() - t0; } while (t < 25 && reps < 200000);
  return t / reps;
}

/* =====================================================================
   Callejero: OSRM (camino mínimo en el grafo dirigido de calles de OSM)
   ===================================================================== */
const OSRM = { cache: { tablas: {}, tramos: {} }, cola: Promise.resolve(), ultimo: 0, pedidas: new Set(), fallidas: new Set(), base: null };
const claveP = (p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;
const claveTramo = (a, b) => claveP(S.puntos[a]) + '>' + claveP(S.puntos[b]);

function cargarCache() {
  try { const c = JSON.parse(localStorage.getItem('tsp-osrm') || 'null'); if (c) { Object.assign(OSRM.cache.tablas, c.tablas); Object.assign(OSRM.cache.tramos, c.tramos); } } catch { /* sin almacenamiento */ }
  // Caché opcional servida junto a la web (plan B si el servidor de rutas falla el día de la exposición)
  fetch('cache-osrm.json').then((r) => (r.ok ? r.json() : null)).then((c) => {
    if (!c) return;
    Object.assign(OSRM.cache.tablas, c.tablas); Object.assign(OSRM.cache.tramos, c.tramos);
    if (S.modoDist === 'calles') dibujar();
  }).catch(() => {});
}
function guardarCache() {
  try { localStorage.setItem('tsp-osrm', JSON.stringify(OSRM.cache)); }
  catch { OSRM.cache.tramos = {}; try { localStorage.setItem('tsp-osrm', JSON.stringify(OSRM.cache)); } catch { /* lleno */ } }
}

/** Pide algo a OSRM. Prueba los servidores de config.js en orden
    y se queda con el primero que responde. Al público, como mucho una petición por segundo. */
function pedirOSRM(ruta) {
  const p = OSRM.cola.then(async () => {
    const bases = OSRM.base ? [OSRM.base, ...CFG.OSRM_URLS.filter((b) => b !== OSRM.base)] : CFG.OSRM_URLS;
    let ultimoError = null;
    for (const base of bases) {
      if (esPublico(base)) {
        const espera = OSRM.ultimo + 1000 - Date.now();
        if (espera > 0) await dormir(espera);
        OSRM.ultimo = Date.now();
      }
      try {
        const r = await fetch(`${base.replace(/\/$/, '')}/${ruta}`);
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.code !== 'Ok') throw new Error(j.message || j.code || `HTTP ${r.status}`);
        OSRM.base = base;
        return j;
      } catch (e) { ultimoError = e; }
    }
    throw ultimoError || new Error('sin servidor de rutas');
  });
  OSRM.cola = p.catch(() => {});
  return p;
}

/** Matriz de distancias (m) y tiempos (s) por calles. d(i,j) ≠ d(j,i) en general. */
async function tablaCalles(puntos) {
  const coords = puntos.map(claveP).join(';');
  if (OSRM.cache.tablas[coords]) return OSRM.cache.tablas[coords];
  const j = await pedirOSRM(`table/v1/${CFG.OSRM_PERFIL}/${coords}?annotations=distance,duration`);
  OSRM.fallidas.clear();          // el servidor vuelve a responder: se pueden reintentar los trazados
  if (!j.distances) throw new Error('el servidor no devuelve distancias');
  const fila = j.distances.findIndex((f) => f.some((x) => x == null));
  if (fila >= 0) throw new Error(`no hay ruta por carretera para el punto ${fila}: muévelo a una calle`);
  const t = { D: j.distances.map((f) => f.map(Math.round)), T: j.durations ? j.durations.map((f) => f.map(Math.round)) : null,
             // dónde «engancha» cada punto con la calle más cercana y a qué distancia (m)
             ajuste: (j.sources || []).map((s) => ({ ll: [s.location[1], s.location[0]], m: Math.round(s.distance || 0) })) };
  for (let i = 0; i < t.D.length; i++) t.D[i][i] = 0;
  OSRM.cache.tablas[coords] = t; guardarCache();
  return t;
}

/** Pide el trazado por calles de una ruta y guarda cada tramo por separado. */
function pedirTrazado(ruta, cerrar) {
  const seq = cerrar ? ruta.concat(ruta[0]) : ruta.slice();
  const coords = seq.map((k) => claveP(S.puntos[k])).join(';');
  if (OSRM.pedidas.has(coords) || OSRM.fallidas.has(coords)) return;
  OSRM.pedidas.add(coords);
  pintarEstadoCalles();
  pedirOSRM(`route/v1/${CFG.OSRM_PERFIL}/${coords}?overview=false&steps=true&geometries=geojson&continue_straight=false`)
    .then((j) => {
      const coordsSeq = coords.split(';');
      j.routes[0].legs.forEach((leg, k) => {
        const g = [];
        leg.steps.forEach((st) => st.geometry.coordinates.forEach(([lon, lat]) => {
          const u = g[g.length - 1];
          if (!u || u[0] !== lat || u[1] !== lon) g.push([lat, lon]);
        }));
        OSRM.cache.tramos[coordsSeq[k] + '>' + coordsSeq[k + 1]] = g;
      });
      guardarCache(); dibujar();
    })
    .catch((e) => { OSRM.fallidas.add(coords); aviso('No se pudo trazar por calles: ' + e.message); })
    .finally(() => { OSRM.pedidas.delete(coords); pintarEstadoCalles(); });
}

/* =====================================================================
   Mapa
   ===================================================================== */
// padding grande: las líneas se pintan también fuera de la pantalla y no aparecen «a trozos» al moverse
const mapa = L.map('mapa', { zoomControl: true, zoomSnap: 0.25, zoomDelta: 0.5, renderer: L.svg({ padding: 1.5 }) }).setView([37.383, -5.99], 13);
const ATR_OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · rutas: <a href="https://project-osrm.org">OSRM</a>';
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const capas = {};
capas['Callejero gris'] = L.tileLayer(OSM_URL, { maxZoom: 19, keepBuffer: 6, attribution: ATR_OSM, className: 'teselas-gris' });
capas['OpenStreetMap a color'] = L.tileLayer(OSM_URL, { maxZoom: 19, keepBuffer: 6, attribution: ATR_OSM });
Object.values(capas)[0].addTo(mapa);
L.control.layers(capas, null, { position: 'topright' }).addTo(mapa);
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(mapa);
const BotonEncuadrar = L.Control.extend({
  options: { position: 'topleft' },
  onAdd() {
    const b = L.DomUtil.create('a', 'leaflet-bar encuadrar');
    b.href = '#'; b.title = 'Encuadrar todas las paradas'; b.innerHTML = '⤢';
    L.DomEvent.on(b, 'click', (e) => { L.DomEvent.stop(e); encuadrar(); });
    return b;
  },
});
new BotonEncuadrar().addTo(mapa);

// El árbol mínimo va en su propia capa, POR ENCIMA de la ruta: así se ven también las aristas
// del árbol que coinciden con tramos de la ruta (si no, quedarían tapadas).
mapa.createPane('arbol').style.zIndex = 450;
const rendArbol = L.svg({ pane: 'arbol', padding: 1.5 });
const capaArbol = L.layerGroup().addTo(mapa);
const capaRuta = L.layerGroup().addTo(mapa);
const capaTrazas = L.layerGroup().addTo(mapa);   // tramos de la ruta y sus flechas
const capaMarcas = L.layerGroup().addTo(mapa);

mapa.on('click', (e) => {
  if (S.modo === 'almacen') {
    S.puntos[0].lat = +e.latlng.lat.toFixed(4); S.puntos[0].lon = +e.latlng.lng.toFixed(4);
    aviso('Almacén movido');
  } else {
    if (S.puntos.length >= MAX_PUNTOS) { aviso(`Máximo ${MAX_PUNTOS - 1} entregas`); return; }
    S.puntos.push({ nombre: nombreNuevo(), lat: +e.latlng.lat.toFixed(4), lon: +e.latlng.lng.toFixed(4) });
    S.ultimoNuevo = S.puntos.length - 1;
  }
  cambioPuntos(true);
});

function icono(k) {
  const alm = k === 0;
  return L.divIcon({
    className: '', iconSize: alm ? [30, 30] : [26, 26], iconAnchor: alm ? [15, 15] : [13, 13],
    html: `<div class="mk ${alm ? 'almacen' : ''} ${k === S.ultimoNuevo ? 'nuevo' : ''}">${k}</div>`,
  });
}

function dibujarMarcas() {
  capaMarcas.clearLayers();
  S.puntos.forEach((p, k) => {
    const m = L.marker([p.lat, p.lon], { icon: icono(k), draggable: true, zIndexOffset: k === 0 ? 1000 : 0, autoPan: true });
    m.bindTooltip(`${k} · ${esc(p.nombre)}`, { direction: 'top', offset: [0, -12] });
    m.on('dragend', (e) => {
      const ll = e.target.getLatLng();
      p.lat = +ll.lat.toFixed(4); p.lon = +ll.lng.toFixed(4);
      cambioPuntos(true);
    });
    m.on('contextmenu', () => borrar(k));
    capaMarcas.addLayer(m);
  });
  S.ultimoNuevo = -1;
}

const ll = (k) => [S.puntos[k].lat, S.puntos[k].lon];

function linea(a, b, color, opts = {}) {
  return L.polyline([ll(a), ll(b)], {
    color, weight: opts.peso || 4, opacity: opts.opacidad ?? 0.9, dashArray: opts.disc ? '7 7' : null, lineCap: 'round', interactive: false,
  });
}

/* ---------- Tramos y flechas de sentido ----------
   · Flechas cada ~SEP píxeles de pantalla: al acercarse aparecen más.
   · Por calles, cada tramo se desplaza unos píxeles a su derecha (como un carril). Si la
     furgoneta pasa dos veces por la misma calle, una en cada sentido, se ven dos líneas
     paralelas con flechas opuestas en vez de una sola con flechas contradictorias.
   · Al pasar el ratón por un tramo se ve cuál es: «Tramo 5 de 10: Nervión (4) → Prado (7)».
   Todo se recalcula al hacer zoom o mover el mapa. */
const SEP_FLECHAS = 110;         // píxeles entre flechas
const TAM_FLECHA = 30;           // tamaño en píxeles
const CARRIL = 5;                // píxeles de desplazamiento por calles
let trazasDibujadas = [];        // [{ g: [[lat, lon], …], color, estilo, texto }]

function iconoFlecha(ang, color) {
  return L.divIcon({ className: '', iconSize: [TAM_FLECHA, TAM_FLECHA], iconAnchor: [TAM_FLECHA / 2, TAM_FLECHA / 2],
    html: `<div class="flecha" style="transform:rotate(${ang.toFixed(1)}deg)"><svg width="${TAM_FLECHA}" height="${TAM_FLECHA}" viewBox="0 0 14 14">` +
          `<path d="M7 0.9 L13.2 12.9 L7 9.6 L0.8 12.9 Z" fill="${color}" stroke="#fff" stroke-width="1.1" stroke-linejoin="round"/></svg></div>` });
}

/** Desplaza una línea (en píxeles de pantalla) `off` píxeles hacia la derecha de su sentido de marcha. */
function desplazar(pts, off) {
  if (!off || pts.length < 2) return pts;
  const nrm = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x, dy = pts[i + 1].y - pts[i].y, l = Math.hypot(dx, dy);
    nrm.push(l > 1e-9 ? L.point(-dy / l, dx / l) : (nrm[i - 1] || L.point(0, 0)));
  }
  return pts.map((p, i) => {
    const a = nrm[Math.max(0, i - 1)], b = nrm[Math.min(nrm.length - 1, i)];
    let mx = a.x + b.x, my = a.y + b.y; const ml = Math.hypot(mx, my);
    if (ml < 1e-9) { mx = b.x; my = b.y; } else { mx /= ml; my /= ml; }
    const f = off / Math.max(mx * b.x + my * b.y, 0.5);   // esquinas: sin picos exagerados
    return L.point(p.x + mx * f, p.y + my * f);
  });
}

function pintarTrazas() {
  capaTrazas.clearLayers();
  const visibles = mapa.getBounds().pad(0.6);
  const off = usarCalles() ? CARRIL : 0;
  for (const { g, color, estilo, texto } of trazasDibujadas) {
    const pts = desplazar(g.map((p) => mapa.latLngToLayerPoint(p)), off);
    const linea = L.polyline(pts.map((p) => mapa.layerPointToLatLng(p)), estilo);
    if (texto) linea.bindTooltip(texto, { sticky: true, direction: 'top', offset: [0, -8] });
    capaTrazas.addLayer(linea);

    // Flechas repartidas a lo largo del tramo, centradas
    const segs = []; let total = 0;
    for (let i = 0; i < pts.length - 1; i++) { const d = pts[i].distanceTo(pts[i + 1]); segs.push(d); total += d; }
    if (total < 1) continue;
    const num = Math.max(1, Math.floor(total / SEP_FLECHAS));
    const paso = total / num;
    // Empieza al 35 % del primer hueco: en dos tramos opuestos por la misma calle las flechas no se tapan
    let objetivo = paso * 0.35, acum = 0, i = 0;
    for (let k = 0; k < num; k++, objetivo += paso) {
      while (i < segs.length - 1 && acum + segs[i] < objetivo) { acum += segs[i]; i++; }
      const t = segs[i] ? (objetivo - acum) / segs[i] : 0;
      const p = pts[i].add(pts[i + 1].subtract(pts[i]).multiplyBy(Math.min(1, Math.max(0, t))));
      const pos = mapa.layerPointToLatLng(p);
      if (!visibles.contains(pos)) continue;
      const v = pts[i + 1].subtract(pts[i]);
      const ang = Math.atan2(v.x, -v.y) * 180 / Math.PI;       // 0° = hacia arriba en pantalla
      capaTrazas.addLayer(L.marker(pos, { icon: iconoFlecha(ang, color), interactive: false, keyboard: false }));
    }
  }
}
mapa.on('zoomend moveend', pintarTrazas);

function etiquetaDist(pos, m) {
  return L.marker(pos, { interactive: false, icon: L.divIcon({ className: '', iconSize: null, html: `<div class="etq-dist">${fmtKm(m)} km</div>` }) });
}

/** Trazado de un tramo a→b: por calles si lo tenemos, si no en línea recta. */
function traza(a, b) {
  if (usarCalles()) { const g = OSRM.cache.tramos[claveTramo(a, b)]; if (g && g.length > 1) return { g, calles: true }; }
  return { g: [ll(a), ll(b)], calles: false };
}

/** Dibuja un ciclo (o un camino si no se cierra) con flechas; el tramo de vuelta va discontinuo. */
function dibujarRuta(ruta, color, { cerrar = true, resaltar = null } = {}) {
  const n = ruta.length;
  const tramos = cerrar ? n : n - 1;
  let faltan = 0;
  for (let k = 0; k < tramos; k++) {
    const a = ruta[k], b = ruta[(k + 1) % n];
    const vuelta = cerrar && k === n - 1;
    const res = resaltar && resaltar.some(([x, y]) => x === a && y === b || (!esDirigido() && x === b && y === a));
    const { g, calles } = traza(a, b);
    if (usarCalles() && !calles) faltan++;
    const estilo = { color, weight: res ? 7 : 4, opacity: usarCalles() && !calles ? 0.35 : 0.9, dashArray: vuelta ? '7 7' : null, lineCap: 'round', lineJoin: 'round' };
    const texto = `Tramo ${k + 1} de ${tramos}${vuelta ? ' (vuelta)' : ''}: ${nom(a)} → ${nom(b)} · ${fmtKm(S.D[a][b])} km`;
    if (n > 1) trazasDibujadas.push({ g, color, estilo, texto });
  }
  if (faltan) pedirTrazado(ruta, cerrar);
}

/** Línea fina desde cada punto hasta la calle donde OSRM lo engancha (si está dentro de un edificio, por ejemplo). */
function dibujarEnganches() {
  if (!usarCalles() || !S.ajuste) return;
  S.ajuste.forEach((aj, k) => {
    if (!aj || aj.m < 12 || !S.puntos[k]) return;
    capaRuta.addLayer(L.polyline([ll(k), aj.ll], { color: '#495057', weight: 2, opacity: 0.8, dashArray: '2 5', interactive: false }));
    capaRuta.addLayer(L.circleMarker(aj.ll, { radius: 3.5, color: '#495057', weight: 1.5, fillColor: '#fff', fillOpacity: 1, interactive: false }));
  });
}

function dibujarArbol(arbol, color = '#495057', resaltar = null, opac = 0.85) {
  for (const [i, j] of arbol) {
    const res = resaltar && ((resaltar[0] === i && resaltar[1] === j) || (resaltar[0] === j && resaltar[1] === i));
    const l = linea(i, j, color, { peso: res ? 7 : 3, opacidad: opac, disc: !res && color === '#495057' });
    l.options.pane = 'arbol'; l.options.renderer = rendArbol;
    capaArbol.addLayer(l);
  }
}

function dibujar() {
  capaRuta.clearLayers(); capaArbol.clearLayers(); trazasDibujadas = [];
  if (S.puntos.length >= 2 && S.res.nn) {
    dibujarEnganches();
    if (S.pasos) {
      if (S.verArbol && S.algoritmo !== 'kruskal' && S.res.kruskal) dibujarArbol(S.res.kruskal.arbol);
      dibujarPaso();
    } else {
      const r = resultado(S.algoritmo);
      if (S.verArbol && S.res.kruskal) dibujarArbol(S.res.kruskal.arbol);
      if (r && r.ruta) dibujarRuta(r.ruta, ALG[S.algoritmo].color);
    }
  }
  pintarTrazas();
  leyenda();
}

function leyenda() {
  const c = ALG[S.algoritmo].color;
  let h = `<div><span class="l" style="--c:${c}"></span>${ALG[S.algoritmo].nombre}${usarCalles() ? ' (por calles)' : ' (línea recta)'}</div>
           <div><span class="l disc" style="--c:${c}"></span>Tramo de vuelta al almacén</div>`;
  if (S.verArbol || (S.pasos && S.algoritmo === 'kruskal')) h += `<div><span class="l disc" style="--c:#495057"></span>Árbol generador mínimo${S.modoDist === 'calles' ? ' (aristas del grafo)' : ''}</div>`;
  if (usarCalles() && S.ajuste && S.ajuste.some((x) => x && x.m >= 12)) h += `<div><span class="l disc" style="--c:#495057"></span>Del punto a su calle más cercana</div>`;
  if (S.pasos && S.algoritmo === 'dosopt') h += `<div><span class="l disc" style="--c:#e03131"></span>Aristas que se quitan</div>`;
  $('leyenda').innerHTML = h;
}

let tAviso = null;
function aviso(txt, ms = 2200) {
  const a = $('aviso'); a.textContent = txt; a.hidden = false;
  clearTimeout(tAviso); tAviso = setTimeout(() => (a.hidden = true), ms);
}

/* =====================================================================
   Cálculo
   ===================================================================== */
let worker = null;
function nuevoWorker() { try { return new Worker('worker-exacto.js'); } catch (e) { return null; } }

async function recalcular() {
  const n = S.puntos.length;
  const id = ++S.tarea;
  S.res = {}; S.exacto = null; S.exactoEstado = 'nada'; S.D = null; S.T = null; S.ajuste = null; S.errorCalles = null;
  if (worker) { worker.terminate(); worker = null; }
  if (n < 2) { S.exactoEstado = 'nada'; return; }

  let D;
  if (S.modoDist === 'calles') {
    S.cargandoCalles = true; pintarPanel();
    await dormir(350);                        // si se añaden varios puntos seguidos, una sola consulta
    if (id !== S.tarea) return;
    try {
      const t = await tablaCalles(S.puntos);
      if (id !== S.tarea) return;
      D = t.D; S.T = t.T; S.ajuste = t.ajuste || null;
    } catch (e) {
      if (id !== S.tarea) return;
      S.errorCalles = e.message;
      aviso('Callejero no disponible (' + e.message + '). Uso línea recta.', 4500);
      D = TSP.matrizDistancias(S.puntos);
    } finally { if (id === S.tarea) S.cargandoCalles = false; }
  } else {
    D = TSP.matrizDistancias(S.puntos);
  }
  S.D = D;
  S.dirigido = !TSP.esSimetrica(D);

  const nn = TSP.vecinoMasCercano(D);
  S.res.nn = { ...nn, ms: medir(() => TSP.vecinoMasCercano(D)) };
  const op = TSP.dosOpt(D, nn.ruta);
  // Como en la memoria: el tiempo de 2-opt incluye construir la ruta inicial.
  S.res.dosopt = { ...op, ms: medir(() => TSP.dosOpt(D, TSP.vecinoMasCercano(D).ruta)) };
  const kr = TSP.kruskalAtajos(D);
  S.res.kruskal = { ...kr, ms: medir(() => TSP.kruskalAtajos(D)) };

  if (TSP.numCircuitos(n, S.dirigido) > MAX_CIRCUITOS_EXACTO) { S.exactoEstado = 'grande'; return; }
  S.exactoEstado = 'calculando';
  const fin = (r) => {
    if (id !== S.tarea) return;
    S.exacto = r; S.exactoEstado = 'listo';
    pintarPanel(); if (S.algoritmo === 'exacto' && !S.pasos) dibujar();
  };
  const sincrono = () => { const t0 = performance.now(); const r = TSP.exacto(D); r.ms = performance.now() - t0; fin(r); };
  if (TSP.numCircuitos(n, S.dirigido) <= 50000) {   // pequeño: al momento, con tiempo medido
    const r = TSP.exacto(D); r.ms = medir(() => TSP.exacto(D)); fin(r); return;
  }
  worker = nuevoWorker();
  if (!worker) { sincrono(); return; }
  worker.onmessage = (e) => fin(e.data);
  worker.onerror = (e) => { e.preventDefault(); sincrono(); };
  worker.postMessage({ D, id });
}

function resultado(a) { return a === 'exacto' ? S.exacto : S.res[a]; }

/** manual = el usuario ha tocado las paradas: la ruta por defecto o el contraejemplo dejan de serlo. */
function cambioPuntos(manual = false) {
  if (manual && (S.escenario === 'defecto' || S.escenario === 'contra')) S.escenario = null;
  salirPasos(false);
  const p = recalcular();
  dibujarMarcas(); pintarLista(); pintarPanel(); dibujar();
  p.then(() => { pintarPanel(); dibujar(); });
}

function borrar(k) {
  if (k === 0) { aviso('El almacén no se puede borrar: usa «Mover almacén»'); return; }
  S.puntos.splice(k, 1);
  cambioPuntos(true);
}

/** Nombre para una parada nueva: «Entrega N» con un N que no esté ya en uso. Los nombres no cambian nunca solos. */
function nombreNuevo() {
  const usados = S.puntos.map((p) => +(/^Entrega (\d+)$/.exec(p.nombre) || [])[1] || 0);
  return `Entrega ${Math.max(S.puntos.length - 1, ...usados) + 1}`;
}

function cargar(nombre) {
  S.escenario = nombre;
  S.puntos = ESCENARIOS[nombre].map(([nombre, lat, lon]) => ({ nombre, lat, lon }));
  cambioPuntos();
  encuadrar();
}

function aleatorio(m) {
  m = Math.max(2, Math.min(MAX_PUNTOS - 1, m | 0));
  $('numAleatorio').value = m;
  S.escenario = 'aleatorio';
  const alm = S.puntos[0] || { nombre: 'Cartuja (almacén)', lat: 37.4115, lon: -6.0012 };
  S.puntos = [alm];
  for (let k = 1; k <= m; k++)
    S.puntos.push({ nombre: `Entrega ${k}`, lat: +(37.345 + Math.random() * 0.07).toFixed(4), lon: +(-6.015 + Math.random() * 0.05).toFixed(4) });
  cambioPuntos(); encuadrar();
}

function encuadrar() {
  if (S.puntos.length > 1) mapa.fitBounds(L.latLngBounds(S.puntos.map((p) => [p.lat, p.lon])), { paddingTopLeft: [$('comparacion').offsetWidth + 40, 30], paddingBottomRight: [40, 80] });
  else if (S.puntos.length === 1) mapa.setView([S.puntos[0].lat, S.puntos[0].lon], 13);
}

function cambiarDistancia(modo) {
  if (modo === S.modoDist) return;
  S.modoDist = modo;
  $('distancia').querySelectorAll('button').forEach((x) => x.classList.toggle('activo', x.dataset.dist === modo));
  cambioPuntos();
}

/* =====================================================================
   Panel
   ===================================================================== */
/** Solo se muestra algo mientras se consulta el callejero o si ha fallado. */
function pintarEstadoCalles() {
  const e = $('estadoCalles');
  e.hidden = true; e.className = 'estado';
  if (S.modoDist !== 'calles') return;
  if (S.cargandoCalles) { e.textContent = 'Consultando el callejero…'; e.className = 'estado cargando'; e.hidden = false; }
  else if (S.errorCalles) { e.textContent = 'Callejero no disponible (' + S.errorCalles + '). Se usa línea recta.'; e.className = 'estado error'; e.hidden = false; }
  else if (OSRM.pedidas.size) { e.textContent = 'Trazando la ruta por las calles…'; e.className = 'estado cargando'; e.hidden = false; }
}

function pintarPanel() {
  const n = S.puntos.length, dir = esDirigido();
  $('numParadas').textContent = `${Math.max(0, n - 1)} entregas + almacén`;
  $('escenarios').querySelectorAll('[data-escenario]').forEach((b) => b.classList.toggle('activo', b.dataset.escenario === S.escenario));
  pintarEstadoCalles();

  $('algoritmos').innerHTML = ORDEN_ALG.map((a) => {
    const dis = a === 'exacto' && S.exactoEstado === 'grande';
    const desc = dis ? 'Desactivado: demasiadas paradas' : (dir && ALG[a].descDir) || ALG[a].desc;
    return `<button class="alg ${S.algoritmo === a ? 'activo' : ''}" data-alg="${a}" style="--c:${ALG[a].color}" ${dis ? 'disabled' : ''}>
      <div class="nombre"><i></i>${ALG[a].nombre}</div><div class="desc">${desc}</div></button>`;
  }).join('');

  pintarTarjeta();
  pintarTabla();
}

/** La lista solo se redibuja cuando cambian las paradas: si se redibujara con cada cálculo
    (p. ej. al llegar el exacto o el callejero), se perdería lo que se esté escribiendo en un nombre. */
function pintarLista() {
  $('lista').innerHTML = S.puntos.map((p, k) => `
    <li class="${k === 0 ? 'almacen' : ''}" data-k="${k}"><span class="id">${k}</span>
      <input data-k="${k}" value="${esc(p.nombre)}" aria-label="Nombre del punto ${k}">
      ${k === 0 ? '' : `<button data-borrar="${k}" title="Borrar">✕</button>`}</li>`).join('');
}

function textoOrden(ruta) {
  return ruta.concat(0).map((k) => `<span class="p"><b>${k}</b> ${esc(S.puntos[k].nombre)}</span>`).join(' → ');
}

function minutos(ruta) {
  if (!S.T) return null;
  let s = 0; for (let k = 0; k < ruta.length; k++) s += S.T[ruta[k]][ruta[(k + 1) % ruta.length]];
  return s;
}

function pintarTarjeta() {
  const t = $('tarjeta');
  const a = S.algoritmo, c = ALG[a].color;
  t.style.setProperty('--c', c);
  if (S.puntos.length < 2) { t.innerHTML = '<p class="explica">Pincha en el mapa para añadir puntos de entrega.</p>'; return; }
  if (S.cargandoCalles || !S.res.nn) { t.innerHTML = '<div class="km">…</div><p class="explica">Consultando las distancias por calles…</p>'; return; }
  if (a === 'exacto' && S.exactoEstado === 'calculando') {
    t.innerHTML = `<div class="km">…</div><p class="explica">Revisando ${fmtEnt(TSP.numCircuitos(S.puntos.length, S.dirigido))} ciclos hamiltonianos…</p>`; return;
  }
  const r = resultado(a);
  if (!r && a === 'exacto' && S.exactoEstado === 'grande') {
    t.innerHTML = `<p class="explica">Con ${S.puntos.length - 1} entregas hay ${fmtGrande(TSP.numCircuitos(S.puntos.length, S.dirigido))} ciclos posibles: el exacto no es viable. Elige otro algoritmo.</p>`;
    return;
  }
  if (!r) { t.innerHTML = '<p class="explica">Sin resultado.</p>'; return; }
  const opt = S.exacto && S.exacto.metros;
  let met = `<span>Tiempo de cálculo: <b>${fmtMs(r.ms)} ms</b></span>`;
  if (opt) met = `<span>Sobre el óptimo: <b>${fmtPct(100 * (r.metros - opt) / opt)}</b></span>` + met;
  const min = minutos(r.ruta);
  if (min != null) met += `<span>Conducción: <b>${fmtMin(min)}</b></span>`;
  if (a === 'kruskal') met += `<span>Árbol mínimo: <b>${fmtKm(r.peso)} km</b></span><span>Ida y vuelta por el árbol: <b>${fmtKm(r.paseoDoble)} km</b></span>`;
  if (a === 'exacto') met += `<span>Ciclos revisados: <b>${fmtEnt(r.circuitos)}</b></span>`;
  if (a === 'dosopt' && S.res.nn) {
    const ah = S.res.nn.metros - r.metros;
    met += `<span>Ahorro frente al vecino: <b>${fmtKm(ah)} km (${(100 * ah / S.res.nn.metros).toLocaleString('es-ES', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} %)</b></span>`;
  }
  t.innerHTML = `
    <div class="km">${fmtKm(r.metros)} <small>km</small></div>
    <div class="metricas">${met}</div>
    <div class="orden">${textoOrden(r.ruta)}</div>
    <div class="acciones">${a === 'exacto' ? '<p class="explica">El exacto no tiene paso a paso: prueba todos los ciclos y se queda con el menor.</p>'
      : '<button class="btn" id="btnPasos">Ver paso a paso</button>'}</div>`;
  const b = $('btnPasos'); if (b) b.onclick = entrarPasos;
}

function pintarTabla() {
  const n = S.puntos.length;
  if (n < 2 || !S.res.kruskal) { $('tabla').innerHTML = ''; $('notaTabla').textContent = S.cargandoCalles ? 'Consultando el callejero…' : ''; return; }
  const opt = S.exacto && S.exacto.metros;
  const cota = S.res.kruskal.peso;
  const ref = opt || cota;
  const filas = ORDEN_ALG.map((a) => ({ a, r: resultado(a) }));
  const maxM = Math.max(...filas.filter((f) => f.r).map((f) => f.r.metros));
  const calles = S.modoDist === 'calles' && !S.errorCalles;
  let h = `<tr><th>Método</th><th>km${calles ? ' (calles)' : ''}</th><th>${opt ? '% sobre óptimo' : '% sobre cota'}</th><th>ms</th></tr>`;
  for (const { a, r } of filas) {
    let km = '—', pct = '—', ms = '—', barra = '';
    if (r) {
      km = fmtKm(r.metros); ms = fmtMs(r.ms);
      const p = 100 * (r.metros - ref) / ref;
      pct = Math.abs(p) < 0.005 && opt ? '<span class="bueno">0,00 %</span>' : fmtPct(p);
      barra = `<div class="barra" style="width:${(100 * r.metros / maxM).toFixed(1)}%"></div>`;
    } else if (a === 'exacto') {
      km = S.exactoEstado === 'calculando' ? 'calculando…' : 'no viable';
    }
    h += `<tr class="fila ${S.algoritmo === a ? 'sel' : ''}" data-alg="${a}" style="--c:${ALG[a].color}">
      <td><span class="punto"></span>${ALG[a].nombre}${barra}</td><td>${km}</td><td>${pct}</td><td>${ms}</td></tr>`;
  }
  h += `<tr class="cota"><td>Árbol mínimo (cota inferior)</td><td>${fmtKm(cota)}</td><td>${opt ? fmtPct(100 * (cota - opt) / opt) : '—'}</td><td>${fmtMs(S.res.kruskal.ms)}</td></tr>`;
  $('tabla').innerHTML = h;
  // Solo se explica algo cuando no hay óptimo con el que comparar.
  $('notaTabla').innerHTML = opt ? ''
    : S.exactoEstado === 'grande'
      ? `${fmtGrande(TSP.numCircuitos(n, S.dirigido))} ciclos posibles: el exacto no es viable. Se compara con la cota del árbol mínimo.`
      : 'Calculando el óptimo…';
}

/* =====================================================================
   Paso a paso
   ===================================================================== */
function construirPasos(a) {
  const D = S.D, P = [];
  const dosVeces = TSP.esSimetrica(D);
  if (a === 'nn') {
    const pasos = []; TSP.vecinoMasCercano(D, pasos);
    pasos.forEach((p) => P.push(p.tipo === 'vuelta'
      ? { ruta: p.ruta, cerrar: true, res: [[p.desde, 0]], texto: `No quedan entregas: vuelta al almacén desde ${nom(p.desde)}, ${fmtKm(p.d)} km. <b>Total: ${fmtKm(TSP.coste(D, p.ruta))} km.</b>` }
      : { ruta: p.ruta, cerrar: false, res: [[p.desde, p.hasta]], texto: `Desde ${nom(p.desde)}, la entrega pendiente más cercana es <b>${nom(p.hasta)}</b>: ${fmtKm(p.d)} km.` }));
  } else if (a === 'dosopt') {
    const ini = TSP.vecinoMasCercano(D).ruta, pasos = [];
    const fin = TSP.dosOpt(D, ini, pasos);
    P.push({ ruta: ini, cerrar: true, texto: `Partimos de la ruta del vecino más cercano: <b>${fmtKm(TSP.coste(D, ini))} km</b>. Buscamos dos aristas que, al cambiarlas, acorten el ciclo.` });
    pasos.forEach((p, k) => P.push({ ruta: p.ruta, cerrar: true, quitadas: p.quitadas, res: p.puestas,
      texto: `Intercambio ${k + 1}: quitamos ${p.quitadas.map(([x, y]) => `${x}–${y}`).join(' y ')}, ponemos ${p.puestas.map(([x, y]) => `${x}–${y}`).join(' y ')} e invertimos el tramo intermedio${dosVeces ? '' : ' (que ahora se recorre en sentido contrario)'}. Ahorro ${fmtKm(p.ahorro)} km → <b>${fmtKm(p.metros)} km</b>.` }));
    const opt = S.exacto && S.exacto.metros;
    P.push({ ruta: fin.ruta, cerrar: true, texto: `Ningún par de aristas mejora más: <b>óptimo local</b> con ${fmtKm(fin.metros)} km.` +
      (opt ? (opt === fin.metros ? ' Coincide con el óptimo exacto.' : ` <b>Pero el óptimo es ${fmtKm(opt)} km</b>: 2-opt se ha quedado ${fmtKm(fin.metros - opt)} km por encima.`) : '') });
  } else if (a === 'kruskal') {
    const pasos = []; const r = TSP.kruskalAtajos(D, pasos);
    pasos.filter((p) => p.tipo === 'kruskal').forEach((p) => P.push({ arbol: p.arbol, arista: p.arista,
      texto: `Kruskal: la arista más corta que queda sin formar ciclo es <b>${p.arista[0]}–${p.arista[1]}</b> (${fmtKm(p.d)} km)` +
        (p.descartadasAntes ? `; antes descartamos ${p.descartadasAntes} que cerraban un ciclo.` : '.') + ` Árbol: ${fmtKm(p.peso)} km.` }));
    P.push({ arbol: r.arbol, texto: `Árbol generador mínimo: <b>${fmtKm(r.peso)} km</b>. Ningún ciclo hamiltoniano puede ser más corto (quitando una arista a un ciclo queda un árbol).` +
      (dosVeces ? '' : ' En el grafo dirigido, cada arista pesa lo que el más corto de sus dos sentidos.') });
    P.push({ arbol: r.arbol, texto: dosVeces
      ? `«Ida y vuelta»: recorrer cada arista del árbol dos veces cuesta 2 × ${fmtKm(r.peso)} = <b>${fmtKm(r.paseoDoble)} km</b>, pero se pasa varias veces por la misma parada.`
      : `«Ida y vuelta»: recorrer cada arista del árbol una vez en cada sentido cuesta <b>${fmtKm(r.paseoDoble)} km</b> (no exactamente el doble, porque ir y volver no cuestan lo mismo).` });
    P.push({ arbol: r.arbol, ruta: r.ruta, cerrar: true, texto: `Atajos: recorremos el árbol desde el almacén (ramas por número creciente) y saltamos las paradas repetidas. <b>Ruta: ${fmtKm(r.metros)} km</b>.` });
  }
  return P;
}

function dibujarPaso() {
  const p = S.pasos[S.paso], c = ALG[S.algoritmo].color;
  if (p.arbol) dibujarArbol(p.arbol, p.ruta ? '#495057' : c, p.arista, p.ruta ? 0.6 : 0.9);
  if (p.quitadas) p.quitadas.forEach(([x, y]) => capaRuta.addLayer(linea(x, y, '#e03131', { disc: true, peso: 3 })));
  if (p.ruta) dibujarRuta(p.ruta, c, { cerrar: p.cerrar, resaltar: p.res });
  const res = (p.res && p.res[p.res.length - 1]) || p.arista;
  if (res && !p.quitadas) {
    const g = p.arista ? [ll(res[0]), ll(res[1])] : traza(res[0], res[1]).g;
    const m = g[Math.floor((g.length - 1) / 2)], m2 = g[Math.ceil((g.length - 1) / 2)];
    const d = p.arista ? Math.min(S.D[res[0]][res[1]], S.D[res[1]][res[0]]) : S.D[res[0]][res[1]];
    capaRuta.addLayer(etiquetaDist([(m[0] + m2[0]) / 2, (m[1] + m2[1]) / 2], d));
  }
  $('pasoTexto').innerHTML = p.texto;
  $('pasoNum').textContent = `Paso ${S.paso + 1} de ${S.pasos.length}`;
}

function entrarPasos() {
  if (S.algoritmo === 'exacto' || S.puntos.length < 3 || !S.D) return;
  S.pasos = construirPasos(S.algoritmo); S.paso = 0;
  $('pasos').hidden = false; dibujar();
}
function salirPasos(redibujar = true) {
  pararPlay(); S.pasos = null; $('pasos').hidden = true; if (redibujar) dibujar();
}
function moverPaso(d) {
  if (!S.pasos) return;
  S.paso = Math.max(0, Math.min(S.pasos.length - 1, S.paso + d)); dibujar();
  if (S.paso === S.pasos.length - 1) pararPlay();
}
function pararPlay() { clearInterval(S.play); S.play = null; $('pasoPlay').textContent = '▶'; }
function alternarPlay() {
  if (!S.pasos) return;
  if (S.play) { pararPlay(); return; }
  if (S.paso === S.pasos.length - 1) { S.paso = 0; dibujar(); }
  $('pasoPlay').textContent = '❚❚';
  S.play = setInterval(() => moverPaso(1), 1400);
}

function elegirAlgoritmo(a) {
  if (a === 'exacto' && S.exactoEstado === 'grande') return;
  const estabaEnPasos = !!S.pasos;
  salirPasos(false);
  S.algoritmo = a; pintarPanel(); dibujar();
  if (estabaEnPasos && a !== 'exacto') entrarPasos();
}

/* =====================================================================
   Exportar
   ===================================================================== */
function descargar(nombre, texto, tipo = 'text/csv;charset=utf-8', bom = true) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([(bom ? '﻿' : '') + texto], { type: tipo }));
  a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function tablaTSV() {
  const opt = S.exacto && S.exacto.metros;
  const filas = [['Método', 'Distancia (km)', opt ? '% sobre óptimo' : '% sobre cota', 'Tiempo (ms)']];
  const ref = opt || S.res.kruskal.peso;
  for (const a of ORDEN_ALG) {
    const r = resultado(a); if (!r) continue;
    filas.push([ALG[a].nombre, fmtKm(r.metros), fmtPct(100 * (r.metros - ref) / ref), fmtMs(r.ms)]);
  }
  filas.push(['Árbol mínimo (cota inferior)', fmtKm(S.res.kruskal.peso), opt ? fmtPct(100 * (S.res.kruskal.peso - opt) / opt) : '', fmtMs(S.res.kruskal.ms)]);
  filas.push([S.modoDist === 'calles' && !S.errorCalles ? 'Distancias por calles (OSRM, coche)' : 'Distancias en línea recta (Haversine)', '', '', '']);
  return filas.map((f) => f.join('\t')).join('\n');
}

/* =====================================================================
   Eventos
   ===================================================================== */
$('escenarios').onclick = (e) => {
  const b = e.target.closest('[data-escenario]'); if (!b) return;
  if (b.dataset.escenario === 'aleatorio') aleatorio(+$('numAleatorio').value);
  else cargar(b.dataset.escenario);
};
$('numAleatorio').onchange = () => { if (S.escenario === 'aleatorio') aleatorio(+$('numAleatorio').value); };
$('modo').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return;
  S.modo = b.dataset.modo;
  $('modo').querySelectorAll('button').forEach((x) => x.classList.toggle('activo', x === b));
  mapa.getContainer().style.cursor = S.modo === 'almacen' ? 'crosshair' : '';
};
$('distancia').onclick = (e) => { const b = e.target.closest('button'); if (b) cambiarDistancia(b.dataset.dist); };
$('distancia').querySelectorAll('button').forEach((x) => x.classList.toggle('activo', x.dataset.dist === S.modoDist));
$('verArbol').onchange = (e) => { S.verArbol = e.target.checked; dibujar(); };
$('algoritmos').onclick = (e) => { const b = e.target.closest('[data-alg]'); if (b && !b.disabled) elegirAlgoritmo(b.dataset.alg); };
$('tabla').onclick = (e) => { const f = e.target.closest('tr.fila'); if (f) elegirAlgoritmo(f.dataset.alg); };
$('lista').onclick = (e) => { const b = e.target.closest('[data-borrar]'); if (b) borrar(+b.dataset.borrar); };
$('lista').onchange = (e) => {
  const k = e.target.dataset.k; if (k == null) return;
  S.puntos[+k].nombre = e.target.value.trim() || `Entrega ${k}`;
  e.target.value = S.puntos[+k].nombre;
  if (S.pasos) S.pasos = construirPasos(S.algoritmo);   // los textos del paso a paso llevan nombres
  dibujarMarcas(); pintarTarjeta(); dibujar();
};
$('pasoAnt').onclick = () => { pararPlay(); moverPaso(-1); };
$('pasoSig').onclick = () => { pararPlay(); moverPaso(1); };
$('pasoPlay').onclick = alternarPlay;
$('pasoCerrar').onclick = () => salirPasos();
$('btnPlegar').onclick = plegar;
function plegar() { const c = $('comparacion').classList; c.toggle('plegada'); $('btnPlegar').textContent = c.contains('plegada') ? '+' : '–'; }
$('btnCopiar').onclick = async () => {
  if (!S.res.kruskal) return;
  try { await navigator.clipboard.writeText(tablaTSV()); aviso('Tabla copiada (pégala en Word o en una hoja de cálculo)'); }
  catch { descargar('tabla_comparativa.tsv', tablaTSV()); }
};
const campoCSV = (s) => (/[;"\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : s);
$('btnCSV').onclick = () => descargar('puntos.csv', 'id;nombre;latitud;longitud\n' +
  S.puntos.map((p, k) => `${k};${campoCSV(p.nombre)};${p.lat};${p.lon}`).join('\n'));
$('btnMatriz').onclick = () => {
  if (!S.D) return;
  const tipo = S.modoDist === 'calles' && !S.errorCalles ? 'calles' : 'recta';
  descargar(`matriz_distancias_${tipo}_metros.csv`, 'desde\\hasta;' + S.puntos.map((_, k) => k).join(';') + '\n' +
    S.D.map((fila, i) => i + ';' + fila.join(';')).join('\n'));
};
$('btnCache').onclick = () => {
  descargar('cache-osrm.json', JSON.stringify(OSRM.cache), 'application/json', false);
  aviso('Caché descargada: copia cache-osrm.json en la carpeta de la web');
};

// Ventana de información
function abrirInfo() {
  $('infoVersion').textContent = 'versión ' + VERSION;
  $('infoServidor').textContent = S.modoDist !== 'calles' ? ''
    : S.errorCalles ? 'Servidor de rutas: no disponible.'
    : OSRM.base ? `Servidor de rutas en uso: ${esPublico(OSRM.base) ? 'público de demostración (router.project-osrm.org)' : OSRM.base}.` : '';
  $('modalInfo').hidden = false;
  $('cerrarInfo').focus();
}
const cerrarInfo = () => { $('modalInfo').hidden = true; };
$('btnInfo').onclick = abrirInfo;
$('cerrarInfo').onclick = cerrarInfo;
$('modalInfo').onclick = (e) => { if (e.target === $('modalInfo')) cerrarInfo(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modalInfo').hidden) cerrarInfo(); });

cargarCache();
cargar('defecto');