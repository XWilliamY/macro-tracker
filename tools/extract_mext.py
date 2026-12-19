import openpyxl, json, re, sys
wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
out = {}
for ws in wb.worksheets:
  rows = list(ws.iter_rows(values_only=True))
  if not any(r and any(str(c).strip() == 'ENERC_KCAL' for c in r if c) for r in rows[:20]): continue
  # find the row with component identifiers (e.g. 'ENERC_KCAL')
  hdr_i = next(i for i, r in enumerate(rows[:20]) if r and any(str(c).strip() == 'ENERC_KCAL' for c in r if c))
  hdr = [str(c).strip() if c else '' for c in rows[hdr_i]]
  col = {k: hdr.index(k) for k in ['ENERC_KCAL', 'PROT-', 'FAT-', 'CHOCDF-', 'FIB-']}
  idcol = next(j for j, r in enumerate(zip(*rows[hdr_i+1:hdr_i+50])) if all(re.fullmatch(r'\d{5}', str(v or '')) for v in r[:10]))
  namecol = idcol + 2
  def val(v):
      s = str(v).strip() if v is not None else ''
      if s in ('', '-', 'Tr', '(Tr)', '(0)'): return 0.0
      s = s.strip('()')
      try: return float(s)
      except: return None
  for r in rows[hdr_i+1:]:
      fid = str(r[idcol] or '').strip()
      if re.fullmatch(r'\d{5}', fid):
          out[int(fid)] = {'name': str(r[namecol]).replace('\u3000', ' ').strip(), **{k: val(r[c]) for k, c in col.items()}}
json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False)
print(len(out), 'foods')
