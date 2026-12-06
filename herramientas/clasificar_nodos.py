import json, csv, sys, os, collections
D=sys.argv[1]
def load(f, stop=None):
    t=open(os.path.join(D,f),encoding='utf-8').read(); e=t.index(stop) if stop else t.rindex('}')+1
    return json.loads(t[t.index('{'):e])
P=load('puntos.js'); A=load('arcos.js'); R=load('rutas.js',';\nconst PUERTAS')
tipo={f['properties']['nombre']:f['properties']['tipo'] for f in P['features']}
pos={f['properties']['nombre']:f['geometry']['coordinates'] for f in P['features']}
grado=collections.Counter()
for f in A['features']: p=f['properties']; grado[p['desde']]+=1; grado[p['hasta']]+=1
uso=collections.Counter(); grado_r=collections.defaultdict(set)
for f in R['features']:
    n=f['properties']['nodos'].split(' → ')
    for x in n: uso[x]+=1   # incluye extremos (puertas/destinos)
    for u,v in zip(n,n[1:]): grado_r[u].add(v); grado_r[v].add(u)
# A: extremos de arcos de cruce ATRAVESADOS por al menos una ruta óptima
usados=set()
for f in R['features']:
    n=f['properties']['nodos'].split(' → ')
    for u,v in zip(n,n[1:]): usados.add(frozenset((u,v)))
A_nodos={}; cruces_sin_uso=[]
for f in A['features']:
    p=f['properties']
    if p['tipo']=='cruce' and frozenset((p['desde'],p['hasta'])) not in usados:
        cruces_sin_uso.append(p['cruce'])
    if p['tipo']=='cruce' and frozenset((p['desde'],p['hasta'])) in usados:
        for n,otro in ((p['desde'],p['hasta']),(p['hasta'],p['desde'])):
            A_nodos.setdefault(n,[]).append((p['cruce'],otro,p['long_m']))
filas=[]
for n in tipo:
    if n in A_nodos:
        cat='A'
    elif tipo[n]=='interseccion' and grado[n]>=3 and uso[n]>0:
        cat='B'
    else: continue
    if cat=='A': sub='A (borde de cruce usado por rutas)'
    else: sub='B1 (bifurcación de rutas)' if len(grado_r[n])>=3 else 'B2 (bifurcación de la red)'
    filas.append({'categoria':cat,'subgrupo':sub,'nodo':n,'tipo':tipo[n],
      'cruce':' / '.join(sorted({c for c,_,_ in A_nodos.get(n,[])},key=lambda s:int(s[1:]))),
      'borde_opuesto':' / '.join(o for _,o,_ in A_nodos.get(n,[])),
      'grado_red':grado[n],'grado_en_rutas':len(grado_r[n]),'rutas':uso[n],
      'lon':round(pos[n][0],7),'lat':round(pos[n][1],7)})
key=lambda r:(r['categoria'], r['subgrupo'], int(r['cruce'].split(' / ')[0][1:]) if r['cruce'] else 0, -r['rutas'], r['nodo'])
filas.sort(key=key)
with open(sys.argv[2],'w',newline='',encoding='utf-8') as f:
    w=csv.DictWriter(f,fieldnames=list(filas[0])); w.writeheader(); w.writerows(filas)
for c in 'AB':
    sub=[r for r in filas if r['categoria']==c]
    print(f"\n== {c}: {len(sub)} nodos")
    for r in sub: print(r['subgrupo'].split(' ')[0], r['nodo'],r['tipo'],r['cruce'],'<->',r['borde_opuesto'],'| grado',r['grado_red'],'| g_rutas',r['grado_en_rutas'],'| rutas',r['rutas'])
# B excluidas por no estar en rutas
nb=[n for n in tipo if tipo[n]=='interseccion' and grado[n]>=3 and uso[n]==0 and n not in A_nodos]
print('\nGrado>=3 fuera de rutas:',nb)
print('Cruces no atravesados por rutas (excluidos):',sorted(cruces_sin_uso,key=lambda c:int(c[1:])))

# --- Capa para el mapa: clasificacion.js ---
if len(sys.argv) > 3:
    feats = [{"type": "Feature",
              "properties": {k: r[k] for k in ("categoria", "subgrupo", "nodo", "tipo", "cruce", "borde_opuesto",
                                               "grado_red", "grado_en_rutas", "rutas")} | {"grupo": r["subgrupo"].split(" ")[0]},
              "geometry": {"type": "Point", "coordinates": [r["lon"], r["lat"]]}} for r in filas]
    with open(sys.argv[3], "w", encoding="utf-8") as f:
        f.write(f"// Clasificación de nodos para sensores: A = borde de cruce, B = bifurcación interior ({len(feats)} nodos).\n")
        f.write("const CLASIFICACION = " + json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False) + ";\n")
