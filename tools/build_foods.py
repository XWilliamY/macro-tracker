"""Build foods.json from the USDA SR28 ASCII files.
Usage: python3 build_foods.py <SR28 dir> <out foods.json> [staples.txt]
Row: [ndb, name, group, kcal, protein, carbs, fat, fiber, [[serving, grams]...], short_name?]
A row has a 10th element (short name) when it is listed in staples.txt; those rank first in search."""
import json, sys, collections, os
D, OUT = sys.argv[1], sys.argv[2]
STAPLES = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(__file__), 'staples.txt')
SKIP_GROUPS = {'Baby Foods'}
def rows(f):
    with open(f"{D}/{f}", encoding="latin-1") as fh:
        for line in fh:
            line = line.rstrip("\r\n")
            if line: yield [c.strip("~") for c in line.split("^")]
groups = {r[0]: r[1] for r in rows("FD_GROUP.txt")}
foods = {r[0]: {"n": r[2], "g": r[1]} for r in rows("FOOD_DES.txt")}
want = {"208": "k", "203": "p", "204": "f", "205": "c", "291": "fi"}
nut = collections.defaultdict(dict)
for r in rows("NUT_DATA.txt"):
    if r[1] in want: nut[r[0]][want[r[1]]] = float(r[2])
w = collections.defaultdict(list)
for r in rows("WEIGHT.txt"):
    amt, desc, gm = float(r[2]), r[3], float(r[4])
    if gm > 0: w[r[0]].append([(f"{amt:g} " if amt != 1 else "1 ") + desc, round(gm, 1)])
staples = {}
for line in open(STAPLES, encoding="utf-8"):
    line = line.strip()
    if not line or line.startswith('#'): continue
    short, full = [x.strip() for x in line.split('|', 1)]
    staples[full] = short
gl = sorted(set(groups.values()) - SKIP_GROUPS); gi = {g: i for i, g in enumerate(gl)}
out, seen = [], set()
for nd, f in foods.items():
    n = nut[nd]
    if "k" not in n or groups[f["g"]] in SKIP_GROUPS: continue
    row = [int(nd), f["n"], gi[groups[f["g"]]], round(n.get("k", 0)), round(n.get("p", 0), 1), round(n.get("c", 0), 1),
           round(n.get("f", 0), 1), round(n.get("fi", 0), 1), w[nd][:6]]
    if f["n"] in staples: row.append(staples[f["n"]]); seen.add(f["n"])
    out.append(row)
missing = set(staples) - seen
if missing: sys.exit("staples not found in SR28: " + "; ".join(sorted(missing)))
json.dump({"groups": gl, "foods": out}, open(OUT, "w"), separators=(",", ":"))
print(len(out), "foods,", len(seen), "staples")
