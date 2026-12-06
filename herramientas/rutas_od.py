"""Rutas más cortas (Dijkstra, por longitud) entre todos los nodos O/D.
Uso: python rutas_od.py carpeta_sistema
Lee datos/arcos.csv y datos/nodos.csv (o arcos.csv/nodos.csv en la carpeta) y escribe:
  rutas.js                 -> datos para el mapa
  datos/rutas_od.csv       -> una fila por par O/D
  datos/matriz_dist_od.csv -> matriz de distancias (m)
  datos/uso_arcos.csv      -> cuántas rutas óptimas usan cada arco
"""
import csv, json, sys, os, itertools
import networkx as nx

base = sys.argv[1]
def ruta(nombre):
    p = os.path.join(base, "datos", nombre)
    return p if os.path.exists(p) else os.path.join(base, nombre)

nodos = list(csv.DictReader(open(ruta("nodos.csv"), encoding="utf-8")))
arcos = list(csv.DictReader(open(ruta("arcos.csv"), encoding="utf-8")))

G = nx.Graph()
for a in arcos:
    G.add_edge(a["desde"], a["hasta"], weight=float(a["long_m"]), id=a["id"])

orden = {"puerta": 0, "od": 1}
OD = sorted([n["nombre"] for n in nodos if n["tipo"] in orden],
            key=lambda x: (orden[next(n["tipo"] for n in nodos if n["nombre"] == x)], x))

pares, uso = {}, {a["id"]: 0 for a in arcos}
filas = []
for o, d in itertools.combinations(OD, 2):
    L, camino = nx.single_source_dijkstra(G, o, d, weight="weight")
    ids = [G[u][v]["id"] for u, v in zip(camino, camino[1:])]
    for i in ids: uso[i] += 1
    visibles = [n for n in camino if not n.startswith("SIN NOMBRE")]
    pares[f"{o}|{d}"] = {"long_m": round(L, 1), "nodos": visibles, "arcos": ids}
    filas.append([o, d, round(L, 1), len(ids), " > ".join(visibles)])

os.makedirs(os.path.join(base, "datos"), exist_ok=True)
with open(os.path.join(base, "datos", "rutas_od.csv"), "w", encoding="utf-8", newline="") as f:
    w = csv.writer(f); w.writerow(["origen", "destino", "long_m", "n_arcos", "recorrido"]); w.writerows(filas)
with open(os.path.join(base, "datos", "matriz_dist_od.csv"), "w", encoding="utf-8", newline="") as f:
    w = csv.writer(f); w.writerow([""] + OD)
    for o in OD:
        w.writerow([o] + [0 if o == d else pares.get(f"{o}|{d}", pares.get(f"{d}|{o}"))["long_m"] for d in OD])
with open(os.path.join(base, "datos", "uso_arcos.csv"), "w", encoding="utf-8", newline="") as f:
    w = csv.writer(f); w.writerow(["id", "desde", "hasta", "long_m", "rutas_que_lo_usan"])
    for a in sorted(arcos, key=lambda a: -uso[a["id"]]):
        w.writerow([a["id"], a["desde"], a["hasta"], a["long_m"], uso[a["id"]]])

with open(os.path.join(base, "rutas.js"), "w", encoding="utf-8") as f:
    f.write(f"// Rutas más cortas (Dijkstra por longitud) entre {len(OD)} nodos O/D: {len(pares)} pares.\n")
    f.write("const RUTAS = " + json.dumps({"od": OD, "pares": pares, "uso": uso, "total": len(pares)},
                                          ensure_ascii=False) + ";\n")

print(len(OD), "O/D,", len(pares), "pares")
top = sorted(uso.items(), key=lambda x: -x[1])[:8]
amap = {a["id"]: a for a in arcos}
for i, u in top: print(f"  {i} {amap[i]['desde']}–{amap[i]['hasta']}: {u} rutas")
print("sin uso:", sum(1 for u in uso.values() if u == 0), "arcos")
