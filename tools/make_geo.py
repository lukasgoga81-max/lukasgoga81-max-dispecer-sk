# Vytvorí game/js/geo.js z Natural Earth 10m (public domain).
# Použitie: python3 tools/make_geo.py game/js/geo.js <priečinok s ne_10m_*.geojson>/
import json,math,heapq,sys
NE=sys.argv[2] if len(sys.argv)>2 else 'ne/'
C=json.load(open(__import__('os').path.join(__import__('os').path.dirname(__file__),'cities.json')))
BB=(16.55,47.55,22.85,49.75)
def hv(a,b):
    R=6371;r=math.pi/180
    dla=(b[1]-a[1])*r;dlo=(b[0]-a[0])*r
    h=math.sin(dla/2)**2+math.cos(a[1]*r)*math.cos(b[1]*r)*math.sin(dlo/2)**2
    return 2*R*math.asin(math.sqrt(h))
def dp(pts,tol):
    if len(pts)<3: return pts
    a,b=pts[0],pts[-1];mx=-1;ix=0
    for i in range(1,len(pts)-1):
        p=pts[i];dx,dy=b[0]-a[0],b[1]-a[1]
        L=dx*dx+dy*dy
        if L==0: d=math.hypot(p[0]-a[0],p[1]-a[1])
        else:
            t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L))
            d=math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)
        if d>mx: mx=d;ix=i
    if mx>tol: return dp(pts[:ix+1],tol)[:-1]+dp(pts[ix:],tol)
    return [a,b]
R4=lambda p:[round(p[0],4),round(p[1],4)]
def rings(g):
    if g['type']=='Polygon': return [g['coordinates'][0]]
    return [p[0] for p in g['coordinates']]
def clip_poly(ring):
    # Sutherland-Hodgman against bbox
    def clip(pts,inside,inter):
        out=[]
        for i in range(len(pts)):
            cur=pts[i];prv=pts[i-1]
            if inside(cur):
                if not inside(prv): out.append(inter(prv,cur))
                out.append(cur)
            elif inside(prv): out.append(inter(prv,cur))
        return out
    def ix(x0):
        return lambda a,b:(x0,a[1]+(b[1]-a[1])*(x0-a[0])/(b[0]-a[0]))
    def iy(y0):
        return lambda a,b:(a[0]+(b[0]-a[0])*(y0-a[1])/(b[1]-a[1]),y0)
    p=[tuple(q) for q in ring]
    for ins,it in [(lambda q:q[0]>=BB[0],ix(BB[0])),(lambda q:q[0]<=BB[2],ix(BB[2])),(lambda q:q[1]>=BB[1],iy(BB[1])),(lambda q:q[1]<=BB[3],iy(BB[3]))]:
        if not p: break
        p=clip(p,ins,it)
    return p
out={'bbox':BB}
c=json.load(open(NE+'ne_10m_admin_0_countries.geojson'))
NAMES={'SVK':'Slovensko','CZE':'Česko','POL':'Poľsko','HUN':'Maďarsko','AUT':'Rakúsko','UKR':'Ukrajina'}
out['countries']=[]
for f in c['features']:
    a3=f['properties']['ADM0_A3']
    if a3 in NAMES:
        rs=[]
        for r in rings(f['geometry']):
            cr=clip_poly(r)
            if len(cr)>3: rs.append([R4(p) for p in dp(cr,0.004 if a3!='SVK' else 0.0015)])
        out['countries'].append({'id':a3,'n':NAMES[a3],'r':rs})
a=json.load(open(NE+'ne_10m_admin_1_states_provinces.geojson'))
KM={'Bratislavský':('BA','Bratislavský kraj'),'Trnavský':('TT','Trnavský kraj'),'Nitriansky':('NR','Nitriansky kraj'),'Trenciansky':('TN','Trenčiansky kraj'),'Žilinský':('ZA','Žilinský kraj'),'Banskobystrický':('BB','Banskobystrický kraj'),'Prešov':('PO','Prešovský kraj'),'Košický':('KE','Košický kraj')}
out['kraje']=[]
for f in a['features']:
    if f['properties'].get('adm0_a3')=='SVK':
        k,n=KM[f['properties']['name']]
        out['kraje'].append({'id':k,'n':n,'r':[[R4(p) for p in dp(r,0.0015)] for r in rings(f['geometry'])]})
# rivers
NAMES_R={'Danube':'Dunaj','Váh':'Váh','Vah':'Váh','Hron':'Hron','Morava':'Morava','March':'Morava','Nitra':'Nitra','Hornád':'Hornád','Hornad':'Hornád','Ondava':'Ondava','Bodrog':'Bodrog','Ipeľ':'Ipeľ','Ipel':'Ipeľ','Ipoly':'Ipeľ','Laborec':'Laborec','Poprad':'Poprad','Tisza':'Tisa','Slaná':'Slaná','Torysa':'Torysa','Latorica':'Latorica','Kysuca':'Kysuca','Orava':'Orava','Dunajec':'Dunajec','Topľa':'Topľa'}
out['rivers']=[]
for fn in ['ne_10m_rivers_lake_centerlines','ne_10m_rivers_europe']:
    rv=json.load(open(NE+fn+'.geojson'))
    for f in rv['features']:
        g=f['geometry']
        if not g: continue
        ls=g['coordinates'] if g['type']=='MultiLineString' else [g['coordinates']]
        nm=f['properties'].get('name') or ''
        for l in ls:
            seg=[p for p in l if BB[0]<=p[0]<=BB[2] and BB[1]<=p[1]<=BB[3]]
            if len(seg)>2:
                out['rivers'].append({'n':NAMES_R.get(nm,''),'big':1 if nm=='Danube' else 0,'p':[R4(p) for p in dp(seg,0.002)]})
lk=[]
for fn in ['ne_10m_lakes','ne_10m_lakes_europe']:
    for f in json.load(open(NE+fn+'.geojson'))['features']:
        for r in rings(f['geometry']):
            if all(BB[0]<=p[0]<=BB[2] and BB[1]<=p[1]<=BB[3] for p in r) and len(r)>4:
                lk.append([R4(p) for p in dp(r,0.002)])
out['lakes']=lk
# roads + graph
r=json.load(open(NE+'ne_10m_roads.geojson'))
lines=[]
for f in r['features']:
    g=f['geometry'];ls=g['coordinates'] if g['type']=='MultiLineString' else [g['coordinates']]
    pr=f['properties']
    for l in ls:
        if any(BB[0]<=x<=BB[2] and BB[1]<=y<=BB[3] for x,y in l):
            cls=2 if pr['type']=='Major Highway' and pr['expressway']==1 else 1 if pr['type']!='Road' else 0
            lab=pr.get('label') or ''
            lines.append((cls,lab,l))
nodes=[];adj={}
def nid(p,tol):
    best=None
    for i,q in enumerate(nodes):
        d=hv(p,q)
        if d<tol and (best is None or d<best[0]): best=(d,i)
    if best: return best[1]
    nodes.append(tuple(p));return len(nodes)-1
for cls,lab,l in lines:
    prev=None
    for p in l:
        i=nid(p,0.3 if prev is not None else 1.5)
        if prev is not None and prev!=i:
            d=hv(nodes[prev],nodes[i])
            e=(d,cls,lab)
            if i not in adj.get(prev,{}) or adj[prev][i][1]<cls:
                adj.setdefault(prev,{})[i]=e;adj.setdefault(i,{})[prev]=e
        prev=i
for i in [i for i in adj if len(adj[i])==1]:
    best=None
    for j in adj:
        if j==i or j in adj[i]: continue
        d=hv(nodes[i],nodes[j])
        if d<4 and (best is None or d<best[0]): best=(d,j)
    if best:
        e=(best[0],0,'');adj[i][best[1]]=e;adj[best[1]][i]=e
# cities: connector to nearest node (shown as local road), plus manual links for far cities
cityNode={}
for cc in C:
    p=(cc[2],cc[3]);d,j=min((hv(p,nodes[j]),j) for j in list(adj))
    k=len(nodes);nodes.append(p);cityNode[cc[0]]=k
    if d<9:
        e=(d*1.15,0,'');adj.setdefault(k,{})[j]=e;adj.setdefault(j,{})[k]=e
    else: adj.setdefault(k,{})
CI={cc[0]:cc for cc in C}
MAN=[('SE','TT','I/51'),('SE','SI','I/51'),('SE','MA','II/590'),('GA','TT','I/62'),('GA','SA','I/75'),('DS','BA','I/63'),('DS','KN','I/63'),('SA','NR','I/75'),('ST','KN','I/63'),('ST','NZ','I/76'),('LV','NR','I/51'),('LV','ZH','I/65'),('TO','NR','I/64'),('TO','PE','I/64'),('BR','BB','I/66'),('BR','PP','I/66'),('KK','PP','I/67'),('SL','KK','I/77'),('SL','PO','I/68'),('BJ','PO','I/73'),('BJ','SK','I/77'),('SK','VT','I/73'),('SN','PP','II/536'),('SN','KE','I/67'),('RV','KE','I/16'),('RV','RS','I/16'),('VT','PO','I/18'),('VT','HE','I/18'),('TV','KE','I/79'),('TV','MI','I/79'),('HE','MI','I/19'),('DK','RK','I/70'),('PE','PD','I/64'),('ZH','ZV','R1'),('LC','ZV','R2')]
for a_,b_,lab in MAN:
    A,B=CI[a_],CI[b_];d=hv((A[2],A[3]),(B[2],B[3]))*1.18
    ka,kb=cityNode[a_],cityNode[b_]
    if kb not in adj[ka]:
        e=(d,1,lab);adj[ka][kb]=e;adj.setdefault(kb,{})[ka]=e
# compress degree-2 chains into edges with geometry
keep=set(cityNode.values())|{i for i in adj if len(adj[i])!=2}
edges=[];seen=set()
for s in keep:
    for nb in adj[s]:
        if (s,nb) in seen: continue
        path=[s];prev=s;cur=nb;L=adj[s][nb][0];cls=adj[s][nb][1];lab=adj[s][nb][2]
        seen.add((s,nb))
        while cur not in keep:
            path.append(cur)
            nxt=[x for x in adj[cur] if x!=prev]
            if not nxt: break
            n2=nxt[0];L+=adj[cur][n2][0];cls=max(cls,adj[cur][n2][1]);lab=lab or adj[cur][n2][2]
            seen.add((cur,n2));seen.add((n2,cur));prev,cur=cur,n2
        path.append(cur);seen.add((cur,path[-2]))
        edges.append((path,L,cls,lab))
# dedupe reversed
uniq={}
for path,L,cls,lab in edges:
    key=tuple(path) if path[0]<=path[-1] else tuple(reversed(path))
    uniq[key]=(L,cls,lab)
ids={};N=[]
def gid(i):
    if i not in ids: ids[i]=len(N);N.append(R4(nodes[i]))
    return ids[i]
E=[]
for key,(L,cls,lab) in uniq.items():
    pts=[list(nodes[i]) for i in key]
    pts=dp(pts,0.0008)
    E.append([gid(key[0]),gid(key[-1]),round(L,1),cls,lab,[R4(p) for p in pts]])
out['graph']={'n':N,'e':E}
out['cityNode']={k:gid(v) for k,v in cityNode.items()}
out['cities']=C
js='/* Mapové podklady: Natural Earth (public domain), spracované pre Dispečer SK. */\nwindow.GEO='+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';\n'
open(sys.argv[1],'w').write(js)
print('size',len(js),'nodes',len(N),'edges',len(E))
