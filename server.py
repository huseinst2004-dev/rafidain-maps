"""خادم خرائط الرافدين: يقرأ خرائط CADRG/CIB ويقدّمها مربعات للواجهة العربية."""
import json, math, os, sys, threading, io, time, urllib.parse
from collections import OrderedDict
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

import numpy as np
import rasterio
from rasterio.windows import Window
from rasterio.enums import Resampling
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, 'web')
CACHE = os.path.join(HERE, 'cache')
PORT = int(os.environ.get('RAFIDAIN_PORT', '8860'))
TILE = 256

INDEX = json.load(open(os.path.join(HERE, 'index.json'), encoding='utf-8'))
PRODUCTS = {p['key']: p for p in INDEX['products']}
# دقة تمثيلية لكل منتج (م/بكسل) — مخططات المدن مختلطة المقاييس
for p in PRODUCTS.values():
    p['r'] = 3.0 if p['key'] == 'cg' else p['res_m']

CHARTS = ['cg', 'tlm50', 'tlm100', 'jog', 'tpc', 'onc', 'jnc', 'gnc']
LAYERS = {
    'charts': CHARTS,
    'imagery': ['cib1', 'cib5'] + CHARTS,
}
for k in PRODUCTS:
    LAYERS[k] = [k]

MAX_DOWN = 8      # أقصى تصغير للمصدر (للسرعة)
MAX_UP = 32       # أقصى تكبير قبل أن نعتبر المنتج غير مفيد

# شبكة بسيطة لتسريع البحث في آلاف الإطارات
def build_grid(items, cell=0.25):
    g = {}
    for i, it in enumerate(items):
        l, b, r, t = it['bounds']
        for gx in range(int(math.floor(l / cell)), int(math.floor(r / cell)) + 1):
            for gy in range(int(math.floor(b / cell)), int(math.floor(t / cell)) + 1):
                g.setdefault((gx, gy), []).append(i)
    return g, cell

for p in PRODUCTS.values():
    p['grid'] = build_grid(p['items']) if len(p['items']) > 50 else None


def items_in(p, l, b, r, t):
    its = p['items']
    if p['grid'] is None:
        cand = range(len(its))
    else:
        g, cell = p['grid']
        s = set()
        for gx in range(int(math.floor(l / cell)), int(math.floor(r / cell)) + 1):
            for gy in range(int(math.floor(b / cell)), int(math.floor(t / cell)) + 1):
                s.update(g.get((gx, gy), ()))
        cand = sorted(s)
    out = []
    for i in cand:
        L, B, R, T = its[i]['bounds']
        if L < r and R > l and B < t and T > b:
            out.append(its[i])
    return out

# --- مجموعات البيانات المفتوحة لكل خيط ---
_local = threading.local()
_lut_cache = {}
_lut_lock = threading.Lock()

def get_ds(path):
    cache = getattr(_local, 'ds', None)
    if cache is None:
        cache = _local.ds = OrderedDict()
    ds = cache.get(path)
    if ds is not None:
        cache.move_to_end(path)
        return ds
    ds = rasterio.open(path)
    cache[path] = ds
    if len(cache) > 48:
        _, old = cache.popitem(last=False)
        old.close()
    return ds

def get_lut(path, ds):
    lut = _lut_cache.get(path)
    if lut is not None:
        return lut
    lut = np.zeros((256, 4), np.uint8)
    try:
        for k, v in ds.colormap(1).items():
            if k < 256:
                lut[k] = v
    except Exception:
        lut[:, 0] = lut[:, 1] = lut[:, 2] = np.arange(256)
        lut[:, 3] = 255
    if ds.nodata is not None and 0 <= ds.nodata < 256:
        lut[int(ds.nodata)] = 0
    with _lut_lock:
        _lut_cache[path] = lut
    return lut

# --- حساب المربع ---
def tile_geo(z, x, y):
    n = 2 ** z
    px = (np.arange(TILE) + 0.5) / TILE
    lon = (x + px) / n * 360.0 - 180.0
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + px) / n))))
    lon_l = x / n * 360 - 180; lon_r = (x + 1) / n * 360 - 180
    lat_t = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    lat_b = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    return lon, lat, (lon_l, lat_b, lon_r, lat_t)

def meters_per_px(z, lat):
    return 156543.03392 * math.cos(math.radians(lat)) / (2 ** z)

def paint_item(rgba, it, lon, lat, bbox):
    l, b, r, t = it['bounds']
    rx, ry = it['res']
    ds = get_ds(it['path'])
    cols_f = (lon - l) / rx
    rows_f = (t - lat) / ry
    okx = (cols_f >= 0) & (cols_f < it['w'])
    oky = (rows_f >= 0) & (rows_f < it['h'])
    if not okx.any() or not oky.any():
        return
    c0 = int(cols_f[okx].min()); c1 = int(cols_f[okx].max()) + 1
    r0 = int(rows_f[oky].min()); r1 = int(rows_f[oky].max()) + 1
    w = c1 - c0; h = r1 - r0
    fx = max(1, w // TILE); fy = max(1, h // TILE)
    ow = max(1, math.ceil(w / fx)); oh = max(1, math.ceil(h / fy))
    data = ds.read(1, window=Window(c0, r0, w, h), out_shape=(oh, ow), resampling=Resampling.nearest)
    ci = np.clip(((cols_f - c0) * ow / w).astype(np.int64), 0, ow - 1)
    ri = np.clip(((rows_f - r0) * oh / h).astype(np.int64), 0, oh - 1)
    idx = data[np.ix_(ri, ci)]
    lut = get_lut(it['path'], ds)
    px = lut[idx]
    mask = (oky[:, None] & okx[None, :]) & (px[..., 3] > 0) & (rgba[..., 3] == 0)
    rgba[mask] = px[mask]

def usable(p, T):
    return T <= p['r'] * MAX_DOWN and T >= p['r'] / MAX_UP

def render(layer, z, x, y):
    lon, lat, bbox = tile_geo(z, x, y)
    T = meters_per_px(z, (bbox[1] + bbox[3]) / 2)
    rgba = np.zeros((TILE, TILE, 4), np.uint8)
    drawn = False
    for key in LAYERS[layer]:
        p = PRODUCTS.get(key)
        if p is None or not usable(p, T):
            continue
        L, B, R, Tp = p['bounds']
        if not (L < bbox[2] and R > bbox[0] and B < bbox[3] and Tp > bbox[1]):
            continue
        for it in items_in(p, *bbox):
            # الإطار المنفرد يُحمّل فقط إذا كانت دقته مناسبة
            try:
                paint_item(rgba, it, lon, lat, bbox)
                drawn = True
            except Exception as e:
                print('read error', it['path'], e, file=sys.stderr)
            if rgba[..., 3].min() > 0:
                break
        if drawn and rgba[..., 3].min() > 0:
            break
    if not drawn or rgba[..., 3].max() == 0:
        return None
    buf = io.BytesIO()
    Image.fromarray(rgba, 'RGBA').save(buf, 'PNG', optimize=False, compress_level=3)
    return buf.getvalue()

def product_at(layer, z, lat, lon):
    T = meters_per_px(z, lat)
    for key in LAYERS.get(layer, []):
        p = PRODUCTS.get(key)
        if p is None or not usable(p, T):
            continue
        for it in items_in(p, lon - 1e-6, lat - 1e-6, lon + 1e-6, lat + 1e-6):
            return {'key': key, 'name': p['name'], 'scale': p['scale']}
    return None

EMPTY = io.BytesIO(); Image.new('RGBA', (1, 1), (0, 0, 0, 0)).save(EMPTY, 'PNG'); EMPTY = EMPTY.getvalue()

MIME = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
        '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2'}

class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype, cache=False):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'max-age=86400' if cache else 'no-cache')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        parts = [p for p in u.path.split('/') if p]
        try:
            if len(parts) == 5 and parts[0] == 'tiles':
                layer, z, x = parts[1], int(parts[2]), int(parts[3])
                y = int(parts[4].split('.')[0])
                if layer not in LAYERS:
                    return self.send(404, b'', 'text/plain')
                cp = os.path.join(CACHE, layer, str(z), str(x), f'{y}.png')
                if os.path.exists(cp):
                    with open(cp, 'rb') as f:
                        return self.send(200, f.read(), 'image/png', True)
                png = render(layer, z, x, y) or EMPTY
                os.makedirs(os.path.dirname(cp), exist_ok=True)
                with open(cp, 'wb') as f:
                    f.write(png)
                return self.send(200, png, 'image/png', True)
            if u.path == '/api/products':
                out = [{k: p[k] for k in ('key', 'name', 'scale', 'kind', 'bounds', 'r')} | {'count': len(p['items'])}
                       for p in INDEX['products']]
                return self.send(200, json.dumps(out, ensure_ascii=False).encode(), MIME['.json'])
            if u.path == '/api/at':
                q = urllib.parse.parse_qs(u.query)
                r = product_at(q['layer'][0], int(float(q['z'][0])), float(q['lat'][0]), float(q['lon'][0]))
                return self.send(200, json.dumps(r, ensure_ascii=False).encode(), MIME['.json'])
            if u.path == '/api/ping':
                return self.send(200, b'rafidain', 'text/plain')
            path = os.path.normpath(os.path.join(WEB, *(parts or ['index.html'])))
            if not path.startswith(WEB) or not os.path.isfile(path):
                return self.send(404, b'not found', 'text/plain')
            with open(path, 'rb') as f:
                return self.send(200, f.read(), MIME.get(os.path.splitext(path)[1], 'application/octet-stream'))
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:
            print('error', self.path, e, file=sys.stderr)
            try:
                self.send(500, str(e).encode(), 'text/plain')
            except Exception:
                pass

def serve():
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), H)
    srv.daemon_threads = True
    print(f'خرائط الرافدين تعمل على http://127.0.0.1:{PORT}')
    srv.serve_forever()

if __name__ == '__main__':
    serve()
