import json, sys, collections
D=sys.argv[1]; OUT=sys.argv[2]
def rows(f):
    with open(f"{D}/{f}", encoding="latin-1") as fh:
        for line in fh:
            line=line.rstrip("\r\n")
            if line: yield [c.strip("~") for c in line.split("^")]
groups={r[0]:r[1] for r in rows("FD_GROUP.txt")}
foods={}
for r in rows("FOOD_DES.txt"):
    foods[r[0]]={"n":r[2],"g":r[1]}
want={"208":"k","203":"p","204":"f","205":"c","291":"fi"}
nut=collections.defaultdict(dict)
for r in rows("NUT_DATA.txt"):
    if r[1] in want: nut[r[0]][want[r[1]]]=float(r[2])
w=collections.defaultdict(list)
for r in rows("WEIGHT.txt"):
    amt=float(r[2]); desc=r[3]; gm=float(r[4])
    if gm>0: w[r[0]].append([(f"{amt:g} " if amt!=1 else "1 ")+desc, round(gm,1)])
gl=sorted(set(groups.values())); gi={g:i for i,g in enumerate(gl)}
out=[]
for nd,f in foods.items():
    n=nut[nd]
    if "k" not in n: continue
    out.append([int(nd), f["n"], gi[groups[f["g"]]], round(n.get("k",0)), round(n.get("p",0),1), round(n.get("c",0),1), round(n.get("f",0),1), round(n.get("fi",0),1), w[nd][:6]])
json.dump({"groups":gl,"foods":out},open(OUT,"w"),separators=(",",":"))
print(len(out),"foods")
