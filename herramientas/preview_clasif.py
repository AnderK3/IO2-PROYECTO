import json, sys, math
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
D = sys.argv[1]
def load(f):
    t = open(f"{D}/{f}", encoding="utf-8").read(); return json.loads(t[t.index("{"):t.rindex("}")+1])
A, P, C = load("arcos.js"), load("puntos.js"), load("clasificacion.js")
fig, ax = plt.subplots(figsize=(12, 11), dpi=110)
for f in A["features"]:
    xs, ys = zip(*f["geometry"]["coordinates"]); cr = f["properties"]["tipo"] == "cruce"
    ax.plot(xs, ys, color="#dc2626" if cr else "#d1d5db", lw=2.5 if cr else 1.4, ls="--" if cr else "-", zorder=1)
col = {"A": "#dc2626", "B1": "#7c3aed", "B2": "#c4b5fd"}
for f in C["features"]:
    p = f["properties"]; x, y = f["geometry"]["coordinates"]
    ax.scatter(x, y, s=60 + 12 * p["rutas"], c=col[p["grupo"]], edgecolors="white", linewidths=1, zorder=3)
    ax.annotate(p["nodo"], (x, y), xytext=(4, 3), textcoords="offset points", fontsize=6.5, zorder=4)
for f in P["features"]:
    p = f["properties"]
    if p["tipo"] == "interseccion": continue
    x, y = f["geometry"]["coordinates"]
    ax.scatter(x, y, s=70, marker="s", c="#16a34a" if p["tipo"] == "od" else "#111827", zorder=2)
    ax.annotate(p["nombre"], (x, y), xytext=(5, -10), textcoords="offset points", fontsize=8, weight="bold", zorder=4)
ax.set_aspect(1 / math.cos(math.radians(-12.057))); ax.set_xticks([]); ax.set_yticks([])
n = {g: sum(1 for f in C["features"] if f["properties"]["grupo"] == g) for g in col}
et = {"A": "borde de cruce usado por rutas", "B1": "bifurcación de rutas", "B2": "bifurcación solo de la red"}
ax.legend(handles=[Line2D([], [], marker="o", ls="", color=col[g], markersize=9, label=f"{g}: {et[g]} ({n[g]})") for g in col]
          + [Line2D([], [], color="#dc2626", ls="--", lw=2, label="Cruce vehicular (C1–C15)")], loc="lower left", fontsize=9)
ax.set_title("Clasificación de nodos candidatos a sensores\n(tamaño del punto = nº de rutas que pasan)", fontsize=12, weight="bold")
plt.tight_layout(); plt.savefig(sys.argv[2])
