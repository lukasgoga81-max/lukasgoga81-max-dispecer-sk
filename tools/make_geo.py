# Vytvorí game/js/geo.js z Natural Earth 10m (public domain).
# Použitie: python3 tools/make_geo.py game/js/geo.js <priečinok s ne_10m_*.geojson>/
import json,math,heapq,sys
NE=sys.argv[2] if len(sys.argv)>2 else 'ne/'
C=json.load(open(__import__('os').path.join(__import__('os').path.dirname(__file__),'cities.json')))
BB=(8.4,45.7,23.3,52.8)
BSK=(16.55,47.55,22.85,49.75)
insk=lambda p,m=0:BSK[0]-m<=p[0]<=BSK[2]+m and BSK[1]-m<=p[1]<=BSK[3]+m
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
NAMES={'SVK':'Slovensko','CZE':'Česko','POL':'Poľsko','HUN':'Maďarsko','AUT':'Rakúsko','UKR':'Ukrajina','DEU':'Nemecko','SVN':'Slovinsko','HRV':'Chorvátsko','ROU':'Rumunsko','CHE':'Švajčiarsko','ITA':'Taliansko','SRB':'Srbsko','BLR':'Bielorusko','LIE':'Lichtenštajnsko','BIH':'Bosna a Hercegovina','FRA':'Francúzsko','LTU':'Litva','RUS':'Rusko'}
CODE={'SVK':'SK','CZE':'CZ','POL':'PL','HUN':'HU','AUT':'AT','DEU':'DE','SVN':'SI','HRV':'HR','ROU':'RO','UKR':'UA','CHE':'CH','ITA':'IT','SRB':'RS','BLR':'BY'}
out['countries']=[];POLYS=[]
for f in c['features']:
    a3=f['properties']['ADM0_A3']
    rs=[]
    for r in rings(f['geometry']):
        xs=[p[0] for p in r];ys=[p[1] for p in r]
        if max(xs)<BB[0] or min(xs)>BB[2] or max(ys)<BB[1] or min(ys)>BB[3]: continue
        POLYS.append((CODE.get(a3,a3),(min(xs),min(ys),max(xs),max(ys)),r))
        cr=clip_poly(r)
        if len(cr)>3:
            q=dp(cr,0.0015 if a3=='SVK' else 0.006)
            if len(q)>3: rs.append([R4(p) for p in q])
    if rs: out['countries'].append({'id':a3,'n':NAMES.get(a3,f['properties'].get('NAME','')),'r':rs})
def pip(pt,r):
    x,y=pt;ins=False;j=len(r)-1
    for i in range(len(r)):
        xi,yi=r[i][0],r[i][1];xj,yj=r[j][0],r[j][1]
        if (yi>y)!=(yj>y) and x<(xj-xi)*(y-yi)/((yj-yi) or 1e-12)+xi: ins=not ins
        j=i
    return ins
def country(pt):
    for code,bb,r in POLYS:
        if bb[0]<=pt[0]<=bb[2] and bb[1]<=pt[1]<=bb[3] and pip(pt,r): return code
    return ''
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
BIGR={'Danube','Elbe','Vltava','Oder','Vistula','Tisza','Rhine','Main','Inn','Drava','Sava','Mur','Morava','Váh','Vah','Labe','Odra','Wisla','Dunaj','Mura','Raba','Rába','Saale','Isar','Lech','Warta','Bug','San','Hron'}
for fn in ['ne_10m_rivers_lake_centerlines','ne_10m_rivers_europe']:
    rv=json.load(open(NE+fn+'.geojson'))
    for f in rv['features']:
        g=f['geometry']
        if not g: continue
        ls=g['coordinates'] if g['type']=='MultiLineString' else [g['coordinates']]
        nm=f['properties'].get('name') or ''
        big=nm in BIGR
        for l in ls:
            seg=[p for p in l if (BB[0]<=p[0]<=BB[2] and BB[1]<=p[1]<=BB[3]) if big] if big else [p for p in l if insk(p)]
            if len(seg)>2:
                q=dp(seg,0.002 if all(insk(p) for p in seg) else 0.006)
                if len(q)>1: out['rivers'].append({'n':NAMES_R.get(nm,''),'big':1 if nm=='Danube' else 0,'p':[R4(p) for p in q]})
lk=[]
for fn in ['ne_10m_lakes','ne_10m_lakes_europe']:
    for f in json.load(open(NE+fn+'.geojson'))['features']:
        for r in rings(f['geometry']):
            if not all(BB[0]<=p[0]<=BB[2] and BB[1]<=p[1]<=BB[3] for p in r) or len(r)<=4: continue
            xs=[p[0] for p in r];ys=[p[1] for p in r]
            if all(insk(p) for p in r) or (max(xs)-min(xs))+(max(ys)-min(ys))>0.12:
                lk.append([R4(p) for p in dp(r,0.002 if all(insk(p) for p in r) else 0.005)])
out['lakes']=lk
# roads + graph
r=json.load(open(NE+'ne_10m_roads.geojson'))
lines=[]
for f in r['features']:
    g=f['geometry'];ls=g['coordinates'] if g['type']=='MultiLineString' else [g['coordinates']]
    pr=f['properties']
    if 'Ferry' in (pr.get('type') or '') or pr.get('featurecla')=='Ferry': continue
    for l in ls:
        if not any(BB[0]<=x<=BB[2] and BB[1]<=y<=BB[3] for x,y in l): continue
        sk=False
        if country(l[len(l)//2])=='SK' or (country(l[0])=='SK' and country(l[-1])=='SK'): continue
        if pr['type'] not in ('Major Highway','Secondary Highway'): continue
        cls=2 if pr['type']=='Major Highway' and pr['expressway']==1 else 1 if pr['type']!='Road' else 0
        lab=pr.get('label') or ''
        if not sk: l=dp([tuple(p) for p in l],0.01)
        lines.append((cls,lab,l))
nodes=[];adj={};GRID={}
def gk(p): return (int(p[0]/0.05),int(p[1]/0.05))
def near(p,tol):
    best=None;k=gk(p)
    for dx in (-1,0,1):
        for dy in (-1,0,1):
            for q in GRID.get((k[0]+dx,k[1]+dy),()):
                d=hv(p,nodes[q])
                if d<tol and (best is None or d<best[0]): best=(d,q)
    return best
def nid(p,tol):
    b=near(p,tol)
    if b: return b[1]
    nodes.append(tuple(p));i=len(nodes)-1;GRID.setdefault(gk(p),[]).append(i);return i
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
    best=None;k=gk(nodes[i])
    for dx in (-1,0,1):
        for dy in (-1,0,1):
            for j in GRID.get((k[0]+dx,k[1]+dy),()):
                if j==i or j not in adj or j in adj[i]: continue
                d=hv(nodes[i],nodes[j])
                if d<4 and (best is None or d<best[0]): best=(d,j)
    if best:
        e=(best[0],0,'');adj[i][best[1]]=e;adj[best[1]][i]=e
# cities: connector to nearest node (shown as local road), plus manual links for far cities
cityNode={}
# spoj roztrhnuté časti cestnej siete s hlavnou sieťou (od Bratislavy)
def comps():
    seen={};cl=[]
    for st in adj:
        if st in seen: continue
        cur=[st];seen[st]=len(cl);stk=[st]
        while stk:
            u=stk.pop()
            for v in adj[u]:
                if v not in seen: seen[v]=len(cl);cur.append(v);stk.append(v)
        cl.append(cur)
    return seen,cl
for _it in range(6):
    seen,cl=comps()
    _ba=min(adj,key=lambda j:hv((16.373,48.208),nodes[j]))
    main=seen[_ba];mainset=set(cl[main]);joined=0
    for ci,comp in enumerate(cl):
        if ci==main: continue
        best=None
        for u in comp:
            for w in mainset:
                if abs(nodes[u][0]-nodes[w][0])>0.35 or abs(nodes[u][1]-nodes[w][1])>0.25: continue
                d=hv(nodes[u],nodes[w])
                if best is None or d<best[0]: best=(d,u,w)
        if best and best[0]<22:
            e=(best[0]*1.2,0,'');adj[best[1]][best[2]]=e;adj[best[2]][best[1]]=e;joined+=1
    if not joined: break
seen,cl=comps();_ba=min(adj,key=lambda j:hv((16.373,48.208),nodes[j]));MAINC=set(cl[seen[_ba]])
print('components',len(cl),'main',len(MAINC),'of',len(adj))
for cc in C:
    p=(cc[2],cc[3]);d,j=min((hv(p,nodes[j]),j) for j in MAINC)
    k=len(nodes);nodes.append(p);cityNode[cc[0]]=k
    if d<28 and cc[4] not in ('BA','TT','NR','TN','ZA','BB','PO','KE'):
        e=(d*1.15,0,'');adj.setdefault(k,{})[j]=e;adj.setdefault(j,{})[k]=e
    else: adj.setdefault(k,{})
CI={cc[0]:cc for cc in C}
SKR=json.load(open(__import__('os').path.join(__import__('os').path.dirname(__file__),'sk_roads.json')))['roads']
for cls_,lab,chain,fac in SKR:
    for a_,b_ in zip(chain,chain[1:]):
        A,B=CI[a_],CI[b_];d=hv((A[2],A[3]),(B[2],B[3]))*fac
        ka,kb=cityNode[a_],cityNode[b_]
        if kb not in adj[ka] or adj[ka][kb][1]<cls_:
            e=(d,cls_,lab);adj[ka][kb]=e;adj.setdefault(kb,{})[ka]=e
# doplnkové spojenia: kde Natural Earth chýba cesta, spoj blízke mestá priamo (ako cesta I. triedy)
SKK={'BA','TT','NR','TN','ZA','BB','PO','KE'}
def dij(src,limit):
    dist={src:0};h=[(0,src)]
    while h:
        d,u=heapq.heappop(h)
        if d>dist.get(u,1e18) or d>limit: continue
        for v,e in adj[u].items():
            nd=d+e[0]
            if nd<dist.get(v,1e18): dist[v]=nd;heapq.heappush(h,(nd,v))
    return dist
added=0
cand=[]
for A in C:
    dist=dij(cityNode[A[0]],900)
    for B in C:
        if B[0]<=A[0]: continue
        dS=hv((A[2],A[3]),(B[2],B[3]))
        both=A[4] in SKK and B[4] in SKK
        if A[4] in SKK or B[4] in SKK or dS>140 or dS<3: continue
        if dist.get(cityNode[B[0]],1e9)>dS*1.5: cand.append((dS,A[0],B[0],both))
cand.sort()
for dS,a_,b_,both in cand:
    ka,kb=cityNode[a_],cityNode[b_]
    if kb in adj[ka]: continue
    if dij(ka,dS*1.5+1).get(kb,1e9)<=dS*1.5: continue
    e=(dS*1.25,1 if both or dS<70 else 2,'·');adj[ka][kb]=e;adj[kb][ka]=e;added+=1
print('doplnkové spojenia',added)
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
    pts=dp(pts,0.0008 if all(insk(p) for p in pts) else 0.004)
    mid=pts[len(pts)//2] if len(pts)>2 else [(pts[0][0]+pts[-1][0])/2,(pts[0][1]+pts[-1][1])/2]
    E.append([gid(key[0]),gid(key[-1]),round(L,1),cls,lab,[R4(p) for p in pts],country(mid) or country(pts[0]) or 'SK'])
out['graph']={'n':N,'e':E}
out['cityNode']={k:gid(v) for k,v in cityNode.items()}
out['cities']=C
js='/* Mapové podklady: Natural Earth (public domain), spracované pre Dispečer SK. */\nwindow.GEO='+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';\n'
open(sys.argv[1],'w').write(js)
print('size',len(js),'nodes',len(N),'edges',len(E))
