"""Convierte Coordenadas.kml en puntos.js (nodos) y arcos.js (arcos del grafo).
Uso: python kml2grafo.py entrada.kml carpeta_salida
"""
import sys, json, math, re
import xml.etree.ElementTree as ET

KML, OUT = sys.argv[1], sys.argv[2]
NS = {"k": "http://www.opengis.net/kml/2.2"}
TOL = 4.0  # metros: tolerancia para unir el extremo de una línea a un nodo

def hav(a, b):
    R = 6371000.0
    la1, la2 = math.radians(a[1]), math.radians(b[1])
    dla = la2 - la1; dlo = math.radians(b[0] - a[0])
    h = math.sin(dla/2)**2 + math.cos(la1)*math.cos(la2)*math.sin(dlo/2)**2
    return 2*R*math.asin(math.sqrt(h))

def tipo_de(nombre):
    n = nombre.strip().upper()
    if n.startswith("PUERTA"): return "puerta"
    if re.fullmatch(r"I\d+[A-Z]?", n): return "interseccion"
    return "od"  # destinos: Clínica, Biblioteca, Comedor, Gimnasio, Bienestar…

def bonito(nombre):
    n = nombre.strip()
    if re.fullmatch(r"I\d+[a-zA-Z]?", n): return n.upper()
    fix = {"GYMNASIO": "Gimnasio", "CLINICA": "Clínica"}
    if n.upper() in fix: return fix[n.upper()]
    return n.title().replace(" De ", " de ")

root = ET.parse(KML).getroot()
nodos, lineas = [], []
for pm in root.iter("{http://www.opengis.net/kml/2.2}Placemark"):
    nombre = (pm.findtext("k:name", default="", namespaces=NS) or "").strip()
    pt = pm.find(".//k:Point/k:coordinates", NS)
    ls = pm.find(".//k:LineString/k:coordinates", NS)
    if pt is not None:
        lon, lat, *alt = [float(v) for v in pt.text.strip().split(",")]
        nodos.append({"nombre": bonito(nombre), "tipo": tipo_de(nombre), "lon": lon, "lat": lat,
                      "alt": round(alt[0], 1) if alt else None})
    elif ls is not None:
        coords = [tuple(float(v) for v in c.split(",")[:2]) for c in ls.text.split()]
        # elimina puntos duplicados consecutivos
        limpio = [coords[0]] + [c for p, c in zip(coords, coords[1:]) if hav(p, c) > 0.05]
        nu = nombre.upper()
        # Cruces vehiculares: líneas nombradas C1, C2… o "CRUCE"
        es_c = re.fullmatch(r"C\d+", nu) is not None
        tipo_arco = "cruce" if (es_c or "CRUCE" in nu) else "vereda"
        if len(limpio) >= 2: lineas.append((limpio, tipo_arco, nombre.strip() if tipo_arco != "vereda" else ""))

# IDs: puertas, destinos, luego intersecciones en orden numérico
orden = {"puerta": 0, "od": 1, "interseccion": 2}
def clave(n):
    m = re.search(r"\d+", n["nombre"]); return (orden[n["tipo"]], int(m.group()) if m else 0, n["nombre"])
nodos.sort(key=clave)
for i, n in enumerate(nodos, 1): n["id"] = i

# --- Proyección plana local (metros) ---
LAT0 = -12.057
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110540
def xy(p): return (p[0]*KX, p[1]*KY)

def proyectar(p, coords):
    """Distancia mínima de p a la polilínea y posición (m desde el inicio)."""
    P = xy(p); best = (1e9, 0.0, 0, 0.0); acc = 0.0
    for i, (u, v) in enumerate(zip(coords, coords[1:])):
        A, B = xy(u), xy(v); dx, dy = B[0]-A[0], B[1]-A[1]; L = math.hypot(dx, dy)
        t = 0 if L == 0 else max(0, min(1, ((P[0]-A[0])*dx+(P[1]-A[1])*dy)/(L*L)))
        d = math.hypot(P[0]-(A[0]+t*dx), P[1]-(A[1]+t*dy))
        if d < best[0]: best = (d, acc + t*L, i, t)
        acc += L
    return best, acc

def cortar(lineas, puntos):
    """Corta cada línea en los nodos que caen en su interior (no en sus extremos)."""
    out = []
    for coords in lineas:
        cortes = []
        for n in puntos:
            (d, pos, i, t), L = proyectar((n["lon"], n["lat"]), coords)
            if d <= TOL and TOL < pos < L - TOL: cortes.append((pos, i, t, n))
        if not cortes: out.append(coords); continue
        cortes.sort(key=lambda c: c[0])
        actual = [coords[0]]; seg = 0
        for pos, i, t, n in cortes:
            while seg < i: seg += 1; actual.append(coords[seg])
            q = (n["lon"], n["lat"]); actual.append(q); out.append(actual); actual = [q]
        for c in coords[seg+1:]: actual.append(c)
        out.append(actual)
    return [c for c in out if sum(hav(a, b) for a, b in zip(c, c[1:])) > 0.5]

pendientes = []
TOL_OD = 8.0  # metros: los marcadores de destino/puerta suelen ir sobre el edificio, algo más lejos de la línea
def nodo_cercano(p):
    mejor, dmin = None, 1e9
    for n in nodos + pendientes:
        d = hav(p, (n["lon"], n["lat"]))
        tol = TOL_OD if n["tipo"] in ("od", "puerta") else TOL
        if d <= tol and d < dmin: mejor, dmin = n, d
    return (mejor, dmin) if mejor else (None, dmin)

def asignar(p, crear=True):
    n, _ = nodo_cercano(p)
    if n or not crear: return n
    nuevo = {"id": len(nodos) + len(pendientes) + 1, "nombre": f"SIN NOMBRE {len(pendientes)+1}",
             "tipo": "pendiente", "lon": p[0], "lat": p[1], "alt": None}
    pendientes.append(nuevo); return nuevo

def cortar_t(lineas, puntos):
    out = []
    for coords, t, et in lineas: out += [(c, t, et) for c in cortar([coords], puntos)]
    return out

lineas = cortar_t(lineas, nodos)                     # 1) cortar en nodos con nombre
for c, _, _ in lineas: asignar(c[0]); asignar(c[-1])    # 2) extremos sin nodo -> pendientes
lineas = cortar_t(lineas, pendientes)                # 3) uniones en T: cortar en pendientes

arcos = []
for coords, tipo_arco, etq in lineas:
    a, b = asignar(coords[0], False), asignar(coords[-1], False)
    if a is None or b is None or a is b: continue
    coords = [(a["lon"], a["lat"])] + coords[1:-1] + [(b["lon"], b["lat"])]   # ajusta extremos al nodo
    L = sum(hav(p, q) for p, q in zip(coords, coords[1:]))
    arcos.append({"desde": a["nombre"], "hasta": b["nombre"], "long_m": round(L, 1), "coords": coords, "tipo": tipo_arco, "etq": etq})

# Si entre el mismo par de nodos hay un cruce y una vereda (la vereda pasaba por encima del cruce),
# se conserva solo el cruce; entre arcos del mismo tipo se conserva el más corto.
PRIO = {"cruce": 0, "vereda": 1}
mejor = {}
for a in arcos:
    k = frozenset((a["desde"], a["hasta"]))
    if k not in mejor or (PRIO[a["tipo"]], a["long_m"]) < (PRIO[mejor[k]["tipo"]], mejor[k]["long_m"]):
        mejor[k] = a
descartados = len(arcos) - len(mejor)
arcos = list(mejor.values())

# --- Diagnóstico ---
todos = nodos + pendientes
grado = {n["nombre"]: 0 for n in todos}
for a in arcos: grado[a["desde"]] += 1; grado[a["hasta"]] += 1

def dist_punto_segmento(p, a, b):
    # aproximación plana local (suficiente a escala de campus)
    kx = 111320 * math.cos(math.radians(p[1])); ky = 110540
    px, py = p[0]*kx, p[1]*ky; ax, ay = a[0]*kx, a[1]*ky; bx, by = b[0]*kx, b[1]*ky
    dx, dy = bx-ax, by-ay; L2 = dx*dx+dy*dy
    t = 0 if L2 == 0 else max(0, min(1, ((px-ax)*dx+(py-ay)*dy)/L2))
    return math.hypot(px-(ax+t*dx), py-(ay+t*dy))

def sobre_linea(n):
    """¿El nodo cae en medio de algún arco (sin ser su extremo)?"""
    p = (n["lon"], n["lat"])
    for a in arcos:
        if n["nombre"] in (a["desde"], a["hasta"]): continue
        if min(dist_punto_segmento(p, u, v) for u, v in zip(a["coords"], a["coords"][1:])) < TOL:
            return f'{a["desde"]}–{a["hasta"]}'
    return None

# Un cruce C# cortado por un nodo intermedio: solo la parte sobre la calzada es cruce. Si una de sus partes llega a una
# puerta (la explanada de ingreso), esa parte es vereda: el cruce real termina en el nodo del borde de la pista.
tipo_n = {n["nombre"]: n["tipo"] for n in todos}
partes = {}
for a in arcos:
    if a["tipo"] == "cruce" and a.get("etq"): partes.setdefault(a["etq"], []).append(a)
for etq, lista in partes.items():
    if len(lista) < 2: continue
    for a in lista:
        if "puerta" in (tipo_n.get(a["desde"]), tipo_n.get(a["hasta"])):
            a["tipo"] = "vereda"; a["etq"] = ""

# Componentes conexas
adj = {n["nombre"]: set() for n in todos}
for a in arcos: adj[a["desde"]].add(a["hasta"]); adj[a["hasta"]].add(a["desde"])
vistos, comps = set(), []
for n in adj:
    if n in vistos or not adj[n]: continue
    pila, comp = [n], []
    while pila:
        x = pila.pop()
        if x in vistos: continue
        vistos.add(x); comp.append(x); pila.extend(adj[x] - vistos)
    comps.append(comp)
comps.sort(key=len, reverse=True)

diag = {"duplicados_descartados": descartados, "nodos": len(nodos), "pendientes": len(pendientes), "arcos": len(arcos),
        "long_total_m": round(sum(a["long_m"] for a in arcos)),
        "componentes": [sorted(c) for c in comps], "aislados": [], "en_medio_de_arco": [],
        "extremos_sin_nodo": [], "grado2": []}
for n in todos:
    g = grado[n["nombre"]]
    n["grado"] = g
    if g == 0:
        diag["aislados"].append(n["nombre"])
        s = sobre_linea(n)
        if s: diag["en_medio_de_arco"].append([n["nombre"], s])
    if n["tipo"] == "pendiente":
        s = sobre_linea(n)
        diag["extremos_sin_nodo"].append([n["nombre"], g, s])
    if g == 2 and n["tipo"] == "interseccion": diag["grado2"].append(n["nombre"])

# --- Salidas ---
def feat_nodo(n):
    return {"type": "Feature", "id": n["id"],
            "properties": {"id": n["id"], "nombre": n["nombre"], "tipo": n["tipo"], "alt": n["alt"], "grado": n["grado"]},
            "geometry": {"type": "Point", "coordinates": [round(n["lon"], 7), round(n["lat"], 7)]}}

def feat_arco(i, a):
    return {"type": "Feature", "id": i,
            "properties": {"id": f"A{i:02d}", "desde": a["desde"], "hasta": a["hasta"], "long_m": a["long_m"], "tipo": a["tipo"], "cruce": a.get("etq", "")},
            "geometry": {"type": "LineString", "coordinates": [[round(x, 7), round(y, 7)] for x, y in a["coords"]]}}

# En el mapa solo se muestran nodos con nombre; las uniones sin nombre quedan en nodos.csv
P = {"type": "FeatureCollection", "features": [feat_nodo(n) for n in nodos]}
A = {"type": "FeatureCollection", "features": [feat_arco(i, a) for i, a in enumerate(arcos, 1)]}
with open(f"{OUT}/puntos.js", "w", encoding="utf-8") as f:
    f.write(f"// Generado desde Coordenadas.kml ({len(nodos)} nodos). Tipos: puerta, od, interseccion.\n")
    f.write("const PUNTOS = " + json.dumps(P, ensure_ascii=False).replace('{"type": "Feature"', '\n{"type": "Feature"') + ";\n")
with open(f"{OUT}/arcos.js", "w", encoding="utf-8") as f:
    f.write(f"// Generado desde Coordenadas.kml ({len(arcos)} arcos). tipos: vereda | cruce.\n")
    f.write("const ARCOS = " + json.dumps(A, ensure_ascii=False).replace('{"type": "Feature"', '\n{"type": "Feature"') + ";\n")
# tabla CSV de arcos (para NetworkX / Excel)
with open(f"{OUT}/arcos.csv", "w", encoding="utf-8") as f:
    f.write("id,desde,hasta,long_m,tipo\n")
    for i, a in enumerate(arcos, 1): f.write(f"A{i:02d},{a['desde']},{a['hasta']},{a['long_m']},{a['tipo']}\n")
with open(f"{OUT}/nodos.csv", "w", encoding="utf-8") as f:
    f.write("id,nombre,tipo,lon,lat,alt,grado\n")
    for n in todos: f.write(f"{n['id']},{n['nombre']},{n['tipo']},{n['lon']:.7f},{n['lat']:.7f},{n['alt']},{n['grado']}\n")
print(json.dumps(diag, ensure_ascii=False, indent=1))
