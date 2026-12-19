"""Append the omakase/sushi set (omakase.txt) to foods.json, using values read from the original MEXT
2020 spreadsheet (see extract step in README). Usage: python3 build_japanese.py <mext_values.json> <foods.json>"""
import json, sys, os
VALS, FOODS = sys.argv[1], sys.argv[2]
x = {int(k): v for k, v in json.load(open(VALS, encoding='utf-8')).items()}
d = json.load(open(FOODS))
GROUP = 'Japanese & Sushi (MEXT 2020)'
if GROUP not in d['groups']: d['groups'].append(GROUP)
gi = d['groups'].index(GROUP)
d['foods'] = [f for f in d['foods'] if f[2] != gi]
def macros(fid):
    v = x[fid]
    return [round(v['ENERC_KCAL']), round(v['PROT-'], 1), round(v['CHOCDF-'], 1), round(v['FAT-'], 1), round(v['FIB-'], 1)]
def rice():
    r, s = x[1088], x[17102]; a, b = 10 / 11, 1 / 11
    m = lambda k: a * r[k] + b * s[k]
    return [round(m('ENERC_KCAL')), round(m('PROT-'), 1), round(m('CHOCDF-'), 1), round(m('FAT-'), 1), round(m('FIB-'), 1)]
n = 0
for line in open(os.path.join(os.path.dirname(__file__), 'omakase.txt'), encoding='utf-8'):
    line = line.strip()
    if not line or line.startswith('#'): continue
    parts = [p.strip() for p in line.split('|')]
    name, src, servings = parts[0], parts[1], parts[2]
    note = parts[3] if len(parts) > 3 else ''
    if src == 'RICE': vals, fid, jp = rice(), 1, 'すし飯 (calculated)'
    else: fid = int(src); vals = macros(fid); jp = x[fid]['name'].split('＞')[-1].strip()
    units = []
    for s in servings.split(';'):
        label, g = s.rsplit('=', 1); units.append([label.strip(), float(g)])
    full = f"{name}. Japan food tables 2020: {jp}" + (f". {note}" if note else '')
    n += 1
    d['foods'].append([900000 + n, full, gi, *vals, units, name])
json.dump(d, open(FOODS, 'w'), separators=(',', ':'), ensure_ascii=False)
print(n, 'Japanese/sushi foods added')
