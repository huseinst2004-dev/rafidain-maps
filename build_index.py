"""يبني فهرس الخرائط (index.json): كل طبقة ومصادرها وحدودها."""
import rasterio, glob, os, json, sys, re
from concurrent.futures import ThreadPoolExecutor

ROOT = sys.argv[1] if len(sys.argv) > 1 else r'D:\New folder (3)\falcon light\maps'
HERE = os.path.dirname(os.path.abspath(__file__))

# المنتج: (المفتاح، الاسم العربي، المقياس، النوع)
PRODUCTS = [
    ('gnc',   'خريطة العالم العامة GNC',        '1:5,000,000', 'chart'),
    ('jnc',   'خريطة الملاحة JNC',              '1:2,000,000', 'chart'),
    ('onc',   'خريطة الملاحة العملياتية ONC',   '1:1,000,000', 'chart'),
    ('tpc',   'خريطة الملاحة التكتيكية TPC',    '1:500,000',   'chart'),
    ('jog',   'الخريطة المشتركة JOG',            '1:250,000',   'chart'),
    ('tlm100','الخريطة الطبوغرافية 100 ألف',      '1:100,000',   'chart'),
    ('tlm50', 'الخريطة الطبوغرافية 50 ألف',       '1:50,000',    'chart'),
    ('cg',    'مخططات المدن',                     '1:10,000 - 1:25,000', 'chart'),
    ('cib5',  'صور جوية 5 أمتار',                 '5 م',         'image'),
    ('cib1',  'صور جوية 1 متر',                   '1 م',         'image'),
]

def product_of(name):
    n = name.upper()
    for key, pat in [('gnc','GNC'),('jnc','JNC'),('onc','ONC'),('tpc','TPC'),('jog','JOG'),
                     ('tlm100','TLM_100'),('tlm50','TLM50'),('cg','_CG_'),('cib1','CIB__1M'),('cib5','CIB__5M')]:
        if pat in n: return key
    return None

def describe(src):
    with rasterio.open(src) as d:
        b = d.bounds
        return dict(path=src, w=d.width, h=d.height, res=[d.res[0], d.res[1]],
                    bounds=[b.left, b.bottom, b.right, b.top])

items = {p[0]: [] for p in PRODUCTS}

# 1) المجموعات التي لها فهرس A.TOC
tocs = glob.glob(os.path.join(ROOT, '**', 'a.toc'), recursive=True)
for toc in tocs:
    with rasterio.open(toc) as ds:
        for s in ds.subdatasets:
            key = product_of(s.split(':')[1])
            if key: items[key].append(describe(s))
            else: print('?? unknown', s)
toc_dirs = {os.path.dirname(t).lower() for t in tocs}

# 2) مجلدات rpf بلا فهرس: نقرأ كل إطار وحده (مثل صور 5 أمتار)
for rpf in glob.glob(os.path.join(ROOT, '**', 'rpf'), recursive=True):
    if rpf.lower() in toc_dirs: continue
    frames = [f for f in glob.glob(os.path.join(rpf, '**', '*.*'), recursive=True)
              if os.path.isfile(f) and re.search(r'\.[a-z0-9]{3}$', f, re.I)
              and not f.lower().endswith(('.toc', '.ovr', '.tmp', '.dbf', '.shp', '.shx'))]
    sub = os.path.basename(os.path.dirname(frames[0])) if frames else ''
    print('frames', rpf, len(frames))
    def safe(f):
        try: return describe(f)
        except Exception: return None
    with ThreadPoolExecutor(16) as ex:
        res = [r for r in ex.map(safe, frames) if r]
    for r in res:
        r['frame'] = True
    # نوع المنتج من اسم المجلد الأول تحت rpf
    first = os.path.relpath(frames[0], rpf).split(os.sep)[0].lower() if frames else ''
    key = 'cib5' if first.startswith('cib5') else 'cib1' if first.startswith('cib1') else None
    if key: items[key].extend(res)
    else: print('?? unknown frames dir', rpf, first)

out = []
for key, ar, scale, kind in PRODUCTS:
    its = items[key]
    if not its: continue
    res_m = min(i['res'][0] for i in its) * 111320
    bb = [min(i['bounds'][0] for i in its), min(i['bounds'][1] for i in its),
          max(i['bounds'][2] for i in its), max(i['bounds'][3] for i in its)]
    out.append(dict(key=key, name=ar, scale=scale, kind=kind, res_m=res_m, bounds=bb, items=its))
    print(f'{key:7} {len(its):6} items  {res_m:8.1f} m/px  {[round(x,2) for x in bb]}')

json.dump(dict(root=ROOT, products=out), open(os.path.join(HERE, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print('written index.json')
