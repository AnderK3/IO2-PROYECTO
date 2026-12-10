// ===== Ciudad Universitaria UNMSM – Grafo peatonal =====
const estado = document.getElementById('estado');
const msg = t => { clearTimeout(msg.t); estado.textContent = t; };
// Mensaje que se quita solo a los ms indicados (si no fue reemplazado por otro)
const msgTemporal = (t, ms = 3000) => { msg(t); msg.t = setTimeout(() => { if (estado.textContent === t) estado.textContent = ''; }, ms); };

const map = new maplibregl.Map({
  container: 'mapa',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [-77.0845, -12.0560], // Ciudad Universitaria, Lima
  zoom: 15
});
map.addControl(new maplibregl.NavigationControl(), 'bottom-right');

// ---------- Utilidades ----------
function bboxDe(geom) {
  const c = geom.coordinates.flat(Infinity);
  const xs = c.filter((_, i) => i % 2 === 0);
  const ys = c.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const areaBbox = f => {
  const [x1, y1, x2, y2] = bboxDe(f.geometry);
  return (x2 - x1) * (y2 - y1);
};

// Busca el polígono de la Ciudad Universitaria en OpenStreetMap (Nominatim)
async function buscarCampus() {
  const base = {
    q: 'Universidad Nacional Mayor de San Marcos',
    format: 'geojson',
    polygon_geojson: '1',
    limit: '15',
    // Zona de búsqueda: alrededor de la Ciudad Universitaria (izq, arriba, der, abajo)
    viewbox: '-77.100,-12.035,-77.065,-12.080'
  };

  for (const bounded of ['1', '0']) {
    const url = 'https://nominatim.openstreetmap.org/search?' +
      new URLSearchParams({ ...base, bounded });
    const data = await (await fetch(url)).json();

    const feats = data.features
      .filter(f => ['Polygon', 'MultiPolygon'].includes(f.geometry.type))
      .filter(f => {
        // Descarta resultados lejos de la zona del campus
        const [x1, y1, x2, y2] = bboxDe(f.geometry);
        const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
        return cx > -77.10 && cx < -77.065 && cy > -12.08 && cy < -12.035;
      })
      .sort((a, b) => areaBbox(b) - areaBbox(a)); // el más grande = campus completo

    if (feats.length) return feats[0];
  }
  throw new Error('No se encontró el polígono de la Ciudad Universitaria');
}

// ---------- Nodos (desde Coordenadas.kml -> puntos.js) ----------
const TIPOS = {
  puerta:       { etiqueta: 'Puertas (O/D)',     color: '#dc2626', radio: 9 },
  od:           { etiqueta: 'Destinos (O/D)',    color: '#16a34a', radio: 9 },
  interseccion: { etiqueta: 'Intersecciones',    color: '#2563eb', radio: 5 }
};
const CON_ETIQUETA = ['puerta', 'od'];

// ---------- Arcos (desde Coordenadas.kml -> arcos.js) ----------
const ESTILO_ARCO = {
  vereda:         { etiqueta: 'Arcos: vereda',            color: '#eab308' },
  cruce:          { etiqueta: 'Arcos: cruce vehicular',   color: '#dc2626' }
};

const CAPAS_ARCO = ['arcos-vereda', 'arcos-cruce'];

function agregarArcos() {
  map.addSource('arcos', { type: 'geojson', data: ARCOS });
  const ancho = ['interpolate', ['linear'], ['zoom'], 14, 2, 18, 6];
  // Una capa por tipo: MapLibre 4 no permite que el punteado dependa de un atributo
  map.addLayer({
    id: 'arcos-vereda', type: 'line', source: 'arcos',
    filter: ['!=', ['get', 'tipo'], 'cruce'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ESTILO_ARCO.vereda.color, 'line-width': ancho }
  });
  for (const tipo of ['cruce']) {
    map.addLayer({
      id: 'arcos-' + tipo, type: 'line', source: 'arcos',
      filter: ['==', ['get', 'tipo'], tipo],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': ESTILO_ARCO[tipo].color, 'line-width': ancho, 'line-dasharray': [1.5, 1] }
    });
  }
  for (const capa of CAPAS_ARCO) {
    map.on('click', capa, e => {
      const p = e.features[0].properties;
      const cont = document.createElement('div');
      const titulo = document.createElement('strong');
      titulo.textContent = `Arco ${p.id}`;
      const d1 = document.createElement('div');
      d1.textContent = `${p.desde} → ${p.hasta}`;
      const d2 = document.createElement('div');
      d2.textContent = `${Number(p.long_m).toFixed(1)} m · ${ESTILO_ARCO[p.tipo] ? ESTILO_ARCO[p.tipo].etiqueta.replace('Arcos: ', '') : p.tipo}`;
      cont.append(titulo, d1, d2);
      new maplibregl.Popup({ offset: 6 }).setLngLat(e.lngLat).setDOMContent(cont).addTo(map);
    });
    map.on('mouseenter', capa, () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', capa, () => (map.getCanvas().style.cursor = ''));
  }
}

function agregarPuntos() {
  map.addSource('puntos', { type: 'geojson', data: PUNTOS });

  for (const [tipo, t] of Object.entries(TIPOS)) {
    map.addLayer({
      id: 'puntos-' + tipo, type: 'circle', source: 'puntos',
      filter: ['==', ['get', 'tipo'], tipo],
      paint: {
        'circle-color': t.color,
        'circle-radius': t.radio,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2
      }
    });

    // Etiqueta: siempre para O/D; intersecciones solo con zoom alto
    map.addLayer({
      id: 'etiqueta-' + tipo, type: 'symbol', source: 'puntos',
      filter: ['==', ['get', 'tipo'], tipo],
      minzoom: CON_ETIQUETA.includes(tipo) ? 0 : 17,
      layout: {
        'text-field': ['get', 'nombre'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-offset': [0, 1.3],
        'text-anchor': 'top'
      },
      paint: { 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }
    });

    map.on('click', 'puntos-' + tipo, e => {
      const p = e.features[0].properties;
      const [lon, lat] = e.features[0].geometry.coordinates;
      const cont = document.createElement('div');
      const titulo = document.createElement('strong');
      titulo.textContent = p.nombre;
      const detalle = document.createElement('div');
      detalle.textContent = `ID ${p.id} · ${t.etiqueta} · grado ${p.grado}`;
      const coord = document.createElement('div');
      coord.textContent = `${lat.toFixed(6)}, ${lon.toFixed(6)}` + (p.alt != null ? ` · ${p.alt} m` : '');
      cont.append(titulo, detalle, coord);
      new maplibregl.Popup({ offset: 10 }).setLngLat([lon, lat]).setDOMContent(cont).addTo(map);
    });
    map.on('mouseenter', 'puntos-' + tipo, () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'puntos-' + tipo, () => (map.getCanvas().style.cursor = ''));
  }
  crearPanelCapas();
}

// ---------- Rutas óptimas (Dijkstra, peso = distancia) puertas → destinos internos ----------
const COLOR_RUTA = '#2563eb';
const filtroRutas = { puerta: '', destino: '' };

function filtroRutasExpr() {
  const f = ['all'];
  if (filtroRutas.puerta) f.push(['==', ['get', 'origen'], filtroRutas.puerta]);
  if (filtroRutas.destino) f.push(['==', ['get', 'destino'], filtroRutas.destino]);
  return f.length > 1 ? f : ['has', 'origen'];
}

function agregarRutas() {
  if (typeof RUTAS === 'undefined') return;
  map.addSource('rutas', { type: 'geojson', data: RUTAS });
  map.addLayer({
    id: 'rutas', type: 'line', source: 'rutas',
    filter: filtroRutasExpr(),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': COLOR_RUTA,
      'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 7]
    }
  });

  // Frecuencia de uso: cada arco coloreado y engrosado según cuántas rutas lo usan (oculta al inicio)
  const maxUso = Math.max(1, ...Object.values(USO_ARCOS));
  const conUso = { type: 'FeatureCollection', features: ARCOS.features
    .map(f => ({ ...f, properties: { ...f.properties, uso: USO_ARCOS[f.properties.id] || 0 } }))
    .filter(f => f.properties.uso > 0) };
  map.addSource('uso-arcos', { type: 'geojson', data: conUso });
  map.addLayer({
    id: 'uso-arcos', type: 'line', source: 'uso-arcos',
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': ['interpolate', ['linear'], ['get', 'uso'], 1, '#93c5fd', maxUso / 2, '#2563eb', maxUso, '#1e1b4b'],
      'line-width': ['interpolate', ['linear'], ['get', 'uso'], 1, 3, maxUso, 12]
    }
  });
  map.on('click', 'uso-arcos', e => {
    const p = e.features[0].properties;
    const t = document.createElement('div');
    t.textContent = `${p.id}: ${p.desde} → ${p.hasta} · usado por ${p.uso} de ${RUTAS.features.length} rutas`;
    new maplibregl.Popup({ offset: 6 }).setLngLat(e.lngLat).setDOMContent(t).addTo(map);
  });
  map.on('click', 'rutas', e => {
    const r = e.features[0].properties;
    const cont = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `${r.origen} → ${r.destino}`;
    const d1 = document.createElement('div');
    d1.textContent = `${Number(r.long_m).toFixed(0)} m · ${r.cruces} cruce(s)`;
    cont.append(t, d1);
    new maplibregl.Popup({ offset: 6 }).setLngLat(e.lngLat).setDOMContent(cont).addTo(map);
  });
  map.on('mouseenter', 'rutas', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'rutas', () => (map.getCanvas().style.cursor = ''));
}

function actualizarRutas(info) {
  map.setFilter('rutas', filtroRutasExpr());
  const { puerta: o, destino: d } = filtroRutas;
  const sel = RUTAS.features.filter(f => (!o || f.properties.origen === o) && (!d || f.properties.destino === d));
  if (map.getSource('anim')) map.getSource('anim').setData({ type: 'FeatureCollection', features: [] });
  mostrarSoloNodos(nodosDe(sel));   // solo quedan visibles las intersecciones que usan las rutas mostradas
  if (o && d && sel.length) {
    const r = sel[0].properties;
    info.textContent = `${r.long_m.toFixed(0)} m · ${r.cruces} cruce(s)\n${r.nodos}`;
  } else {
    info.textContent = `${sel.length} ruta(s) mostradas`;
  }
}

function selector(texto, opciones, onChange) {
  const label = document.createElement('label');
  label.className = 'sel';
  const span = document.createElement('span');
  span.textContent = texto;
  const sel = document.createElement('select');
  const todos = document.createElement('option');
  todos.value = ''; todos.textContent = 'Todas';
  sel.append(todos);
  for (const n of opciones) {
    const op = document.createElement('option');
    op.value = n; op.textContent = n;
    sel.append(op);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  label.append(span, sel);
  return label;
}

// ---------- Animación del recorrido y ocultamiento de nodos ajenos a la ruta ----------
const MS_POR_ARCO = 450;          // tiempo entre tramos (ms)
const MS_ENTRE_RUTAS = 700;       // pausa al terminar cada ruta
const COLOR_ANIM = '#f97316';
let animacion = null;             // { timer, rutas, iR, iA, trazado }

const FILTRO_INTER = ['==', ['get', 'tipo'], 'interseccion'];
let verTodosNodos = true;          // casilla "Mostrar todos los nodos": fuera de la animación no se oculta nada
function mostrarSoloNodos(nombres) {
  if (verTodosNodos && !animacion) nombres = null;
  const f = nombres ? ['all', FILTRO_INTER, ['in', ['get', 'nombre'], ['literal', nombres]]] : FILTRO_INTER;
  for (const id of ['puntos-interseccion', 'etiqueta-interseccion']) if (map.getLayer(id)) map.setFilter(id, f);
}
const nodosDe = rutas => [...new Set(rutas.flatMap(r => r.properties.nodos.split(' → ')))];

// Geometría de cada tramo (arco) de una ruta, orientada en el sentido del recorrido
function tramosDe(ruta) {
  const n = ruta.properties.nodos.split(' → ');
  const pos = Object.fromEntries(PUNTOS.features.map(f => [f.properties.nombre, f.geometry.coordinates]));
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const out = [];
  for (let i = 0; i < n.length - 1; i++) {
    const a = ARCOS.features.find(f => (f.properties.desde === n[i] && f.properties.hasta === n[i + 1]) ||
                                       (f.properties.desde === n[i + 1] && f.properties.hasta === n[i]));
    let c = a.geometry.coordinates;
    if (pos[n[i]] && d2(c[c.length - 1], pos[n[i]]) < d2(c[0], pos[n[i]])) c = [...c].reverse();
    out.push({ desde: n[i], hasta: n[i + 1], long: a.properties.long_m, tipo: a.properties.tipo, coords: c });
  }
  return out;
}

function prepararCapasAnimacion() {
  map.addSource('anim', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'anim-lineas', type: 'line', source: 'anim', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['case', ['get', 'actual'], COLOR_ANIM, COLOR_RUTA],
             'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 18, 9] } });
  map.addLayer({ id: 'anim-punto', type: 'circle', source: 'anim', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 9, 'circle-color': COLOR_ANIM, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
}

function detenerAnimacion(info, boton, restaurar = true) {
  if (animacion) clearTimeout(animacion.timer);
  animacion = null;
  boton.textContent = '▶ Animar';
  if (restaurar) {
    map.getSource('anim').setData({ type: 'FeatureCollection', features: [] });
    map.setLayoutProperty('rutas', 'visibility', 'visible');
    actualizarRutas(info);
  }
}

function iniciarAnimacion(info, boton) {
  const { puerta: o, destino: d } = filtroRutas;
  const rutas = RUTAS.features.filter(f => (!o || f.properties.origen === o) && (!d || f.properties.destino === d));
  if (!rutas.length) return;
  animacion = { rutas, tramos: rutas.map(tramosDe), iR: 0, iA: 0, hechos: [], visitados: [] };
  boton.textContent = '■ Detener';
  map.setLayoutProperty('rutas', 'visibility', 'none');
  // encuadrar lo que se va a recorrer
  const cs = rutas.flatMap(r => r.geometry.coordinates);
  const xs = cs.map(c => c[0]), ys = cs.map(c => c[1]);
  map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 90, duration: 500 });
  paso(info, boton);
}

function paso(info, boton) {
  const A = animacion; if (!A) return;
  const ruta = A.rutas[A.iR], tramos = A.tramos[A.iR];
  const t = tramos[A.iA];
  if (A.iA === 0) A.visitados.push(t.desde);
  A.visitados.push(t.hasta);
  const actual = { type: 'Feature', properties: { actual: true }, geometry: { type: 'LineString', coordinates: t.coords } };
  const punto = { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: t.coords[t.coords.length - 1] } };
  map.getSource('anim').setData({ type: 'FeatureCollection', features: [...A.hechos, actual, punto] });
  mostrarSoloNodos([...new Set(A.visitados)]);
  const acum = tramos.slice(0, A.iA + 1).reduce((s, x) => s + x.long, 0);
  info.textContent = `Ruta ${A.iR + 1}/${A.rutas.length}: ${ruta.properties.origen} → ${ruta.properties.destino}\n` +
    `Tramo ${A.iA + 1}/${tramos.length}: ${t.desde} → ${t.hasta} (${t.long.toFixed(0)} m${t.tipo === 'cruce' ? ', CRUCE' : ''})\n` +
    `Acumulado: ${acum.toFixed(0)} de ${ruta.properties.long_m.toFixed(0)} m`;
  A.hechos.push({ ...actual, properties: { actual: false } });
  A.iA++;
  let espera = MS_POR_ARCO;
  if (A.iA >= tramos.length) { A.iR++; A.iA = 0; espera = MS_ENTRE_RUTAS; }
  if (A.iR >= A.rutas.length) {
    A.timer = setTimeout(() => {
      map.getSource('anim').setData({ type: 'FeatureCollection', features: A.hechos });
      mostrarSoloNodos(nodosDe(A.rutas));
      info.textContent += '\nRecorrido terminado.';
      detenerAnimacion(info, boton, false);
    }, MS_POR_ARCO);
    return;
  }
  A.timer = setTimeout(() => paso(info, boton), espera);
}

// ---------- Clasificación de nodos para sensores (desde clasificacion.js) ----------
// ===== Clasificación de nodos para sensores =====
// A = nodo al lado de una calle/pista (calles del mapa base OSM, o extremo de un cruce C#)
// B = nodo interior de la universidad (no da con ninguna pista)
// Candidatos a sensor: intersecciones de la red final (ver recalcularSensores).
const GRUPOS_CLASIF = {
  A:  { etiqueta: 'A · Al lado de calle / pista',         color: '#4f46e5' },
  B:  { etiqueta: 'B · Interior de la universidad',       color: '#65a30d' }
};
// Nodos que están junto a una pista aunque el mapa base no la tenga (indicados en campo)
const NODOS_CALLE_MANUAL = ['I7', 'I34', 'I35', 'I36', 'I37', 'I39', 'I40',
  // revisión con imágenes satelitales: junto a una pista, sin esquina
  'I24', 'I72', 'I30', 'I33', 'I66', 'I19', 'I20', 'I10', 'I61', 'I62',
  'I3'];   // I3: vereda al borde de la pista frente al Gimnasio (verificado con imagen satelital)
// Esquinas viales (dos pistas se encuentran en el nodo), verificadas con imágenes satelitales.
// Una esquina también cuenta como nodo junto a pista (A).
const ESQUINAS_MANUAL = ['I1', 'I70', 'I25', 'I26', 'I27', 'I28', 'I74', 'I41', 'I67', 'I29', 'I34', 'I39', 'I40',
  'I35', 'I36', 'I37', 'I42', 'I73', 'I6', 'I45', 'I44', 'I43', 'I75', 'I63', 'I83', 'I64', 'I81', 'I65', 'I82',
  'I60', 'I84', 'I12'];
let umbralCalle = 15;   // m: distancia máxima del nodo al eje de la calle para ser A
const CLASES_CALLE = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'];
const SERVICIO_EXCLUIDO = ['parking_aisle', 'driveway'];   // pasillos de estacionamiento y accesos no son pistas
const KX_C = 111320 * Math.cos(-12.057 * Math.PI / 180), KY_C = 110540;
const callesVistas = new Map();   // clave → { clase, segs: [[x1,y1,x2,y2], …] } en metros
let filasClasif = [];
const contadoresClasif = {};
let textoCalles = null;

// Todas las intersecciones (la clasificación A/B es geométrica y la usa el árbol interno)
function candidatosClasif() {
  const grado = {}, cruceDe = {};
  for (const f of ARCOS.features) {
    const p = f.properties;
    grado[p.desde] = (grado[p.desde] || 0) + 1; grado[p.hasta] = (grado[p.hasta] || 0) + 1;
    if (p.tipo === 'cruce') { (cruceDe[p.desde] ||= []).push(p.cruce); (cruceDe[p.hasta] ||= []).push(p.cruce); }
  }
  return PUNTOS.features.filter(f => f.properties.tipo === 'interseccion').map(f => {
    const n = f.properties.nombre, [lon, lat] = f.geometry.coordinates;
    return { nodo: n, lon, lat, x: lon * KX_C, y: lat * KY_C, grado_red: grado[n] || 0, cruce: (cruceDe[n] || []).join(' / ') };
  });
}
let CANDIDATOS = null;

function distSeg(px, py, [x1, y1, x2, y2]) {
  const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0;
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}

// ----- Referencias habladas: la voz describe los puntos por lugares conocidos, no por códigos (I#, C#) -----
// Prioridad: 1) REFERENCIAS_MANUAL (observación de campo), 2) servicios y puertas del grafo, 3) lugares con nombre del mapa base
const REFERENCIAS_MANUAL = {};   // p. ej. { I42: 'la esquina del Gimnasio' }
const lugaresVistos = new Map();  // nombre → [x, y] en metros
function leerLugares() {
  const st = map.getStyle && map.getStyle();
  const fuente = st && st.sources && Object.keys(st.sources).find(k => st.sources[k].type === 'vector');
  if (!fuente || !map.querySourceFeatures) return;
  for (const f of map.querySourceFeatures(fuente, { sourceLayer: 'poi' })) {
    const p = f.properties || {}, nombre = p['name:es'] || p.name;
    if (!nombre || nombre.length < 4 || lugaresVistos.has(nombre) || !f.geometry || f.geometry.type !== 'Point') continue;
    const [x, y] = f.geometry.coordinates;
    lugaresVistos.set(nombre, [x * KX_C, y * KY_C]);
  }
}
const ARTICULO_EL = /^(Comedor|Gimnasio|Estadio|Pabellón|Auditorio|Centro|Instituto|Museo|Jardín|Edificio|Coliseo|Paraninfo|Rectorado)\b/i;
const ARTICULO_LA = /^(Puerta|Facultad|Escuela|Biblioteca|Clínica|Oficina|Residencia|Capilla|Casa|Ciudad|Plaza|Sede|Unidad)\b/i;
const conArticulo = n => (ARTICULO_EL.test(n) ? 'el ' : ARTICULO_LA.test(n) ? 'la ' : '') + n;
// Referencia de un punto (lng, lat) o de un nodo: "junto a la Biblioteca Central", "cerca de la Puerta 1"…
function referenciaDe(lng, lat, nodo = null) {
  if (nodo && REFERENCIAS_MANUAL[nodo]) return `junto a ${REFERENCIAS_MANUAL[nodo]}`;
  const x = lng * KX_C, y = lat * KY_C;
  let mejor = null;
  for (const f of PUNTOS.features) {
    const t = f.properties.tipo; if (t !== 'od' && t !== 'puerta') continue;
    const d = Math.hypot(f.geometry.coordinates[0] * KX_C - x, f.geometry.coordinates[1] * KY_C - y);
    if (!mejor || d < mejor.d) mejor = { d, n: f.properties.nombre };
  }
  let lugar = null;
  for (const [n, [lx, ly]] of lugaresVistos) { const d = Math.hypot(lx - x, ly - y); if (!lugar || d < lugar.d) lugar = { d, n }; }
  if (mejor && mejor.d <= 40) return `junto a ${conArticulo(mejor.n)}`;
  if (lugar && lugar.d <= 40) return `junto a ${conArticulo(lugar.n)}`;
  if (mejor && mejor.d <= 90) return `cerca de ${conArticulo(mejor.n)}`;
  return '';
}
function referenciaNodo(n) {
  const f = PUNTOS.features.find(q => q.properties.nombre === n);
  return f ? referenciaDe(f.geometry.coordinates[0], f.geometry.coordinates[1], n) : '';
}
const conRef = (texto, ref) => (ref ? `${texto} ${ref}` : texto).replace(/\bde el\b/g, 'del').replace(/\ba el\b/g, 'al');

// Lee del mapa base las calles de los mosaicos cargados; devuelve cuántas nuevas encontró
function leerCalles() {
  const st = map.getStyle && map.getStyle();
  const fuente = st && st.sources && Object.keys(st.sources).find(k => st.sources[k].type === 'vector');
  if (!fuente || !map.querySourceFeatures) return 0;
  let nuevas = 0;
  for (const f of map.querySourceFeatures(fuente, { sourceLayer: 'transportation' })) {
    const p = f.properties || {};
    if (!CLASES_CALLE.includes(p.class)) continue;
    if (p.class === 'service' && SERVICIO_EXCLUIDO.includes(p.service)) continue;
    const g = f.geometry;
    const lineas = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const c of lineas) {
      const clave = p.class + '|' + c.map(q => q[0].toFixed(6) + ',' + q[1].toFixed(6)).join(';');
      if (callesVistas.has(clave)) continue;
      const segs = [];
      for (let i = 0; i < c.length - 1; i++)
        segs.push([c[i][0] * KX_C, c[i][1] * KY_C, c[i + 1][0] * KX_C, c[i + 1][1] * KY_C]);
      callesVistas.set(clave, { clase: p.class, segs });
      nuevas++;
    }
  }
  return nuevas;
}

let filasBase = [];
function recalcularClasificacion() {
  CANDIDATOS ||= candidatosClasif();
  filasBase = CANDIDATOS.map(c => {
    let d = Infinity, clase = '';
    const rumbos = [];   // direcciones (0–180°) de los tramos de vía a ≤ umbral + 10 m: dos direcciones distintas = esquina
    for (const { clase: k, segs } of callesVistas.values())
      for (const s of segs) {
        const v = distSeg(c.x, c.y, s);
        if (v < d) { d = v; clase = k; }
        if (v <= umbralCalle + 10 && Math.hypot(s[2] - s[0], s[3] - s[1]) > 4)
          rumbos.push((Math.atan2(s[3] - s[1], s[2] - s[0]) * 180 / Math.PI + 180) % 180);
      }
    const difAng = (a, b) => { const x = Math.abs(a - b) % 180; return Math.min(x, 180 - x); };
    const esquinaOSM = rumbos.some((a, i) => rumbos.slice(i + 1).some(b => difAng(a, b) >= 45));
    const esquina = esquinaOSM || ESQUINAS_MANUAL.includes(c.nodo);
    const porCalle = d <= umbralCalle, porCruce = !!c.cruce, porManual = NODOS_CALLE_MANUAL.includes(c.nodo) || ESQUINAS_MANUAL.includes(c.nodo);
    const grupo = (porCalle || porCruce || porManual) ? 'A' : 'B';
    const motivo = grupo !== 'A' ? 'interior (ninguna pista a ≤ ' + umbralCalle + ' m)'
      : [porCalle ? `calle ${clase} a ${d.toFixed(0)} m` : '', porCruce ? `extremo de cruce ${c.cruce}` : '', porManual ? (ESQUINAS_MANUAL.includes(c.nodo) ? 'esquina indicada en campo' : 'pista indicada en campo') : ''].filter(Boolean).join(' · ');
    return { categoria: grupo, nodo: c.nodo, motivo,
             dist_calle_m: Number.isFinite(d) ? Math.round(d * 10) / 10 : '', clase_calle: clase, cruce: c.cruce,
             grado_red: c.grado_red, por_calle: porCalle, esquina, lon: c.lon, lat: c.lat };
  });
  if (textoCalles) textoCalles.textContent = callesVistas.size
    ? `${callesVistas.size} tramos de calle leídos del mapa base (OSM).`
    : 'Aún no se leen calles del mapa base: por ahora A = extremos de cruce y nodos indicados en campo.';
  recalcularArbol();
  actualizarRedFinal();
  recalcularRedAlfa();     // al final llama a recalcularSensores()
  recalcularVariante();
}

// Clasificación y matriz aplicadas SOBRE LA RED FINAL: candidatos = intersecciones de la red final;
// frecuencia = viajes (de los 35) que pasan por el nodo en la red final; grado = grado dentro de la red final.
function recalcularSensores() {
  if (!redAlfa) return;
  const A = arcoPorPar(), red = new Set(redAlfa.arcos), grado = {}, cruceUsado = new Set(), uso = {};
  for (const f of ARCOS.features) {
    const p = f.properties;
    if (!red.has(p.id)) continue;
    grado[p.desde] = (grado[p.desde] || 0) + 1; grado[p.hasta] = (grado[p.hasta] || 0) + 1;
    if (p.tipo === 'cruce') { cruceUsado.add(p.desde); cruceUsado.add(p.hasta); }
  }
  for (const v of redAlfa.viajes) for (const n of new Set(v.camino)) uso[n] = (uso[n] || 0) + 1;
  // Giro máximo de los viajes en cada nodo y tramo más largo de la red final que sale del nodo
  const pos = Object.fromEntries(PUNTOS.features.map(f => [f.properties.nombre, f.geometry.coordinates]));
  const salida = (n, m) => {   // vector (m) desde n hacia m, según la geometría del arco cerca de n
    const c = A[claveArco(n, m)].geometry.coordinates, p = pos[n];
    const d2 = q => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    const pts = d2(c[0]) <= d2(c[c.length - 1]) ? c : [...c].reverse();
    let q = pts[1];
    for (const r of pts.slice(1)) { q = r; if (Math.hypot((r[0] - p[0]) * KX_C, (r[1] - p[1]) * KY_C) > 15) break; }
    return [(q[0] - p[0]) * KX_C, (q[1] - p[1]) * KY_C];
  };
  const giro = {}, tramo = {};
  for (const v of redAlfa.viajes) for (let i = 1; i < v.camino.length - 1; i++) {
    const n = v.camino[i], [ax, ay] = salida(n, v.camino[i - 1]), [bx, by] = salida(n, v.camino[i + 1]);
    const ang = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1)))) * 180 / Math.PI;
    giro[n] = Math.max(giro[n] || 0, Math.round(180 - ang));
  }
  // Tramo sin referencia: desde el nodo, por cada salida de la red final, se avanza por nodos de paso
  // (grado 2 en la red completa, sin puerta ni destino) hasta el siguiente punto de referencia; se toma el mayor recorrido.
  const G = adyacencia(), refs = new Set([...PUERTAS, ...DESTINOS]);
  const esReferencia = n => refs.has(n) || (G[n] || []).length !== 2;
  const vecRed = {};
  for (const f of ARCOS.features) {
    const p = f.properties;
    if (!red.has(p.id)) continue;
    (vecRed[p.desde] ||= []).push([p.hasta, p.long_m]); (vecRed[p.hasta] ||= []).push([p.desde, p.long_m]);
  }
  for (const n of Object.keys(vecRed)) {
    for (const [m0, w0] of vecRed[n]) {
      let prev = n, cur = m0, L = w0, pasos = 0;
      while (!esReferencia(cur) && pasos++ < 50) {
        const sig = (G[cur] || []).find(([v]) => v !== prev);
        if (!sig) break;
        L += sig[1]; prev = cur; cur = sig[0];
      }
      tramo[n] = Math.max(tramo[n] || 0, Math.round(L));
    }
  }
  // Viajes expuestos (A): viajes que cruzan la pista por un cruce C# del nodo; si el nodo no tiene cruce, viajes que pasan.
  const cruzan = {};
  for (const v of redAlfa.viajes) {
    const vistos = new Set();
    for (let i = 0; i < v.camino.length - 1; i++) {
      const a = A[claveArco(v.camino[i], v.camino[i + 1])].properties;
      if (a.tipo !== 'cruce') continue;
      for (const n of [a.desde, a.hasta]) if (!vistos.has(n)) { vistos.add(n); cruzan[n] = (cruzan[n] || 0) + 1; }
    }
  }
  DIST_PUERTA ||= dijkstra(PUERTAS);
  filasClasif = filasBase.filter(r => grado[r.nodo]).map(r => ({ ...r,
    grado_en_rutas: grado[r.nodo], rutas: uso[r.nodo] || 0, cruce_usado: cruceUsado.has(r.nodo),
    viajes_cruzan: r.cruce ? (cruzan[r.nodo] || 0) : (uso[r.nodo] || 0),
    dist_puerta: Math.round(DIST_PUERTA[r.nodo] ?? 9999),
    giro_max: giro[r.nodo] || 0, tramo_max: tramo[r.nodo] || 0 }));
  const src = map.getSource('clasif');
  if (src) src.setData({ type: 'FeatureCollection', features: filasClasif.map(r => ({
    type: 'Feature', properties: r, geometry: { type: 'Point', coordinates: [r.lon, r.lat] } })) });
  for (const g of Object.keys(GRUPOS_CLASIF))
    if (contadoresClasif[g]) contadoresClasif[g].textContent = filasClasif.filter(r => r.categoria === g).length;
  recalcularMatriz();
}

// ===== Matriz de selección de sensores (una para A y otra para B) =====
// Cada criterio se califica con una escala fija de 1 a 5 (rangos definidos en CRITERIOS[].puntuar).
// Puntaje S = Σ w·puntaje, entre 1 y 5. Selección (sin restricción de presupuesto): de mayor a menor S, se elige todo nodo con
// S > umbral y que esté a ≥ radio m (por la red) de otro sensor ya elegido del mismo grupo (salvo la orilla opuesta del mismo cruce).
const CRITERIOS = {
  A: [
    { puntuar: x => Math.max(1, Math.min(5, Math.round(x))), escala: 'Cruce peatonal o cebra = 5 · fuera de cebra: principal 5 · secundaria 4 · terciaria 3 · local 2 · servicio 1 · sin detectar 3 · +1 en esquina · +1 junto a una puerta (máx. 5)', id: 'riesgo', nombre: 'Riesgo vial (tipo de vía y puntos de conflicto)', peso: 0.35, sentido: 'max',
      medida: 'Clase de la vía más cercana en OSM; +1 si el nodo está en una esquina (dos vías con direcciones distintas a menos de 25 m, o indicada en campo); +1 si está a ≤ 15 m de una puerta (distancia de parada a 20 km/h, límite del campus). En un cruce peatonal o cebra (extremo de un cruce C#) el riesgo es 5. Corregible con RIESGO_MANUAL.',
      justificacion: 'La jerarquía vial refleja velocidad y volumen vehicular. Los puntos de conflicto lo agravan: en esquinas y accesos los vehículos giran, entran o salen, y el conductor ve tarde al peatón. En la cebra el peatón está dentro de la calzada, el punto de mayor exposición al vehículo.',
      justPeso: 'Mayor peso (0,35): mide la gravedad del daño posible, el factor más crítico para un peatón con discapacidad.' },
    { puntuar: x => x <= 0 ? 1 : x <= 5 ? 2 : x <= 8 ? 3 : x <= 12 ? 4 : 5,
      escala: 'Sin pista 1 · ≤5 m (≤6 s) 2 · 5–8 m (6–10 s) 3 · 8–12 m (10–15 s) 4 · >12 m (>15 s) 5',
      id: 'exposicion', nombre: 'Exposición al cruzar (ancho a cruzar, m)', peso: 0.30, sentido: 'max',
      medida: 'Largo del cruce C# que toca el nodo; si no tiene cruce marcado, ancho típico de la vía adyacente según su clase (principal 20 m, secundaria 14, terciaria 10, local 7, servicio 6; 10 si no se detecta).',
      justificacion: 'Mide el tiempo sobre la calzada a 0,8 m/s, velocidad de un peatón con movilidad reducida o discapacidad visual. Todo nodo junto a una pista implica una posible travesía, aunque el cruce no esté pintado.',
      justPeso: 'Segundo peso (0,30): mide la probabilidad de conflicto (tiempo expuesto), complementa la gravedad del tipo de vía.' },
    { puntuar: x => x <= 2 ? 5 : x <= 4 ? 4 : x <= 6 ? 3 : x <= 9 ? 2 : 1,
      escala: '≤2 m 5 · 2–4 m 4 · 4–6 m 3 · 6–9 m 2 · >9 m 1',
      id: 'cercaniaVia', nombre: 'Distancia al borde de la calzada (m)', peso: 0.20, sentido: 'min',
      medida: 'Distancia al eje de la vía menos medio ancho típico de su clase (= distancia al borde). Extremo de cruce = 0 m (está en el borde).',
      justificacion: 'Cuanto más cerca del borde está el punto de espera, menor es el margen ante un vehículo que se desvía o gira. Se mide al borde y no al eje para no favorecer a las vías angostas.',
      justPeso: 'Peso intermedio (0,20): es un riesgo de proximidad, menos determinante que la vía y el cruce en sí.' },
    { puntuar: x => x <= 2 ? 1 : x <= 5 ? 2 : x <= 9 ? 3 : x <= 14 ? 4 : 5, escala: '0–2 viajes 1 · 3–5 2 · 6–9 3 · 10–14 4 · ≥15 5', id: 'frecuencia', nombre: 'Viajes expuestos en el nodo', peso: 0.15, sentido: 'max',
      medida: 'Viajes (de los 35 de la red final) que cruzan la pista por el cruce del nodo; si el nodo no tiene cruce, los que pasan por él.',
      justificacion: 'Cuenta a quienes realmente se exponen al tránsito en ese punto, no solo a quienes pasan cerca.',
      justPeso: 'Menor peso (0,15): el proyecto prioriza la seguridad sobre la demanda; se mantiene para desempatar entre nodos de riesgo similar.' }
  ],
  B: [
    { puntuar: x => x <= 1 ? 1 : x === 2 ? 2 : x === 3 ? 4 : 5, escala: 'Grado 2 (paso) 2 · 3 (bifurcación) 4 · ≥4 (cruce de caminos) 5', id: 'decision', nombre: 'Riesgo de desorientación (caminos en el nodo)', peso: 0.30, sentido: 'max',
      medida: 'Número de caminos físicos que salen del nodo en la red completa (grado), aunque no todos sean parte de la red final.',
      justificacion: 'La persona puede equivocarse por cualquier camino que exista, no solo por los de la red final; para alguien con discapacidad visual las bifurcaciones son el principal punto de pérdida.',
      justPeso: 'Mayor peso (0,30): la desorientación es el riesgo principal en el interior del campus, donde no hay tránsito vehicular.' },
    { puntuar: x => x < 15 ? 1 : x < 45 ? 2 : x < 75 ? 3 : x <= 105 ? 4 : 5, escala: '<15° 1 · 15–45° 2 · 45–75° 3 · 75–105° 4 · >105° 5', id: 'giro', nombre: 'Cambio de dirección en el nodo (°)', peso: 0.25, sentido: 'max',
      medida: 'Mayor giro que hace un viaje al pasar por el nodo (0° = sigue recto, 90° = esquina, 180° = retorno).',
      justificacion: 'Un giro pronunciado obliga a reorientarse; sin referencia, el usuario puede seguir de frente y salirse de la ruta.',
      justPeso: 'Segundo peso (0,25): complementa al grado; un nodo con pocos caminos pero un giro brusco también requiere guía.' },
    { puntuar: x => x < 30 ? 1 : x < 60 ? 2 : x < 90 ? 3 : x <= 120 ? 4 : 5, escala: '<30 m 1 · 30–60 m 2 · 60–90 m 3 · 90–120 m 4 · >120 m 5', id: 'tramoLargo', nombre: 'Tramo sin referencia (m)', peso: 0.15, sentido: 'max',
      medida: 'Mayor recorrido desde el nodo hasta el siguiente punto de referencia (bifurcación, puerta o servicio), sumando los tramos de paso intermedios.',
      justificacion: 'Antes de un tramo largo sin puntos de referencia conviene confirmar la dirección; un error ahí se paga con muchos metros de recorrido.',
      justPeso: 'Peso menor (0,15): agrava la desorientación pero no la provoca por sí solo.' },
    { puntuar: x => x <= 25 ? 5 : x <= 50 ? 4 : x <= 100 ? 3 : x <= 200 ? 2 : 1, escala: '≤25 m 5 · 25–50 m 4 · 50–100 m 3 · 100–200 m 2 · >200 m 1', id: 'cercania', nombre: 'Distancia a destino interno (m)', peso: 0.15, sentido: 'min',
      medida: 'Metros por la red al servicio más cercano (menos distancia = más puntaje).',
      justificacion: 'Cerca del destino el usuario necesita ubicar la entrada exacta del servicio.',
      justPeso: 'Peso menor (0,15): es orientación de llegada, de menor riesgo que perderse en el trayecto.' },
    { puntuar: x => x <= 2 ? 1 : x <= 5 ? 2 : x <= 9 ? 3 : x <= 14 ? 4 : 5, escala: '0–2 viajes 1 · 3–5 2 · 6–9 3 · 10–14 4 · ≥15 5', id: 'frecuencia', nombre: 'Viajes por el nodo (red final)', peso: 0.15, sentido: 'max',
      medida: 'Número de los 35 viajes de la red final que pasan por el nodo.',
      justificacion: 'Indica cuántos usuarios se benefician del beacon.',
      justPeso: 'Menor peso (0,15): se prioriza la seguridad sobre la demanda; sirve para desempatar.' }
  ]
};
// Ancho típico de calzada (m) por clase de vía: para estimar la travesía y la distancia al borde
const ANCHO_CLASE = { motorway: 24, trunk: 22, primary: 20, secondary: 14, tertiary: 10, minor: 7, service: 6 };
const ANCHO_SIN_DATO = 10;          // vía no detectada en el mapa base: se asume una terciaria
const VEREDA_TIPICA = 3;            // m del borde para un nodo indicado en campo sin vía detectada
// Riesgo vial según la clase de vía del mapa base (escala 1–5)
const RIESGO_CLASE = { motorway: 5, trunk: 5, primary: 5, secondary: 4, tertiary: 3, minor: 2, service: 1 };
const RIESGO_SIN_DATO = 3;          // nodo A sin vía detectada (cruce o indicado en campo): riesgo medio
const RIESGO_MANUAL = {};           // observación de campo, p. ej. { I7: 4 }
// Esquina vial: los vehículos que giran no ven al peatón a tiempo: +1 al riesgo por tipo de vía (máximo 5).
const BONO_ESQUINA = 1;
// Acceso vehicular: a ≤ 15 m (por la red) de una puerta, los vehículos entran y salen girando: +1 al riesgo.
// 15 m = distancia de parada a 20 km/h (límite señalizado del campus): 8,3 m de reacción (1,5 s) + 4,5 m de frenado (3,4 m/s²) ≈ 13 m.
const BONO_ACCESO = 1, DIST_ACCESO = 15;
const RIESGO_CEBRA = 5;             // nodo en un cruce peatonal o cebra (extremo de un cruce C#)
let puntajeMinimo = 3.0;          // umbral: se elige todo nodo con S > umbral (escala 1–5: 3 = riesgo medio)
const RADIO = { A: 15, B: 15 };    // m, medido sobre la red (A: zona de un radar de cruce · B: baliza de guía)
const pesoEfectivo = { A: {}, B: {} };
let filasMatriz = { A: [], B: [] };
// Colores del degradado de riesgo de los sensores: [puntaje S, color]
const ESCALA_RIESGO = [[3.0, '#fde047'], [3.5, '#fb923c'], [4.0, '#ef4444'], [4.6, '#991b1b']];

// Dijkstra sobre el grafo de veredas/cruces (distancia en m) desde varias fuentes
let ADY = null;
function adyacencia() {
  if (ADY) return ADY;
  ADY = {};
  for (const f of ARCOS.features) {
    const { desde: u, hasta: v, long_m: w } = f.properties;
    (ADY[u] ||= []).push([v, w]); (ADY[v] ||= []).push([u, w]);
  }
  return ADY;
}
function dijkstra(fuentes) {
  const G = adyacencia(), d = {}, hecho = new Set();
  for (const s of fuentes) d[s] = 0;
  for (;;) {
    let u = null;
    for (const k in d) if (!hecho.has(k) && (u === null || d[k] < d[u])) u = k;
    if (u === null) return d;
    hecho.add(u);
    for (const [v, w] of G[u] || []) if (!(v in d) || d[u] + w < d[v]) d[v] = d[u] + w;
  }
}
let DIST_D = null, DIST_PUERTA = null;

// Largo del cruce (m) en cada nodo: el mayor de los cruces C# que toca (tiempo de exposición al cruzar)
let LARGO_CRUCE_CACHE = null;
function largoCruce() {
  if (LARGO_CRUCE_CACHE) return LARGO_CRUCE_CACHE;
  LARGO_CRUCE_CACHE = {};
  for (const f of ARCOS.features) {
    const p = f.properties;
    if (p.tipo !== 'cruce') continue;
    for (const n of [p.desde, p.hasta]) LARGO_CRUCE_CACHE[n] = Math.max(LARGO_CRUCE_CACHE[n] || 0, Math.round(p.long_m * 10) / 10);
  }
  return LARGO_CRUCE_CACHE;
}
let LARGO_CRUCE = {};
let PARES_CRUCE = null;
function mismoCruce(a, b) {
  if (!PARES_CRUCE) {
    PARES_CRUCE = new Set();
    for (const f of ARCOS.features) if (f.properties.tipo === 'cruce') PARES_CRUCE.add(claveArco(f.properties.desde, f.properties.hasta));
  }
  return PARES_CRUCE.has(claveArco(a, b));
}
function recalcularMatriz() {
  DIST_D ||= dijkstra(DESTINOS);
  LARGO_CRUCE = largoCruce();
  for (const g of ['A', 'B']) {
    const filas = filasClasif.filter(r => r.categoria === g).map(r => {
      const x = { frecuencia: r.rutas };
      const dVia = r.dist_calle_m === '' ? null : Number(r.dist_calle_m);
      if (g === 'A') {
        const manual = NODOS_CALLE_MANUAL.includes(r.nodo) || ESQUINAS_MANUAL.includes(r.nodo);
        const ancho = ANCHO_CLASE[r.clase_calle] ?? ANCHO_SIN_DATO;
        const base = r.por_calle ? RIESGO_CLASE[r.clase_calle] ?? RIESGO_SIN_DATO : RIESGO_SIN_DATO;
        const acceso = r.dist_puerta <= DIST_ACCESO;
        // Cruce peatonal / cebra (extremo de un cruce C#): el peatón comparte la calzada con los vehículos → riesgo máximo.
        // Fuera de las cebras: clase de vía (OSM) + bonos por esquina y por acceso vehicular.
        x.riesgo = RIESGO_MANUAL[r.nodo] ?? (r.cruce ? RIESGO_CEBRA
          : Math.min(5, base + (r.esquina ? BONO_ESQUINA : 0) + (acceso ? BONO_ACCESO : 0)));
        x.frecuencia = r.viajes_cruzan;
        x.exposicion = LARGO_CRUCE[r.nodo] ?? (r.por_calle ? ancho : manual ? ANCHO_SIN_DATO : 0);
        // Extremo de cruce: en el borde (0 m). Nodo de campo sin vía detectada: una vereda típica del borde.
        x.cercaniaVia = r.cruce ? 0
          : r.por_calle ? Math.max(0, Math.round((dVia - ancho / 2) * 10) / 10)
          : manual ? VEREDA_TIPICA : 99;
      } else {
        x.decision = r.grado_red;   // caminos físicos disponibles (red completa): cada uno es una opción equivocada posible
        x.giro = r.giro_max;
        x.tramoLargo = r.tramo_max;
        x.cercania = Math.round(DIST_D[r.nodo] ?? 0);
      }
      return { nodo: r.nodo, lon: r.lon, lat: r.lat, x, n: {}, S: 0, sel: false, sensor: '' };
    });
    // Escalas fijas 1–5: el puntaje de un nodo no depende de los demás. S = Σ w · puntaje (entre 1 y 5)
    pesoEfectivo[g] = Object.fromEntries(CRITERIOS[g].map(c => [c.id, c.peso]));
    for (const c of CRITERIOS[g]) for (const f of filas) {
      f.n[c.id] = c.puntuar(f.x[c.id]);
      f.S += c.peso * f.n[c.id];
    }
    filas.sort((a, b) => b.S - a.S || b.x.frecuencia - a.x.frecuencia);
    filas.forEach((f, i) => (f.rank = i + 1));
    // Selección voraz con radio de cobertura sobre la red
    const elegidos = [];
    for (const f of filas) {
      if (f.S <= puntajeMinimo + 1e-9) { f.obs = `S ≤ ${puntajeMinimo.toFixed(1)}`; continue; }
      // Las dos orillas de un mismo cruce no se cubren entre sí: el sensor de vereda no alcanza la orilla opuesta,
      // y la persona puede llegar al cruce por cualquiera de los dos lados.
      const cerca = elegidos.find(e => (e.dist[f.nodo] ?? Infinity) < RADIO[g] && !mismoCruce(e.f.nodo, f.nodo));
      if (cerca) { f.obs = `cubierto por ${cerca.f.nodo} (${cerca.dist[f.nodo].toFixed(0)} m)`; continue; }
      f.sel = true; f.sensor = g + (elegidos.length + 1); f.obs = 'seleccionado';
      elegidos.push({ f, dist: dijkstra([f.nodo]) });
    }
    filasMatriz[g] = filas;
  }
  const src = map.getSource('sensores');
  if (src) src.setData({ type: 'FeatureCollection', features: ['A', 'B'].flatMap(g => filasMatriz[g].filter(f => f.sel).map(f => ({
    type: 'Feature', properties: { sensor: f.sensor, nodo: f.nodo, grupo: g, S: +f.S.toFixed(2) },
    geometry: { type: 'Point', coordinates: [f.lon, f.lat] } }))) });
  colorearNodosSensores();
  if (contadoresClasif.sensores) contadoresClasif.sensores.textContent =
    filasMatriz.A.filter(f => f.sel).length + filasMatriz.B.filter(f => f.sel).length;
  const mm = document.getElementById('matriz-modal');
  if (mm && mm.dataset.tipo === 'sensores') mostrarMatriz();
  recalcularSemaforos();
}

// El punto central del nodo con sensor toma el mismo color de riesgo que su anillo (si la capa de sensores está visible)
let ultimoColorNodos = '';
function colorearNodosSensores() {
  if (!map.getLayer('puntos-interseccion')) return;
  const visibles = map.getLayer('sensores') && map.getLayoutProperty('sensores', 'visibility') !== 'none';
  const pares = visibles ? ['A', 'B'].flatMap(g => (filasMatriz[g] || []).filter(f => f.sel).flatMap(f => [f.nodo, +f.S.toFixed(2)])) : [];
  const expr = pares.length
    ? ['case', ['>=', ['match', ['get', 'nombre'], ...pares, -1], 0],
        ['interpolate', ['linear'], ['match', ['get', 'nombre'], ...pares, -1], ...ESCALA_RIESGO.flat()], TIPOS.interseccion.color]
    : TIPOS.interseccion.color;
  const clave = JSON.stringify(expr);
  if (clave === ultimoColorNodos) return;
  ultimoColorNodos = clave;
  map.setPaintProperty('puntos-interseccion', 'circle-color', expr);
}

function agregarSensores() {
  // Al mostrar u ocultar la capa de sensores (panel o modo de vista), los nodos recuperan o pierden su color de riesgo
  map.on('styledata', () => colorearNodosSensores());
  map.addSource('sensores', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'sensores', type: 'circle', source: 'sensores', paint: {
    // Anillo como en la clasificación, con el color del degradado de riesgo (puntaje S de la matriz):
    // amarillo (menor) → naranja → rojo intenso (mayor)
    // Anillo ceñido al nodo (centro de 5 px): deja un pequeño espacio visible sin invadir los nodos vecinos
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 7, 16, 8, 18, 9.5],
    'circle-color': ['interpolate', ['linear'], ['get', 'S'], ...ESCALA_RIESGO.flat()],
    'circle-opacity': 0.2,
    'circle-stroke-color': ['interpolate', ['linear'], ['get', 'S'], ...ESCALA_RIESGO.flat()],
    'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'sensores-etiqueta', type: 'symbol', source: 'sensores', layout: {
    'text-field': ['get', 'sensor'], 'text-font': ['Noto Sans Bold'], 'text-size': 11,
    'text-offset': [0, -1.4], 'text-anchor': 'bottom', 'text-allow-overlap': true },
    paint: { 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 2 } });
  map.on('click', 'sensores', ev => {
    const p = ev.features[0].properties;
    const f = filasMatriz[p.grupo].find(r => r.nodo === p.nodo);
    const cont = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `Beacon ${p.sensor} · nodo ${p.nodo}`;
    const d = document.createElement('div');
    d.textContent = `Puntaje S = ${f.S.toFixed(2)} de 5 (puesto ${f.rank} de ${filasMatriz[p.grupo].length} en la matriz ${p.grupo})`;
    cont.append(t, d);
    new maplibregl.Popup({ offset: 10 }).setLngLat(ev.lngLat).setDOMContent(cont).addTo(map);
  });
  map.on('mouseenter', 'sensores', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'sensores', () => (map.getCanvas().style.cursor = ''));
}

// Ventana con las dos matrices
function mostrarMatriz() {
  let modal = document.getElementById('matriz-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'matriz-modal';
    document.body.appendChild(modal);
  }
  modal.dataset.tipo = 'sensores';
  modal.textContent = '';
  const cab = document.createElement('div');
  cab.className = 'cab';
  const h = document.createElement('strong');
  h.textContent = `Matrices de selección · radio A ${RADIO.A} m · radio B ${RADIO.B} m · se elige S > ${puntajeMinimo.toFixed(1)} (escala 1–5)`;
  const x = document.createElement('button');
  x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Cerrar');
  x.addEventListener('click', () => modal.remove());
  cab.append(h, x);
  modal.appendChild(cab);
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo';
  for (const g of ['A', 'B']) {
    const t = document.createElement('h3');
    t.textContent = `${GRUPOS_CLASIF[g].etiqueta} — ${filasMatriz[g].filter(f => f.sel).length} beacons de ${filasMatriz[g].length} candidatos (S > ${puntajeMinimo.toFixed(1)})`;
    cuerpo.appendChild(t);
    const tabla = document.createElement('table');
    const fila = (celdas, tag = 'td', cls = '') => {
      const tr = document.createElement('tr'); if (cls) tr.className = cls;
      for (const c of celdas) { const e = document.createElement(tag); e.textContent = c; tr.appendChild(e); }
      tabla.appendChild(tr);
    };
    const C = CRITERIOS[g];
    const tCrit = document.createElement('table'); tCrit.className = 'criterios';
    const filaC = (celdas, tag) => { const tr = document.createElement('tr');
      for (const c of celdas) { const e = document.createElement(tag); e.textContent = c; tr.appendChild(e); } tCrit.appendChild(tr); };
    filaC(['Criterio', 'Peso', 'Cómo se mide', 'Escala de puntaje (1–5)', 'Justificación del criterio', 'Justificación del peso'], 'th');
    for (const c of C) filaC([c.nombre, c.peso.toFixed(2), c.medida, c.escala, c.justificacion, c.justPeso], 'td');
    cuerpo.appendChild(tCrit);
    fila(['#', 'Nodo', ...C.map(c => `${c.nombre} (w=${c.peso.toFixed(2)})`), 'S', 'Beacon', 'Observación'], 'th');
    for (const f of filasMatriz[g])
      fila([f.rank, f.nodo, ...C.map(c => `${f.x[c.id]} → ${f.n[c.id]}`), f.S.toFixed(2), f.sensor || '—', f.obs], 'td', f.sel ? 'sel' : '');
    cuerpo.appendChild(tabla);
  }
  const nota = document.createElement('p');
  nota.textContent = 'Cada celda: valor medido → puntaje según la escala fija del criterio (1 = riesgo muy bajo, 5 = muy alto). ' +
    'S = Σ peso × puntaje, en la misma escala 1–5: 3 = riesgo medio, 4 = alto. Se elige todo nodo con S mayor que el umbral, ' +
    `respetando el radio de ${RADIO.A} m (A) / ${RADIO.B} m (B) entre beacons del mismo grupo.`;
  cuerpo.appendChild(nota);
  modal.appendChild(cuerpo);
}

// ===== Semáforos inteligentes con lector de carné CONADIS (matriz por cruce) =====
// Todos los cruces C# de la red final llevan semáforo con lector: el perfil evaluado circula solo por esa red, y un cruce sin
// control rompe la continuidad de la ruta accesible. La matriz (S = Σ w · puntaje, escala 1–5) ordena la implementación
// mediante 4 categorías de riesgo, adaptadas de la tabla de categorías del método OWAS (ergonomía).
const V_CRUCE = 0.5;        // m/s: velocidad de cruce de diseño (normativa de accesibilidad del País Vasco: verde con v ≤ 0,50 m/s)
const T_REACCION = 4;       // s: intervalo mínimo de "camine" (MUTCD: 4–7 s; 4 s basta con menos de 10 peatones por ciclo)
// Categorías de riesgo (cortes en los enteros de la escala: 2 bajo, 3 medio, 4 alto; 3 = umbral de los sensores)
const CATEGORIAS_SEM = [
  { cat: 1, rango: 'S ≤ 2,0', cumple: S => S <= 2.0 + 1e-9, color: '#16a34a',
    efecto: 'Exposición baja: vía de poco tránsito, cruce corto y poco usado',
    accion: 'Semaforizar en la última fase, para completar la continuidad de la ruta' },
  { cat: 2, rango: '2,0 < S ≤ 3,0', cumple: S => S <= 3.0 + 1e-9, color: '#eab308',
    efecto: 'Exposición moderada: el cruce puede causar daño si el conductor no cede el paso',
    accion: 'Semaforizar en un futuro cercano (fase 3)' },
  { cat: 3, rango: '3,0 < S < 4,0', cumple: S => S < 4.0 - 1e-9, color: '#ea580c',
    efecto: 'Exposición alta: vía con tránsito, cruce largo o muy usado; la persona queda vulnerable mientras cruza',
    accion: 'Semaforizar lo antes posible (fase 2)' },
  { cat: 4, rango: 'S ≥ 4,0', cumple: () => true, color: '#dc2626',
    efecto: 'Exposición crítica: alta probabilidad de atropello con consecuencias graves',
    accion: 'Semaforizar de inmediato (fase 1)' }
];
const categoriaSem = S => CATEGORIAS_SEM.find(c => c.cumple(S));
const etiquetaCruce = f => `${f.cruce} (${f.desde}–${f.hasta})`;
const COLOR_PODOTACTIL = '#facc15';
const POSTE_LATERAL = 2.5, POSTE_ATRAS = 0.5;   // m: el poste va al costado derecho del cruce, retirado del borde
const CRITERIOS_SEM = [
  { id: 'complejidad', nombre: 'Complejidad vehicular del cruce', peso: 0.35,
    puntuar: x => Math.max(1, Math.min(5, Math.round(x))),
    texto: f => `${f.ramas} ramas${f.ramasSat ? ' (imagen satelital)' : f.ramasCampo ? ' (esquina de campo)' : ''}${f.acceso ? ' + puerta' : ''}`,
    escala: 'Tramo recto (≤ 2 ramas) 2 · intersección en T (3 ramas) 4 · cruce de 4 ramas o más 5 · sin pistas detectadas 3 · +1 puerta vehicular a ≤ 15 m (máx. 5)',
    medida: 'Ramas de pista que llegan a ≤ 25 m del centro del cruce: se cuentan las pistas del mapa base que atraviesan un círculo de 25 m de radio, agrupando las que salen en la misma dirección (±30°). Usa la forma de las vías, no su etiqueta. Si en campo se indicó esquina, cuenta como 3 ramas como mínimo. En los 12 cruces de la red final las ramas se fijaron revisando imágenes satelitales (RAMAS_MANUAL).',
    justificacion: 'Cada rama adicional agrega vehículos que giran, el conflicto más peligroso para quien no ve o cruza lento: el conductor que gira mira el tránsito y no al peatón. Reemplaza a la clase de vía de OSM, que etiqueta todas las pistas del campus como "service" y no refleja el tránsito. Puerta a ≤ 15 m: parada de un vehículo a 20 km/h (límite del campus) = 8,3 m de reacción (1,5 s) + 4,5 m de frenado (3,4 m/s²) ≈ 13 m.',
    justPeso: 'Mayor peso (0,35): es el criterio de riesgo de la matriz; mide la cantidad de conflictos vehiculares que el semáforo debe ordenar.' },
  { id: 'tiempo', nombre: 'Tiempo de cruce (s)', peso: 0.25,
    puntuar: x => x <= 6 ? 1 : x <= 12 ? 2 : x <= 18 ? 3 : x <= 28 ? 4 : 5,
    escala: '≤6 s 1 · 6–12 s 2 · 12–18 s 3 · 18–28 s 4 · >28 s 5',
    medida: 'Longitud del cruce (KML) ÷ 0,5 m/s. Los cortes equivalen a 3, 6, 9 y 14 m, los mismos anchos de calzada de la matriz A.',
    justificacion: 'Mide cuánto tiempo la persona está dentro de la calzada. 0,5 m/s es el valor más conservador encontrado en normativa (País Vasco) y cubre silla de ruedas manual y bastón guía; el MUTCD usa 1,2 m/s y pide velocidades menores donde hay usuarios en silla de ruedas.',
    justPeso: 'Peso 0,25: es un dato medido, más confiable que los estimados.' },
  { id: 'uso', nombre: 'Uso potencial en la red (viajes)', peso: 0.25,
    puntuar: x => x <= 0 ? 1 : x <= 2 ? 2 : x <= 5 ? 3 : x <= 9 ? 4 : 5,
    escala: '0 viajes 1 · 1–2 2 · 3–5 3 · 6–9 4 · ≥10 5',
    medida: 'Viajes (de los 35 de la red final: puerta → servicio y servicio ↔ servicio) que pasan por el cruce.',
    justificacion: 'Proxy de la demanda (no hay conteos): mide qué tan indispensable es el cruce para moverse por el campus. El lector solo sirve donde las personas del estudio cruzan.',
    justPeso: 'Peso 0,25: igual al tiempo de cruce; sin uso, el semáforo no beneficia a nadie.' },
  { id: 'servicios', nombre: 'Distancia a servicio (m)', peso: 0.15,
    puntuar: x => x <= 25 ? 5 : x <= 50 ? 4 : x <= 100 ? 3 : x <= 200 ? 2 : 1,
    escala: '≤25 m 5 · 25–50 m 4 · 50–100 m 3 · 100–200 m 2 · >200 m 1',
    medida: 'Metros por la red desde el extremo más cercano del cruce al servicio más cercano (misma escala de la matriz B).',
    justificacion: 'Prioriza los cruces que dan acceso directo a clínica, comedor, biblioteca, etc. La escala duplica la distancia en cada nivel: el esfuerzo crece con la distancia y 200 m ya es un tramo largo para el usuario.',
    justPeso: 'Menor peso (0,15): complementa; un servicio cerca no vuelve peligroso un cruce.' }
];
let filasSemaforo = [], contadoresSem = {};

// Ramas de pista alrededor del cruce: intersecciones de las vías del mapa base con un círculo de 25 m de radio
// centrado en el punto medio del cruce, agrupadas por dirección (±30°). Recta = 2 · T = 3 · cruce = 4.
const RADIO_RAMAS = 25, ANG_RAMA = 30;
// Observación con imágenes satelitales (ramas de pista a ~25 m de cada cruce de la red final).
const RAMAS_MANUAL = { C1: 3, C2: 4, C3: 3, C4: 3, C5: 3, C6: 3, C8: 3, C10: 2, C13: 3, C15: 4, C16: 2, C17: 3 };
function ramasEnCruce(f) {
  const c = f.geometry.coordinates, m = c[Math.floor(c.length / 2)];
  const cx = m[0] * KX_C, cy = m[1] * KY_C, r = RADIO_RAMAS, angs = [];
  for (const { segs } of callesVistas.values())
    for (const [x1, y1, x2, y2] of segs) {
      const dx = x2 - x1, dy = y2 - y1, fx = x1 - cx, fy = y1 - cy;
      const a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), k = fx * fx + fy * fy - r * r;
      const disc = b * b - 4 * a * k;
      if (a === 0 || disc < 0) continue;
      for (const t of [(-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)])
        if (t >= 0 && t <= 1) angs.push((Math.atan2(fy + t * dy, fx + t * dx) * 180 / Math.PI + 360) % 360);
    }
  if (!angs.length) return 0;
  angs.sort((p, q) => p - q);
  let grupos = 1;
  for (let i = 1; i < angs.length; i++) if (angs[i] - angs[i - 1] > ANG_RAMA) grupos++;
  if (grupos > 1 && angs[0] + 360 - angs[angs.length - 1] <= ANG_RAMA) grupos--;   // el primer y el último grupo son el mismo
  return grupos;
}

// Clase de vía bajo el punto medio del cruce (vías leídas del mapa base a ≤ 15 m) — solo informativa
function claseViaEnCruce(f) {
  const c = f.geometry.coordinates, m = c[Math.floor(c.length / 2)];
  const x = m[0] * KX_C, y = m[1] * KY_C;
  let d = Infinity, clase = '';
  for (const { clase: k, segs } of callesVistas.values())
    for (const s of segs) { const v = distSeg(x, y, s); if (v < d) { d = v; clase = k; } }
  return d <= 15 ? clase : '';
}

function recalcularSemaforos() {
  if (!redAlfa || !filasBase.length) return;
  DIST_D ||= dijkstra(DESTINOS);
  DIST_PUERTA ||= dijkstra(PUERTAS);
  const base = Object.fromEntries(filasBase.map(r => [r.nodo, r]));
  const pos = Object.fromEntries(PUNTOS.features.map(f => [f.properties.nombre, f.geometry.coordinates]));
  const sensoresA = (filasMatriz.A || []).filter(f => f.sel);
  // Candidatos: solo los cruces C# que forman parte de la red final (rodeo α)
  const red = new Set(redAlfa.arcos);
  filasSemaforo = ARCOS.features.filter(f => f.properties.tipo === 'cruce' && red.has(f.properties.id)).map(f => {
    const p = f.properties, ext = [p.desde, p.hasta];
    const clase = claseViaEnCruce(f);
    const esquina = ext.some(n => base[n] && base[n].esquina);
    const dPuerta = Math.min(...ext.map(n => DIST_PUERTA[n] ?? Infinity));
    const acceso = dPuerta <= DIST_ACCESO;
    // Complejidad vehicular: ramas de pista a ≤ 25 m (mapa base); una esquina indicada en campo cuenta como T (3 ramas)
    const ramasMapa = ramasEnCruce(f);
    const esqCampo = ext.some(n => ESQUINAS_MANUAL.includes(n));
    let ramas = RAMAS_MANUAL[p.cruce] ?? ramasMapa;
    const ramasCampo = RAMAS_MANUAL[p.cruce] == null && esqCampo && ramas < 3;
    if (ramasCampo) ramas = 3;
    const baseComp = ramas === 0 ? RIESGO_SIN_DATO : ramas <= 2 ? 2 : ramas === 3 ? 4 : 5;
    const uso = redAlfa.viajes.filter(v => v.camino.some((n, i) => i > 0 &&
      ((n === p.desde && v.camino[i - 1] === p.hasta) || (n === p.hasta && v.camino[i - 1] === p.desde)))).length;
    const x = {
      complejidad: Math.min(5, baseComp + (acceso ? BONO_ACCESO : 0)),
      tiempo: Math.round(p.long_m / V_CRUCE * 10) / 10,
      uso,
      servicios: Math.round(Math.min(...ext.map(n => DIST_D[n] ?? Infinity)))
    };
    const n = {}; let S = 0;
    for (const c of CRITERIOS_SEM) { n[c.id] = c.puntuar(x[c.id]); S += c.peso * n[c.id]; }
    const cat = categoriaSem(S);
    const verde = Math.ceil(p.long_m / V_CRUCE + T_REACCION);
    // Postes (uno por orilla) al costado derecho del cruce, y franja podotáctil desde el sensor A más cercano hasta el poste
    const postes = ext.map((e, k) => {
      const a = pos[e], b = pos[ext[1 - k]];
      const ux = (b[0] - a[0]) * KX_C, uy = (b[1] - a[1]) * KY_C, L = Math.hypot(ux, uy) || 1;
      const dx = ux / L, dy = uy / L;     // hacia la otra orilla
      const px = dy, py = -dx;            // a la derecha de quien mira hacia el cruce
      const poste = [a[0] + (px * POSTE_LATERAL - dx * POSTE_ATRAS) / KX_C, a[1] + (py * POSTE_LATERAL - dy * POSTE_ATRAS) / KY_C];
      // Distancias por la vereda de la misma orilla (sin pasar por el propio cruce)
      const dist = dijkstraPred(e, (u, v, w) => claveArco(u, v) === claveArco(p.desde, p.hasta) ? Infinity : w).d;
      const sen = sensoresA.filter(s => (dist[s.nodo] ?? Infinity) <= RADIO.A)
        .sort((s1, s2) => dist[s1.nodo] - dist[s2.nodo])[0];
      return { orilla: e, poste, sensor: sen ? sen.sensor : '', senS: sen ? sen.S : 0, desde: sen ? [sen.lon, sen.lat] : a };
    });
    // Un solo semáforo por cruce: en la orilla cuyo sensor A tiene mayor riesgo S (empate: la primera).
    // La orilla opuesta lleva solo una estación de lectura (parante con lector, sin luces).
    const kSem = postes[1].senS > postes[0].senS ? 1 : 0;
    postes.forEach((q, k) => (q.tipo = k === kSem ? 'semaforo' : 'lector'));
    return { cruce: p.cruce, arco: p.id, desde: p.desde, hasta: p.hasta, largo: p.long_m, clase: clase || 'sin detectar',
             esquina, dPuerta: Math.round(dPuerta), ramas, ramasMapa, ramasCampo, ramasSat: RAMAS_MANUAL[p.cruce] != null, acceso, x, n, S, cat, verde, postes, geom: f.geometry };
  }).sort((a, b) => b.S - a.S || b.x.uso - a.x.uso);
  filasSemaforo.forEach((f, i) => (f.rank = i + 1));
  const srcP = map.getSource('podotactil');
  if (srcP) srcP.setData({ type: 'FeatureCollection', features: filasSemaforo.flatMap(f => f.postes.map(q => ({
    type: 'Feature', properties: { cruce: f.cruce, sensor: q.sensor },
    geometry: { type: 'LineString', coordinates: [q.desde, q.poste] } }))) });
  actualizarMarcadoresSemaforo();
  for (const c of CATEGORIAS_SEM)
    if (contadoresSem[c.cat]) contadoresSem[c.cat].textContent = filasSemaforo.filter(f => f.cat.cat === c.cat).length;
  if (contadoresSem.total) contadoresSem.total.textContent = filasSemaforo.length;
  const m = document.getElementById('matriz-modal');
  if (m && m.dataset.tipo === 'semaforos') mostrarMatrizSemaforos();
  recalcularPodotactil();
  if (textoInd) recalcularIndicadores();
}

// Íconos en el mapa: semáforo con lector CONADIS (una orilla) + estación de lector (orilla opuesta), en cada cruce de la red final
const SVG_SEMAFORO = `<svg viewBox="0 0 22 54" aria-hidden="true">
  <rect x="9.5" y="26" width="3" height="28" fill="#374151"/>
  <rect x="2.5" y="1" width="17" height="27" rx="4" fill="#111827" stroke="#fff" stroke-width="1.5"/>
  <circle class="luz-roja" cx="11" cy="7.8" r="3.6" fill="#ef4444"/><circle class="luz-ambar" cx="11" cy="14.5" r="3.6" fill="#4b5563"/><circle class="luz-verde" cx="11" cy="21.2" r="3.6" fill="#22c55e"/>
  <rect x="2.5" y="31" width="17" height="14" rx="2.5" fill="#7c3aed" stroke="#fff" stroke-width="1.5"/>
  <rect x="5" y="33.5" width="9" height="9" fill="#fff"/>
  <rect x="6" y="34.5" width="3" height="3" fill="#111827"/><rect x="10" y="34.5" width="3" height="3" fill="#111827"/>
  <rect x="6" y="38.5" width="3" height="3" fill="#111827"/><rect x="10.5" y="39" width="2" height="2" fill="#111827"/>
  <circle cx="16.6" cy="35" r="0.9" fill="#fff"/><circle cx="16.6" cy="38" r="0.9" fill="#fff"/><circle cx="16.6" cy="41" r="0.9" fill="#fff"/>
</svg>`;
// Estación de lectura (orilla opuesta): parante con el lector CONADIS, sin luces
const SVG_LECTOR = `<svg viewBox="0 0 22 30" aria-hidden="true">
  <rect x="9.5" y="14" width="3" height="16" fill="#374151"/>
  <rect x="2.5" y="1" width="17" height="14" rx="2.5" fill="#7c3aed" stroke="#fff" stroke-width="1.5"/>
  <rect x="5" y="3.5" width="9" height="9" fill="#fff"/>
  <rect x="6" y="4.5" width="3" height="3" fill="#111827"/><rect x="10" y="4.5" width="3" height="3" fill="#111827"/>
  <rect x="6" y="8.5" width="3" height="3" fill="#111827"/><rect x="10.5" y="9" width="2" height="2" fill="#111827"/>
  <circle cx="16.6" cy="5" r="0.9" fill="#fff"/><circle cx="16.6" cy="8" r="0.9" fill="#fff"/><circle cx="16.6" cy="11" r="0.9" fill="#fff"/>
</svg>`;   // mismo lector (horizontal) que va debajo del semáforo, a la misma escala
let marcadoresSem = [], verSem = true;

function popupSemaforo(f, tipo) {
  const cont = document.createElement('div');
  const t = document.createElement('strong');
  t.textContent = `Cruce ${etiquetaCruce(f)} · ` + (tipo === 'lector' ? 'Estación de lector CONADIS (sin semáforo)' : 'Semáforo con lector CONADIS');
  const d0 = document.createElement('div'); d0.className = 'cat-popup';
  const chip = document.createElement('span'); chip.className = 'chip-cat'; chip.style.background = f.cat.color; chip.textContent = f.cat.cat;
  const tc = document.createElement('span'); tc.textContent = ` Categoría de riesgo ${f.cat.cat} · ${f.cat.accion}`;
  d0.append(chip, tc);
  const d1 = document.createElement('div');
  d1.textContent = `S = ${f.S.toFixed(2)} de 5 (puesto ${f.rank} de ${filasSemaforo.length}) · largo ${f.largo} m`;
  cont.append(t);
  {
    const d2 = document.createElement('div');
    d2.textContent = `Verde prioritario con carné: ${f.verde} s (${f.largo} m ÷ ${String(V_CRUCE).replace('.', ',')} m/s + ${T_REACCION} s)`;
    const d3 = document.createElement('div');
    const q = f.postes.find(r => r.tipo === 'semaforo'), o = f.postes.find(r => r.tipo === 'lector');
    d3.textContent = `Semáforo en la orilla ${q.orilla}; estación de lector en ${o.orilla}. Ambas activan la misma fase prioritaria.`;
    cont.append(d2, d3);
  }
  return new maplibregl.Popup({ offset: 24 }).setDOMContent(cont);
}

function actualizarMarcadoresSemaforo() {
  if (typeof maplibregl === 'undefined' || !map) return;
  for (const m of marcadoresSem) m.remove();
  marcadoresSem = [];
  for (const f of filasSemaforo) {
    if (!verSem) break;
    for (const { poste: pt, tipo } of f.postes) {
      const el = document.createElement('div');
      el.className = 'icono-semaforo ' + (tipo === 'semaforo' ? 'alta' : 'lector');
      // El SVG va en un contenedor interno: la escala por zoom no interfiere con la posición que MapLibre da al marcador
      const interno = document.createElement('div');
      interno.className = 'escala';
      interno.innerHTML = tipo === 'semaforo' ? SVG_SEMAFORO + '<span class="cuenta" aria-hidden="true"></span>' : SVG_LECTOR;
      interno.style.transformOrigin = '50% 100%';
      el.appendChild(interno);
      el.title = `${f.cruce} · ${tipo === 'lector' ? 'Estación de lector (sin semáforo)' : 'Semáforo con lector'}`;
      const m = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat(pt).setPopup(popupSemaforo(f, tipo)).addTo(map);
      m._cruce = f.cruce; m._tipo = tipo;
      marcadoresSem.push(m);
    }
  }
  escalarIconosSemaforo();
  if (simSem) iniciarCicloSemaforos();
}

// Tamaño acompaña al mapa: a zoom 18 el ícono tiene su tamaño completo, se reduce al alejar y crece al acercar (con límites).
// La curva es más suave que la del mapa (exponente 0,6) para que al alejar no desaparezcan.
const ZOOM_REF_SEM = 18, ESCALA_SEM_MIN = 0.45, ESCALA_SEM_MAX = 1.3, CURVA_SEM = 0.6;
function escalarIconosSemaforo() {
  const k = Math.max(ESCALA_SEM_MIN, Math.min(ESCALA_SEM_MAX, Math.pow(2, CURVA_SEM * (map.getZoom() - ZOOM_REF_SEM))));
  for (const m of marcadoresSem) m.getElement().firstChild.style.transform = `scale(${k.toFixed(3)})`;
}

function agregarSemaforos() {
  map.on('zoom', escalarIconosSemaforo);
  map.addSource('podotactil', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'podotactil', type: 'line', source: 'podotactil', layout: { 'line-cap': 'butt' },
    paint: { 'line-color': COLOR_PODOTACTIL, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 2, 18, 6],
             'line-dasharray': [0.6, 0.3] } });
}

function mostrarMatrizSemaforos() {
  let modal = document.getElementById('matriz-modal');
  if (!modal) { modal = document.createElement('div'); modal.id = 'matriz-modal'; document.body.appendChild(modal); }
  modal.dataset.tipo = 'semaforos';
  modal.textContent = '';
  const cab = document.createElement('div'); cab.className = 'cab';
  const h = document.createElement('strong');
  h.textContent = `Matriz de semáforos inteligentes · ${filasSemaforo.length} cruces de la red final (todos con semáforo con lector)`;
  const x = document.createElement('button');
  x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Cerrar');
  x.addEventListener('click', () => modal.remove());
  cab.append(h, x); modal.appendChild(cab);
  const cuerpo = document.createElement('div'); cuerpo.className = 'cuerpo';
  const tabla = (filas, cabecera, cls) => {
    const t = document.createElement('table'); if (cls) t.className = cls;
    const tr0 = document.createElement('tr');
    for (const c of cabecera) { const e = document.createElement('th'); e.textContent = c; tr0.appendChild(e); }
    t.appendChild(tr0);
    for (const [celdas, sel] of filas) {
      const tr = document.createElement('tr'); if (sel) tr.className = 'sel';
      for (const c of celdas) { const e = document.createElement('td'); e.textContent = c; tr.appendChild(e); }
      t.appendChild(tr);
    }
    return t;
  };
  const h1 = document.createElement('h3'); h1.textContent = 'Criterios';
  cuerpo.append(h1, tabla(CRITERIOS_SEM.map(c => [[c.nombre, c.peso.toFixed(2), c.medida, c.escala, c.justificacion, c.justPeso]]),
    ['Criterio', 'Peso', 'Cómo se mide', 'Escala de puntaje (1–5)', 'Justificación del criterio', 'Justificación del peso'], 'criterios'));
  // Tabla de categorías de riesgo (adaptación de la tabla de categorías del método OWAS)
  const hc = document.createElement('h3'); hc.textContent = 'Categorías de riesgo y acción requerida (adaptación del método OWAS)';
  const tc = document.createElement('table'); tc.className = 'categorias';
  const trc = document.createElement('tr');
  for (const c of ['Categoría de riesgo', 'Efecto de la exposición', 'Acción requerida', 'Cruces']) { const e = document.createElement('th'); e.textContent = c; trc.appendChild(e); }
  tc.appendChild(trc);
  for (const c of CATEGORIAS_SEM) {
    const tr = document.createElement('tr');
    const td0 = document.createElement('td');
    const chip = document.createElement('span'); chip.className = 'chip-cat'; chip.style.background = c.color; chip.textContent = c.cat;
    const rg = document.createElement('span'); rg.textContent = ' ' + c.rango;
    td0.append(chip, rg);
    const cruces = filasSemaforo.filter(f => f.cat.cat === c.cat).map(etiquetaCruce);
    tr.appendChild(td0);
    for (const v of [c.efecto, c.accion, cruces.length ? cruces.join(', ') : '—']) { const e = document.createElement('td'); e.textContent = v; tr.appendChild(e); }
    tc.appendChild(tr);
  }
  cuerpo.append(hc, tc);
  const h2 = document.createElement('h3');
  h2.textContent = 'Matriz de evaluación por cruce';
  cuerpo.append(h2, tabla(filasSemaforo.map(f => [[f.rank, f.cruce, `${f.desde} – ${f.hasta}`,
      ...CRITERIOS_SEM.map(c => `${c.texto ? c.texto(f) : f.x[c.id]} → ${f.n[c.id]}`), f.S.toFixed(2), `${f.cat.cat} · ${f.cat.accion}`, f.verde + ' s'], f.cat.cat >= 3]),
    ['#', 'Cruce', 'Orillas', ...CRITERIOS_SEM.map(c => `${c.nombre} (w=${c.peso.toFixed(2)})`), 'S', 'Categoría · acción', 'Verde prioritario']));
  const nota = document.createElement('p');
  nota.textContent = `Todos los cruces de la red final se semaforizan con lector CONADIS para garantizar la continuidad de la ruta accesible; la categoría define el orden de implementación. Cada celda: valor medido → puntaje 1–5. S = Σ peso × puntaje. Verde prioritario (solo con carné CONADIS válido) = largo ÷ ${String(V_CRUCE).replace('.', ',')} m/s + ${T_REACCION} s de reacción; el beacon A de la orilla lo extiende si la persona sigue en el cruce. ` +
    'Supuestos: la clase de vía (OSM) reemplaza al aforo vehicular y los viajes de la red final reemplazan a la demanda medida; se asume el cumplimiento del límite de 20 km/h. Fuentes: velocidad 0,5 m/s — normativa de accesibilidad del País Vasco (Ficha U4); 4 s — MUTCD (EE. UU.).';
  cuerpo.appendChild(nota);
  modal.appendChild(cuerpo);
}

function descargarSemaforos() {
  const esc = v => /[",\n;]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  const C = CRITERIOS_SEM;
  const lineas = [['puesto', 'cruce', 'arco', 'orilla 1', 'orilla 2', 'largo_m', 'clase via (OSM, informativa)', 'ramas en el mapa', 'ramas usadas', 'fuente de las ramas', 'dist puerta m',
    ...C.map(c => c.nombre), ...C.map(c => c.nombre + ' (puntaje 1–5)'), 'S', 'categoria de riesgo', 'accion requerida', 'verde prioritario s',
    'beacon orilla 1', 'beacon orilla 2', 'orilla con semaforo', 'orilla con estacion de lector'].map(esc).join(',')];
  for (const f of filasSemaforo)
    lineas.push([f.rank, f.cruce, f.arco, f.desde, f.hasta, f.largo, f.clase, f.ramasMapa, f.ramas, f.ramasSat ? 'imagen satelital' : f.ramasCampo ? 'esquina de campo' : 'mapa base', f.dPuerta,
      ...C.map(c => f.x[c.id]), ...C.map(c => f.n[c.id]), f.S.toFixed(2), f.cat.cat, f.cat.accion, f.verde,
      f.postes[0].sensor, f.postes[1].sensor,
      f.postes.find(q => q.tipo === 'semaforo').orilla, f.postes.find(q => q.tipo === 'lector').orilla].map(esc).join(','));
  lineas.push('', 'categoria,rango S,efecto de la exposicion,accion requerida,cruces');
  for (const c of CATEGORIAS_SEM)
    lineas.push([c.cat, c.rango, c.efecto, c.accion, filasSemaforo.filter(f => f.cat.cat === c.cat).map(etiquetaCruce).join(' · ') || '—'].map(esc).join(','));
  lineas.push('', 'pesos,' + C.map(c => `${c.id}=${c.peso}`).join(','),
    `velocidad de cruce,${V_CRUCE} m/s`, `tiempo de reaccion,${T_REACCION} s`, `distancia acceso vehicular,${DIST_ACCESO} m (20 km/h)`);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + lineas.join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = 'matriz_semaforos.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

function panelSemaforos(panel) {
  const tit = document.createElement('div');
  tit.className = 'grupo'; tit.textContent = 'Semáforos inteligentes (lector CONADIS)';
  panel.appendChild(tit);
  const l = document.createElement('label');
  const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = verSem;
  chk.addEventListener('change', () => { verSem = chk.checked; actualizarMarcadoresSemaforo(); });
  const icono = document.createElement('span'); icono.className = 'icono-leyenda'; icono.innerHTML = SVG_SEMAFORO;
  const txt = document.createElement('span'); txt.textContent = 'Semáforo con lector CONADIS (todos los cruces de la red final)';
  const cnt = document.createElement('span'); cnt.className = 'n'; cnt.textContent = '0';
  l.append(chk, icono, txt, cnt); panel.appendChild(l);
  contadoresSem.total = cnt;
  const l2 = document.createElement('label'); l2.className = 'subfila';
  const i2 = document.createElement('span'); i2.className = 'icono-leyenda'; i2.innerHTML = SVG_LECTOR;
  const t2 = document.createElement('span'); t2.textContent = 'Orilla opuesta: estación de lector (sin semáforo)';
  l2.append(i2, t2); panel.appendChild(l2);
  agregarInterruptor(panel, 'Franja podotáctil (beacon → poste)', 'linea', COLOR_PODOTACTIL, ['podotactil'], null);
  const tCat = document.createElement('div'); tCat.className = 'info'; tCat.textContent = 'Categoría de riesgo (orden de implementación):';
  panel.appendChild(tCat);
  for (const c of CATEGORIAS_SEM) {
    const f = document.createElement('div'); f.className = 'fila-cat';
    const chip = document.createElement('span'); chip.className = 'chip-cat'; chip.style.background = c.color; chip.textContent = c.cat;
    const t = document.createElement('span'); t.textContent = `${c.rango} · ${c.accion}`;
    const n = document.createElement('span'); n.className = 'n'; n.textContent = '0';
    f.append(chip, t, n); panel.appendChild(f);
    contadoresSem[c.cat] = n;
  }
  const info = document.createElement('div'); info.className = 'info';
  info.textContent = `Verde prioritario = largo ÷ ${String(V_CRUCE).replace('.', ',')} m/s + ${T_REACCION} s. El semáforo va en la orilla cuyo beacon tiene mayor riesgo. La categoría y el puntaje de cada cruce figuran en la matriz.`;
  panel.appendChild(info);
  const fila = document.createElement('div'); fila.className = 'botones';
  const bM = document.createElement('button'); bM.type = 'button'; bM.textContent = '▦ Ver matriz';
  bM.addEventListener('click', mostrarMatrizSemaforos);
  const bC = document.createElement('button'); bC.type = 'button'; bC.textContent = '⬇ Descargar CSV';
  bC.addEventListener('click', descargarSemaforos);
  fila.append(bM, bC); panel.appendChild(fila);
  recalcularSemaforos();
}

// ===== Indicadores de cobertura y análisis de sensibilidad (sobre la red final) =====
let indicadores = null, sensibilidad = null, textoInd = null;
const CACHE_DIST = {};
const distDesde = n => (CACHE_DIST[n] ||= dijkstra([n]));

function calcularIndicadores() {
  if (!redAlfa || !filasSemaforo.length) return null;
  const A = arcoPorPar(), red = new Set(redAlfa.arcos);
  const sel = new Set(['A', 'B'].flatMap(g => (filasMatriz[g] || []).filter(f => f.sel).map(f => f.nodo)));
  const viajes = redAlfa.viajes.map(v => {
    const ks = v.camino.slice(1).map((n, i) => A[claveArco(v.camino[i], n)].properties);
    const cruces = ks.filter(a => a.tipo === 'cruce');
    const largo = ks.reduce((s, a) => s + a.long_m, 0);
    let tramo = 0, maxSin = 0;
    ks.forEach((a, i) => { tramo += a.long_m; if (sel.has(v.camino[i + 1])) { maxSin = Math.max(maxSin, tramo); tramo = 0; } });
    maxSin = Math.max(maxSin, tramo);
    return { o: v.camino[0], d: v.camino[v.camino.length - 1], largo, cruces: cruces.length,
             protegidos: cruces.filter(a => filasSemaforo.some(f => f.arco === a.id)).length,
             sensores: v.camino.filter(n => sel.has(n)).length, maxSin };
  });
  // Cobertura: metros de la red final a ≤ radio (por la red final) de algún sensor
  const G = {};
  for (const f of ARCOS.features) { const p = f.properties; if (!red.has(p.id)) continue;
    (G[p.desde] ||= []).push([p.hasta, p.long_m]); (G[p.hasta] ||= []).push([p.desde, p.long_m]); }
  const d = {}, hecho = new Set();
  for (const n of sel) if (G[n]) d[n] = 0;
  for (;;) {   // Dijkstra multifuente sobre la red final
    let u = null; for (const k in d) if (!hecho.has(k) && (u === null || d[k] < d[u])) u = k;
    if (u === null) break; hecho.add(u);
    for (const [v, w] of G[u] || []) if (!(v in d) || d[u] + w < d[v]) d[v] = d[u] + w;
  }
  const R = RADIO.A;
  let total = 0, cubierto = 0;
  for (const f of ARCOS.features) { const p = f.properties; if (!red.has(p.id)) continue;
    total += p.long_m;
    cubierto += Math.min(p.long_m, Math.max(0, R - (d[p.desde] ?? 1e9)) + Math.max(0, R - (d[p.hasta] ?? 1e9))); }
  const conCruce = viajes.filter(v => v.cruces > 0);
  const eventos = viajes.reduce((s, v) => s + v.cruces, 0), prot = viajes.reduce((s, v) => s + v.protegidos, 0);
  const peor = viajes.reduce((a, b) => (b.maxSin > a.maxSin ? b : a));
  const menosGuia = viajes.reduce((a, b) => (b.sensores / b.largo < a.sensores / a.largo ? b : a));
  const ambas = filasSemaforo.filter(f => f.postes.every(q => q.sensor)).length;
  const podo = filasSemaforo.flatMap(f => f.postes).reduce((s, q) =>
    s + Math.hypot((q.poste[0] - q.desde[0]) * KX_C, (q.poste[1] - q.desde[1]) * KY_C), 0);
  const verdes = filasSemaforo.map(f => f.verde);
  const media = a => a.reduce((s, x) => s + x, 0) / a.length;
  const fmt = (x, k = 1) => x.toFixed(k).replace('.', ',');
  const pct = (a, b) => `${fmt(100 * a / b)} %`;
  return { viajes, filas: [
    ['Infraestructura', 'Beacons instalados', `${filasMatriz.A.filter(f => f.sel).length} A · ${filasMatriz.B.filter(f => f.sel).length} B`],
    ['Infraestructura', 'Semáforos con lector / estaciones de lector', `${filasSemaforo.length} / ${filasSemaforo.length}`],
    ['Infraestructura', 'Franja podotáctil (beacon → poste)', `${filasSemaforo.length * 2} tramos · ${fmt(podo)} m`],
    ['Cruces', 'Cruces de la red final semaforizados', `${filasSemaforo.length} de ${filasSemaforo.length} (100 %)`],
    ['Cruces', 'Cruces con beacon en ambas orillas', `${ambas} de ${filasSemaforo.length} (${pct(ambas, filasSemaforo.length)})`],
    ['Cruces', 'Verde prioritario promedio · máximo', `${fmt(media(verdes))} s · ${Math.max(...verdes)} s`],
    ['Viajes', 'Viajes que cruzan al menos una pista', `${conCruce.length} de ${viajes.length} (${pct(conCruce.length, viajes.length)})`],
    ['Viajes', 'Cruces de pista protegidos con semáforo', `${prot} de ${eventos} (${pct(prot, eventos)})`],
    ['Viajes', 'Viajes con todos sus cruces protegidos', `${viajes.filter(v => v.protegidos === v.cruces).length} de ${viajes.length}`],
    ['Guía', 'Beacons por viaje (promedio)', `${fmt(media(viajes.map(v => v.sensores)))} · ${fmt(media(viajes.map(v => 1000 * v.sensores / v.largo)))} por km`],
    ['Guía', 'Red final a ≤ ' + R + ' m de un beacon', `${fmt(cubierto, 0)} de ${fmt(total, 0)} m (${pct(cubierto, total)})`],
    ['Guía', 'Tramo más largo sin beacon', `${fmt(peor.maxSin, 0)} m (${peor.o} → ${peor.d})`],
    ['Infraestructura', 'Guía podotáctil de avance · alertas', `${fmt(guiasPodo.metros, 0)} m · ${guiasPodo.alertas.length} puntos de alerta`],
    ['Guía', 'Viaje con menos guía', `${menosGuia.o} → ${menosGuia.d}: ${menosGuia.sensores} beacon(s) en ${fmt(menosGuia.largo, 0)} m`]
  ] };
}

// Selección de sensores con pesos y umbral dados (misma regla voraz con radio que la matriz)
function seleccionSensores(g, pesos, umbral) {
  const filas = filasMatriz[g].map(f => ({ nodo: f.nodo, S: CRITERIOS[g].reduce((s, c) => s + pesos[c.id] * f.n[c.id], 0), fr: f.x.frecuencia }))
    .sort((a, b) => b.S - a.S || b.fr - a.fr);
  const elegidos = [];
  for (const f of filas) {
    if (f.S <= umbral + 1e-9) continue;
    if (elegidos.some(e => (distDesde(e)[f.nodo] ?? Infinity) < RADIO[g] && !mismoCruce(e, f.nodo))) continue;
    elegidos.push(f.nodo);
  }
  return new Set(elegidos);
}
function calcularSensibilidad() {
  const renorm = (C, id, k) => { const w = Object.fromEntries(C.map(c => [c.id, c.peso * (c.id === id ? k : 1)]));
    const t = Object.values(w).reduce((s, x) => s + x, 0); for (const c in w) w[c] /= t; return w; };
  const out = [];
  for (const g of ['A', 'B']) {
    const C = CRITERIOS[g], base = new Set(filasMatriz[g].filter(f => f.sel).map(f => f.nodo));
    const esc = [...C.flatMap(c => [0.8, 1.2].map(k => [`${c.nombre} ${k < 1 ? '−' : '+'}20 %`, renorm(C, c.id, k), puntajeMinimo])),
                 ...[2.8, 2.9, 3.1, 3.2].map(u => [`Umbral S > ${String(u).replace('.', ',')}`, renorm(C, '', 1), u])];
    for (const [nombre, w, u] of esc) {
      const s = seleccionSensores(g, w, u);
      out.push({ matriz: `Beacons ${g}`, escenario: nombre, resultado: `${s.size} (base ${base.size})`,
                 cambios: [...[...s].filter(n => !base.has(n)).map(n => '+' + n), ...[...base].filter(n => !s.has(n)).map(n => '−' + n)] });
    }
  }
  const baseCat = Object.fromEntries(filasSemaforo.map(f => [f.cruce, f.cat.cat]));
  for (const c of CRITERIOS_SEM) for (const k of [0.8, 1.2]) {
    const w = renorm(CRITERIOS_SEM, c.id, k);
    const cambios = filasSemaforo.map(f => [f, categoriaSem(CRITERIOS_SEM.reduce((s, q) => s + w[q.id] * f.n[q.id], 0)).cat])
      .filter(([f, cat]) => cat !== baseCat[f.cruce]).map(([f, cat]) => `${f.cruce}: ${baseCat[f.cruce]}→${cat}`);
    out.push({ matriz: 'Semáforos', escenario: `${c.nombre} ${k < 1 ? '−' : '+'}20 %`, resultado: cambios.length ? `${cambios.length} cambio(s) de categoría` : 'sin cambios', cambios });
  }
  return out;
}
function nodosSensibles(S) {
  const cuenta = {};
  for (const r of S) for (const c of r.cambios) { const k = c.replace(/^[+−]/, '').split(':')[0]; cuenta[k] = (cuenta[k] || 0) + 1; }
  return cuenta;
}

function recalcularIndicadores() {
  indicadores = calcularIndicadores();
  if (!indicadores) return;
  sensibilidad = calcularSensibilidad();
  if (textoInd) {
    const g = n => indicadores.filas.find(r => r[1].startsWith(n))[2];
    const esc = sensibilidad.length, sin = sensibilidad.filter(r => !r.cambios.length).length;
    textoInd.textContent = `Cruces semaforizados: ${g('Cruces de la red final')}\nCruces protegidos en los viajes: ${g('Cruces de pista protegidos')}\n` +
      `Red a ≤ ${RADIO.A} m de un beacon: ${g('Red final a')}\nSensibilidad: ${sin} de ${esc} escenarios sin cambios`;
  }
  const m = document.getElementById('matriz-modal');
  if (m && m.dataset.tipo === 'indicadores') mostrarIndicadores();
}

function mostrarIndicadores() {
  if (!indicadores) recalcularIndicadores();
  let modal = document.getElementById('matriz-modal');
  if (!modal) { modal = document.createElement('div'); modal.id = 'matriz-modal'; document.body.appendChild(modal); }
  modal.dataset.tipo = 'indicadores'; modal.textContent = '';
  const cab = document.createElement('div'); cab.className = 'cab';
  const h = document.createElement('strong'); h.textContent = 'Indicadores de cobertura y análisis de sensibilidad (red final)';
  const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Cerrar');
  x.addEventListener('click', () => modal.remove());
  cab.append(h, x); modal.appendChild(cab);
  const cuerpo = document.createElement('div'); cuerpo.className = 'cuerpo';
  const tabla = (cab, filas, cls) => {
    const t = document.createElement('table'); if (cls) t.className = cls;
    const tr0 = document.createElement('tr'); for (const c of cab) { const e = document.createElement('th'); e.textContent = c; tr0.appendChild(e); }
    t.appendChild(tr0);
    for (const [celdas, marcar] of filas) { const tr = document.createElement('tr'); if (marcar) tr.className = 'sel';
      for (const c of celdas) { const e = document.createElement('td'); e.textContent = c; tr.appendChild(e); } t.appendChild(tr); }
    return t;
  };
  const h1 = document.createElement('h3'); h1.textContent = 'Indicadores de cobertura';
  cuerpo.append(h1, tabla(['Grupo', 'Indicador', 'Valor'], indicadores.filas.map(r => [r]), 'categorias'));
  const h2 = document.createElement('h3'); h2.textContent = 'Por viaje (35 viajes de la red final)';
  cuerpo.append(h2, tabla(['Origen', 'Destino', 'Largo (m)', 'Cruces', 'Protegidos', 'Beacons', 'Tramo máx. sin beacon (m)'],
    indicadores.viajes.map(v => [[v.o, v.d, v.largo.toFixed(0), v.cruces, v.protegidos, v.sensores, v.maxSin.toFixed(0)], false])));
  const h3 = document.createElement('h3');
  const sens = nodosSensibles(sensibilidad);
  h3.textContent = 'Análisis de sensibilidad (pesos ±20 % renormalizados; umbral de beacons 2,8–3,2)';
  cuerpo.append(h3, tabla(['Matriz', 'Escenario', 'Resultado', 'Cambios respecto a la base'],
    sensibilidad.map(r => [[r.matriz, r.escenario, r.resultado, r.cambios.join(', ') || '—'], r.cambios.length > 0]), 'categorias'));
  const p = document.createElement('p');
  const lista = Object.entries(sens).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join(', ');
  p.textContent = `Elementos sensibles (número de escenarios en que cambian): ${lista || 'ninguno'}. ` +
    'Los demás mantienen su resultado en todos los escenarios. La selección de beacons se recalcula con la misma regla voraz y el mismo radio de cobertura que la matriz.';
  cuerpo.appendChild(p);
  modal.appendChild(cuerpo);
}

function descargarIndicadores() {
  if (!indicadores) recalcularIndicadores();
  const esc = v => /[",\n;]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  const L = ['Indicadores de cobertura', 'grupo,indicador,valor', ...indicadores.filas.map(r => r.map(esc).join(',')), '',
    'Por viaje', 'origen,destino,largo_m,cruces,protegidos,beacons,tramo_max_sin_beacon_m',
    ...indicadores.viajes.map(v => [v.o, v.d, v.largo.toFixed(0), v.cruces, v.protegidos, v.sensores, v.maxSin.toFixed(0)].map(esc).join(',')), '',
    'Sensibilidad', 'matriz,escenario,resultado,cambios', ...sensibilidad.map(r => [r.matriz, r.escenario, r.resultado, r.cambios.join(' ')].map(esc).join(','))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + L.join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = 'indicadores_sensibilidad.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

function panelIndicadores(panel) {
  const tit = document.createElement('div'); tit.className = 'grupo'; tit.textContent = 'Indicadores y sensibilidad';
  panel.appendChild(tit);
  textoInd = document.createElement('div'); textoInd.className = 'info'; panel.appendChild(textoInd);
  const fila = document.createElement('div'); fila.className = 'botones';
  const bV = document.createElement('button'); bV.type = 'button'; bV.textContent = '▦ Ver indicadores';
  bV.addEventListener('click', mostrarIndicadores);
  const bC = document.createElement('button'); bC.type = 'button'; bC.textContent = '⬇ Descargar CSV';
  bC.addEventListener('click', descargarIndicadores);
  fila.append(bV, bC); panel.appendChild(fila);
  recalcularIndicadores();
}

// ===== Guías podotáctiles (NTP 873.001:2018 / Norma A.120 / ISO 23599) =====
// Guía de avance (franjas paralelas a la marcha): a lo largo de toda la red final, a un costado del eje de la vereda.
// No se coloca sobre la calzada de los cruces. Alertas (botones): en puntos de riesgo (orillas de cada cruce), de decisión
// (bifurcaciones y giros de la red final) y de interés (pie del semáforo o estación de lector, servicios y puertas).
const PODO_DESPLAZAMIENTO = 0.6;   // m: distancia de la guía al eje de la vereda
const PODO_GIRO_MIN = 35;          // °: giro mínimo para considerar un nodo como punto de decisión
const TIPOS_ALERTA = { riesgo: 'Riesgo: borde de cruce', decision: 'Decisión: giro o bifurcación', interes: 'Interés: semáforo, servicio o puerta' };
let guiasPodo = { guia: [], alertas: [], metros: 0 }, textoPodo = null;

function imagenPodo(tipo) {   // baldosa amarilla dibujada en un lienzo: franjas (guía) o botones (alerta)
  const n = 32, k = tipo === 'alerta-linea' ? 3 : 1, c = document.createElement('canvas'); c.width = c.height = n * k;
  const g = c.getContext('2d'); g.scale(k, k);   // la versión para líneas se dibuja a mayor resolución para que los botones salgan nítidos
  g.fillStyle = '#facc15'; g.fillRect(0, 0, n, n);
  g.fillStyle = '#a16207';
  if (tipo === 'guia') { for (let y = 4; y < n; y += 8) g.fillRect(0, y, n, 3); }   // franjas a lo largo de la línea
  else { for (let y = 5; y < n; y += 8) for (let x = 5; x < n; x += 8) { g.beginPath(); g.arc(x + 1, y + 1, 2.4, 0, 2 * Math.PI); g.fill(); } }
  if (tipo === 'alerta') { g.strokeStyle = '#713f12'; g.lineWidth = 2; g.strokeRect(1, 1, n - 2, n - 2); }
  return g.getImageData(0, 0, n * k, n * k);
}

function imagenLosa(lado) {   // losa de alerta vista desde arriba (a 2× de resolución): botones grandes y legibles en el mapa
  const n = lado * 64, m = lado === 3 ? 4 : 3, paso = n / m, r = paso * 0.27;
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = '#facc15'; g.fillRect(0, 0, n, n);
  for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
    const x = paso * (i + 0.5), y = paso * (j + 0.5);
    g.fillStyle = '#a16207'; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.3, 0, 2 * Math.PI); g.fill();
  }
  g.strokeStyle = '#713f12'; g.lineWidth = 6; g.strokeRect(3, 3, n - 6, n - 6);
  return g.getImageData(0, 0, n, n);
}

function recalcularPodotactil() {
  if (!redAlfa) return;
  const A = arcoPorPar(), red = new Set(redAlfa.arcos);
  const pos = Object.fromEntries(PUNTOS.features.map(f => [f.properties.nombre, f.geometry.coordinates]));
  const arcos = ARCOS.features.filter(f => red.has(f.properties.id) && f.properties.tipo !== 'cruce');
  // Cadenas de arcos entre nodos de grado ≠ 2: cada cadena se recorre en un sentido, así la guía queda siempre del mismo lado
  const ady = {};
  for (const f of arcos) { const p = f.properties; (ady[p.desde] ||= []).push(f); (ady[p.hasta] ||= []).push(f); }
  const usado = new Set(), cadenas = [];
  const coordsDesde = (f, n) => { const c = f.geometry.coordinates, d2 = q => (q[0] - pos[n][0]) ** 2 + (q[1] - pos[n][1]) ** 2;
    return d2(c[0]) <= d2(c[c.length - 1]) ? c : [...c].reverse(); };
  const caminar = (inicio, f0) => {
    let n = inicio, f = f0, pts = [];
    for (;;) {
      usado.add(f.properties.id);
      const c = coordsDesde(f, n); pts = pts.length ? pts.concat(c.slice(1)) : c.slice();
      n = f.properties.desde === n ? f.properties.hasta : f.properties.desde;
      if ((ady[n] || []).length !== 2) break;
      const sig = ady[n].find(g => !usado.has(g.properties.id)); if (!sig) break; f = sig;
    }
    cadenas.push({ pts, a: inicio, b: n });
  };
  for (const n of Object.keys(ady)) if (ady[n].length !== 2) for (const f of ady[n]) if (!usado.has(f.properties.id)) caminar(n, f);
  for (const f of arcos) if (!usado.has(f.properties.id)) caminar(f.properties.desde, f);   // ciclos
  // Desplazamiento lateral (izquierda del sentido de la cadena), en metros
  // Empalmes: en nodos de 3 o más ramas la guía se acerca al eje en los últimos metros y entra recta a la losa de decisión,
  // centrada en el nodo; así todas las ramas llegan por el centro de sus lados
  const empalme = {};
  for (const n of Object.keys(ady)) if (ady[n].length >= 3) empalme[n] = pos[n];
  const MEDIA_LOSA = 0.6, TRANSICION = 3, DESPL_LOSA = 0.4;   // la guía llega a 0,40 m del eje: entra por el lado de la losa
  const dm = (p, q) => Math.hypot((q[0] - p[0]) * KX_C, (q[1] - p[1]) * KY_C);
  const recortar = (pts, m) => {   // quita los primeros m metros
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const L = dm(pts[i - 1], pts[i]);
      if (acc + L > m) { const t = (m - acc) / L; return [[pts[i - 1][0] + t * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1])], ...pts.slice(i)]; }
      acc += L;
    }
    return null;
  };
  const desplazar = (pts, fa, fb) => {
    const ac = [0]; for (let i = 1; i < pts.length; i++) ac.push(ac[i - 1] + dm(pts[i - 1], pts[i]));
    const tot = ac[ac.length - 1], f = d => Math.max(0, Math.min(1, d / TRANSICION));
    return pts.map((q, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = (b[0] - a[0]) * KX_C, dy = (b[1] - a[1]) * KY_C, L = Math.hypot(dx, dy) || 1;
      const w = (fa ? f(ac[i]) : 1) * (fb ? f(tot - ac[i]) : 1), k = DESPL_LOSA + (PODO_DESPLAZAMIENTO - DESPL_LOSA) * w;
      return [q[0] - (dy / L) * k / KX_C, q[1] + (dx / L) * k / KY_C];
    });
  };
  const cads = [];
  for (const c of cadenas) {
    let pts = c.pts; if (pts.length < 2) continue;
    const ea = !!empalme[c.a], eb = !!empalme[c.b];
    if (ea) pts = recortar(pts, MEDIA_LOSA);
    if (pts && eb) pts = recortar([...pts].reverse(), MEDIA_LOSA)?.reverse();
    if (!pts || pts.length < 2) continue;
    cads.push({ ...c, pts: desplazar(pts, ea, eb) });
  }
  const largo = pts => pts.slice(1).reduce((t, q, i) => t + dm(pts[i], q), 0);
  guiasPodo.guia = cads.map(c => c.pts);
  guiasPodo.metros = guiasPodo.guia.reduce((s, p) => s + largo(p), 0);
  // Alertas
  const alertas = new Map();
  const poner = (clave, coord, tipo, detalle) => { if (!alertas.has(clave)) alertas.set(clave, { coord, tipo, detalle }); };
  for (const f of ARCOS.features) {   // riesgo: las dos orillas de cada cruce de la red final
    const p = f.properties; if (!red.has(p.id) || p.tipo !== 'cruce') continue;
    for (const n of [p.desde, p.hasta]) poner('r:' + n, pos[n], 'riesgo', `Borde del cruce ${p.cruce} (${n})`);
  }
  const gradoRed = {};
  for (const id of redAlfa.arcos) { const f = ARCOS.features.find(q => q.properties.id === id); if (!f) continue;
    const p = f.properties; (gradoRed[p.desde] ||= []).push(p.hasta); (gradoRed[p.hasta] ||= []).push(p.desde); }
  for (const [n, vec] of Object.entries(gradoRed)) {   // decisión: bifurcaciones (grado ≥ 3) y giros marcados (grado 2)
    if (!pos[n] || alertas.has('r:' + n) || PUNTOS.features.find(f => f.properties.nombre === n).properties.tipo !== 'interseccion') continue;
    const otros = [...new Set(vec.filter(v => v !== n))];
    if (otros.length >= 3) {
      if (empalme[n]) alertas.set('d:' + n, { coord: empalme[n], tipo: 'decision', fijo: true, detalle: `Bifurcación en ${n}` });
      else poner('d:' + n, pos[n], 'decision', `Bifurcación en ${n}`);
      continue;
    }
    if (otros.length === 2) {
      const [a, b] = otros.map(v => [(pos[v][0] - pos[n][0]) * KX_C, (pos[v][1] - pos[n][1]) * KY_C]);
      const ang = Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1)))) * 180 / Math.PI;
      if (180 - ang >= PODO_GIRO_MIN) poner('d:' + n, pos[n], 'decision', `Giro de ${Math.round(180 - ang)}° en ${n}`);
    }
  }
  for (const f of filasSemaforo) for (const q of f.postes)   // interés: pie del semáforo o de la estación de lector
    if (!alertas.has('i:' + f.cruce + q.orilla)) alertas.set('i:' + f.cruce + q.orilla, { coord: q.poste, tipo: 'interes', fijo: true, hacia: q.desde,
      detalle: `${q.tipo === 'semaforo' ? 'Semáforo con lector' : 'Estación de lector'} (${f.cruce})` });
  for (const f of PUNTOS.features) {   // interés: servicios y puertas
    const t = f.properties.tipo; if (t !== 'od' && t !== 'puerta') continue;
    if (gradoRed[f.properties.nombre]) poner('i:' + f.properties.nombre, f.geometry.coordinates, 'interes', `Entrada: ${f.properties.nombre}`);
  }
  // Cada alerta se asienta sobre la guía (punto más cercano) y se orienta con ella; tamaño real en metros
  const enM = (q, o) => [(q[0] - o[0]) * KX_C, (q[1] - o[1]) * KY_C];
  const sobreGuia = (c, maxM) => {
    let mejor = null;
    for (const pl of guiasPodo.guia) for (let i = 1; i < pl.length; i++) {
      const a = enM(pl[i - 1], c), b = enM(pl[i], c), ab = [b[0] - a[0], b[1] - a[1]], L2 = ab[0] ** 2 + ab[1] ** 2 || 1e-9;
      const t = Math.max(0, Math.min(1, -(a[0] * ab[0] + a[1] * ab[1]) / L2)), x = a[0] + t * ab[0], y = a[1] + t * ab[1], d = Math.hypot(x, y);
      if (!mejor || d < mejor.d) mejor = { d, c: [c[0] + x / KX_C, c[1] + y / KY_C], u: [ab[0] / Math.sqrt(L2), ab[1] / Math.sqrt(L2)] };
    }
    return mejor && mejor.d <= maxM ? mejor : null;
  };
  const MEDIDA = { riesgo: [1.2, 1.2], decision: [1.2, 1.2], interes: [0.8, 0.8] };   // losas cuadradas   // [a lo largo, a lo ancho] en m
  guiasPodo.alertas = [...alertas.values()].map(a => {
    let g = a.fijo ? null : sobreGuia(a.coord, a.tipo === 'interes' ? 2.5 : 4);
    if (a.fijo && !a.hacia) { const h = sobreGuia(a.coord, 4); if (h) g = { c: a.coord, u: h.u }; }
    if (a.fijo && a.hacia) {   // pie del poste: orientada según la franja que llega desde el sensor
      const d = enM(a.hacia, a.coord), L = Math.hypot(...d);
      if (L > 0.1) g = { c: a.coord, u: [d[0] / L, d[1] / L] };
    }
    const c = g ? g.c : a.coord, u = g ? g.u : [1, 0], [la, an] = MEDIDA[a.tipo];
    // Tramo corto a lo largo de la guía (largo la); el ancho an se da con line-width, igual que la guía de avance
    const rot = ((-Math.atan2(u[1], u[0]) * 180 / Math.PI) % 90 + 90) % 90;   // la losa es simétrica cada 90°
    return { ...a, coord: c, rot, losa: an >= 1 ? 'podo-losa-3' : 'podo-losa-2' };
  });
  const sg = map.getSource('podo-guia'), sa = map.getSource('podo-alerta'), sp = map.getSource('podo-alerta-area');
  if (sp) sp.setData({ type: 'FeatureCollection', features: guiasPodo.alertas.map(a => ({ type: 'Feature', properties: { tipo: a.tipo, detalle: a.detalle, rot: a.rot, losa: a.losa }, geometry: { type: 'Point', coordinates: a.coord } })) });
  if (sg) sg.setData({ type: 'FeatureCollection', features: guiasPodo.guia.map(c => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } })) });
  if (sa) sa.setData({ type: 'FeatureCollection', features: guiasPodo.alertas.map(a => ({ type: 'Feature', properties: { tipo: a.tipo, detalle: a.detalle }, geometry: { type: 'Point', coordinates: a.coord } })) });
  if (textoPodo) {
    const cnt = t => guiasPodo.alertas.filter(a => a.tipo === t).length;
    textoPodo.textContent = `Guía de avance: ${Math.round(guiasPodo.metros)} m (${Math.ceil(guiasPodo.metros / 0.4)} baldosas de 40 × 40 cm)\n` +
      `Alertas: ${guiasPodo.alertas.length} puntos · riesgo ${cnt('riesgo')} · decisión ${cnt('decision')} · interés ${cnt('interes')}`;
  }
}

function agregarPodotactil() {
  if (!map.hasImage('podo-guia')) map.addImage('podo-guia', imagenPodo('guia'));
  if (!map.hasImage('podo-alerta')) map.addImage('podo-alerta', imagenPodo('alerta'));
  for (const l of [2, 3]) if (!map.hasImage('podo-losa-' + l)) map.addImage('podo-losa-' + l, imagenLosa(l), { pixelRatio: 2 });
  map.addSource('podo-guia', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('podo-alerta', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource('podo-alerta-area', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  // Guía a escala real (40 cm de ancho) desde zoom 18; antes, un trazo mínimo visible
  map.addLayer({ id: 'podo-guia', type: 'line', source: 'podo-guia', layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-pattern': 'podo-guia', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 1.5, 18, 3, 22, 22] } });
  // Alertas: a escala real (polígonos) con zoom alto; como punto pequeño con zoom bajo
  // Alertas: losa cuadrada a escala real (32 px de imagen = 40 cm), girada con la guía y pegada al plano del mapa
  const k22 = 54.8 * 0.4 / 32;   // px por metro en zoom 22 × 0,40 m / 32 px por baldosa
  map.addLayer({ id: 'podo-alerta-area', type: 'symbol', source: 'podo-alerta-area', minzoom: 18.5,
    layout: { 'icon-image': ['get', 'losa'], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map',
              'icon-allow-overlap': true, 'icon-ignore-placement': true,
              'icon-size': ['interpolate', ['exponential', 2], ['zoom'], 18.5, k22 / 2 ** 3.5, 22, k22, 24, k22 * 4] } });
  map.addLayer({ id: 'podo-alerta', type: 'circle', source: 'podo-alerta', maxzoom: 18.5,
    paint: { 'circle-color': '#facc15', 'circle-stroke-color': '#713f12', 'circle-stroke-width': 1,
             'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 1.5, 18.5, 3.5] } });
  const debajo = ['clasif-A', 'clasif-B', 'sensores'].find(id => map.getLayer(id));
  if (debajo) for (const id of ['podo-guia', 'podo-alerta-area', 'podo-alerta']) map.moveLayer(id, debajo);
  for (const capa of ['podo-alerta', 'podo-alerta-area']) {
    map.on('click', capa, ev => {
      const q = ev.features[0].properties, d = document.createElement('div');
      const t = document.createElement('strong'); t.textContent = 'Alerta podotáctil (botones) · ' + TIPOS_ALERTA[q.tipo];
      const s = document.createElement('div'); s.textContent = q.detalle;
      d.append(t, s); new maplibregl.Popup({ offset: 8 }).setLngLat(ev.lngLat).setDOMContent(d).addTo(map);
    });
    map.on('mouseenter', capa, () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', capa, () => (map.getCanvas().style.cursor = ''));
  }
}

function panelPodotactil(panel) {
  const tit = document.createElement('div'); tit.className = 'grupo'; tit.textContent = 'Guías podotáctiles';
  panel.appendChild(tit);
  const muestra = tipo => { const c = document.createElement('canvas'); c.width = c.height = 32; c.getContext('2d').putImageData(imagenPodo(tipo), 0, 0);
    c.className = 'muestra-podo'; return c; };
  for (const [tipo, texto, capa] of [['guia', 'Guía de avance (franjas) · toda la red final', 'podo-guia'], ['alerta', 'Alerta (botones) · riesgo, decisión e interés', 'podo-alerta']]) {
    const l = document.createElement('label');
    const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = true;
    const capas = capa === 'podo-alerta' ? ['podo-alerta', 'podo-alerta-area'] : [capa];
    chk.addEventListener('change', () => capas.forEach(id => map.setLayoutProperty(id, 'visibility', chk.checked ? 'visible' : 'none')));
    const t = document.createElement('span'); t.textContent = texto;
    l.append(chk, muestra(tipo), t); panel.appendChild(l);
  }
  textoPodo = document.createElement('div'); textoPodo.className = 'info'; panel.appendChild(textoPodo);
  const nota = document.createElement('div'); nota.className = 'info';
  nota.textContent = 'Baldosa amarilla de concreto prefabricado de 40 × 40 cm (relieve según NTP 873.001:2018). La guía va a 0,6 m del eje de la red final (junto a ella) y no se coloca sobre la calzada de los cruces. Las alertas se asientan sobre la guía y se dibujan a escala real: borde de cruce y cambio de dirección 1,20 × 1,20 m, punto de interés 0,80 × 0,80 m.';
  panel.appendChild(nota);
  recalcularPodotactil();
}

// ===== Árbol de expansión interno: une los destinos internos usando la red interior (nodos B) =====
// Método: árbol de Steiner aproximado por MST (Kou–Markowsky–Berman)
//   1) distancias mínimas (Dijkstra) entre los destinos → grafo completo de destinos
//   2) MST (Prim) de ese grafo completo
//   3) cada arista del MST se reemplaza por su camino real; MST del subgrafo resultante y poda de hojas no destino
// Solo se usan nodos B y destinos. Si un destino no puede alcanzarse por el interior, se permite pasar
// por nodos A con una penalización muy grande (solo cuando es inevitable) y se informa.
const PENAL_A = 1e5;
const COLOR_ARBOL = '#16a34a';
let arbolInfo = null, textoArbol = null;

function dijkstraPred(fuente, peso) {
  const G = adyacencia(), d = { [fuente]: 0 }, pred = {}, hecho = new Set();
  for (;;) {
    let u = null;
    for (const k in d) if (!hecho.has(k) && (u === null || d[k] < d[u])) u = k;
    if (u === null) return { d, pred };
    hecho.add(u);
    for (const [v, w] of G[u] || []) {
      const c = peso(u, v, w);
      if (c === Infinity) continue;
      if (!(v in d) || d[u] + c < d[v]) { d[v] = d[u] + c; pred[v] = u; }
    }
  }
}
const caminoDe = (pred, s, t) => { const p = [t]; while (p[0] !== s) p.unshift(pred[p[0]]); return p; };

function prim(nodos, aristas) {   // aristas: [u, v, w]
  const ady = {};
  for (const [u, v, w] of aristas) { (ady[u] ||= []).push([v, w]); (ady[v] ||= []).push([u, w]); }
  const en = new Set([nodos[0]]), out = [];
  while (en.size < nodos.length) {
    let mejor = null;
    for (const u of en) for (const [v, w] of ady[u] || [])
      if (!en.has(v) && (!mejor || w < mejor[2])) mejor = [u, v, w];
    if (!mejor) break;
    en.add(mejor[1]); out.push(mejor);
  }
  return out;
}

function recalcularArbol() {
  const cat = Object.fromEntries(filasBase.map(r => [r.nodo, r.categoria]));
  const esDestino = new Set(DESTINOS);
  const permitido = n => esDestino.has(n) || cat[n] === 'B';
  const peso = (u, v, w) => {
    const okU = permitido(u) || cat[u] === 'A', okV = permitido(v) || cat[v] === 'A';
    if (!okU || !okV) return Infinity;                          // nodos fuera de rutas o puertas: no se usan
    return w + (cat[u] === 'A' ? PENAL_A : 0) + (cat[v] === 'A' ? PENAL_A : 0);
  };
  // 1) clausura métrica entre destinos
  const dij = Object.fromEntries(DESTINOS.map(s => [s, dijkstraPred(s, peso)]));
  const completas = [];
  for (let i = 0; i < DESTINOS.length; i++) for (let j = i + 1; j < DESTINOS.length; j++) {
    const a = DESTINOS[i], b = DESTINOS[j];
    if (b in dij[a].d) completas.push([a, b, dij[a].d[b]]);
  }
  // 2) MST de la clausura
  const mst1 = prim(DESTINOS, completas);
  // 3) expandir a caminos reales, MST del subgrafo y poda
  const sub = new Map();
  for (const [a, b] of mst1) {
    const p = caminoDe(dij[a].pred, a, b);
    for (let i = 0; i < p.length - 1; i++) {
      const k = [p[i], p[i + 1]].sort().join('|');
      sub.set(k, [p[i], p[i + 1], peso(p[i], p[i + 1], ADY[p[i]].find(e => e[0] === p[i + 1])[1])]);
    }
  }
  const nodosSub = [...new Set([...sub.values()].flatMap(([u, v]) => [u, v]))];
  let arbol = nodosSub.length ? prim(nodosSub, [...sub.values()]) : [];
  for (let cambio = true; cambio;) {           // poda de hojas que no son destino
    cambio = false;
    const g = {};
    for (const [u, v] of arbol) { g[u] = (g[u] || 0) + 1; g[v] = (g[v] || 0) + 1; }
    const antes = arbol.length;
    arbol = arbol.filter(([u, v]) => !((g[u] === 1 && !esDestino.has(u)) || (g[v] === 1 && !esDestino.has(v))));
    cambio = arbol.length < antes;
  }
  const arcoDe = (u, v) => ARCOS.features.find(f => (f.properties.desde === u && f.properties.hasta === v) ||
                                                     (f.properties.desde === v && f.properties.hasta === u));
  const arcos = arbol.map(([u, v]) => arcoDe(u, v));
  const nodos = [...new Set(arbol.flatMap(([u, v]) => [u, v]))];
  const conectados = DESTINOS.filter(d => nodos.includes(d));
  arbolInfo = {
    long: arcos.reduce((s, f) => s + f.properties.long_m, 0),
    arcos: arcos.map(f => f.properties.id), nodos,
    nodosB: nodos.filter(n => cat[n] === 'B'), nodosA: nodos.filter(n => cat[n] === 'A'),
    cruces: arcos.filter(f => f.properties.tipo === 'cruce').map(f => f.properties.cruce),
    sinConectar: DESTINOS.filter(d => !conectados.includes(d) && DESTINOS.length > 1),
    mstDestinos: mst1.map(([a, b]) => {
      const p = caminoDe(dij[a].pred, a, b);
      return { a, b, m: Math.round(p.slice(1).reduce((s, v, i) => s + ADY[p[i]].find(e => e[0] === v)[1], 0)) };
    })
  };
  const src = map.getSource('arbol');
  if (src) src.setData({ type: 'FeatureCollection', features: arcos.map(f => ({ ...f, properties: { ...f.properties } })) });
  if (textoArbol) {
    const I = arbolInfo;
    textoArbol.textContent = `Longitud total: ${I.long.toFixed(0)} m · ${I.arcos.length} arcos · ${I.nodosB.length} nodos B` +
      (I.cruces.length ? `\nCruces usados: ${I.cruces.join(', ')}` : '') +
      (I.nodosA.length ? `\nPaso obligado por nodos A: ${I.nodosA.join(', ')}` : '\nSolo usa red interior (sin nodos A).') +
      (I.sinConectar.length ? `\nSin conexión interior: ${I.sinConectar.join(', ')}` : '') +
      '\nMST entre destinos: ' + I.mstDestinos.map(e => `${e.a} – ${e.b} (${e.m} m)`).join('; ');
  }
}

function agregarArbol() {
  map.addSource('arbol', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'arbol', type: 'line', source: 'arbol',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLOR_ARBOL, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 10], 'line-opacity': 0.85 } });
  map.on('click', 'arbol', ev => {
    const p = ev.features[0].properties;
    const t = document.createElement('div');
    t.textContent = `Árbol interno · arco ${p.id}: ${p.desde} – ${p.hasta} (${Number(p.long_m).toFixed(0)} m)`;
    new maplibregl.Popup({ offset: 6 }).setLngLat(ev.lngLat).setDOMContent(t).addTo(map);
  });
}

// ===== Conexión de las puertas a la red interna =====
// Cada puerta se une a su destino interno más cercano por la ruta más corta (Dijkstra, peso = distancia,
// sobre toda la red). La red final = árbol interno ∪ conexiones de puertas.
const COLOR_PUERTAS = '#0891b2';
let conexionesPuertas = null, textoPuertas = null;

function calcularConexionesPuertas() {
  if (conexionesPuertas) return conexionesPuertas;
  conexionesPuertas = PUERTAS.map(p => {
    const { d, pred } = dijkstraPred(p, (u, v, w) => w);
    const destino = DESTINOS.filter(x => x in d).sort((a, b) => d[a] - d[b])[0];
    const camino = caminoDe(pred, p, destino);
    const arcos = camino.slice(1).map((v, i) => ARCOS.features.find(f =>
      (f.properties.desde === camino[i] && f.properties.hasta === v) || (f.properties.desde === v && f.properties.hasta === camino[i])));
    return { puerta: p, destino, long: d[destino], camino, arcos,
             cruces: arcos.filter(f => f.properties.tipo === 'cruce').map(f => f.properties.cruce) };
  });
  return conexionesPuertas;
}

function actualizarRedFinal() {
  const C = calcularConexionesPuertas();
  const src = map.getSource('conex-puertas');
  if (src) src.setData({ type: 'FeatureCollection', features: C.flatMap(c => c.arcos.map(f => ({
    ...f, properties: { ...f.properties, puerta: c.puerta, destino: c.destino } }))) });
  if (!textoPuertas || !arbolInfo) return;
  const enArbol = new Set(arbolInfo.arcos);
  const union = new Map();
  for (const id of arbolInfo.arcos) union.set(id, ARCOS.features.find(f => f.properties.id === id).properties.long_m);
  for (const c of C) for (const f of c.arcos) union.set(f.properties.id, f.properties.long_m);
  const total = [...union.values()].reduce((s, x) => s + x, 0);
  const usadosR = Object.keys(USO_ARCOS).filter(id => USO_ARCOS[id] > 0);
  const totalRutas = usadosR.reduce((s, id) => s + ARCOS.features.find(f => f.properties.id === id).properties.long_m, 0);
  textoPuertas.textContent = C.map(c => {
    const nuevos = c.arcos.filter(f => !enArbol.has(f.properties.id)).reduce((s, f) => s + f.properties.long_m, 0);
    return `${c.puerta} → ${c.destino}: ${c.long.toFixed(0)} m (${nuevos.toFixed(0)} m fuera del árbol)` +
           (c.cruces.length ? ` · cruce ${c.cruces.join(', ')}` : '');
  }).join('\n') +
  `\n\nRed final (árbol + puertas): ${total.toFixed(0)} m en ${union.size} arcos` +
  `\nUnión de las 25 rutas más cortas: ${totalRutas.toFixed(0)} m en ${usadosR.length} arcos`;
}

function agregarConexionesPuertas() {
  map.addSource('conex-puertas', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'conex-puertas', type: 'line', source: 'conex-puertas',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLOR_PUERTAS, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 18, 8], 'line-opacity': 0.9 } });
  map.on('click', 'conex-puertas', ev => {
    const p = ev.features[0].properties;
    const c = conexionesPuertas.find(x => x.puerta === p.puerta);
    const cont = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `${c.puerta} → ${c.destino} (${c.long.toFixed(0)} m)`;
    const d = document.createElement('div');
    d.textContent = c.camino.join(' → ');
    cont.append(t, d);
    new maplibregl.Popup({ offset: 6 }).setLngLat(ev.lngLat).setDOMContent(cont).addTo(map);
  });
}

// Muestra solo la red final: oculta rutas, frecuencia, animación, clasificación y sensores
const CAPAS_NO_FINALES = ['rutas', 'uso-arcos', 'rutas-servicios', 'anim-lineas', 'anim-punto',
  'clasif-A', 'clasif-B', 'sensores', 'sensores-etiqueta'];
let visibilidadPrevia = null;
function soloRedFinal(activo) {
  if (activo) {
    visibilidadPrevia = {};
    for (const id of CAPAS_NO_FINALES) if (map.getLayer(id)) {
      visibilidadPrevia[id] = map.getLayoutProperty ? map.getLayoutProperty(id, 'visibility') || 'visible' : 'visible';
      map.setLayoutProperty(id, 'visibility', 'none');
    }
    for (const id of ['arbol', 'conex-puertas', 'red-alfa']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  } else if (visibilidadPrevia) {
    for (const [id, v] of Object.entries(visibilidadPrevia)) map.setLayoutProperty(id, 'visibility', v);
    visibilidadPrevia = null;
  }
}

// ===== Rutas más cortas entre servicios (destinos internos) =====
// Dijkstra (peso = distancia) sobre toda la red, para cada par de servicios: C(5,2) = 10 rutas.
const COLOR_SERV = '#db2777';
let rutasServicios = null, textoServ = null;
const filtroServ = { a: '', b: '' };

function calcularRutasServicios() {
  if (rutasServicios) return rutasServicios;
  rutasServicios = [];
  for (let i = 0; i < DESTINOS.length; i++) {
    const { d, pred } = dijkstraPred(DESTINOS[i], (u, v, w) => w);
    for (let j = i + 1; j < DESTINOS.length; j++) {
      const t = DESTINOS[j];
      if (!(t in d)) continue;
      const camino = caminoDe(pred, DESTINOS[i], t);
      const arcos = camino.slice(1).map((v, k) => ARCOS.features.find(f =>
        (f.properties.desde === camino[k] && f.properties.hasta === v) || (f.properties.desde === v && f.properties.hasta === camino[k])));
      rutasServicios.push({ a: DESTINOS[i], b: t, long: d[t], camino, arcos,
        cruces: arcos.filter(f => f.properties.tipo === 'cruce').map(f => f.properties.cruce) });
    }
  }
  return rutasServicios;
}

function actualizarRutasServicios() {
  const R = calcularRutasServicios().filter(r =>
    (!filtroServ.a || r.a === filtroServ.a || r.b === filtroServ.a) &&
    (!filtroServ.b || r.a === filtroServ.b || r.b === filtroServ.b));
  const src = map.getSource('rutas-servicios');
  if (src) src.setData({ type: 'FeatureCollection', features: R.flatMap(r => r.arcos.map(f => ({
    ...f, properties: { ...f.properties, par: `${r.a} – ${r.b}` } }))) });
  if (!textoServ) return;
  if (!R.length) { textoServ.textContent = 'Elige dos servicios distintos.'; return; }
  if (R.length === 1) {
    const r = R[0];
    textoServ.textContent = `${r.a} → ${r.b}: ${r.long.toFixed(0)} m · ${r.arcos.length} arcos` +
      (r.cruces.length ? ` · cruces ${r.cruces.join(', ')}` : ' · sin cruces') + `\n${r.camino.join(' → ')}`;
    return;
  }
  const usados = new Map();
  for (const r of R) for (const f of r.arcos) usados.set(f.properties.id, f.properties.long_m);
  textoServ.textContent = [...R].sort((x, y) => x.long - y.long)
    .map(r => `${r.a} – ${r.b}: ${r.long.toFixed(0)} m` + (r.cruces.length ? ` (${r.cruces.join(', ')})` : '')).join('\n') +
    `\n\n${R.length} rutas · red usada: ${[...usados.values()].reduce((s, x) => s + x, 0).toFixed(0)} m en ${usados.size} arcos`;
}

function agregarRutasServicios() {
  map.addSource('rutas-servicios', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'rutas-servicios', type: 'line', source: 'rutas-servicios',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLOR_SERV, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 18, 8], 'line-opacity': 0.85 } });
  map.on('click', 'rutas-servicios', ev => {
    const pares = [...new Set(ev.features.map(f => f.properties.par))];
    const t = document.createElement('div');
    t.textContent = `Arco ${ev.features[0].properties.id} · usado por: ${pares.join('; ')}`;
    new maplibregl.Popup({ offset: 6 }).setLngLat(ev.lngLat).setDOMContent(t).addTo(map);
  });
  map.on('mouseenter', 'rutas-servicios', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'rutas-servicios', () => (map.getCanvas().style.cursor = ''));
  actualizarRutasServicios();
}

// ===== Red final con rodeo máximo α =====
// Parte de la red mínima (árbol interno + conexión de puertas). Para los 35 viajes evaluados
// (5 puertas × 5 servicios + 10 pares de servicios) calcula el rodeo = d_red / d_ideal − 1.
// Mientras algún viaje supere α, agrega la ruta más corta (Dijkstra) del viaje con mayor rodeo y repite.
const COLOR_ALFA = '#d97706';
let alfaRodeo = 0.10;
let redAlfa = null, textoAlfa = null;

const claveArco = (u, v) => (u < v ? u + '|' + v : v + '|' + u);
let ARCO_POR_PAR = null;
function arcoPorPar() {
  if (ARCO_POR_PAR) return ARCO_POR_PAR;
  ARCO_POR_PAR = {};
  for (const f of ARCOS.features) ARCO_POR_PAR[claveArco(f.properties.desde, f.properties.hasta)] = f;
  return ARCO_POR_PAR;
}
function viajesEvaluados() {
  const v = [];
  for (const p of PUERTAS) for (const d of DESTINOS) v.push({ o: p, d, tipo: 'puerta → servicio' });
  for (let i = 0; i < DESTINOS.length; i++) for (let j = i + 1; j < DESTINOS.length; j++)
    v.push({ o: DESTINOS[i], d: DESTINOS[j], tipo: 'servicio ↔ servicio' });
  return v;
}
let IDEAL = null;   // { origen: {d, pred} } sobre toda la red

function recalcularRedAlfa() {
  if (animRed) detenerAnimRed();
  if (recorrido) detenerRecorrido();
  if (!arbolInfo || !conexionesPuertas) return;
  const A = arcoPorPar(), viajes = viajesEvaluados();
  const origenes = [...new Set(viajes.map(v => v.o))];
  IDEAL ||= Object.fromEntries(origenes.map(o => [o, dijkstraPred(o, (u, v, w) => w)]));
  const base = new Set([...arbolInfo.arcos, ...conexionesPuertas.flatMap(c => c.arcos.map(f => f.properties.id))]);
  const red = new Set(base), agregados = [];
  let dist;
  for (let iter = 0; iter < 200; iter++) {
    const enRed = (u, v, w) => (red.has(A[claveArco(u, v)].properties.id) ? w : Infinity);
    dist = Object.fromEntries(origenes.map(o => [o, dijkstraPred(o, enRed)]));
    let peor = null;
    for (const v of viajes) {
      const id = IDEAL[v.o].d[v.d], dr = dist[v.o].d[v.d] ?? Infinity;
      v.ideal = id; v.red = dr; v.rodeo = dr / id - 1;
      if (v.rodeo > alfaRodeo + 1e-9 && (!peor || v.rodeo > peor.rodeo)) peor = v;
    }
    if (!peor) break;
    const p = caminoDe(IDEAL[peor.o].pred, peor.o, peor.d);
    const nuevos = [];
    for (let i = 0; i < p.length - 1; i++) {
      const id = A[claveArco(p[i], p[i + 1])].properties.id;
      if (!red.has(id)) { red.add(id); nuevos.push(id); }
    }
    agregados.push({ viaje: `${peor.o} → ${peor.d}`, rodeo: peor.rodeo, arcos: nuevos });
  }
  for (const v of viajes) {
    const p = caminoDe(dist[v.o].pred, v.o, v.d);
    v.camino = p;
    v.pasaPor = p.slice(1, -1).filter(n => DESTINOS.includes(n));
    v.cruces = p.slice(1).map((n, i) => A[claveArco(p[i], n)].properties.cruce).filter(Boolean);
  }
  const largo = ids => [...ids].reduce((s, id) => s + ARCOS.features.find(f => f.properties.id === id).properties.long_m, 0);
  const extra = [...red].filter(id => !base.has(id));
  const rod = viajes.map(v => v.rodeo);
  redAlfa = { viajes, agregados, base: largo(base), total: largo(red), nArcos: red.size, extra,
              medio: rod.reduce((s, x) => s + x, 0) / rod.length, max: Math.max(...rod),
              sinRodeo: rod.filter(x => x < 1e-9).length, arcos: [...red] };
  const src = map.getSource('red-alfa');
  if (src) src.setData({ type: 'FeatureCollection', features: ARCOS.features
    .filter(f => extra.includes(f.properties.id)).map(f => ({ ...f, properties: { ...f.properties } })) });
  if (textoAlfa) {
    const R = redAlfa, pct = x => (100 * x).toFixed(1) + ' %';
    const sumaIdeal = viajes.reduce((s, v) => s + v.ideal, 0), sumaRed = viajes.reduce((s, v) => s + v.red, 0);
    textoAlfa.textContent =
      `Red mínima (árbol + puertas): ${R.base.toFixed(0)} m\n` +
      `Red final con α = ${(100 * alfaRodeo).toFixed(0)} %: ${R.total.toFixed(0)} m en ${R.nArcos} arcos ` +
      `(+${(R.total - R.base).toFixed(0)} m, ${R.extra.length} arcos agregados)\n` +
      `Rodeo en los ${viajes.length} viajes: medio ${pct(R.medio)} · máximo ${pct(R.max)} · ${R.sinRodeo} sin rodeo\n` +
      `Recorrido total: ${sumaRed.toFixed(0)} m frente a ${sumaIdeal.toFixed(0)} m ideal`;
  }
  if (document.getElementById('rodeo-modal')) mostrarRodeos();
  actualizarVistaUnica();
  recalcularSensores();
}

function agregarRedAlfa() {
  map.addSource('red-alfa', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'red-alfa', type: 'line', source: 'red-alfa',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLOR_ALFA, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 18, 8], 'line-opacity': 0.95 } });
  map.on('click', 'red-alfa', ev => {
    const id = ev.features[0].properties.id;
    const motivo = redAlfa.agregados.find(a => a.arcos.includes(id));
    const t = document.createElement('div');
    t.textContent = `Tramo agregado ${id}` + (motivo ? ` · para ${motivo.viaje} (rodeo previo ${(100 * motivo.rodeo).toFixed(0)} %)` : '');
    new maplibregl.Popup({ offset: 6 }).setLngLat(ev.lngLat).setDOMContent(t).addTo(map);
  });
  map.on('mouseenter', 'red-alfa', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'red-alfa', () => (map.getCanvas().style.cursor = ''));
}

function filasRodeo() {
  return [...redAlfa.viajes].sort((a, b) => b.rodeo - a.rodeo).map(v => [
    v.tipo, v.o, v.d, v.ideal.toFixed(0), v.red.toFixed(0), (100 * v.rodeo).toFixed(1),
    v.pasaPor.join(' / ') || '—', v.cruces.join(' / ') || '—', v.camino.join(' → ')]);
}
const COLS_RODEO = ['Tipo', 'Origen', 'Destino', 'Ideal (m)', 'Red final (m)', 'Rodeo (%)', 'Pasa por servicio', 'Cruces', 'Camino'];

function mostrarRodeos() {
  let modal = document.getElementById('rodeo-modal');
  if (!modal) { modal = document.createElement('div'); modal.id = 'rodeo-modal'; modal.className = 'modal-tabla'; document.body.appendChild(modal); }
  modal.textContent = '';
  const cab = document.createElement('div'); cab.className = 'cab';
  const h = document.createElement('strong');
  h.textContent = `Rodeo por viaje · red final con α = ${(100 * alfaRodeo).toFixed(0)} %`;
  const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Cerrar');
  x.addEventListener('click', () => modal.remove());
  cab.append(h, x); modal.appendChild(cab);
  const cuerpo = document.createElement('div'); cuerpo.className = 'cuerpo';
  const tabla = document.createElement('table');
  const fila = (celdas, tag, cls) => {
    const tr = document.createElement('tr'); if (cls) tr.className = cls;
    for (const c of celdas) { const e = document.createElement(tag); e.textContent = c; tr.appendChild(e); }
    tabla.appendChild(tr);
  };
  fila(COLS_RODEO, 'th');
  for (const r of filasRodeo()) fila(r, 'td', Number(r[5]) > 0 ? 'sel' : '');
  cuerpo.appendChild(tabla);
  if (redAlfa.agregados.length) {
    const t = document.createElement('h3'); t.textContent = 'Tramos agregados (en orden)';
    cuerpo.appendChild(t);
    const ul = document.createElement('ul');
    for (const a of redAlfa.agregados) {
      const li = document.createElement('li');
      li.textContent = `${a.viaje}: rodeo ${(100 * a.rodeo).toFixed(0)} % → se agregan ${a.arcos.join(', ')}`;
      ul.appendChild(li);
    }
    cuerpo.appendChild(ul);
  }
  modal.appendChild(cuerpo);
}

function descargarRodeos() {
  const esc = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  const lineas = [COLS_RODEO.map(esc).join(','), ...filasRodeo().map(r => r.map(esc).join(','))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + lineas.join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = `rodeos_alfa_${Math.round(100 * alfaRodeo)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
}

// ===== Variante: árbol interno + puertas conectadas al nodo más próximo del árbol =====
// Cada puerta se une, por Dijkstra (peso = distancia, toda la red), al nodo del árbol interno que tenga más cerca.
const COLOR_VAR = '#4f46e5';
let redVariante = null, textoVar = null;

// Evalúa una red (conjunto de ids de arcos) sobre los 35 viajes: rodeo = d_red / d_ideal − 1
function evaluarRed(ids) {
  const A = arcoPorPar(), viajes = viajesEvaluados();
  const origenes = [...new Set(viajes.map(v => v.o))];
  IDEAL ||= Object.fromEntries(origenes.map(o => [o, dijkstraPred(o, (u, v, w) => w)]));
  const enRed = (u, v, w) => (ids.has(A[claveArco(u, v)].properties.id) ? w : Infinity);
  const dist = Object.fromEntries(origenes.map(o => [o, dijkstraPred(o, enRed)]));
  for (const v of viajes) {
    v.ideal = IDEAL[v.o].d[v.d]; v.red = dist[v.o].d[v.d] ?? Infinity; v.rodeo = v.red / v.ideal - 1;
    v.camino = Number.isFinite(v.red) ? caminoDe(dist[v.o].pred, v.o, v.d) : [];
    v.pasaPor = v.camino.slice(1, -1).filter(n => DESTINOS.includes(n));
  }
  const rod = viajes.map(v => v.rodeo);
  return { viajes, long: [...ids].reduce((s, id) => s + ARCOS.features.find(f => f.properties.id === id).properties.long_m, 0),
           nArcos: ids.size, medio: rod.reduce((s, x) => s + x, 0) / rod.length, max: Math.max(...rod),
           sinRodeo: rod.filter(x => x < 1e-9).length };
}

function recalcularVariante() {
  if (!arbolInfo) return;
  const A = arcoPorPar(), nodosArbol = new Set(arbolInfo.nodos);
  const enlaces = PUERTAS.map(p => {
    const { d, pred } = dijkstraPred(p, (u, v, w) => w);
    const nodo = [...nodosArbol].filter(n => n in d).sort((a, b) => d[a] - d[b])[0];
    const camino = caminoDe(pred, p, nodo);
    const arcos = camino.slice(1).map((n, i) => A[claveArco(camino[i], n)]);
    return { puerta: p, nodo, long: d[nodo], camino, arcos };
  });
  const ids = new Set([...arbolInfo.arcos, ...enlaces.flatMap(e => e.arcos.map(f => f.properties.id))]);
  redVariante = { enlaces, ids, ...evaluarRed(ids) };
  const src = map.getSource('red-variante');
  if (src) src.setData({ type: 'FeatureCollection', features: enlaces.flatMap(e => e.arcos.map(f => ({
    ...f, properties: { ...f.properties, puerta: e.puerta, nodo: e.nodo } }))) });
  if (textoVar) {
    const R = redVariante, pct = x => (100 * x).toFixed(1) + ' %';
    textoVar.textContent = enlaces.map(e => `${e.puerta} → ${e.nodo}: ${e.long.toFixed(0)} m`).join('\n') +
      `\n\nRed (árbol + enlaces): ${R.long.toFixed(0)} m en ${R.nArcos} arcos` +
      `\nRodeo en los ${R.viajes.length} viajes: medio ${pct(R.medio)} · máximo ${pct(R.max)} · ${R.sinRodeo} sin rodeo`;
  }
  if (document.getElementById('comparar-modal')) mostrarComparacion();
}

function agregarVariante() {
  map.addSource('red-variante', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'red-variante', type: 'line', source: 'red-variante',
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: { 'line-color': COLOR_VAR, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 18, 8],
             'line-opacity': 0.9, 'line-dasharray': [2, 1.2] } });
  map.on('click', 'red-variante', ev => {
    const p = ev.features[0].properties;
    const e = redVariante.enlaces.find(x => x.puerta === p.puerta);
    const cont = document.createElement('div');
    const t = document.createElement('strong');
    t.textContent = `${e.puerta} → nodo del árbol ${e.nodo} (${e.long.toFixed(0)} m)`;
    const d = document.createElement('div'); d.textContent = e.camino.join(' → ');
    cont.append(t, d);
    new maplibregl.Popup({ offset: 6 }).setLngLat(ev.lngLat).setDOMContent(cont).addTo(map);
  });
}

// Cuadro comparativo de todas las redes
function mostrarComparacion() {
  const rutas = new Set(Object.keys(USO_ARCOS).filter(id => USO_ARCOS[id] > 0));
  const minima = new Set([...arbolInfo.arcos, ...conexionesPuertas.flatMap(c => c.arcos.map(f => f.properties.id))]);
  const redes = [
    ['Árbol + puertas → destino más cercano', evaluarRed(minima)],
    ['Árbol + puertas → nodo más próximo del árbol', redVariante],
    [`Red con rodeo máximo α = ${(100 * alfaRodeo).toFixed(0)} %`, evaluarRed(new Set(redAlfa.arcos))],
    ['Rutas óptimas (unión de las 25 rutas)', evaluarRed(rutas)]
  ];
  let modal = document.getElementById('comparar-modal');
  if (!modal) { modal = document.createElement('div'); modal.id = 'comparar-modal'; modal.className = 'modal-tabla'; document.body.appendChild(modal); }
  modal.textContent = '';
  const cab = document.createElement('div'); cab.className = 'cab';
  const h = document.createElement('strong'); h.textContent = 'Comparación de redes (35 viajes: 25 puerta → servicio y 10 servicio ↔ servicio)';
  const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Cerrar');
  x.addEventListener('click', () => modal.remove());
  cab.append(h, x); modal.appendChild(cab);
  const cuerpo = document.createElement('div'); cuerpo.className = 'cuerpo';
  const tabla = document.createElement('table');
  const fila = (celdas, tag) => {
    const tr = document.createElement('tr');
    for (const c of celdas) { const e = document.createElement(tag); e.textContent = c; tr.appendChild(e); }
    tabla.appendChild(tr);
  };
  fila(['Red', 'Longitud (m)', 'Arcos', 'Rodeo medio', 'Rodeo máximo', 'Viajes sin rodeo', 'Viajes con rodeo > 20 %'], 'th');
  for (const [n, R] of redes) fila([n, R.long.toFixed(0), R.nArcos, (100 * R.medio).toFixed(1) + ' %', (100 * R.max).toFixed(1) + ' %',
    `${R.sinRodeo} de ${R.viajes.length}`, R.viajes.filter(v => v.rodeo > 0.2 + 1e-9).length], 'td');
  cuerpo.appendChild(tabla);
  const t2 = document.createElement('h3'); t2.textContent = 'Distancia por viaje en cada red (m)';
  cuerpo.appendChild(t2);
  const tabla2 = document.createElement('table');
  const tr0 = document.createElement('tr');
  for (const c of ['Viaje', 'Ideal', ...redes.map(r => r[0])]) { const e = document.createElement('th'); e.textContent = c; tr0.appendChild(e); }
  tabla2.appendChild(tr0);
  const base = redes[0][1].viajes;
  for (let i = 0; i < base.length; i++) {
    const tr = document.createElement('tr');
    const celdas = [`${base[i].o} → ${base[i].d}`, base[i].ideal.toFixed(0),
      ...redes.map(([, R]) => { const v = R.viajes[i]; return v.rodeo > 1e-9 ? `${v.red.toFixed(0)} (+${(100 * v.rodeo).toFixed(0)} %)` : v.red.toFixed(0); })];
    for (const c of celdas) { const e = document.createElement('td'); e.textContent = c; tr.appendChild(e); }
    tabla2.appendChild(tr);
  }
  cuerpo.appendChild(tabla2);
  modal.appendChild(cuerpo);
}

// ===== Animación de la construcción de la red final =====
// Fase 1: árbol interno (MST entre servicios) · Fase 2: conexión de puertas (Dijkstra) · Fase 3: tramos agregados por α
const MS_ARCO_RED = 320, MS_ENTRE_TRAMOS = 500;
const FASES_RED = [
  { nombre: 'Árbol interno (MST entre servicios)', color: () => COLOR_ARBOL },
  { nombre: 'Conexión de puertas (Dijkstra)',      color: () => COLOR_PUERTAS },
  { nombre: 'Tramos agregados por α',              color: () => COLOR_ALFA }
];
const CAPAS_RED_OCULTAR = ['rutas', 'uso-arcos', 'rutas-servicios', 'arbol', 'conex-puertas', 'red-alfa', 'red-variante',
  'clasif-A', 'clasif-B', 'sensores', 'sensores-etiqueta', 'anim-lineas', 'anim-punto'];
let animRed = null, textoAnimRed = null, botonAnimRed = null;

function tramosDeNodos(n) {
  const pos = Object.fromEntries(PUNTOS.features.map(f => [f.properties.nombre, f.geometry.coordinates]));
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const A = arcoPorPar();
  return n.slice(1).map((h, i) => {
    const a = A[claveArco(n[i], h)];
    let c = a.geometry.coordinates;
    if (pos[n[i]] && d2(c[c.length - 1], pos[n[i]]) < d2(c[0], pos[n[i]])) c = [...c].reverse();
    return { id: a.properties.id, desde: n[i], hasta: h, long: a.properties.long_m, coords: c };
  });
}

function caminoEnArbol(a, b) {   // camino único entre a y b dentro del árbol interno
  const A = arcoPorPar(), ady = {};
  for (const id of arbolInfo.arcos) {
    const { desde: u, hasta: v } = ARCOS.features.find(f => f.properties.id === id).properties;
    (ady[u] ||= []).push(v); (ady[v] ||= []).push(u);
  }
  const prev = { [a]: null }, cola = [a];
  while (cola.length) { const u = cola.shift(); if (u === b) break; for (const v of ady[u] || []) if (!(v in prev)) { prev[v] = u; cola.push(v); } }
  if (!(b in prev)) return [a];
  const p = [b]; while (p[0] !== a) p.unshift(prev[p[0]]); return p;
}

// Secuencia de tramos a dibujar: [{fase, titulo, tramos:[…]}]; un arco ya dibujado no se repite
function secuenciaRedFinal() {
  const hechos = new Set(), seq = [];
  const agregar = (fase, titulo, nodos) => {
    const tramos = tramosDeNodos(nodos).filter(t => !hechos.has(t.id));
    tramos.forEach(t => hechos.add(t.id));
    if (tramos.length) seq.push({ fase, titulo, tramos });
  };
  for (const e of arbolInfo.mstDestinos) agregar(0, `${e.a} → ${e.b}`, caminoEnArbol(e.a, e.b));
  for (const c of conexionesPuertas) agregar(1, `${c.puerta} → ${c.destino}`, c.camino);
  for (const g of redAlfa.agregados) {
    const [o, d] = g.viaje.split(' → ');
    agregar(2, `${g.viaje} (rodeo previo ${(100 * g.rodeo).toFixed(0)} %)`, caminoDe(IDEAL[o].pred, o, d));
  }
  return seq;
}

function prepararCapasAnimRed() {
  map.addSource('anim-red', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'anim-red-lineas', type: 'line', source: 'anim-red', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['case', ['get', 'actual'], COLOR_ANIM, ['get', 'color']],
             'line-width': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 10] } });
  map.addLayer({ id: 'anim-red-punto', type: 'circle', source: 'anim-red', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 9, 'circle-color': COLOR_ANIM, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
}

function iniciarAnimRed() {
  if (!arbolInfo || !conexionesPuertas || !redAlfa) return;
  const seq = secuenciaRedFinal();
  if (!seq.length) return;
  const previa = {};
  for (const id of CAPAS_RED_OCULTAR) if (map.getLayer(id)) {
    previa[id] = (map.getLayoutProperty && map.getLayoutProperty(id, 'visibility')) || 'visible';
    map.setLayoutProperty(id, 'visibility', 'none');
  }
  animRed = { seq, iS: 0, iT: 0, dibujados: [], previa, metros: [0, 0, 0], timer: null, fin: false };
  botonAnimRed.textContent = '■ Detener';
  const cs = seq.flatMap(s => s.tramos.flatMap(t => t.coords));
  const xs = cs.map(c => c[0]), ys = cs.map(c => c[1]);
  map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 80, duration: 500 });
  pasoAnimRed();
}

function pasoAnimRed() {
  const A = animRed;
  if (!A || A.iS >= A.seq.length) return;
  const s = A.seq[A.iS], t = s.tramos[A.iT], color = FASES_RED[s.fase].color();
  A.dibujados.push({ type: 'Feature', properties: { color, actual: false }, geometry: { type: 'LineString', coordinates: t.coords } });
  A.metros[s.fase] += t.long;
  const actual = { type: 'Feature', properties: { color, actual: true }, geometry: { type: 'LineString', coordinates: t.coords } };
  const punto = { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: t.coords[t.coords.length - 1] } };
  map.getSource('anim-red').setData({ type: 'FeatureCollection', features: [...A.dibujados, actual, punto] });
  const total = A.metros.reduce((x, y) => x + y, 0);
  textoAnimRed.textContent = `Fase ${s.fase + 1} de 3 · ${FASES_RED[s.fase].nombre}\n${s.titulo}\n` +
    `Tramo ${t.desde} → ${t.hasta} (${t.long.toFixed(0)} m)\n` +
    `Acumulado: árbol ${A.metros[0].toFixed(0)} m · puertas ${A.metros[1].toFixed(0)} m · α ${A.metros[2].toFixed(0)} m = ${total.toFixed(0)} m`;
  A.iT++;
  let espera = MS_ARCO_RED;
  if (A.iT >= s.tramos.length) { A.iT = 0; A.iS++; espera = MS_ARCO_RED + MS_ENTRE_TRAMOS; }
  if (A.iS >= A.seq.length) {
    A.timer = setTimeout(() => {
      map.getSource('anim-red').setData({ type: 'FeatureCollection', features: A.dibujados });
      textoAnimRed.textContent = `Red final completa: ${total.toFixed(0)} m\n` +
        `Árbol ${A.metros[0].toFixed(0)} m + puertas ${A.metros[1].toFixed(0)} m + tramos α ${A.metros[2].toFixed(0)} m`;
      A.fin = true;
      botonAnimRed.textContent = '↺ Restaurar capas';
    }, MS_ARCO_RED);
    return;
  }
  A.timer = setTimeout(pasoAnimRed, espera);
}

function detenerAnimRed() {
  if (!animRed) return;
  clearTimeout(animRed.timer);
  map.getSource('anim-red').setData({ type: 'FeatureCollection', features: [] });
  for (const [id, v] of Object.entries(animRed.previa)) map.setLayoutProperty(id, 'visibility', v);
  animRed = null;
  botonAnimRed.textContent = '▶ Animar red final';
  if (textoAnimRed) textoAnimRed.textContent = '';
}

// ===== Recorrido de una persona por la red final =====
// La persona camina por la ruta más corta DENTRO de la red final (árbol + puertas + tramos α).
// Figura que camina (vista 3D): brazos y piernas se balancean; sombra elíptica en el suelo
// Figura estilo maniquí fucsia con volumen (degradados). Piernas y brazos con el mismo sombreado cilíndrico, simétrico,
// para que se vean iguales tanto de frente como de espaldas (la cámara sigue a la persona desde atrás).
const SVG_CAMINANTE = `<svg viewBox="0 0 40 64" aria-hidden="true">
  <defs>
    <radialGradient id="mq-cabeza" cx="0.36" cy="0.32" r="0.75">
      <stop offset="0" stop-color="#fbd5fd"/><stop offset="0.5" stop-color="#e05cf0"/><stop offset="1" stop-color="#a21caf"/>
    </radialGradient>
    <radialGradient id="mq-torso" cx="0.4" cy="0.25" r="0.9">
      <stop offset="0" stop-color="#f7c3fa"/><stop offset="0.55" stop-color="#d946ef"/><stop offset="1" stop-color="#9d1aa8"/>
    </radialGradient>
    <linearGradient id="mq-extremidad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#9d1aa8"/><stop offset="0.35" stop-color="#e879f9"/><stop offset="0.65" stop-color="#d946ef"/><stop offset="1" stop-color="#86198f"/>
    </linearGradient>
  </defs>
  <ellipse class="sombra" cx="20" cy="60" rx="10" ry="3.2"/>
  <g class="pierna pierna-a"><rect x="13.2" y="32" width="6.6" height="26" rx="3.3"/></g>
  <g class="pierna pierna-b"><rect x="20.2" y="32" width="6.6" height="26" rx="3.3"/></g>
  <rect class="torso" x="12" y="13.8" width="16" height="22.6" rx="5.2"/>
  <g class="brazo brazo-a"><rect x="9" y="16" width="5.2" height="19.5" rx="2.6"/></g>
  <g class="brazo brazo-b"><rect x="25.8" y="16" width="5.2" height="19.5" rx="2.6"/></g>
  <rect class="cuello" x="17.6" y="12" width="4.8" height="4" rx="2"/>
  <circle class="cabeza" cx="20" cy="7.4" r="6.2"/>
</svg>`;
// ===== Perfil de la persona que se desplaza (recorrido manual, arrastre y GPS) =====
// ciega: red final, sigue la guía podotáctil, usa el lector y los beacons · silla: red final y lector (los beacons no se activan)
const PERFILES = {
  ciega: { nombre: 'Persona ciega', corto: 'Ciega', icono: '🦯', vel: 0.9, anim: 0.85 },
  silla: { nombre: 'Persona en silla de ruedas', corto: 'Silla de ruedas', icono: '♿', vel: 1.0, anim: 0.95 }
};
let perfil = (() => { try { const v = localStorage.getItem('perfil'); return PERFILES[v] ? v : 'ciega'; } catch (e) { return 'ciega'; } })();
const redDePerfil = () => (perfil === 'sin' ? null : new Set(redAlfa.arcos));
const usaRedFinal = () => perfil !== 'sin';
function caminoPerfil(o, d) {
  if (usaRedFinal()) return caminoEnRedFinal(o, d);
  const { d: dist, pred } = dijkstraPred(o, (u, v, w) => w);
  return d in dist ? { nodos: caminoDe(pred, o, d), long: dist[d] } : null;
}
// Bastón blanco con franjas rojas: sale de la mano derecha y barre el piso por delante
const SVG_BASTON = `<g class="baston"><line x1="29.4" y1="34" x2="35.5" y2="61.5" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round"/>
  <line x1="29.4" y1="34" x2="35.5" y2="61.5" stroke="#111827" stroke-width="2.6" stroke-linecap="round" opacity=".25" transform="translate(.4 .2)"/>
  <line x1="29.4" y1="34" x2="35.5" y2="61.5" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round"/>
  <line x1="34.2" y1="55.6" x2="35.5" y2="61.5" stroke="#dc2626" stroke-width="2" stroke-linecap="round"/>
  <line x1="32.9" y1="49.8" x2="33.5" y2="52.4" stroke="#dc2626" stroke-width="2"/>
  <circle cx="35.5" cy="61.7" r="1.3" fill="#e5e7eb" stroke="#374151" stroke-width=".4"/></g>`;
// Silla de ruedas vista desde atrás: dos ruedas grandes, respaldo y la persona sentada impulsando los aros
const SVG_SILLA = `<svg viewBox="0 0 40 64" aria-hidden="true">
  <defs>
    <radialGradient id="ms-cabeza" cx="0.36" cy="0.32" r="0.75"><stop offset="0" stop-color="#fbd5fd"/><stop offset="0.5" stop-color="#e05cf0"/><stop offset="1" stop-color="#a21caf"/></radialGradient>
    <radialGradient id="ms-torso" cx="0.4" cy="0.25" r="0.9"><stop offset="0" stop-color="#f7c3fa"/><stop offset="0.55" stop-color="#d946ef"/><stop offset="1" stop-color="#9d1aa8"/></radialGradient>
  </defs>
  <ellipse class="sombra" cx="20" cy="60.5" rx="15" ry="3.2"/>
  <g class="rueda"><rect x="3" y="34" width="6" height="26" rx="3" fill="#1f2937" stroke="#fff" stroke-width=".7"/><rect x="5" y="37" width="2" height="20" rx="1" fill="#6b7280"/></g>
  <g class="rueda"><rect x="31" y="34" width="6" height="26" rx="3" fill="#1f2937" stroke="#fff" stroke-width=".7"/><rect x="33" y="37" width="2" height="20" rx="1" fill="#6b7280"/></g>
  <rect x="9" y="44" width="22" height="4" rx="1.5" fill="#374151"/>
  <rect class="torso-s" x="12" y="20" width="16" height="20" rx="5" fill="url(#ms-torso)" stroke="#fff" stroke-width=".7"/>
  <rect x="10.5" y="30" width="19" height="16" rx="2.5" fill="#0f766e" stroke="#fff" stroke-width=".7"/>
  <rect x="12.5" y="32" width="15" height="2" rx="1" fill="#14b8a6" opacity=".6"/>
  <g class="brazo-s brazo-sa"><rect x="7" y="22" width="5" height="17" rx="2.5" fill="#d946ef" stroke="#fff" stroke-width=".7" transform="rotate(14 9.5 22)"/></g>
  <g class="brazo-s brazo-sb"><rect x="28" y="22" width="5" height="17" rx="2.5" fill="#d946ef" stroke="#fff" stroke-width=".7" transform="rotate(-14 30.5 22)"/></g>
  <rect x="17.6" y="17.6" width="4.8" height="4" rx="2" fill="#b62bc4"/>
  <circle cx="20" cy="13" r="6.2" fill="url(#ms-cabeza)" stroke="#fff" stroke-width=".7"/>
  <rect x="9" y="27" width="22" height="2.2" rx="1.1" fill="#4b5563"/>
</svg>`;
function svgPersonaPerfil() {
  if (perfil === 'silla') return SVG_SILLA;
  if (perfil === 'ciega') return SVG_CAMINANTE.replace('<rect class="cuello"', SVG_BASTON + '\n  <rect class="cuello"');
  return SVG_CAMINANTE;
}
const PITCH_3D = 60;               // inclinación de la cámara durante el recorrido (vista 3D)
const VEL_PEATON = 1.2;            // m/s, velocidad de marcha de referencia (tiempo estimado real)
const VEL_ANIM = 45;               // m de recorrido por segundo de animación
const VEL_ANIM_VOZ = 30;           // con voz: más lento, para que lo que se escucha coincida con lo que se ve
const VEL_HABLANDO = 0.35;         // fracción de la velocidad mientras se dice una indicación
const AVISO_VOZ_M = 5;             // m antes de un giro en que se anuncia (con voz); la persona no dobla hasta terminar de oírlo
const ZOOM_SEGUIR = 17.3;
const COLOR_CAMINADO = '#d946ef';   // fucsia: no lo usa ningún otro elemento del mapa (combina con la persona)
const filtroRecorrido = { o: '', d: '' };
let recorrido = null, textoRecorrido = null, botonRecorrido = null, seguirPersona = true;

function caminoEnRedFinal(o, d) {
  const A = arcoPorPar(), red = new Set(redAlfa.arcos);
  const { d: dist, pred } = dijkstraPred(o, (u, v, w) => (red.has(A[claveArco(u, v)].properties.id) ? w : Infinity));
  return d in dist ? { nodos: caminoDe(pred, o, d), long: dist[d] } : null;
}

function prepararCapasRecorrido() {
  map.addSource('recorrido', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'recorrido-pendiente', type: 'line', source: 'recorrido', filter: ['==', ['get', 'parte'], 'pendiente'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLOR_CAMINADO, 'line-opacity': 0.7, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 6], 'line-dasharray': [1, 1.6] } });
  // Borde blanco bajo el tramo recorrido para que resalte sobre el grafo y el mapa base
  map.addLayer({ id: 'recorrido-borde', type: 'line', source: 'recorrido', filter: ['==', ['get', 'parte'], 'hecho'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 8, 18, 14] } });
  map.addLayer({ id: 'recorrido-hecho', type: 'line', source: 'recorrido', filter: ['==', ['get', 'parte'], 'hecho'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COLOR_CAMINADO, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 9] } });
}

function iniciarRecorrido() {
  if (!redAlfa) return;
  const o = filtroRecorrido.o || 'Puerta 1', d = filtroRecorrido.d || 'Comedor';
  if (o === d) { textoRecorrido.textContent = 'Elige un origen y un destino distintos.'; return; }
  const c = caminoEnRedFinal(o, d);
  if (!c) { textoRecorrido.textContent = `No hay camino de ${o} a ${d} en la red final.`; return; }
  arrancarRecorrido({ o, d, c, tramos: tramosDeNodos(c.nodos), ideal: IDEAL && IDEAL[o] ? IDEAL[o].d[d] : null });
}

// Anima a la persona por una lista de tramos (el primero puede ser un tramo parcial desde el punto donde se soltó)
function arrancarRecorrido({ o, d, c, tramos, ideal, entrada = null, largoAcceso = 0 }) {
  if (recorrido) detenerRecorrido();
  if (nav) terminarNavegacion();
  // polilínea con distancias acumuladas (m)
  const pts = [], acum = [], deTramo = [];
  let L = 0;
  tramos.forEach((t, k) => {
    t.coords.forEach((q, i) => {
      if (pts.length && i === 0) return;
      if (pts.length) { const p = pts[pts.length - 1]; L += Math.hypot((q[0] - p[0]) * KX_C, (q[1] - p[1]) * KY_C); }
      pts.push(q); acum.push(L); deTramo.push(k);
    });
  });
  // inicio de cada tramo en la polilínea (m), escalado a la longitud geométrica
  let s = 0; const iniTramo = tramos.map(t => { const v = s; s += t.long; return v; });
  const escala = L / s;
  const sensores = new Set(['A', 'B'].flatMap(g => (filasMatriz[g] || []).filter(f => f.sel).map(f => f.nodo)));
  const sensorDe = n => ['A', 'B'].map(g => (filasMatriz[g] || []).find(f => f.sel && f.nodo === n)).find(Boolean);
  const previa = {};
  for (const id of ['rutas', 'uso-arcos', 'rutas-servicios', 'red-variante', 'clasif-A', 'clasif-B', 'anim-lineas', 'anim-punto'])
    if (map.getLayer(id)) { previa[id] = (map.getLayoutProperty && map.getLayoutProperty(id, 'visibility')) || 'visible'; map.setLayoutProperty(id, 'visibility', 'none'); }
  const el = document.createElement('div');
  el.className = 'caminante perfil-' + perfil;
  el.innerHTML = `<div class="cuerpo">${svgPersonaPerfil()}</div><div class="carne" aria-hidden="true"></div>`;
  const marcador = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(pts[0]).addTo(map);
  // Marca fija del punto de partida (se mantiene durante todo el recorrido)
  const ep = document.createElement('div');
  ep.className = 'marca-partida';
  ep.innerHTML = `<span class="etiqueta">Partida</span><span class="pin"></span>`;
  ep.title = `Partida: ${o}`;
  const marcaPartida = new maplibregl.Marker({ element: ep, anchor: 'bottom' }).setLngLat(pts[0]).addTo(map);
  // Paradas: al llegar a un cruce con semáforo la persona coloca su carné, espera el rojo vehicular y cruza
  const paradas = [];
  tramos.forEach((t, k) => {
    if (t.parcial) return;
    const a = arcoPorPar()[claveArco(t.desde, t.hasta)].properties;
    const f = a.tipo === 'cruce' && filasSemaforo.find(r => r.arco === a.id);
    if (!f) return;
    const q = f.postes.find(r => r.orilla === t.desde);
    paradas.push({ k, cruce: f.cruce, desde: t.desde, hasta: t.hasta, verde: f.verde, equipo: q ? q.tipo : 'semaforo', conCarne: perfil !== 'sin',
                   m: iniTramo[k] * escala, mFin: (iniTramo[k] + t.long) * escala, hecha: false, liberada: false });
  });
  recorrido = { o, d, c, tramos, pts, acum, deTramo, iniTramo, escala, L, ideal, sensores, sensorDe, marcador, marcaPartida, previa,
                t0: null, mAnim: 0, ult: null, pausado: 0, pausa: null, paradas, zoom: ZOOM_SEGUIR, raf: null, avisos: [] };
  // El trazo del recorrido va por encima del grafo final (incluida la vista de un color)
  for (const id of ['recorrido-pendiente', 'recorrido-borde', 'recorrido-hecho']) if (map.getLayer(id)) map.moveLayer(id);
  if (botonRecorrido) botonRecorrido.textContent = '■ Detener';
  crearTarjetaRecorrido();
  const rumbo0 = rumboEntre(pts[0], pts[Math.min(1, pts.length - 1)]);
  if (seguirPersona) map.easeTo({ center: pts[0], zoom: ZOOM_SEGUIR, pitch: PITCH_3D, bearing: rumbo0, duration: 900 });
  else { const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 80, duration: 600 }); }
  recorrido.rumbo = rumbo0;
  // Indicaciones habladas: las mismas maniobras de la navegación GPS (los cruces con semáforo se narran en la parada)
  const plv = polilinea(tramos);
  const semaf = new Set(recorrido.paradas.map(q => q.cruce));
  recorrido.man = maniobras(plv, d).filter(x => !(x.llegada || semaf.has(x.codigo)));
  if (entrada) {
    const igual = recorrido.man.find(x => Math.abs(x.m - largoAcceso) <= 1);
    if (igual) igual.texto = 'Entra a la red accesible: ' + igual.texto.charAt(0).toLowerCase() + igual.texto.slice(1);
    else recorrido.man.push({ m: largoAcceso, codigo: entrada, texto: conRef('Entra a la red accesible', referenciaNodo(entrada)) });
    recorrido.man.sort((a, b) => a.m - b.m);
  }
  recorrido.dichas = new Set();
  recorrido.perfil = perfil;
  prepararGuiaRecorrido(recorrido);
  recorrido.esperaInicio = true;
  recorrido.marcador.getElement().classList.add('quieto');   // quieta mientras escucha la presentación del recorrido
  // Sensores del camino (para el sonido de proximidad y el aviso "sensor detectado")
  const posN = Object.fromEntries(PUNTOS.features.map(f => [f.properties.nombre, f.geometry.coordinates]));
  recorrido.nodosSensor = perfil !== 'ciega' ? [] : [...new Set(c.nodos)].map(n => ({ nodo: n, s: sensorDe(n) })).filter(x => x.s)
    .map(x => ({ nodo: x.nodo, sensor: x.s.sensor, pos: posN[x.nodo] }));
  // Las orillas de los cruces con semáforo ya se narran en la parada: allí el sensor suena pero no se anuncia
  recorrido.detectados = new Set(recorrido.paradas.flatMap(q => [q.desde, q.hasta]));
  recorrido.tiposDichos = new Set();
  recorrido.confirmados = new Set();
  if (vozRecorrido) audio();   // el audio se habilita con el toque que inicia el recorrido
  hablarRecorrido(`Recorrido hacia ${conArticulo(d)}: ${Math.round(c.long)} metros.` +
    (entrada ? ` Primero siga ${Math.round(largoAcceso)} metros por el camino del campus hasta la red accesible.` : ''));
  escalarFigura();
  setTimeout(() => { if (recorrido) recorrido.raf = requestAnimationFrame(cuadroRecorrido); }, 950);
}

// Persona ciega: segmentos de la guía podotáctil cercanos a la ruta (el bastón la va tanteando)
function prepararGuiaRecorrido(R) {
  R.segGuia = []; R.offX = 0; R.ladoBaston = 1;
  if (R.perfil !== 'ciega' || !guiasPodo.guia.length) return;
  const xs = R.pts.map(q => q[0]), ys = R.pts.map(q => q[1]), mx = 6 / KX_C, my = 6 / KY_C;
  const caja = [Math.min(...xs) - mx, Math.min(...ys) - my, Math.max(...xs) + mx, Math.max(...ys) + my];
  const dentro = q => q[0] >= caja[0] && q[0] <= caja[2] && q[1] >= caja[1] && q[1] <= caja[3];
  for (const pl of guiasPodo.guia) for (let i = 1; i < pl.length; i++) if (dentro(pl[i - 1]) || dentro(pl[i])) R.segGuia.push([pl[i - 1], pl[i]]);
}
function proyectarPts({ pts, acum }, c) {   // → { m (en la escala de la polilínea), d (m) }
  let mejor = { m: 0, d: Infinity };
  for (let i = 1; i < pts.length; i++) {
    const ax = (pts[i - 1][0] - c[0]) * KX_C, ay = (pts[i - 1][1] - c[1]) * KY_C, bx = (pts[i][0] - c[0]) * KX_C, by = (pts[i][1] - c[1]) * KY_C;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-9, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L));
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < mejor.d) mejor = { d, m: acum[i - 1] + t * (acum[i] - acum[i - 1]) };
  }
  return mejor;
}
function sobreGuiaRecorrido(R, p) {   // punto de la guía más cercano (a menos de 1 m); si no hay guía (cruces), el eje
  let mejor = null;
  for (const [a0, b0] of R.segGuia) {
    const ax = (a0[0] - p[0]) * KX_C, ay = (a0[1] - p[1]) * KY_C, bx = (b0[0] - p[0]) * KX_C, by = (b0[1] - p[1]) * KY_C;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-9, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L));
    const x = ax + t * dx, y = ay + t * dy, d = Math.hypot(x, y);
    if (!mejor || d < mejor.d) mejor = { d, q: [p[0] + x / KX_C, p[1] + y / KY_C] };
  }
  const obj = mejor && mejor.d <= 1 ? mejor.q : p;
  R.posGuia = R.posGuia ? [R.posGuia[0] + (obj[0] - R.posGuia[0]) * 0.35, R.posGuia[1] + (obj[1] - R.posGuia[1]) * 0.35] : obj;   // transición suave
  return R.posGuia;
}
// La persona camina junto a la guía y la punta del bastón va sobre ella (y sobre las losas): el marcador se ubica en la
// guía y se desplaza en pantalla lo que mide el bastón; la figura se refleja para llevar el bastón del lado de la guía
const PUNTA_BASTON = [17.05, 2.5];   // px (con --esc = 1) de la punta respecto del pie central de la figura
function colocarConBaston(R, p) {
  const g = sobreGuiaRecorrido(R, p), el = R.marcador.getElement();
  const sp = map.project(p), sg = map.project(g), dx = sg.x - sp.x, hay = Math.hypot(dx, sg.y - sp.y) > 0.3;
  if (hay && Math.abs(dx) > 1) R.ladoBaston = dx > 0 ? 1 : -1;   // la guía está a la derecha (1) o a la izquierda (−1) en pantalla
  el.classList.toggle('izquierda', R.ladoBaston < 0);
  const esc = parseFloat(el.style.getPropertyValue('--esc')) || 1;
  const objX = hay ? -R.ladoBaston * PUNTA_BASTON[0] * esc : 0, objY = hay ? PUNTA_BASTON[1] * esc : 0;
  R.offX += (objX - R.offX) * 0.2; R.offY = (R.offY || 0) + (objY - (R.offY || 0)) * 0.2;
  R.marcador.setLngLat(g).setOffset([R.offX, R.offY]);
}

function rumboEntre(a, b) {   // rumbo geográfico (grados desde el norte, sentido horario)
  return (Math.atan2((b[0] - a[0]) * KX_C, (b[1] - a[1]) * KY_C) * 180 / Math.PI + 360) % 360;
}
function difRumbo(a, b) { return ((b - a + 540) % 360) - 180; }

function posicionEn(R, m) {   // punto sobre la polilínea a m metros del inicio
  let i = 1;
  while (i < R.acum.length && R.acum[i] < m) i++;
  if (i >= R.acum.length) return { p: R.pts[R.pts.length - 1], k: R.deTramo[R.deTramo.length - 1], idx: R.pts.length - 1 };
  const a = R.acum[i - 1], b = R.acum[i], t = b > a ? (m - a) / (b - a) : 0;
  const p0 = R.pts[i - 1], p1 = R.pts[i];
  return { p: [p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])], k: R.deTramo[i], idx: i };
}

function cuadroRecorrido(ts) {
  const R = recorrido;
  if (!R) return;
  if (R.t0 === null) R.t0 = ts;
  const dt = R.ult === null ? 0 : Math.min(0.1, (ts - R.ult) / 1000);   // avance incremental (la velocidad puede cambiar)
  R.ult = ts;
  if (R.pausa) {   // detenida frente a un cruce semaforizado
    if (pasoParada(R, ts)) { R.raf = requestAnimationFrame(cuadroRecorrido); return; }
  }
  // Con voz: si aún se está diciendo una indicación y la siguiente ya está cerca, la persona espera a que termine
  const hablando = vozRecorrido && 'speechSynthesis' in window && window.speechSynthesis.speaking;
  const realAhora = R.mAnim / R.escala;
  const siguienteCerca = R.man && R.man.some((x, j) => !R.dichas.has(j) && realAhora >= x.m - AVISO_VOZ_M);
  // Al inicio la persona espera a que termine el mensaje de presentación del recorrido
  if (R.esperaInicio && (!vozRecorrido || (ts - R.t0 > 400 && !hablando))) { R.esperaInicio = false; R.marcador.getElement().classList.remove('quieto'); }
  // Cerca de un sensor la persona desacelera (hasta 45 % de su velocidad sobre él) y luego retoma su ritmo, sin detenerse
  if (!R.esperaInicio && !(hablando && siguienteCerca)) {
    const d = R.distSensor ?? Infinity;
    let factor = vozRecorrido && d < RADIO_SONIDO ? 0.45 + 0.55 * (d / RADIO_SONIDO) : 1;
    // Mientras se habla, la persona desacelera con suavidad y al terminar recupera su ritmo poco a poco
    const objetivo = hablando || (vozRecorrido && 'speechSynthesis' in window && window.speechSynthesis.pending) ? VEL_HABLANDO : 1;
    R.fVoz = (R.fVoz ?? 1) + (objetivo - (R.fVoz ?? 1)) * Math.min(1, dt * (objetivo < (R.fVoz ?? 1) ? 4 : 1.5));
    factor *= R.fVoz;
    R.mAnim += dt * (vozRecorrido ? VEL_ANIM_VOZ : VEL_ANIM) * factor * PERFILES[R.perfil].anim;
  }
  let m = Math.min(R.L, R.mAnim);
  // Con voz: en cada giro la persona se detiene en la esquina hasta que la indicación se haya dicho por completo
  if (vozRecorrido && R.man) {
    const ocupada = 'speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
    const j = R.man.findIndex((x, k) => !(R.girados || (R.girados = new Set())).has(k) && x.m < R.c.long - 1 && m / R.escala >= x.m);
    if (j >= 0) {
      if (R.dichas.has(j) && !ocupada) R.girados.add(j);
      else { m = R.man[j].m * R.escala; R.mAnim = m; R.esperaGiro = true; }
    } else R.esperaGiro = false;
    if (!R.esperaInicio && !R.pausa) R.marcador.getElement().classList.toggle('quieto', !!R.esperaGiro);   // de pie en la esquina
  }
  const par = R.paradas.find(q => !q.hecha && m >= q.m);
  if (par) {   // llega al cruce: si aún está hablando, espera en la orilla a que termine la indicación anterior
    m = par.m; R.mAnim = par.m;
    if (!hablando) { par.hecha = true; R.pausa = { par, t: ts, fase: '' }; }
  }
  for (const q of R.paradas) if (q.hecha && !q.liberada && !R.pausa && m >= q.mFin) { q.liberada = true; estadoSemaforo(q.cruce, ''); }
  const { p, k, idx } = posicionEn(R, m);
  if (R.perfil === 'ciega') colocarConBaston(R, p);   // el bastón va sobre la guía y las losas
  else R.marcador.setLngLat(p);
  sonidoSensores(R, p, ts);
  const hecho = [...R.pts.slice(0, idx), p], pend = [p, ...R.pts.slice(idx)];
  map.getSource('recorrido').setData({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { parte: 'pendiente' }, geometry: { type: 'LineString', coordinates: pend.length > 1 ? pend : [p, p] } },
    { type: 'Feature', properties: { parte: 'hecho' }, geometry: { type: 'LineString', coordinates: hecho.length > 1 ? hecho : [p, p] } }] });
  // Vista 3D: la cámara inclinada sigue a la persona y gira suavemente hacia su dirección de marcha
  const adelante = posicionEn(R, Math.min(R.L, m + 8)).p;
  const objetivo = rumboEntre(p, adelante);
  if (adelante[0] !== p[0] || adelante[1] !== p[1]) R.rumbo += difRumbo(R.rumbo, objetivo) * 0.08;
  if (seguirPersona) { R.zoom += (ZOOM_SEGUIR - R.zoom) * 0.06; map.jumpTo({ center: p, bearing: R.rumbo, pitch: PITCH_3D, zoom: R.zoom }); }
  else {   // sin seguimiento: la figura mira hacia el lado al que avanza en pantalla
    const a = map.project(p), b = map.project(adelante);
    if (R.perfil !== 'ciega') R.marcador.getElement().classList.toggle('izquierda', b.x < a.x - 0.5);
  }
  const t = R.tramos[k], real = m / R.escala;
  const seg = Math.round(real / PERFILES[R.perfil].vel), min = Math.floor(seg / 60);
  if (R.man && !R.pausa) {   // se anuncia cada maniobra unos metros antes de llegar a ella
    // no se adelanta una indicación que está después de un cruce semaforizado aún no atravesado
    const i = R.man.findIndex((x, j) => !R.dichas.has(j) && real >= x.m - (vozRecorrido ? AVISO_VOZ_M : 12) &&
      !R.paradas.some(q => !q.hecha && q.m / R.escala <= x.m));
    if (i >= 0) { for (let j = 0; j <= i; j++) R.dichas.add(j); hablarRecorrido(conDistancia(R.man[i].texto, R.man[i].m - real)); }
  }
  let estado = t.parcial ? `Caminando hacia ${t.hasta}` : `Caminando por ${t.desde} → ${t.hasta}`;
  const arco = t.parcial ? { tipo: 'vereda' } : arcoPorPar()[claveArco(t.desde, t.hasta)].properties;
  if (arco.tipo === 'cruce') {
    const s = R.sensorDe(t.desde) || R.sensorDe(t.hasta);
    estado = `⚠ Cruzando la pista por ${arco.cruce}` + (R.perfil !== 'ciega' ? '' : s ? ` · beacon ${s.sensor} activo` : ' · sin beacon A');
  } else if (R.perfil === 'ciega') {   // los sensores solo se activan para la persona ciega
    const s = R.sensorDe(t.hasta);
    if (s && (R.iniTramo[k] + t.long - real) < 25) estado += ` · se acerca al beacon ${s.sensor} (${t.hasta})`;
  }
  if (R.pausa) estado = R.pausa.texto;
  textoEstadoRecorrido(`${PERFILES[R.perfil].icono} ${R.o} → ${R.d}\n${estado}\n` +
    `Recorrido: ${real.toFixed(0)} de ${R.c.long.toFixed(0)} m · tiempo ≈ ${min} min ${String(seg % 60).padStart(2, '0')} s` +
    (R.ideal ? `\nRuta ideal: ${R.ideal.toFixed(0)} m (rodeo ${(100 * (R.c.long / R.ideal - 1)).toFixed(1)} %)` : ''));
  if (m >= R.L) { finRecorrido(); return; }
  R.raf = requestAnimationFrame(cuadroRecorrido);
}

// ----- Parada en un cruce con semáforo inteligente -----
// Fases (s de animación): carné en el lector → validación (pitido) → ámbar vehicular → rojo vehicular y paso peatonal
const ZOOM_PARADA = 19;   // la cámara se acerca al cruce durante la parada
// Cada fase dura al menos su tiempo mínimo y, con voz, no termina hasta que se acaba de decir su mensaje
const FASES_PARADA = [
  ['llega', 0.3], ['carne', 1.6], ['valido', 1.0], ['ambar', 0.9], ['rojo', 0.8]
];
const FASES_PARADA_VOZ = [
  ['llega', 0.4], ['carne', 1.8], ['valido', 0.8], ['ambar', 1.0], ['rojo', 0.6]
];
function pasoParada(R, ts) {
  const P = R.pausa, sim = simSem && !!relojSem && !!cicloSem[P.par.cruce];
  // Con la simulación, el cambio de luces no se fuerza: la persona espera el rojo vehicular real del ciclo
  const base = (vozRecorrido ? FASES_PARADA_VOZ : FASES_PARADA).filter(f => P.par.conCarne || (f[0] !== 'carne' && f[0] !== 'valido'));
  // Si al llegar el semáforo ya está en rojo con tiempo suficiente, no hace falta el carné: cruza directamente
  if (P.yaRojo === undefined) P.yaRojo = sim && puedeCruzar(P.par.cruce, P.par.conCarne);
  const fases = !sim ? base : P.yaRojo ? [['llega', 0.4], ['rojo', 0.6]]
    : [...base.filter(f => f[0] !== 'ambar' && f[0] !== 'rojo'), ['espera', 0], ['rojo', 0.6]];
  const hablando = vozRecorrido && 'speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
  const el = R.marcador.getElement();
  if (P.idx === undefined) { P.idx = -1; P.tFase = ts; }
  const enEspera = P.idx >= 0 && fases[P.idx][0] === 'espera';
  const listo = P.idx < 0 || ((ts - P.tFase) / 1000 >= fases[P.idx][1] && !hablando && (!enEspera || puedeCruzar(P.par.cruce, P.par.conCarne)));
  if (enEspera && !listo) {   // muestra el estado del semáforo mientras espera
    const real = P.par.m / R.escala, seg = Math.round(real / PERFILES[R.perfil].vel);
    textoEstadoRecorrido(`${R.o} → ${R.d}\n⏳ ${textoCiclo(P.par.cruce)}\nRecorrido: ${real.toFixed(0)} de ${R.c.long.toFixed(0)} m · tiempo ≈ ${Math.floor(seg / 60)} min ${String(seg % 60).padStart(2, '0')} s`);
  }
  if (listo) {
    P.idx++; P.tFase = ts;
    if (P.idx >= fases.length) {   // fin de la parada: cruza con el rojo vehicular encendido
      el.classList.remove('quieto', 'con-carne');
      R.pausa = null;
      return false;
    }
    const fase = fases[P.idx][0], q = P.par;
    const lugar = q.equipo === 'lector' ? 'la estación de lector' : 'el lector del semáforo';
    if (fase === 'llega') {
      el.classList.add('quieto');
      P.texto = `Cruce ${q.cruce} con semáforo inteligente (orilla ${q.desde})`;
      hablarRecorrido(conRef('Cruce peatonal con semáforo', referenciaNodo(q.desde) || referenciaNodo(q.hasta)) + '.' +
        (q.conCarne || P.yaRojo ? '' : ' Espere a que el semáforo cambie a rojo.'));
    } else if (fase === 'carne') {   // la voz y el gesto del carné empiezan a la vez
      el.classList.add('con-carne');
      P.texto = `🪪 Coloca su carné CONADIS en ${lugar} (${q.cruce}, orilla ${q.desde})`;
      hablarRecorrido(`Coloque su carné en ${lugar}.`);
    } else if (fase === 'valido') {
      el.classList.remove('con-carne');
      P.texto = `♪ Pip-pip · "Credencial válida. Espere a que el semáforo cambie a rojo" (paso prioritario de ${q.verde} s)`;
      tonoValido();
      if (sim) solicitarPaso(q.cruce);
      hablarRecorrido(sim && puedeCruzar(q.cruce, true) ? 'Credencial válida. Tiempo de paso ampliado.' : 'Credencial válida. Espere a que el semáforo cambie a rojo.');
    } else if (fase === 'espera') {
      P.texto = '⏳ ' + textoCiclo(q.cruce);
    } else if (fase === 'ambar') {
      estadoSemaforo(q.cruce, 'ambar');
      P.texto = `Semáforo vehicular en ámbar: los vehículos se detienen`;
    } else if (fase === 'rojo') {
      estadoSemaforo(q.cruce, 'rojo');
      P.texto = `Semáforo en rojo para los vehículos · "Puede cruzar" · cruza hacia ${q.hasta}`;
      // Ya en rojo al llegar: a la persona ciega se lo indica el sistema; quien ve el semáforo simplemente cruza
      if (!P.yaRojo || R.perfil === 'ciega') hablarRecorrido('Semáforo en rojo. Puede cruzar.');
      if (P.yaRojo) P.texto = `Semáforo ya en rojo al llegar: cruza sin usar el carné · hacia ${q.hasta}`;
    }
    const real = q.m / R.escala, seg = Math.round(real / PERFILES[R.perfil].vel);
    textoEstadoRecorrido(`${R.o} → ${R.d}\n${P.texto}\nRecorrido: ${real.toFixed(0)} de ${R.c.long.toFixed(0)} m · tiempo a pie ≈ ${Math.floor(seg / 60)} min ${String(seg % 60).padStart(2, '0')} s`);
  }
  // Acercamiento suave mientras coloca el carné y espera el cambio de luces
  if (seguirPersona) { R.zoom += (ZOOM_PARADA - R.zoom) * 0.08; map.jumpTo({ center: R.marcador.getLngLat(), bearing: R.rumbo, pitch: PITCH_3D, zoom: R.zoom }); }
  return true;
}

// ----- Sonido de proximidad a los sensores (Web Audio): pulsos suaves, más seguidos e intensos al acercarse -----
let ctxAudio = null;
function audio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctxAudio) ctxAudio = new AC();
  if (ctxAudio.state === 'suspended') ctxAudio.resume();
  return ctxAudio;
}
function pip(freq, vol, dur = 0.16) {   // tono senoidal con entrada y salida suaves (sin chasquidos)
  const a = audio(); if (!a) return;
  const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function tonoDetectado() { if (!vozRecorrido) return; pip(784, 0.09, 0.22); setTimeout(() => pip(1047, 0.09, 0.3), 140); }   // "detectado": dos notas suaves ascendentes
function tonoValido() { if (!vozRecorrido) return; pip(880, 0.12); setTimeout(() => pip(1175, 0.12), 170); }   // "pip-pip" del lector
const RADIO_SONIDO = 15;   // m: alcance del sensor
function sonidoSensores(R, p, ts) {
  let mejor = null;
  for (const n of R.nodosSensor) {
    const d = Math.hypot((p[0] - n.pos[0]) * KX_C, (p[1] - n.pos[1]) * KY_C);
    if (d <= RADIO_SONIDO && (!mejor || d < mejor.d)) mejor = { d, n };
  }
  R.distSensor = mejor ? mejor.d : Infinity;
  if (!vozRecorrido || R.pausa || !mejor) return;
  if (mejor.d < 2.5 && !R.confirmados.has(mejor.n.nodo)) { R.confirmados.add(mejor.n.nodo); tonoDetectado(); }
  const k = 1 - mejor.d / RADIO_SONIDO;   // 0 en el borde del alcance, 1 sobre el sensor
  if (!R.detectados.has(mejor.n.nodo)) {
    R.detectados.add(mejor.n.nodo);
    // La primera vez de cada tipo se explica; después basta el nombre corto. No se repite si el anterior fue hace < 25 m.
    const real = R.mAnim / R.escala, tipo = mejor.n.sensor.charAt(0);
    if (R.ultSensorM === undefined || real - R.ultSensorM >= 25) {
      const largo = !R.tiposDichos.has(tipo); R.tiposDichos.add(tipo);
      hablarRecorrido(tipo === 'A' ? (largo ? 'Beacon de borde de pista. Hay tránsito vehicular cerca.' : 'Beacon de borde de pista.')
        : (largo ? 'Beacon de orientación. Punto de cambio de dirección.' : 'Beacon de orientación.'), true);
    }
    R.ultSensorM = real;
  }
  const intervalo = 900 - 600 * k;   // de 900 ms a 300 ms
  if (ts - (R.ultPip || 0) >= intervalo) {
    R.ultPip = ts;
    const hablando = 'speechSynthesis' in window && window.speechSynthesis.speaking;
    pip(520 + 180 * k, (0.03 + 0.09 * k) * (hablando ? 0.5 : 1));
  }
}

// Cambia las luces del semáforo de un cruce: '' (reposo), 'ambar' o 'rojo' (luces vehiculares)
// ===== Simulación de semáforos en funcionamiento =====
// Cada semáforo recorre su ciclo vehicular en tiempo real: verde → ámbar → rojo (paso peatonal) → verde.
// El rojo normal da tiempo a un peatón a 1,2 m/s; con el carné CONADIS el lector acorta el verde y alarga el rojo
// al tiempo prioritario de la matriz (largo ÷ 0,5 m/s + 4 s). Los cruces arrancan desfasados, como en la calle.
const CICLO_SEM = { verde: 20, ambar: 3 };   // s
const VEL_PEATON_NORMAL = 1.2;                // m/s para el rojo vehicular sin carné
const VERDE_MIN_RESTANTE = 3;                 // s de verde que quedan cuando se valida un carné
let simSem = (() => { try { return localStorage.getItem('simSem') !== 'no'; } catch (e) { return true; } })();
const cicloSem = {};   // cruce → { fase, ini, fin, prioritario }
let relojSem = null;
const rojoNormal = f => Math.ceil(f.largo / VEL_PEATON_NORMAL + T_REACCION);
const filaSem = cruce => filasSemaforo.find(f => f.cruce === cruce);
function iniciarCicloSemaforos() {
  const ahora = performance.now();
  filasSemaforo.forEach((f, i) => {
    if (cicloSem[f.cruce]) return;
    const total = CICLO_SEM.verde + CICLO_SEM.ambar + rojoNormal(f), off = (i * 7.3) % total;   // desfase entre cruces
    let fase = 'verde', dur = CICLO_SEM.verde, t = off;
    if (t >= dur) { t -= dur; fase = 'ambar'; dur = CICLO_SEM.ambar; if (t >= dur) { t -= dur; fase = 'rojo'; dur = rojoNormal(f); } }
    cicloSem[f.cruce] = { fase, ini: ahora - t * 1000, fin: ahora + (dur - t) * 1000, prioritario: false };
  });
  if (!relojSem) relojSem = setInterval(tickSemaforos, 200);
  tickSemaforos();
}
function detenerCicloSemaforos() {
  clearInterval(relojSem); relojSem = null;
  for (const k of Object.keys(cicloSem)) delete cicloSem[k];
  for (const m of marcadoresSem) { m.getElement().classList.remove('estado-ambar', 'estado-rojo'); const c = m.getElement().querySelector('.cuenta'); if (c) c.textContent = ''; }
}
function tickSemaforos() {
  const ahora = performance.now();
  for (const f of filasSemaforo) {
    const st = cicloSem[f.cruce]; if (!st) continue;
    while (ahora >= st.fin) {
      const sig = st.fase === 'verde' ? 'ambar' : st.fase === 'ambar' ? 'rojo' : 'verde';
      const dur = sig === 'verde' ? CICLO_SEM.verde : sig === 'ambar' ? CICLO_SEM.ambar : (st.prioritario ? f.verde : rojoNormal(f));
      if (sig === 'verde') st.prioritario = false;
      st.fase = sig; st.ini = st.fin; st.fin = st.fin + dur * 1000;
    }
  }
  for (const m of marcadoresSem) {
    const st = cicloSem[m._cruce]; if (!st || m._tipo !== 'semaforo') continue;
    const e = m.getElement();
    e.classList.toggle('estado-ambar', st.fase === 'ambar'); e.classList.toggle('estado-rojo', st.fase === 'rojo');
    const c = e.querySelector('.cuenta');
    if (c) { c.textContent = Math.max(0, Math.ceil((st.fin - ahora) / 1000)); c.dataset.fase = st.fase; c.classList.toggle('prioritario', st.prioritario && st.fase !== 'verde'); }
  }
}
function solicitarPaso(cruce) {   // carné validado en el lector
  const st = cicloSem[cruce], f = filaSem(cruce); if (!st || !f) return;
  const ahora = performance.now();
  st.prioritario = true;
  if (st.fase === 'verde') st.fin = Math.min(st.fin, ahora + VERDE_MIN_RESTANTE * 1000);
  else if (st.fase === 'rojo') st.fin = Math.max(st.fin, ahora + f.verde * 1000);   // alarga el paso en curso
  tickSemaforos();
}
// ¿Puede empezar a cruzar ahora? (rojo vehicular con tiempo suficiente para atravesar a su velocidad)
function puedeCruzar(cruce, conCarne) {
  const st = cicloSem[cruce], f = filaSem(cruce); if (!st || !f) return true;
  if (st.fase !== 'rojo') return false;
  const necesita = f.largo / (conCarne ? V_CRUCE : VEL_PEATON_NORMAL);
  return (st.fin - performance.now()) / 1000 >= necesita;
}
function textoCiclo(cruce) {
  const st = cicloSem[cruce]; if (!st) return '';
  const s = Math.max(0, Math.ceil((st.fin - performance.now()) / 1000));
  return st.fase === 'verde' ? `Semáforo vehicular en verde (los autos pasan) · cambia en ${s} s`
    : st.fase === 'ambar' ? `Semáforo vehicular en ámbar · los autos se detienen en ${s} s`
    : `Semáforo vehicular en rojo · quedan ${s} s de paso peatonal`;
}
function fijarSimSem(v) {
  simSem = v; try { localStorage.setItem('simSem', v ? 'si' : 'no'); } catch (e) { /* sin almacenamiento */ }
  document.body.classList.toggle('sim-sem', v);
  if (v) iniciarCicloSemaforos(); else detenerCicloSemaforos();
}

function estadoSemaforo(cruce, estado) {
  if (simSem && relojSem) return;   // con la simulación activa, las luces las maneja el ciclo
  for (const m of marcadoresSem) if (m._cruce === cruce && m._tipo === 'semaforo') {
    const e = m.getElement();
    e.classList.remove('estado-ambar', 'estado-rojo');
    if (estado) e.classList.add('estado-' + estado);
  }
}
function reiniciarSemaforos() { if (simSem && relojSem) return; for (const m of marcadoresSem) m.getElement().classList.remove('estado-ambar', 'estado-rojo'); }

function finRecorrido() {
  const R = recorrido;
  const seg = Math.round(R.c.long / VEL_PEATON);
  const cruces = R.tramos.filter(t => !t.parcial).map(t => arcoPorPar()[claveArco(t.desde, t.hasta)].properties).filter(a => a.tipo === 'cruce');
  const conSensor = cruces.filter(a => R.sensorDe(a.desde) || R.sensorDe(a.hasta)).length;
  const sensoresRuta = R.c.nodos.map(n => R.sensorDe(n)).filter(Boolean).map(s => s.sensor);
  textoEstadoRecorrido(`✓ Llegó a ${R.d}\n${R.c.long.toFixed(0)} m en ≈ ${Math.floor(seg / 60)} min ${String(seg % 60).padStart(2, '0')} s a ${VEL_PEATON} m/s` +
    (R.ideal ? ` · rodeo ${(100 * (R.c.long / R.ideal - 1)).toFixed(1)} %` : '') +
    `\nCruces de pista: ${cruces.length}` + (cruces.length ? ` (${cruces.map(a => a.cruce).join(', ')}), ${conSensor} con beacon A` : '') +
    `\nBeacons en el camino: ${sensoresRuta.length ? sensoresRuta.join(', ') : 'ninguno'}` +
    `\nCamino: ${R.c.nodos.join(' → ')}`, true);
  if (botonRecorrido) botonRecorrido.textContent = '↺ Limpiar';
  R.marcador.getElement().classList.add('quieto');
  if (!R.saltado) hablarRecorrido(conRef(`Llegó a ${conArticulo(R.d)}`, '') + '.');
  R.fin = true;
}

function detenerRecorrido() {
  const R = recorrido;
  if (!R) return;
  cancelAnimationFrame(R.raf);
  R.marcador.remove();
  reiniciarSemaforos();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  map.easeTo({ pitch: 0, bearing: 0, duration: 800 });
  if (R.marcaPartida) R.marcaPartida.remove();
  map.getSource('recorrido').setData({ type: 'FeatureCollection', features: [] });
  for (const [id, v] of Object.entries(R.previa)) map.setLayoutProperty(id, 'visibility', v);
  recorrido = null;
  if (botonRecorrido) botonRecorrido.textContent = '🚶 Recorrer';
  if (!R.fin && textoRecorrido) textoRecorrido.textContent = '';
  const tj = document.getElementById('tarjeta-recorrido'); if (tj) tj.remove();
}

// Tarjeta flotante con el estado del recorrido (visible aunque el panel esté cerrado)
let verMasRecorrido = false;
function crearTarjetaRecorrido() {
  let tj = document.getElementById('tarjeta-recorrido');
  if (tj) tj.remove();
  tj = document.createElement('div');
  tj.id = 'tarjeta-recorrido';
  tj.setAttribute('role', 'status'); tj.setAttribute('aria-live', 'polite');
  // Por defecto solo se ven los botones; los mensajes del recorrido aparecen con "Ver más"
  const txt = document.createElement('div'); txt.className = 'texto'; txt.hidden = !verMasRecorrido;
  const fila = document.createElement('div'); fila.className = 'botones-tarjeta';
  const b = document.createElement('button'); b.type = 'button'; b.className = 'detener'; b.textContent = '■ Detener';
  b.addEventListener('click', () => detenerRecorrido());
  const sa = document.createElement('button'); sa.type = 'button'; sa.className = 'saltar'; sa.textContent = '⏭ Saltar animación';
  sa.addEventListener('click', () => saltarAnimacion());
  const vl = document.createElement('label'); vl.className = 'voz';
  const vc = document.createElement('input'); vc.type = 'checkbox'; vc.checked = vozRecorrido; vc.disabled = !('speechSynthesis' in window);
  vc.addEventListener('change', () => { vozRecorrido = vc.checked; if (!vc.checked) window.speechSynthesis.cancel(); else audio(); });
  const vt = document.createElement('span'); vt.textContent = 'Voz y sonido';
  vl.append(vc, vt);
  const vm = document.createElement('button'); vm.type = 'button'; vm.className = 'ver-mas';
  vm.setAttribute('aria-expanded', String(verMasRecorrido));
  vm.textContent = verMasRecorrido ? '▴ Ver menos' : '▾ Ver más';
  vm.addEventListener('click', () => {
    verMasRecorrido = !verMasRecorrido; txt.hidden = !verMasRecorrido;
    vm.textContent = verMasRecorrido ? '▴ Ver menos' : '▾ Ver más'; vm.setAttribute('aria-expanded', String(verMasRecorrido));
  });
  fila.append(b, sa, vl, vm);
  tj.append(txt, fila);
  document.body.appendChild(tj);
}
function textoEstadoRecorrido(t, fin = false) {
  if (textoRecorrido) textoRecorrido.textContent = t;
  const tj = document.getElementById('tarjeta-recorrido');
  if (!tj) return;
  tj.querySelector('.texto').textContent = t;
  if (fin) { tj.querySelector('.detener').textContent = '✕ Cerrar'; const sa = tj.querySelector('.saltar'); if (sa) sa.remove(); }
}

// Salta la animación: muestra el recorrido completo de una vez, con una vista que abarca toda la ruta
function saltarAnimacion() {
  const R = recorrido;
  if (!R || R.fin) return;
  cancelAnimationFrame(R.raf);
  R.saltado = true; if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  R.pausa = null; reiniciarSemaforos();
  R.marcador.getElement().classList.remove('con-carne');
  const fin = R.pts[R.pts.length - 1];
  R.marcador.setLngLat(fin);
  map.getSource('recorrido').setData({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { parte: 'hecho' }, geometry: { type: 'LineString', coordinates: R.pts } }] });
  const xs = R.pts.map(q => q[0]), ys = R.pts.map(q => q[1]);
  const tj = document.getElementById('tarjeta-recorrido');
  const abajo = (tj ? tj.offsetHeight : 160) + 40;
  map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
    { padding: { top: 90, bottom: abajo, left: 70, right: 100 }, pitch: 0, bearing: 0, maxZoom: 18, duration: 900 });
  finRecorrido();
}

// Tamaño de la figura: fijo (44 × 70 px) por defecto; con FIGURA_TAMANO_FIJO = false, proporcional al mapa
const ZOOM_REF_FIGURA = 17.3;
const FIGURA_TAMANO_FIJO = true;   // la figura mantiene 44 × 70 px en cualquier nivel de zoom
function escalarFigura() {
  if (FIGURA_TAMANO_FIJO || !recorrido || !recorrido.marcador) return;
  const k = Math.max(0.35, Math.min(1.8, Math.pow(2, map.getZoom() - ZOOM_REF_FIGURA)));
  recorrido.marcador.getElement().style.setProperty('--esc', k.toFixed(3));
}

// ===== Persona arrastrada desde la esquina: se coloca sobre el grafo final y camina al destino elegido =====
const DIST_MAX_SOLTAR = 40;   // m: hasta esta distancia la persona se ubica directamente sobre el grafo final
const DIST_MAX_ACCESO = 60;   // m: más lejos que esto de cualquier camino del campus (grafo inicial) no se acepta la posición
// Ubica un punto: primero en el grafo final; si está lejos, en el grafo inicial (tramo de acceso hasta la red final)
function ubicarPunto(lngLat) {
  if (!usaRedFinal()) {   // sin discapacidad: cualquier camino del campus sirve, no hay tramo de acceso
    const sg = puntoEnGrafo(lngLat);
    return sg && sg.d <= DIST_MAX_ACCESO ? { ...sg, acceso: false } : { error: sg ? sg.d : Infinity };
  }
  const sp = puntoEnRedFinal(lngLat);
  if (sp && sp.d <= DIST_MAX_SOLTAR) return { ...sp, acceso: false };
  const sg = puntoEnGrafo(lngLat);
  if (sg && sg.d <= DIST_MAX_ACCESO) return { ...sg, acceso: true };
  return { error: sg ? sg.d : Infinity };
}
let marcadorPartida = null;

function puntoEnRedFinal(lngLat) { return puntoEnGrafo(lngLat, new Set(redAlfa.arcos)); }
// Punto más cercano sobre los arcos del grafo (todos si 'solo' es null). 'enRed' indica si cayó sobre la red final.
function puntoEnGrafo(lngLat, solo = null) {
  const px = lngLat.lng * KX_C, py = lngLat.lat * KY_C;
  let mejor = null;
  for (const f of ARCOS.features) {
    if (solo && !solo.has(f.properties.id)) continue;
    const c = f.geometry.coordinates;
    for (let i = 0; i < c.length - 1; i++) {
      const s = [c[i][0] * KX_C, c[i][1] * KY_C, c[i + 1][0] * KX_C, c[i + 1][1] * KY_C];
      const dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / L)) : 0;
      const d = Math.hypot(px - s[0] - t * dx, py - s[1] - t * dy);
      if (!mejor || d < mejor.d) mejor = { f, i, t, d,
        p: [c[i][0] + t * (c[i + 1][0] - c[i][0]), c[i][1] + t * (c[i + 1][1] - c[i][1])] };
    }
  }
  return mejor;
}

function soltarPersona(lngLat) {
  if (!redAlfa) return;
  if (recorrido) detenerRecorrido();
  const sp = ubicarPunto(lngLat);
  if (sp.error !== undefined) { msg(`Suelta a la persona sobre un camino del campus (a menos de ${DIST_MAX_ACCESO} m del grafo).`); return; }
  if (marcadorPartida) marcadorPartida.remove();
  const el = document.createElement('div');
  el.className = 'persona-marcador';
  el.innerHTML = SVG_PERSONA;
  marcadorPartida = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(sp.p).addTo(map);
  preguntarDestino(sp);
}

function preguntarDestino(sp) {
  const previo = document.getElementById('dialogo-destino');
  if (previo) previo.remove();
  const fondo = document.createElement('div');
  fondo.id = 'dialogo-destino';
  const caja = document.createElement('div');
  caja.className = 'caja';
  caja.setAttribute('role', 'dialog'); caja.setAttribute('aria-modal', 'true'); caja.setAttribute('aria-labelledby', 'dlg-titulo');
  const h = document.createElement('h2'); h.id = 'dlg-titulo'; h.textContent = '¿A dónde quiere ir?';
  const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Destino');
  for (const [grupo, lista] of [['Servicios', DESTINOS], ['Puertas', PUERTAS]]) {
    const og = document.createElement('optgroup'); og.label = grupo;
    for (const n of lista) { const op = document.createElement('option'); op.value = n; op.textContent = n; og.appendChild(op); }
    sel.appendChild(og);
  }
  const fila = document.createElement('div'); fila.className = 'botones';
  const cancelar = document.createElement('button'); cancelar.type = 'button'; cancelar.textContent = 'Cancelar';
  const ir = document.createElement('button'); ir.type = 'button'; ir.className = 'primario'; ir.textContent = 'Ir';
  fila.append(cancelar, ir);
  caja.append(h, sel, fila);
  fondo.appendChild(caja);
  document.body.appendChild(fondo);
  sel.focus();
  const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', teclas); };
  const teclas = e => { if (e.key === 'Escape') { cerrar(); if (marcadorPartida) { marcadorPartida.remove(); marcadorPartida = null; } } };
  document.addEventListener('keydown', teclas);
  cancelar.addEventListener('click', () => { cerrar(); if (marcadorPartida) { marcadorPartida.remove(); marcadorPartida = null; } });
  ir.addEventListener('click', () => { const d = sel.value; cerrar(); caminarDesdePunto(sp, d); });
}

// ===== Recorrido manual: el usuario elige el lugar de partida y el destino de una lista =====
function crearSelectorPerfil() {
  const barra = document.getElementById('barra');
  const grupo = document.createElement('div');
  grupo.id = 'selector-perfil'; grupo.setAttribute('role', 'radiogroup'); grupo.setAttribute('aria-label', 'Perfil de la persona');
  for (const [id, p] of Object.entries(PERFILES)) {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.perfil = id; b.title = p.nombre;
    b.innerHTML = `<span class="ic" aria-hidden="true">${p.icono}</span><span class="tx">${p.corto}</span>`;
    b.addEventListener('click', () => fijarPerfil(id));
    grupo.appendChild(b);
  }
  barra.appendChild(grupo);
  marcarPerfil();
}
function marcarPerfil() {
  for (const b of document.querySelectorAll('#selector-perfil button')) {
    const on = b.dataset.perfil === perfil; b.classList.toggle('activo', on); b.setAttribute('aria-checked', String(on));
  }
}
function fijarPerfil(id) {
  if (id === perfil) return;
  perfil = id; try { localStorage.setItem('perfil', id); } catch (e) { /* sin almacenamiento */ }
  marcarPerfil();
  if (recorrido) detenerRecorrido();
  if (nav) terminarNavegacion();
  const P = PERFILES[id];
  msgTemporal(id === 'ciega' ? `${P.nombre}: va por la red final siguiendo la guía podotáctil, usa el carné en el semáforo y se apoya en los beacons; el bastón va tanteando la guía.`
    : `${P.nombre}: va por la red final accesible y usa el carné en el semáforo; los beacons no se activan para este perfil.`);
}

function crearBotonRutaManual() {
  const b = document.createElement('button');
  b.id = 'boton-ruta-manual'; b.type = 'button';
  b.title = 'Recorrido manual: elegir partida y destino';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 2a4 4 0 0 0-4 4c0 3 4 7 4 7s4-4 4-7a4 4 0 0 0-4-4zm0 5.5A1.5 1.5 0 1 1 6 4.5a1.5 1.5 0 0 1 0 3zM18 10a4 4 0 0 0-4 4c0 3 4 7 4 7s4-4 4-7a4 4 0 0 0-4-4zm0 5.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM7 15h3a2 2 0 0 1 0 4H8v-1.5h2a.5.5 0 0 0 0-1H7a3.5 3.5 0 0 1 0-7h.5V11H7a2 2 0 0 0 0 4z"/></svg>`;
  b.addEventListener('click', dialogoRutaManual);
  document.body.appendChild(b);
}

function opcionesLugares(sel, incluirNodos) {
  const grupos = [['Servicios', DESTINOS], ['Puertas', PUERTAS]];
  if (incluirNodos && redAlfa) {
    const red = new Set(redAlfa.arcos);
    const nodos = [...new Set(ARCOS.features.filter(f => red.has(f.properties.id)).flatMap(f => [f.properties.desde, f.properties.hasta]))]
      .filter(n => !DESTINOS.includes(n) && !PUERTAS.includes(n)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    grupos.push(['Nodos del grafo final', nodos]);
  }
  for (const [g, lista] of grupos) {
    const og = document.createElement('optgroup'); og.label = g;
    for (const n of lista) { const op = document.createElement('option'); op.value = n; op.textContent = n; og.appendChild(op); }
    sel.appendChild(og);
  }
}

function dialogoRutaManual() {
  if (!redAlfa) return;
  const previo = document.getElementById('dialogo-destino');
  if (previo) previo.remove();
  const fondo = document.createElement('div'); fondo.id = 'dialogo-destino';
  const caja = document.createElement('div'); caja.className = 'caja';
  caja.setAttribute('role', 'dialog'); caja.setAttribute('aria-modal', 'true'); caja.setAttribute('aria-labelledby', 'dlg-titulo');
  const h = document.createElement('h2'); h.id = 'dlg-titulo'; h.textContent = 'Recorrido manual';
  const campo = (texto, incluirNodos, valor) => {
    const l = document.createElement('label'); l.className = 'campo';
    const t = document.createElement('span'); t.textContent = texto;
    const sel = document.createElement('select');
    opcionesLugares(sel, incluirNodos);
    sel.value = valor;
    l.append(t, sel); caja.appendChild(l);
    return sel;
  };
  caja.appendChild(h);
  const sDesde = campo('¿Desde dónde parte?', true, PUERTAS[0]);
  const sHasta = campo('¿A dónde quiere ir?', false, DESTINOS[0]);
  const aviso = document.createElement('div'); aviso.className = 'aviso'; aviso.setAttribute('role', 'alert');
  const fila = document.createElement('div'); fila.className = 'botones';
  const cancelar = document.createElement('button'); cancelar.type = 'button'; cancelar.textContent = 'Cancelar';
  const ir = document.createElement('button'); ir.type = 'button'; ir.className = 'primario'; ir.textContent = 'Ir';
  fila.append(cancelar, ir);
  caja.append(aviso, fila);
  fondo.appendChild(caja);
  document.body.appendChild(fondo);
  sDesde.focus();
  const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', teclas); };
  const teclas = e => { if (e.key === 'Escape') cerrar(); };
  document.addEventListener('keydown', teclas);
  cancelar.addEventListener('click', cerrar);
  ir.addEventListener('click', () => {
    const o = sDesde.value, d = sHasta.value;
    if (o === d) { aviso.textContent = 'El lugar de partida y el destino deben ser distintos.'; return; }
    cerrar(); caminarEntre(o, d);
  });
}

function caminarEntre(o, d) {
  const c = caminoPerfil(o, d);
  if (!c) { msg(`No hay camino de ${o} a ${d}${usaRedFinal() ? ' en el grafo final' : ''}.`); return; }
  if (marcadorPartida) { marcadorPartida.remove(); marcadorPartida = null; }
  const ideal = IDEAL && IDEAL[o] ? IDEAL[o].d[d] : dijkstraPred(o, (u, v, w) => w).d[d];
  arrancarRecorrido({ o, d, c, tramos: tramosDeNodos(c.nodos), ideal });
}

// Ruta por el grafo final desde un punto cualquiera sobre un arco (sp = puntoEnRedFinal) hasta un destino
function rutaDesdePunto(sp, destino) {
  const A = arcoPorPar(), red = redDePerfil();
  const pos = Object.fromEntries(PUNTOS.features.map(f => [f.properties.nombre, f.geometry.coordinates]));
  const { desde, hasta } = sp.f.properties, c = sp.f.geometry.coordinates;
  const d2 = (q, n) => (q[0] - pos[n][0]) ** 2 + (q[1] - pos[n][1]) ** 2;
  const nIni = d2(c[0], desde) <= d2(c[0], hasta) ? desde : hasta;   // nodo en el extremo c[0]
  const nFin = nIni === desde ? hasta : desde;
  const largo = cs => cs.slice(1).reduce((s, q, i) => s + Math.hypot((q[0] - cs[i][0]) * KX_C, (q[1] - cs[i][1]) * KY_C), 0);
  const haciaIni = [sp.p, ...c.slice(0, sp.i + 1).reverse()], haciaFin = [sp.p, ...c.slice(sp.i + 1)];
  const L1 = largo(haciaIni), L2 = largo(haciaFin);
  const enRed = dijkstraPred(destino, (u, v, w) => (!red || red.has(A[claveArco(u, v)].properties.id) ? w : Infinity));
  if (sp.acceso) return rutaConAcceso({ enRed, nIni, nFin, haciaIni, haciaFin, L1, L2, destino });
  const total1 = L1 + (enRed.d[nIni] ?? Infinity), total2 = L2 + (enRed.d[nFin] ?? Infinity);
  if (!Number.isFinite(Math.min(total1, total2))) return null;
  const [nodo, parcial, Lp] = total1 <= total2 ? [nIni, haciaIni, L1] : [nFin, haciaFin, L2];
  const nodos = caminoDe(enRed.pred, destino, nodo).reverse();   // de nodo a destino
  const tramos = [{ id: null, parcial: true, desde: 'punto de partida', hasta: nodo, long: Lp, coords: parcial },
                  ...(nodos.length > 1 ? tramosDeNodos(nodos) : [])];
  const completo = dijkstraPred(destino, (u, v, w) => w);
  const ideal = Math.min(L1 + (completo.d[nIni] ?? Infinity), L2 + (completo.d[nFin] ?? Infinity));
  return { nodo, nodos, tramos, long: Lp + enRed.d[nodo], ideal };
}

// Punto lejos de la red final: Dijkstra por el grafo inicial (todos los caminos del campus) hasta el nodo de entrada e
// de la red final que minimiza  acceso(punto → e) + red final(e → destino). Desde e se siguen solo arcos de la red final.
function rutaConAcceso({ enRed, nIni, nFin, haciaIni, haciaFin, L1, L2, destino }) {
  let mejor = null;
  for (const [n, parcial, Lp] of [[nIni, haciaIni, L1], [nFin, haciaFin, L2]]) {
    const g = dijkstraPred(n, (u, v, w) => w);
    for (const e in enRed.d) {
      if (!(e in g.d)) continue;
      const tot = Lp + g.d[e] + enRed.d[e], acc = Lp + g.d[e];
      // Menor recorrido total; a igualdad (±1 m), la entrada más cercana: se sale antes de los caminos sin equipamiento
      if (!mejor || tot < mejor.tot - 1 || (Math.abs(tot - mejor.tot) <= 1 && acc < mejor.acc)) mejor = { tot, acc, n, parcial, Lp, e, g };
    }
  }
  if (!mejor) return null;
  const { n, parcial, Lp, e, g } = mejor;
  const acceso = caminoDe(g.pred, n, e);                        // n → e por el grafo inicial
  const enFinal = caminoDe(enRed.pred, destino, e).reverse();   // e → destino por la red final
  const tramosAcceso = [{ id: null, parcial: true, acceso: true, desde: 'punto de partida', hasta: n, long: Lp, coords: parcial },
                        ...(acceso.length > 1 ? tramosDeNodos(acceso).map(t => ({ ...t, acceso: true })) : [])];
  const tramos = [...tramosAcceso, ...(enFinal.length > 1 ? tramosDeNodos(enFinal) : [])];
  const largoAcceso = tramosAcceso.reduce((s, t) => s + t.long, 0);
  const completo = dijkstraPred(destino, (u, v, w) => w);
  const ideal = Math.min(L1 + (completo.d[nIni] ?? Infinity), L2 + (completo.d[nFin] ?? Infinity));
  return { nodo: n, entrada: e, largoAcceso, nodos: [...acceso, ...enFinal.slice(1)], tramos, long: mejor.tot, ideal };
}

function caminarDesdePunto(sp, destino) {
  const r = rutaDesdePunto(sp, destino);
  if (!r) { msg(`No hay camino en el grafo final hacia ${destino}.`); return; }
  if (marcadorPartida) { marcadorPartida.remove(); marcadorPartida = null; }
  if (r.entrada) msg(`Tramo de acceso de ${Math.round(r.largoAcceso)} m por un camino del campus hasta ${r.entrada}, donde entra a la red accesible.`);
  arrancarRecorrido({ o: `Punto elegido (cerca de ${r.nodo})`, d: destino,
    c: { nodos: r.nodos, long: r.long }, tramos: r.tramos, ideal: r.ideal, entrada: r.entrada, largoAcceso: r.largoAcceso });
}

// ===== Navegación con GPS real (o simulada) por el grafo final =====
// Requiere abrir el sistema desde https (p. ej. GitHub Pages) para que el navegador permita usar el GPS.
const NAV = {
  DESVIO_MAX: 25,       // m fuera de la ruta antes de recalcular
  AVISO_A: 30,          // m antes de una maniobra para anunciarla
  LLEGADA: 10,          // m al destino para dar por llegado
  SIM_VEL: 1.2 * 5,     // m por segundo en la simulación (5 veces la marcha real)
  SIM_RUIDO: 3          // m de error simulado del GPS
};
let nav = null;

function prepararCapasNav() {
  map.addSource('nav', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'nav-precision', type: 'fill', source: 'nav', filter: ['==', ['get', 'parte'], 'precision'],
    paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.12 } });
  map.addLayer({ id: 'nav-ruta-borde', type: 'line', source: 'nav', filter: ['==', ['get', 'parte'], 'ruta'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 8, 18, 14] } });
  map.addLayer({ id: 'nav-acceso', type: 'line', source: 'nav', filter: ['==', ['get', 'parte'], 'acceso'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#f59e0b', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 18, 8], 'line-dasharray': [1.2, 1] } });
  map.addLayer({ id: 'nav-ruta', type: 'line', source: 'nav', filter: ['==', ['get', 'parte'], 'ruta'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#2563eb', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 9] } });
}

function crearBotonGPS() {
  const b = document.createElement('button');
  b.id = 'boton-gps'; b.type = 'button';
  b.title = 'Navegar con mi ubicación (GPS)';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.9 3A9 9 0 0 0 13 3.1V1h-2v2.1A9 9 0 0 0 3.1 11H1v2h2.1a9 9 0 0 0 7.9 7.9V23h2v-2.1a9 9 0 0 0 7.9-7.9H23v-2h-2.1zM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"/></svg>`;
  b.addEventListener('click', () => (nav ? terminarNavegacion() : dialogoGPS()));
  document.body.appendChild(b);
}

function gpsDisponible() { return !!(navigator.geolocation && window.isSecureContext); }

// Detección de iOS y de navegadores internos de apps (WhatsApp, Instagram, Facebook…), que en iOS bloquean la ubicación
const ES_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const EN_APP = /FBAN|FBAV|Instagram|WhatsApp|Line\/|Twitter|TikTok|Snapchat|; wv\)/i.test(navigator.userAgent);
function mensajeErrorGPS(e) {
  if (e.code === 1) {
    if (ES_IOS) return 'Permiso de ubicación denegado. En iPhone revisa:\n' +
      '1) Ajustes > Privacidad y seguridad > Localización: activada, y "Sitios web de Safari" en "Al usar la app".\n' +
      '2) En Safari, toca "aA" en la barra de direcciones > Configuración del sitio web > Ubicación > Preguntar o Permitir.\n' +
      '3) Si usas Chrome: Ajustes > Chrome > Localización > Al usar la app.\nLuego recarga la página.';
    return 'Permiso de ubicación denegado. Actívalo en la configuración del sitio del navegador y recarga la página.';
  }
  if (e.code === 3) return 'El GPS tarda en responder. Sal a un lugar abierto e inténtalo otra vez.';
  return 'No se pudo obtener tu ubicación. Verifica que la localización del teléfono esté activada.';
}

function dialogoGPS() {
  if (!redAlfa) return;
  const previo = document.getElementById('dialogo-destino');
  if (previo) previo.remove();
  const fondo = document.createElement('div'); fondo.id = 'dialogo-destino';
  const caja = document.createElement('div'); caja.className = 'caja';
  caja.setAttribute('role', 'dialog'); caja.setAttribute('aria-modal', 'true'); caja.setAttribute('aria-labelledby', 'dlg-titulo');
  const h = document.createElement('h2'); h.id = 'dlg-titulo'; h.textContent = 'Navegar con mi ubicación';
  caja.appendChild(h);
  const campo = (texto, el) => { const l = document.createElement('label'); l.className = 'campo';
    const t = document.createElement('span'); t.textContent = texto; l.append(t, el); caja.appendChild(l); return l; };
  const sHasta = document.createElement('select'); opcionesLugares(sHasta, false); sHasta.value = DESTINOS[0];
  campo('¿A dónde quiere ir?', sHasta);
  // Modo: GPS real o simulación
  const modos = document.createElement('div'); modos.className = 'campo'; modos.setAttribute('role', 'radiogroup');
  const tm = document.createElement('span'); tm.textContent = 'Ubicación'; modos.appendChild(tm);
  const radio = (valor, texto, activo, deshab) => { const l = document.createElement('label'); l.className = 'opcion';
    const r = document.createElement('input'); r.type = 'radio'; r.name = 'modo-gps'; r.value = valor; r.checked = activo; r.disabled = deshab;
    const t = document.createElement('span'); t.textContent = texto; l.append(r, t); modos.appendChild(l); return r; };
  const okGPS = gpsDisponible();
  const rReal = radio('real', 'GPS real del dispositivo', okGPS, !okGPS);
  const rSim = radio('sim', 'Simulación (probar sin estar en el campus)', !okGPS, false);
  caja.appendChild(modos);
  const sDesde = document.createElement('select'); opcionesLugares(sDesde, true); sDesde.value = PUERTAS[0];
  const lDesde = campo('Partida simulada', sDesde);
  const vozL = document.createElement('label'); vozL.className = 'opcion';
  const voz = document.createElement('input'); voz.type = 'checkbox'; voz.checked = 'speechSynthesis' in window;
  voz.disabled = !('speechSynthesis' in window);
  const vt = document.createElement('span'); vt.textContent = 'Indicaciones por voz';
  vozL.append(voz, vt); caja.appendChild(vozL);
  const aviso = document.createElement('div'); aviso.className = 'aviso'; aviso.setAttribute('role', 'alert');
  if (!okGPS) aviso.textContent = window.isSecureContext ? 'Este navegador no permite usar el GPS.'
    : 'El GPS real solo funciona si el sistema se abre desde https (por ejemplo, GitHub Pages). Por ahora puedes usar la simulación.';
  else if (ES_IOS && EN_APP) aviso.textContent = 'Estás en el navegador interno de otra app, que en iPhone bloquea la ubicación. Abre este enlace en Safari (menú ⋯ > Abrir en Safari).';
  const fila = document.createElement('div'); fila.className = 'botones';
  const cancelar = document.createElement('button'); cancelar.type = 'button'; cancelar.textContent = 'Cancelar';
  const ir = document.createElement('button'); ir.type = 'button'; ir.className = 'primario'; ir.textContent = 'Iniciar';
  fila.append(cancelar, ir); caja.append(aviso, fila);
  fondo.appendChild(caja); document.body.appendChild(fondo);
  const sync = () => { lDesde.style.display = rSim.checked ? '' : 'none'; };
  rReal.addEventListener('change', sync); rSim.addEventListener('change', sync); sync();
  sHasta.focus();
  const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', teclas); };
  const teclas = e => { if (e.key === 'Escape') cerrar(); };
  document.addEventListener('keydown', teclas);
  cancelar.addEventListener('click', cerrar);
  ir.addEventListener('click', () => {
    if (rSim.checked && sDesde.value === sHasta.value) { aviso.textContent = 'La partida simulada y el destino deben ser distintos.'; return; }
    cerrar();
    iniciarNavegacion({ destino: sHasta.value, simulado: rSim.checked, partida: sDesde.value, voz: voz.checked });
  });
}

// Voz común para la navegación GPS y para el recorrido animado (manual o con la persona arrastrada)
function decir(texto, enCola = false) {
  if (!('speechSynthesis' in window)) return;
  if (!enCola) window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = 'es-ES'; u.rate = 1;
  window.speechSynthesis.speak(u);
}
function hablar(texto) { if (nav && nav.voz) decir(texto); }
// "En 20 metros, gire a la izquierda…" (redondeado a 5 m; si ya está encima, solo la indicación)
function conDistancia(texto, d) {
  const m = Math.round(d / 5) * 5;
  return m >= 10 ? `En ${m} metros, ${texto.charAt(0).toLowerCase()}${texto.slice(1)}` : texto;
}
let vozRecorrido = 'speechSynthesis' in window;   // la preferencia se mantiene entre recorridos
// Durante el recorrido ninguna indicación corta a otra: se encola y la persona avanza más lento mientras se habla
function hablarRecorrido(texto, enCola = false) {
  if (!recorrido || !vozRecorrido) return;
  const ocupado = 'speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
  decir(texto, enCola || ocupado);
}

function iniciarNavegacion({ destino, simulado, partida, voz }) {
  if (recorrido) detenerRecorrido();
  if (nav) terminarNavegacion();
  const el = document.createElement('div'); el.className = 'gps-punto';
  nav = { destino, simulado, voz, ruta: null, fueraDeRuta: 0, avisadas: new Set(), llegado: false,
          marcador: new maplibregl.Marker({ element: el }).setLngLat([0, 0]), primera: true };
  document.getElementById('boton-gps').classList.add('activo');
  crearTarjetaNav();
  for (const id of ['recorrido-pendiente', 'recorrido-borde', 'recorrido-hecho', 'nav-precision', 'nav-acceso', 'nav-ruta-borde', 'nav-ruta'])
    if (map.getLayer(id)) map.moveLayer(id);
  if (simulado) {
    const pos = PUNTOS.features.find(f => f.properties.nombre === partida).geometry.coordinates;
    const c = caminoPerfil(partida, destino);
    if (!c) { textoNav('No hay camino para la simulación.'); return; }
    const tramos = tramosDeNodos(c.nodos), pl = polilinea(tramos);
    nav.sim = { pl, m: 0, timer: null };
    textoNav('Simulación: buscando posición…');
    const paso = () => {
      if (!nav) return;
      const q = puntoAMetros(pl, nav.sim.m);
      const r = () => (Math.random() - 0.5) * 2 * NAV.SIM_RUIDO;
      recibirPosicion({ lng: q[0] + r() / KX_C, lat: q[1] + r() / KY_C, precision: NAV.SIM_RUIDO * 2 });
      nav.sim.m = Math.min(pl.L, nav.sim.m + NAV.SIM_VEL);
      if (nav && !nav.llegado) nav.sim.timer = setTimeout(paso, 1000);
    };
    paso();
    void pos;
  } else {
    textoNav('Buscando tu ubicación… acepta el permiso de ubicación del navegador.');
    // En iOS el permiso se pide de forma más fiable con getCurrentPosition, llamado directamente desde el toque
    // del usuario; una vez concedido se inicia el seguimiento continuo con watchPosition.
    const opciones = { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 };
    const ok = p => recibirPosicion({ lng: p.coords.longitude, lat: p.coords.latitude, precision: p.coords.accuracy });
    const error = e => { if (!nav) return; const [t, ...r] = mensajeErrorGPS(e).split('\n'); textoNav(t, r.join('\n')); };
    navigator.geolocation.getCurrentPosition(p => {
      if (!nav) return;
      ok(p);
      nav.watch = navigator.geolocation.watchPosition(ok, error, { ...opciones, maximumAge: 2000 });
    }, error, opciones);
  }
}

// Polilínea con distancias acumuladas (m) y posición de cada nodo sobre ella
function polilinea(tramos) {
  const pts = [], acum = [], nodos = [];
  let L = 0;
  tramos.forEach(t => {
    t.coords.forEach((q, i) => {
      if (pts.length && i === 0) return;
      if (pts.length) { const p = pts[pts.length - 1]; L += Math.hypot((q[0] - p[0]) * KX_C, (q[1] - p[1]) * KY_C); }
      pts.push(q); acum.push(L);
    });
    nodos.push({ nodo: t.hasta, m: L, tramo: t });
  });
  return { pts, acum, L, nodos, tramos };
}
function puntoAMetros(pl, m) {
  let i = 1;
  while (i < pl.acum.length && pl.acum[i] < m) i++;
  if (i >= pl.acum.length) return pl.pts[pl.pts.length - 1];
  const a = pl.acum[i - 1], b = pl.acum[i], t = b > a ? (m - a) / (b - a) : 0, p0 = pl.pts[i - 1], p1 = pl.pts[i];
  return [p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])];
}
function proyectarEnPolilinea(pl, lng, lat) {   // → { m, d } progreso sobre la ruta y desvío lateral (m)
  const px = lng * KX_C, py = lat * KY_C;
  let mejor = { m: 0, d: Infinity };
  for (let i = 0; i < pl.pts.length - 1; i++) {
    const x1 = pl.pts[i][0] * KX_C, y1 = pl.pts[i][1] * KY_C, x2 = pl.pts[i + 1][0] * KX_C, y2 = pl.pts[i + 1][1] * KY_C;
    const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0;
    const d = Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
    if (d < mejor.d) mejor = { m: pl.acum[i] + t * (pl.acum[i + 1] - pl.acum[i]), d };
  }
  return mejor;
}

// Maniobras: giros en los nodos, cruces peatonales y llegada
function maniobras(pl, destino) {
  const out = [], vec = (m1, m2) => { const a = puntoAMetros(pl, m1), b = puntoAMetros(pl, m2);
    return [(b[0] - a[0]) * KX_C, (b[1] - a[1]) * KY_C]; };
  const A = arcoPorPar();
  pl.nodos.forEach((n, k) => {
    if (k === pl.nodos.length - 1) return;
    const sig = pl.tramos[k + 1];
    const arco = sig.parcial ? null : A[claveArco(sig.desde, sig.hasta)].properties;
    if (arco && arco.tipo === 'cruce') {
      const s = ['A', 'B'].map(g => (filasMatriz[g] || []).find(f => f.sel && (f.nodo === sig.desde || f.nodo === sig.hasta))).find(Boolean);
      const semaf = filasSemaforo.some(f => f.arco === arco.id);
      const ref = referenciaNodo(sig.desde) || referenciaNodo(sig.hasta);
      out.push({ m: n.m, codigo: arco.cruce, texto: semaf
        ? conRef('Cruce peatonal con semáforo', ref) + '. Use el lector con su carné y cruce cuando el semáforo esté en rojo'
        : conRef('Cruce peatonal sin semáforo', ref) + '. Cruce con cuidado' });
      return;
    }
    const [ax, ay] = vec(Math.max(0, n.m - 10), n.m), [bx, by] = vec(n.m, Math.min(pl.L, n.m + 10));
    const ang = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180 / Math.PI;   // + izquierda, − derecha
    if (Math.abs(ang) < 35) return;
    const lado = ang > 0 ? 'izquierda' : 'derecha';
    out.push({ m: n.m, codigo: n.nodo, texto: conRef(Math.abs(ang) < 60 ? `Gire ligeramente a la ${lado}` : `Gire a la ${lado}`, referenciaNodo(n.nodo)) });
  });
  out.push({ m: pl.L, texto: `Llegó a ${destino}`, llegada: true });
  return out;
}

function planificar(lng, lat) {
  const sp = ubicarPunto({ lng, lat });
  if (sp.error !== undefined) return { error: sp.error };
  const r = rutaDesdePunto(sp, nav.destino);
  if (!r) return { error: 'sin camino' };
  const pl = polilinea(r.tramos);
  const man = maniobras(pl, nav.destino);
  if (r.entrada) {   // fin del tramo de acceso: la persona entra a la red accesible
    pl.mEntrada = r.largoAcceso;
    const igual = man.find(x => Math.abs(x.m - pl.mEntrada) <= 1 && !x.llegada);
    if (igual) igual.texto = 'Entra a la red accesible: ' + igual.texto.charAt(0).toLowerCase() + igual.texto.slice(1);
    else { man.push({ m: pl.mEntrada, codigo: r.entrada, texto: conRef('Entra a la red accesible', referenciaNodo(r.entrada)) }); man.sort((a, b) => a.m - b.m); }
  }
  return { pl, man, ideal: r.ideal, entrada: r.entrada, largoAcceso: r.largoAcceso };
}

function circulo(lng, lat, radio) {
  const c = [];
  for (let i = 0; i <= 32; i++) { const a = (i / 32) * 2 * Math.PI;
    c.push([lng + (radio * Math.cos(a)) / KX_C, lat + (radio * Math.sin(a)) / KY_C]); }
  return c;
}

function recibirPosicion({ lng, lat, precision }) {
  if (!nav || nav.llegado) return;
  if (nav.primera) { nav.marcador.addTo(map); nav.primera = false; }
  nav.marcador.setLngLat([lng, lat]);
  // Ruta: se planifica al inicio y se recalcula si la persona se aleja de ella
  let prog = nav.ruta ? proyectarEnPolilinea(nav.ruta.pl, lng, lat) : null;
  if (!nav.ruta || prog.d > NAV.DESVIO_MAX) {
    nav.fueraDeRuta = nav.ruta ? nav.fueraDeRuta + 1 : 2;
    if (nav.fueraDeRuta >= 2) {
      const plan = planificar(lng, lat);
      if (plan.error !== undefined) {
        textoNav(typeof plan.error === 'number' && Number.isFinite(plan.error)
          ? `Estás a ${plan.error.toFixed(0)} m del camino más cercano del campus. Acércate a una vereda (a menos de ${DIST_MAX_ACCESO} m).`
          : 'Estás fuera del área del grafo final. Esta navegación solo funciona dentro de la Ciudad Universitaria.');
        dibujarNav(lng, lat, precision, null);
        return;
      }
      const nueva = !!nav.ruta;
      nav.ruta = plan; nav.avisadas = new Set(); nav.fueraDeRuta = 0;
      prog = proyectarEnPolilinea(plan.pl, lng, lat);
      if (nueva) hablar('Ruta recalculada.');
      else { map.jumpTo({ center: [lng, lat], zoom: 17.5 });
             hablar(`Ruta hacia ${conArticulo(nav.destino)}: ${Math.round(plan.pl.L)} metros.` + (plan.entrada
               ? ` Primero siga ${Math.round(plan.largoAcceso)} metros por el camino del campus hasta la red accesible.` : '')); }
    }
  } else nav.fueraDeRuta = 0;
  if (prog.d > NAV.DESVIO_MAX) {   // fuera de la ruta: se espera una lectura más antes de recalcular
    textoNav('Te estás alejando de la ruta', `Desvío de ${Math.round(prog.d)} m · vuelve a la línea azul o se recalculará la ruta`);
    dibujarNav(lng, lat, precision, nav.ruta.pl, prog.m);
    return;
  }
  const R = nav.ruta, faltan = Math.max(0, R.pl.L - prog.m);
  // Siguiente maniobra y avisos
  const prox = R.man.find(x => x.m > prog.m + 2) || R.man[R.man.length - 1];
  const dist = Math.max(0, prox.m - prog.m);
  if (faltan <= NAV.LLEGADA) {
    nav.llegado = true;
    textoNav(`✓ Llegó a ${nav.destino}`, `Recorrido completado.`);
    hablar(conRef(`Llegó a ${conArticulo(nav.destino)}`, '') + '.');
    if (nav.watch !== undefined) navigator.geolocation.clearWatch(nav.watch);
    if (nav.sim) clearTimeout(nav.sim.timer);
    document.querySelector('#tarjeta-nav button').textContent = '✕ Cerrar';
    dibujarNav(lng, lat, precision, null);
    return;
  }
  const clave = R.man.indexOf(prox);
  if (dist <= NAV.AVISO_A && !nav.avisadas.has(clave)) { nav.avisadas.add(clave); hablar(conDistancia(prox.texto, dist)); }
  const seg = Math.round(faltan / PERFILES[perfil].vel);
  textoNav(dist <= 5 ? prox.texto : `En ${Math.round(dist)} m: ${prox.texto.charAt(0).toLowerCase() + prox.texto.slice(1)}`,
    (R.pl.mEntrada && prog.m < R.pl.mEntrada ? `Tramo de acceso (camino del campus, sin beacons): ${Math.round(R.pl.mEntrada - prog.m)} m hasta la red accesible\n` : '') +
    `Faltan ${Math.round(faltan)} m · ≈ ${Math.floor(seg / 60)} min ${String(seg % 60).padStart(2, '0')} s` +
    (precision ? ` · precisión GPS ±${Math.round(precision)} m` : '') + (nav.simulado ? ' · simulación' : ''));
  dibujarNav(lng, lat, precision, R.pl, prog.m);
  map.easeTo({ center: [lng, lat], duration: 600 });
}

function dibujarNav(lng, lat, precision, pl, m) {
  const f = [];
  if (precision) f.push({ type: 'Feature', properties: { parte: 'precision' }, geometry: { type: 'Polygon', coordinates: [circulo(lng, lat, precision)] } });
  if (pl) {
    const corte = Math.max(m, pl.mEntrada || 0);
    if (pl.mEntrada && m < pl.mEntrada) {   // tramo de acceso por el grafo inicial
      const acc = [puntoAMetros(pl, m)];
      pl.pts.forEach((q, i) => { if (pl.acum[i] > m && pl.acum[i] < pl.mEntrada) acc.push(q); });
      acc.push(puntoAMetros(pl, pl.mEntrada));
      f.push({ type: 'Feature', properties: { parte: 'acceso' }, geometry: { type: 'LineString', coordinates: acc } });
    }
    const resto = [puntoAMetros(pl, corte)];
    pl.pts.forEach((q, i) => { if (pl.acum[i] > corte) resto.push(q); });
    if (resto.length > 1) f.push({ type: 'Feature', properties: { parte: 'ruta' }, geometry: { type: 'LineString', coordinates: resto } });
  }
  map.getSource('nav').setData({ type: 'FeatureCollection', features: f });
}

function crearTarjetaNav() {
  let tj = document.getElementById('tarjeta-nav');
  if (tj) tj.remove();
  tj = document.createElement('div'); tj.id = 'tarjeta-nav';
  tj.setAttribute('role', 'status'); tj.setAttribute('aria-live', 'polite');
  const p = document.createElement('div'); p.className = 'principal';
  const s = document.createElement('div'); s.className = 'secundario';
  const fila = document.createElement('div'); fila.className = 'fila';
  const vl = document.createElement('label');
  const vc = document.createElement('input'); vc.type = 'checkbox'; vc.checked = nav.voz; vc.disabled = !('speechSynthesis' in window);
  vc.addEventListener('change', () => { nav.voz = vc.checked; if (!vc.checked) window.speechSynthesis.cancel(); });
  const vt = document.createElement('span'); vt.textContent = 'Voz';
  vl.append(vc, vt);
  const b = document.createElement('button'); b.type = 'button'; b.textContent = '■ Terminar';
  b.addEventListener('click', terminarNavegacion);
  fila.append(vl, b);
  tj.append(p, s, fila);
  document.body.appendChild(tj);
}
function textoNav(principal, secundario = '') {
  const tj = document.getElementById('tarjeta-nav');
  if (!tj) return;
  tj.querySelector('.principal').textContent = principal;
  tj.querySelector('.secundario').textContent = secundario;
}

function terminarNavegacion() {
  if (!nav) return;
  if (nav.watch !== undefined) navigator.geolocation.clearWatch(nav.watch);
  if (nav.sim) clearTimeout(nav.sim.timer);
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  nav.marcador.remove();
  map.getSource('nav').setData({ type: 'FeatureCollection', features: [] });
  const tj = document.getElementById('tarjeta-nav'); if (tj) tj.remove();
  document.getElementById('boton-gps').classList.remove('activo');
  nav = null;
}

// ===== Vista: solo el grafo final, en un solo color =====
const COLOR_UNICO = '#0f766e';
const CAPAS_VISTA_OCULTAR = ['arcos-vereda', 'arcos-cruce', 'rutas', 'uso-arcos', 'rutas-servicios', 'arbol', 'conex-puertas',
  'red-alfa', 'red-variante', 'clasif-A', 'clasif-B', 'anim-lineas', 'anim-punto'];
// Capas que la vista del grafo final muestra encima de la red: los sensores con su color de riesgo
const CAPAS_VISTA_MOSTRAR = ['sensores', 'sensores-etiqueta', 'podotactil', 'podo-guia', 'podo-alerta', 'podo-alerta-area'];
let vistaUnica = null;   // visibilidad previa de las capas cuando la vista está activa

function agregarVistaUnica() {
  map.addSource('red-final-unica', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'red-final-unica', type: 'line', source: 'red-final-unica',
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: { 'line-color': COLOR_UNICO, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 4, 18, 9] } });
  // La línea del grafo final va por debajo de los anillos (clasificación y sensores) y de los nodos
  const debajo = ['clasif-A', 'clasif-B', 'sensores'].find(id => map.getLayer(id));
  if (debajo) map.moveLayer('red-final-unica', debajo);
}

function actualizarVistaUnica() {
  const src = map.getSource('red-final-unica');
  if (!src || !redAlfa) return;
  const red = new Set(redAlfa.arcos);
  src.setData({ type: 'FeatureCollection', features: ARCOS.features.filter(f => red.has(f.properties.id)) });
  if (vistaUnica) filtrarNodosVista();
}

function filtrarNodosVista() {
  const nodos = [...new Set(ARCOS.features.filter(f => redAlfa.arcos.includes(f.properties.id))
    .flatMap(f => [f.properties.desde, f.properties.hasta]))];
  const f = ['all', FILTRO_INTER, ['in', ['get', 'nombre'], ['literal', nodos]]];
  for (const id of ['puntos-interseccion', 'etiqueta-interseccion']) if (map.getLayer(id)) map.setFilter(id, f);
}

function vistaSoloGrafoFinal(activo) {
  if (activo && !vistaUnica) {
    vistaUnica = {};
    for (const id of CAPAS_VISTA_OCULTAR) if (map.getLayer(id)) {
      vistaUnica[id] = (map.getLayoutProperty && map.getLayoutProperty(id, 'visibility')) || 'visible';
      map.setLayoutProperty(id, 'visibility', 'none');
    }
    for (const id of CAPAS_VISTA_MOSTRAR) if (map.getLayer(id)) {
      vistaUnica[id] = (map.getLayoutProperty && map.getLayoutProperty(id, 'visibility')) || 'visible';
      map.setLayoutProperty(id, 'visibility', 'visible');
    }
    map.setLayoutProperty('red-final-unica', 'visibility', 'visible');
    filtrarNodosVista();
  } else if (!activo && vistaUnica) {
    for (const [id, v] of Object.entries(vistaUnica)) map.setLayoutProperty(id, 'visibility', v);
    map.setLayoutProperty('red-final-unica', 'visibility', 'none');
    vistaUnica = null;
    mostrarSoloNodos(null);
  }
}

function descargarClasificacion() {
  const esc = v => /[",\n;]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  const lineas = [];
  for (const g of ['A', 'B']) {
    const C = CRITERIOS[g];
    lineas.push(`Matriz ${g}`);
    lineas.push(['puesto', 'nodo', 'motivo clasificacion', ...C.map(c => c.nombre), ...C.map(c => c.nombre + ' (puntaje 1–5)'),
                 'S', 'beacon', 'observacion', 'lon', 'lat'].map(esc).join(','));
    for (const f of filasMatriz[g]) {
      const r = filasClasif.find(q => q.nodo === f.nodo);
      lineas.push([f.rank, f.nodo, r.motivo, ...C.map(c => f.x[c.id]), ...C.map(c => f.n[c.id]),
                   f.S.toFixed(2), f.sensor, f.obs, f.lon, f.lat].map(esc).join(','));
    }
    lineas.push('pesos,' + C.map(c => `${c.id}=${c.peso}`).join(','), '');
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + lineas.join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = 'matriz_seleccion_sensores.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

function agregarClasificacion() {
  map.addSource('clasif', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  for (const [g, e] of Object.entries(GRUPOS_CLASIF)) {
    map.addLayer({
      id: 'clasif-' + g, type: 'circle', source: 'clasif',
      filter: ['==', ['get', 'categoria'], g],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 7, 16, 8, 18, 9.5],
        'circle-color': e.color,
        'circle-opacity': 0.2,
        'circle-stroke-color': e.color,
        'circle-stroke-width': 2.5
      }
    });
    map.on('click', 'clasif-' + g, ev => {
      const p = ev.features[0].properties;
      const cont = document.createElement('div');
      const t = document.createElement('strong');
      t.textContent = `${p.nodo} · ${GRUPOS_CLASIF[p.categoria].etiqueta}`;
      const d1 = document.createElement('div');
      d1.textContent = p.motivo;
      const d2 = document.createElement('div');
      d2.textContent = `Grado en la red: ${p.grado_red} · grado en la red final: ${p.grado_en_rutas} · viajes que pasan: ${p.rutas} de ${redAlfa ? redAlfa.viajes.length : 35}`;
      cont.append(t, d1, d2);
      new maplibregl.Popup({ offset: 10 }).setLngLat(ev.lngLat).setDOMContent(cont).addTo(map);
    });
    map.on('mouseenter', 'clasif-' + g, () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'clasif-' + g, () => (map.getCanvas().style.cursor = ''));
  }
  agregarRutasServicios();
  agregarArbol();
  agregarConexionesPuertas();
  agregarRedAlfa();
  agregarVariante();
  agregarSensores();
  agregarSemaforos();
  agregarPodotactil();
  prepararCapasAnimRed();
  prepararCapasRecorrido();
  prepararCapasNav();
  agregarVistaUnica();
  recalcularClasificacion();
  // Cada vez que el mapa termina de cargar mosaicos, se leen calles nuevas y se reclasifica
  map.on('idle', () => { leerLugares(); if (animRed || recorrido) return; if (leerCalles()) recalcularClasificacion(); });
}

// Panel para mostrar/ocultar capas
// Crea una fila con casilla; 'muestra' es la clase CSS del símbolo (punto, linea, relleno, borde)
function agregarInterruptor(panel, texto, muestra, color, capas, n, activo = true) {
  const label = document.createElement('label');
  const chk = document.createElement('input');
  chk.type = 'checkbox'; chk.checked = activo;
  const dot = document.createElement('span');
  dot.className = muestra;
  if (muestra === 'borde') dot.style.borderColor = color; else dot.style.background = color;
  const txt = document.createElement('span');
  txt.textContent = texto;
  label.append(chk, dot, txt);
  if (n != null) {
    const cnt = document.createElement('span');
    cnt.className = 'n'; cnt.textContent = n;
    label.append(cnt);
  }
  chk.addEventListener('change', () => {
    const v = chk.checked ? 'visible' : 'none';
    for (const id of capas) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
  });
  panel.appendChild(label);
  return label;
}

function crearPanelCapas() {
  const panel = document.getElementById('capas');

  // Campus: relleno y borde por separado
  if (map.getLayer('campus-relleno')) {
    const titulo = document.createElement('div');
    titulo.className = 'grupo'; titulo.textContent = 'Campus';
    panel.appendChild(titulo);
    chkFondoCampus = agregarInterruptor(panel, 'Fondo rojo', 'relleno', 'rgba(220, 38, 38, .35)', ['campus-relleno']).querySelector('input');
    agregarInterruptor(panel, 'Borde rojo', 'borde', '#dc2626', ['campus-borde']);
  }

  if (map.getLayer('rutas')) {
    const tituloR = document.createElement('div');
    tituloR.className = 'grupo'; tituloR.textContent = 'Grafo actual';
    panel.appendChild(tituloR);
    agregarInterruptor(panel, 'Puertas → destinos internos', 'linea', COLOR_RUTA, ['rutas'], RUTAS.features.length);
    agregarInterruptor(panel, 'Frecuencia de uso por arco', 'linea', '#1e1b4b', ['uso-arcos'], null, false);
    const info = document.createElement('div');
    info.className = 'info';
    const lTodos = document.createElement('label');
    const cTodos = document.createElement('input');
    cTodos.type = 'checkbox'; cTodos.checked = verTodosNodos;
    const tTodos = document.createElement('span');
    tTodos.textContent = 'Mostrar todos los nodos (también los que no usan las rutas)';
    lTodos.append(cTodos, tTodos);
    cTodos.addEventListener('change', () => { verTodosNodos = cTodos.checked; actualizarRutas(info); });
    panel.appendChild(lTodos);
    const fila = document.createElement('div');
    fila.className = 'botones';
    const bAnim = document.createElement('button');
    bAnim.type = 'button'; bAnim.textContent = '▶ Animar';
    bAnim.addEventListener('click', () => animacion ? detenerAnimacion(info, bAnim) : iniciarAnimacion(info, bAnim));
    fila.append(bAnim);
    const cambiar = (k, v) => { if (animacion) detenerAnimacion(info, bAnim, false); filtroRutas[k] = v;
      map.setLayoutProperty('rutas', 'visibility', 'visible'); actualizarRutas(info); };
    panel.append(
      selector('Puerta', PUERTAS, v => cambiar('puerta', v)),
      selector('Destino', DESTINOS, v => cambiar('destino', v)),
      fila, info
    );
    actualizarRutas(info);
  }

  if (map.getLayer('clasif-A')) {
    const tituloC = document.createElement('div');
    tituloC.className = 'grupo'; tituloC.textContent = 'Clasificación de nodos (red final)';
    panel.appendChild(tituloC);
    for (const [g, e] of Object.entries(GRUPOS_CLASIF)) {
      const fila = agregarInterruptor(panel, e.etiqueta, 'punto', e.color, ['clasif-' + g], 0);
      contadoresClasif[g] = fila.querySelector ? fila.querySelector('.n') : fila.children[fila.children.length - 1];
    }
    const lU = document.createElement('label');
    lU.className = 'sel umbral';
    const tU = document.createElement('span');
    tU.textContent = 'Distancia máx. a la calle (m)';
    const iU = document.createElement('input');
    iU.type = 'number'; iU.min = '5'; iU.max = '40'; iU.step = '1'; iU.value = String(umbralCalle);
    iU.addEventListener('change', () => {
      const v = Number(iU.value);
      if (v >= 5 && v <= 40) { umbralCalle = v; recalcularClasificacion(); } else iU.value = String(umbralCalle);
    });
    lU.append(tU, iU);
    panel.appendChild(lU);
    textoCalles = document.createElement('div');
    textoCalles.className = 'info';
    panel.appendChild(textoCalles);
    const filaB = document.createElement('div');
    filaB.className = 'botones';
    const bCsv = document.createElement('button');
    bCsv.type = 'button'; bCsv.textContent = '⬇ Descargar CSV';
    bCsv.addEventListener('click', descargarClasificacion);
    const bMat = document.createElement('button');
    bMat.type = 'button'; bMat.textContent = '▦ Ver matrices';
    bMat.addEventListener('click', mostrarMatriz);
    filaB.append(bMat, bCsv);

    const tituloS = document.createElement('div');
    tituloS.className = 'grupo'; tituloS.textContent = 'Matriz de beacons (red final)';
    panel.appendChild(tituloS);
    const filaS = agregarInterruptor(panel, 'Beacons (color según riesgo S)', 'punto', '#ef4444', ['sensores', 'sensores-etiqueta'], 0);
    const leyenda = document.createElement('div'); leyenda.className = 'leyenda-riesgo';
    const barra = document.createElement('div'); barra.className = 'barra';
    barra.style.background = `linear-gradient(to right, ${ESCALA_RIESGO.map(([, c]) => c).join(', ')})`;
    const marcas = document.createElement('div'); marcas.className = 'marcas';
    for (const t of ['S 3,0 · menor riesgo', 'S ≥ 4,6 · mayor riesgo']) { const e = document.createElement('span'); e.textContent = t; marcas.appendChild(e); }
    leyenda.append(barra, marcas); panel.appendChild(leyenda);
    contadoresClasif.sensores = filaS.querySelector ? filaS.querySelector('.n') : filaS.children[filaS.children.length - 1];
    const campoNum = (texto, valor, min, max, alCambiar, paso = 1) => {
      const l = document.createElement('label'); l.className = 'sel umbral';
      const t = document.createElement('span'); t.textContent = texto;
      const i = document.createElement('input');
      i.type = 'number'; i.min = String(min); i.max = String(max); i.step = String(paso); i.value = String(valor);
      i.addEventListener('change', () => {
        const v = Number(String(i.value).replace(',', '.'));
        if (v >= min && v <= max) { valor = v; alCambiar(v); recalcularMatriz(); } else i.value = String(valor);
      });
      l.append(t, i); panel.appendChild(l);
    };
    campoNum('Umbral: S mayor que (1–5)', puntajeMinimo.toFixed(1), 1, 5, v => (puntajeMinimo = v), 0.1);
    campoNum('Radio beacons A (m)', RADIO.A, 0, 200, v => (RADIO.A = v));
    campoNum('Radio beacons B (m)', RADIO.B, 0, 200, v => (RADIO.B = v));
    panel.appendChild(filaB);
    panelSemaforos(panel);
    panelPodotactil(panel);
    panelIndicadores(panel);

    const tituloRS = document.createElement('div');
    tituloRS.className = 'grupo'; tituloRS.textContent = 'Rutas más cortas entre servicios (Dijkstra)';
    panel.appendChild(tituloRS);
    agregarInterruptor(panel, 'Servicio ↔ servicio', 'linea', COLOR_SERV, ['rutas-servicios']);
    panel.append(
      selector('Servicio 1', DESTINOS, v => { filtroServ.a = v; actualizarRutasServicios(); }),
      selector('Servicio 2', DESTINOS, v => { filtroServ.b = v; actualizarRutasServicios(); }));
    textoServ = document.createElement('div');
    textoServ.className = 'info';
    panel.appendChild(textoServ);
    actualizarRutasServicios();

    const tituloT = document.createElement('div');
    tituloT.className = 'grupo'; tituloT.textContent = 'Árbol de expansión interno (destinos)';
    panel.appendChild(tituloT);
    agregarInterruptor(panel, 'Une destinos por nodos B', 'linea', COLOR_ARBOL, ['arbol']);
    textoArbol = document.createElement('div');
    textoArbol.className = 'info';
    panel.appendChild(textoArbol);

    const tituloP = document.createElement('div');
    tituloP.className = 'grupo'; tituloP.textContent = 'Conexión de puertas (Dijkstra)';
    panel.appendChild(tituloP);
    agregarInterruptor(panel, 'Puerta → destino más cercano', 'linea', COLOR_PUERTAS, ['conex-puertas']);
    textoPuertas = document.createElement('div');
    textoPuertas.className = 'info';
    panel.appendChild(textoPuertas);
    const lF = document.createElement('label');
    const cF = document.createElement('input');
    cF.type = 'checkbox';
    const tF = document.createElement('span');
    tF.textContent = 'Ver solo la red final (árbol + puertas + tramos α)';
    lF.append(cF, tF);
    cF.addEventListener('change', () => soloRedFinal(cF.checked));
    panel.appendChild(lF);

    const tituloA = document.createElement('div');
    tituloA.className = 'grupo'; tituloA.textContent = 'Red final con rodeo máximo α';
    panel.appendChild(tituloA);
    agregarInterruptor(panel, 'Tramos agregados por α', 'linea', COLOR_ALFA, ['red-alfa']);
    const lA = document.createElement('label'); lA.className = 'sel umbral';
    const tA = document.createElement('span'); tA.textContent = 'Rodeo máximo α (%)';
    const iA = document.createElement('input');
    iA.type = 'number'; iA.min = '0'; iA.max = '100'; iA.step = '1'; iA.value = String(Math.round(alfaRodeo * 100));
    iA.addEventListener('change', () => {
      const v = Number(iA.value);
      if (v >= 0 && v <= 100) { alfaRodeo = v / 100; recalcularRedAlfa(); } else iA.value = String(Math.round(alfaRodeo * 100));
    });
    lA.append(tA, iA); panel.appendChild(lA);
    const lVU = document.createElement('label');
    const cVU = document.createElement('input'); cVU.type = 'checkbox'; chkVistaUnica = cVU;
    const tVU = document.createElement('span'); tVU.textContent = 'Vista: solo el grafo final (un color)';
    const mVU = document.createElement('span'); mVU.className = 'linea'; mVU.style.background = COLOR_UNICO;
    lVU.append(cVU, mVU, tVU);
    cVU.addEventListener('change', () => vistaSoloGrafoFinal(cVU.checked));
    panel.appendChild(lVU);
    textoAlfa = document.createElement('div'); textoAlfa.className = 'info';
    panel.appendChild(textoAlfa);
    const filaA = document.createElement('div'); filaA.className = 'botones';
    const bR = document.createElement('button'); bR.type = 'button'; bR.textContent = '▦ Ver rodeos';
    bR.addEventListener('click', mostrarRodeos);
    const bRc = document.createElement('button'); bRc.type = 'button'; bRc.textContent = '⬇ CSV rodeos';
    bRc.addEventListener('click', descargarRodeos);
    botonAnimRed = document.createElement('button'); botonAnimRed.type = 'button'; botonAnimRed.textContent = '▶ Animar red final';
    botonAnimRed.addEventListener('click', () => (animRed ? detenerAnimRed() : iniciarAnimRed()));
    filaA.append(botonAnimRed, bR, bRc); panel.appendChild(filaA);
    textoAnimRed = document.createElement('div'); textoAnimRed.className = 'info';
    panel.appendChild(textoAnimRed);

    const tituloRec = document.createElement('div');
    tituloRec.className = 'grupo'; tituloRec.textContent = 'Recorrido de una persona (red final)';
    panel.appendChild(tituloRec);
    panel.append(
      selector('Desde', [...PUERTAS, ...DESTINOS], v => { filtroRecorrido.o = v; if (recorrido) detenerRecorrido(); }),
      selector('Hasta', DESTINOS, v => { filtroRecorrido.d = v; if (recorrido) detenerRecorrido(); }));
    const lSeg = document.createElement('label');
    const cSeg = document.createElement('input'); cSeg.type = 'checkbox'; cSeg.checked = seguirPersona;
    const tSeg = document.createElement('span'); tSeg.textContent = 'La cámara sigue a la persona';
    lSeg.append(cSeg, tSeg);
    cSeg.addEventListener('change', () => { seguirPersona = cSeg.checked; });
    panel.appendChild(lSeg);
    const filaRec = document.createElement('div'); filaRec.className = 'botones';
    botonRecorrido = document.createElement('button'); botonRecorrido.type = 'button'; botonRecorrido.textContent = '🚶 Recorrer';
    botonRecorrido.addEventListener('click', () => (recorrido ? detenerRecorrido() : iniciarRecorrido()));
    filaRec.append(botonRecorrido); panel.appendChild(filaRec);
    textoRecorrido = document.createElement('div'); textoRecorrido.className = 'info';
    textoRecorrido.textContent = 'Elige origen y destino (por defecto Puerta 1 → Comedor) y pulsa Recorrer.';
    panel.appendChild(textoRecorrido);
    recalcularRedAlfa();

    const tituloV = document.createElement('div');
    tituloV.className = 'grupo'; tituloV.textContent = 'Variante: puertas → nodo más próximo del árbol';
    panel.appendChild(tituloV);
    agregarInterruptor(panel, 'Enlaces puerta → árbol (punteado)', 'linea', COLOR_VAR, ['red-variante'], null, false);
    textoVar = document.createElement('div'); textoVar.className = 'info';
    panel.appendChild(textoVar);
    const filaV = document.createElement('div'); filaV.className = 'botones';
    const bC = document.createElement('button'); bC.type = 'button'; bC.textContent = '▦ Comparar redes';
    bC.addEventListener('click', mostrarComparacion);
    filaV.append(bC); panel.appendChild(filaV);
    recalcularVariante();
    recalcularClasificacion();
  }

  const tituloG = document.createElement('div');
  tituloG.className = 'grupo'; tituloG.textContent = 'Grafo inicial';
  panel.appendChild(tituloG);
  for (const [tipo, e] of Object.entries(ESTILO_ARCO)) {
    const n = ARCOS.features.filter(f => (f.properties.tipo || 'vereda') === tipo).length;
    agregarInterruptor(panel, e.etiqueta, 'linea', e.color, ['arcos-' + tipo], n);
  }
  for (const [tipo, t] of Object.entries(TIPOS)) {
    const n = PUNTOS.features.filter(f => f.properties.tipo === tipo).length;
    agregarInterruptor(panel, t.etiqueta, 'punto', t.color, ['puntos-' + tipo, 'etiqueta-' + tipo], n);
  }
  quitarSecciones(panel, SECCIONES_FUERA_DE_RED_FINAL, CAPAS_FUERA_DE_RED_FINAL);
  ordenarSecciones(panel, ORDEN_SECCIONES);
  hacerPlegable(panel);
  agregarSelectorModo(panel);
}

// ===== Modo de vista: Predeterminado (vista fija del grafo final) o Manual (edición libre) =====
let chkFondoCampus = null, chkVistaUnica = null, modoActual = null;
function agregarSelectorModo(panel) {
  const caja = document.createElement('div');
  caja.className = 'modo';
  caja.setAttribute('role', 'radiogroup');
  caja.setAttribute('aria-label', 'Modo de vista');
  const tit = document.createElement('div'); tit.className = 'modo-titulo'; tit.textContent = 'Modo de vista';
  caja.appendChild(tit);
  for (const [valor, texto] of [['predeterminado', 'Predeterminado'], ['manual', 'Manual']]) {
    const l = document.createElement('label');
    const r = document.createElement('input');
    r.type = 'radio'; r.name = 'modo-vista'; r.value = valor; r.checked = valor === 'predeterminado';
    r.addEventListener('change', () => { if (r.checked) fijarModo(valor); });
    const t = document.createElement('span'); t.textContent = texto;
    l.append(r, t); caja.appendChild(l);
  }
  const nota = document.createElement('div'); nota.className = 'info modo-nota';
  caja.appendChild(nota);
  // Opción siempre disponible (en ambos modos)
  {   // Nombres de los nodos intermedios (I1, I2… y sensores A20, B8…): se ocultan sin quitar los puntos
    const l = document.createElement('label'); l.className = 'opcion-vista';
    const c = document.createElement('input'); c.type = 'checkbox';
    let ver = true; try { ver = localStorage.getItem('nombresIntermedios') !== 'no'; } catch (e) { /* sin almacenamiento */ }
    c.checked = ver;
    const t = document.createElement('span'); t.textContent = 'Mostrar el nombre de los nodos intermedios (I1, A20, B8…)';
    l.append(c, t); caja.appendChild(l);
    const aplicar = () => { for (const id of ['etiqueta-interseccion', 'sensores-etiqueta']) if (map.getLayer(id)) map.setPaintProperty(id, 'text-opacity', c.checked ? 1 : 0); };
    c.addEventListener('change', () => { aplicar(); try { localStorage.setItem('nombresIntermedios', c.checked ? 'si' : 'no'); } catch (e) { /* sin almacenamiento */ } });
    aplicar();
  }
  {   // Semáforos en funcionamiento (ciclo vehicular en tiempo real con cuenta regresiva)
    const l = document.createElement('label'); l.className = 'opcion-vista sin-linea';
    const c = document.createElement('input'); c.type = 'checkbox'; c.checked = simSem;
    const t = document.createElement('span'); t.textContent = 'Simular semáforos en funcionamiento';
    l.append(c, t); caja.appendChild(l);
    c.addEventListener('change', () => fijarSimSem(c.checked));
    document.body.classList.toggle('sim-sem', simSem);
  }
  panel.prepend(caja);
  fijarModo('predeterminado');
}

function fijarModo(modo) {
  const panel = document.getElementById('capas');
  const caja = panel.querySelector('.modo');
  modoActual = modo;
  const pred = modo === 'predeterminado';
  // Controles: bloqueados en Predeterminado, libres en Manual (el selector de modo siempre queda activo)
  for (const el of panel.querySelectorAll('input, select, button'))
    if (!caja.contains(el)) el.disabled = pred;
  panel.classList.toggle('bloqueado', pred);
  if (pred) {
    if (animRed) detenerAnimRed();
    if (recorrido) detenerRecorrido();
    // Solo el grafo final (un color) con sus nodos: destinos, puertas e intersecciones de la red final
    vistaSoloGrafoFinal(true);
    if (chkVistaUnica) chkVistaUnica.checked = true;
    // Campus sin fondo rojo (el borde se mantiene)
    if (map.getLayer('campus-relleno')) map.setLayoutProperty('campus-relleno', 'visibility', 'none');
    if (chkFondoCampus) chkFondoCampus.checked = false;
  } else {
    vistaSoloGrafoFinal(false);
    if (chkVistaUnica) chkVistaUnica.checked = false;
    if (map.getLayer('campus-relleno')) map.setLayoutProperty('campus-relleno', 'visibility', 'visible');
    if (chkFondoCampus) chkFondoCampus.checked = true;
  }
  caja.querySelector('.modo-nota').textContent = pred
    ? 'Muestra el grafo final con sus nodos, los beacons coloreados por nivel de riesgo y los semáforos según la matriz de cruces, con el campus sin fondo rojo. Cambia a Manual para editar las capas.'
    : 'Edición libre: activa o desactiva cualquier capa y configuración.';
}

// Algoritmos que no forman parte del grafo final: se quitan del panel y sus capas no se muestran.
// (Su cálculo se conserva solo como referencia interna: distancias ideales para el rodeo α.)
const SECCIONES_FUERA_DE_RED_FINAL = ['Rutas más cortas entre servicios', 'Variante: puertas'];
const CAPAS_FUERA_DE_RED_FINAL = ['rutas-servicios', 'red-variante'];
function quitarSecciones(panel, titulos, capas) {
  let quitar = false;
  for (const h of [...panel.children]) {
    if (h.classList && h.classList.contains('grupo')) quitar = titulos.some(t => h.textContent.startsWith(t));
    if (quitar) h.remove();
  }
  for (const id of capas) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
}

// Orden del panel = orden de la metodología: rutas → red interna → red final → sensores sobre la red final
const ORDEN_SECCIONES = ['Campus', 'Grafo inicial', 'Grafo actual', 'Árbol de expansión interno', 'Conexión de puertas', 'Red final con rodeo máximo', 'Clasificación de nodos', 'Matriz de beacons', 'Semáforos inteligentes', 'Guías podotáctiles', 'Indicadores y sensibilidad', 'Recorrido de una persona'];
function ordenarSecciones(panel, orden) {
  const hijos = [...panel.children], secciones = [];
  let actual = null;
  for (const h of hijos) {
    if (h.classList && h.classList.contains('grupo')) { actual = { titulo: h.textContent, nodos: [h] }; secciones.push(actual); }
    else if (actual) actual.nodos.push(h);
  }
  const pos = t => { const i = orden.findIndex(o => t.startsWith(o)); return i < 0 ? orden.length : i; };
  secciones.sort((a, b) => pos(a.titulo) - pos(b.titulo));
  for (const sec of secciones) for (const n of sec.nodos) panel.appendChild(n);
}

// Secciones plegables: clic en el título de un grupo muestra u oculta su contenido
const GRUPOS_ABIERTOS = ['Red final con rodeo máximo α', 'Recorrido de una persona (red final)'];

// Botón de configuración: muestra u oculta el panel de capas
(function () {
  const b = document.getElementById('boton-config'), p = document.getElementById('capas');
  if (!b || !p) return;
  const fijar = abierto => { p.classList.toggle('oculto', !abierto); b.setAttribute('aria-expanded', String(abierto)); };
  b.addEventListener('click', () => fijar(p.classList.contains('oculto')));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !p.classList.contains('oculto')) { fijar(false); b.focus(); } });
})();
function hacerPlegable(panel) {
  const hijos = [...panel.children];
  hijos.forEach((h, i) => {
    if (!h.classList || !h.classList.contains('grupo')) return;
    const contenido = [];
    for (let j = i + 1; j < hijos.length && !(hijos[j].classList && hijos[j].classList.contains('grupo')); j++) contenido.push(hijos[j]);
    const texto = h.textContent;
    const fijar = abierto => {
      h.textContent = (abierto ? '▾ ' : '▸ ') + texto;
      h.setAttribute('aria-expanded', String(abierto));
      for (const c of contenido) c.style.display = abierto ? '' : 'none';
    };
    h.classList.add('plegable');
    h.setAttribute('role', 'button'); h.tabIndex = 0;
    let abierto = GRUPOS_ABIERTOS.includes(texto);
    fijar(abierto);
    const alternar = () => { abierto = !abierto; fijar(abierto); };
    h.addEventListener('click', alternar);
    h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alternar(); } });
  });
}

// ---------- Persona arrastrable (botón circular, esquina superior derecha) ----------
const SVG_PERSONA = `<svg viewBox="0 0 24 24" aria-hidden="true">
  <circle cx="12" cy="4.2" r="2.9" fill="currentColor"/>
  <path d="M9.2 8.3h5.6a2.2 2.2 0 0 1 2.2 2.2v4.8h-1.9V23h-2.3v-6.4h-1.6V23H8.9v-7.7H7v-4.8a2.2 2.2 0 0 1 2.2-2.2z" fill="currentColor"/>
</svg>`;
let marcadorPersona = null;

function nodoMasCercano(lngLat) {
  let mejor = null, dmin = Infinity;
  for (const f of PUNTOS.features) {
    const [x, y] = f.geometry.coordinates;
    const d = Math.hypot((x - lngLat.lng) * KX_P, (y - lngLat.lat) * 110540);
    if (d < dmin) { dmin = d; mejor = f.properties.nombre; }
  }
  return { nombre: mejor, dist: dmin };
}
const KX_P = 111320 * Math.cos(-12.057 * Math.PI / 180);

function colocarPersona(lngLat) {
  if (!marcadorPersona) {
    const el = document.createElement('div');
    el.className = 'persona-marcador';
    el.innerHTML = SVG_PERSONA;
    el.title = 'Arrástrame para moverme';
    marcadorPersona = new maplibregl.Marker({ element: el, draggable: true, anchor: 'bottom' })
      .setLngLat(lngLat).addTo(map);
    marcadorPersona.on('dragend', () => avisarPosicion());
  } else {
    marcadorPersona.setLngLat(lngLat);
  }
  avisarPosicion();
}

function avisarPosicion() {
  const p = marcadorPersona.getLngLat();
  const n = nodoMasCercano(p);
  msg(`Persona en ${p.lat.toFixed(6)}, ${p.lng.toFixed(6)} · nodo más cercano: ${n.nombre} (${n.dist.toFixed(0)} m)`);
}

function crearBotonPersona() {
  const boton = document.createElement('button');
  boton.id = 'boton-persona';
  boton.type = 'button';
  boton.title = 'Arrastra a la persona y suéltala sobre el grafo final';
  boton.setAttribute('aria-label', boton.title);
  boton.innerHTML = SVG_PERSONA;
  document.body.appendChild(boton);

  let fantasma = null;
  const mover = e => { fantasma.style.left = e.clientX + 'px'; fantasma.style.top = e.clientY + 'px'; };
  const soltar = e => {
    window.removeEventListener('pointermove', mover);
    window.removeEventListener('pointerup', soltar);
    fantasma.remove(); fantasma = null;
    boton.classList.remove('arrastrando');
    const r = map.getCanvas().getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return;   // soltado fuera del mapa
    soltarPersona(map.unproject([x, y]));
  };
  boton.addEventListener('pointerdown', e => {
    e.preventDefault();
    boton.classList.add('arrastrando');
    fantasma = document.createElement('div');
    fantasma.className = 'persona-fantasma';
    fantasma.innerHTML = SVG_PERSONA;
    document.body.appendChild(fantasma);
    mover(e);
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
  });
}

// ---------- Carga ----------
// Oculta los íconos de lugares de interés (jardines, tiendas, parqueos, museos…) del mapa base
function ocultarPOIs() {
  for (const capa of map.getStyle().layers) {
    if (capa['source-layer'] === 'poi' || /^poi/.test(capa.id)) {
      map.setLayoutProperty(capa.id, 'visibility', 'none');
    }
  }
}

map.on('zoom', () => escalarFigura());
map.on('load', async () => {
  crearBotonPersona();
  crearSelectorPerfil();
  crearBotonRutaManual();
  crearBotonGPS();
  ocultarPOIs();
  let campusOk = false;
  try {
    msg('Cargando contorno de la Ciudad Universitaria…');
    const campus = await buscarCampus();

    map.addSource('campus', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [campus] }
    });

    map.addLayer({
      id: 'campus-relleno', type: 'fill', source: 'campus',
      paint: { 'fill-color': '#dc2626', 'fill-opacity': 0.15 }
    });
    map.addLayer({
      id: 'campus-borde', type: 'line', source: 'campus',
      paint: { 'line-color': '#dc2626', 'line-width': 3 }
    });

    map.on('click', 'campus-relleno', e => {
      // No abrir el popup del campus si se hizo clic sobre un punto
      const hit = map.queryRenderedFeatures(e.point, {
        layers: Object.keys(TIPOS).map(t => 'puntos-' + t).filter(id => map.getLayer(id))
      });
      if (hit.length) return;
      const t = document.createElement('strong');
      t.textContent = 'Ciudad Universitaria – UNMSM';
      new maplibregl.Popup().setLngLat(e.lngLat).setDOMContent(t).addTo(map);
    });
    map.on('mouseenter', 'campus-relleno', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'campus-relleno', () => (map.getCanvas().style.cursor = ''));

    const [x1, y1, x2, y2] = bboxDe(campus.geometry);
    map.fitBounds([[x1, y1], [x2, y2]], { padding: 60, duration: 0 });
    campusOk = true;
    msg('');
  } catch (err) {
    console.error('Error cargando el campus:', err);
    msg('No se pudo cargar el contorno del campus; se muestran solo los puntos.');
  }

  // Arcos y nodos al final, para quedar por encima del campus (nodos sobre arcos)
  agregarArcos();
  agregarRutas();
  if (typeof RUTAS !== 'undefined') prepararCapasAnimacion();
  agregarClasificacion();
  agregarPuntos();

  if (!campusOk) {
    const c = PUNTOS.features.map(f => f.geometry.coordinates);
    const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
      { padding: 60, duration: 0 });
  }
});