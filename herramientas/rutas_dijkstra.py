"""Rutas óptimas (Dijkstra) entre nodos externos (puertas) y destinos internos.
Peso de cada arco = distancia en metros (sin penalizaciones).
Uso: python rutas_dijkstra.py carpeta_sistema
Lee puntos.js / arcos.js y escribe:
  rutas.js                 -> capa del mapa
  datos/rutas.csv          -> detalle de cada ruta (camino, metros, cruces)
  datos/matriz_distancias.csv -> matriz puertas × destinos (m)
  datos/uso_nodos.csv      -> nº de rutas que pasan por cada nodo
"""
import sys, json, csv, os
import networkx as nx

DIR = sys.argv[1]

def cargar(nombre):
    t = open(os.path.join(DIR, nombre), encoding="utf-8").read()
    return json.loads(t[t.index("{"):t.rindex("}") + 1])

P, A = cargar("puntos.js"), cargar("arcos.js")
puertas = [f["properties"]["nombre"] for f in P["features"] if f["properties"]["tipo"] == "puerta"]
destinos = [f["properties"]["nombre"] for f in P["features"] if f["properties"]["tipo"] == "od"]
POS = {f["properties"]["nombre"]: f["geometry"]["coordinates"] for f in P["features"]}

# Grafo no dirigido, peso = distancia (m)
G = nx.Graph()
for f in A["features"]:
    p = f["properties"]; u, v = p["desde"], p["hasta"]
    if G.has_edge(u, v) and G[u][v]["long_m"] <= p["long_m"]: continue
    G.add_edge(u, v, long_m=p["long_m"], tipo=p.get("tipo", "vereda"), coords=f["geometry"]["coordinates"])

def d2(a, b): return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2

def geometria(camino):
    coords = []
    for u, v in zip(camino, camino[1:]):
        c = G[u][v]["coords"]
        ref = coords[-1] if coords else POS.get(u)
        if ref is not None and d2(c[-1], ref) < d2(c[0], ref): c = c[::-1]
        coords += c if not coords else c[1:]
    return coords

features, filas, uso, matriz = [], [], {}, {}
for o in puertas:
    for d in destinos:
        L, camino = nx.single_source_dijkstra(G, o, d, weight="long_m")
        ncr = sum(1 for u, v in zip(camino, camino[1:]) if G[u][v]["tipo"] == "cruce")
        for n in camino[1:-1]: uso[n] = uso.get(n, 0) + 1
        matriz[(o, d)] = L
        features.append({"type": "Feature",
            "properties": {"origen": o, "destino": d, "long_m": round(L, 1), "cruces": ncr,
                           "nodos": " → ".join(camino)},
            "geometry": {"type": "LineString", "coordinates": geometria(camino)}})
        filas.append([o, d, round(L, 1), ncr, len(camino) - 1, " > ".join(camino)])

# nº de rutas que usan cada arco (por id de arco)
uso_par = {}
for ft in features:
    n = ft["properties"]["nodos"].split(" → ")
    for u, v in zip(n, n[1:]): uso_par[frozenset((u, v))] = uso_par.get(frozenset((u, v)), 0) + 1
uso_arcos = {f["properties"]["id"]: uso_par.get(frozenset((f["properties"]["desde"], f["properties"]["hasta"])), 0)
             for f in A["features"]}

with open(os.path.join(DIR, "rutas.js"), "w", encoding="utf-8") as f:
    f.write(f"// Rutas óptimas (Dijkstra, peso = distancia) puertas × destinos internos: {len(features)} rutas.\n")
    f.write("const RUTAS = " + json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False) + ";\n")
    f.write("const PUERTAS = " + json.dumps(puertas, ensure_ascii=False) + ";\n")
    f.write("const DESTINOS = " + json.dumps(destinos, ensure_ascii=False) + ";\n")
    f.write("const USO_ARCOS = " + json.dumps(uso_arcos, ensure_ascii=False) + ";\n")

os.makedirs(os.path.join(DIR, "datos"), exist_ok=True)
with open(os.path.join(DIR, "datos", "rutas.csv"), "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(["puerta", "destino", "distancia_m", "cruces", "n_arcos", "camino"]); w.writerows(filas)
with open(os.path.join(DIR, "datos", "matriz_distancias.csv"), "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(["puerta \\ destino"] + destinos)
    for o in puertas: w.writerow([o] + [round(matriz[(o, d)], 1) for d in destinos])
with open(os.path.join(DIR, "datos", "uso_nodos.csv"), "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(["nodo", "rutas"])
    for n, k in sorted(uso.items(), key=lambda x: -x[1]): w.writerow([n, k])

print(f"{len(puertas)} puertas × {len(destinos)} destinos = {len(features)} rutas")
print("Matriz (m):"); print("".ljust(10) + "".join(d[:10].rjust(12) for d in destinos))
for o in puertas: print(o.ljust(10) + "".join(f"{matriz[(o, d)]:12.0f}" for d in destinos))
mejor = {d: min(puertas, key=lambda o: matriz[(o, d)]) for d in destinos}
print("Puerta más cercana a cada destino:", {d: f"{o} ({matriz[(o, d)]:.0f} m)" for d, o in mejor.items()})
print("Top nodos:", sorted(uso.items(), key=lambda x: -x[1])[:8])
