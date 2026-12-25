// حسابات جغرافية: المسافة والاتجاه وتحويل MGRS
const GEO = (() => {
  const R = 6371008.8, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

  function distance(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }
  function fmtDist(m) { return m < 1000 ? Math.round(m) + ' م' : (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' كم'; }
  function fmtBearing(b) { return b.toFixed(1) + '° (' + Math.round(b * 6400 / 360) + ' ميل)'; }
  function dms(v, pos, neg) {
    const s = v >= 0 ? pos : neg; v = Math.abs(v);
    let d = Math.floor(v), m = Math.floor((v - d) * 60), sec = ((v - d) * 60 - m) * 60;
    if (sec >= 59.95) { sec = 0; m++; } if (m >= 60) { m = 0; d++; }
    return `${d}° ${String(m).padStart(2, '0')}′ ${sec.toFixed(1).padStart(4, '0')}″ ${s}`;
  }
  const fmtDMS = ll => dms(ll.lat, 'ش', 'ج') + '   ' + dms(ll.lng, 'شر', 'غ');

  // --- UTM / MGRS (WGS84) ---
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
  const COLS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'], ROWS = 'ABCDEFGHJKLMNPQRSTUV';

  function toUTM(lat, lon, zone) {
    zone = zone || Math.floor((lon + 180) / 6) + 1;
    const lon0 = rad((zone - 1) * 6 - 180 + 3), φ = rad(lat), λ = rad(lon);
    const N = a / Math.sqrt(1 - e2 * Math.sin(φ) ** 2), T = Math.tan(φ) ** 2, C = ep2 * Math.cos(φ) ** 2;
    const A = Math.cos(φ) * (λ - lon0);
    const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * φ - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * φ)
      + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * φ) - (35 * e2 ** 3 / 3072) * Math.sin(6 * φ));
    const E = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
    let Nn = k0 * (M + N * Math.tan(φ) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    if (lat < 0) Nn += 10000000;
    return { zone, E, N: Nn, south: lat < 0 };
  }
  function fromUTM(zone, E, N, south) {
    const x = E - 500000, y = south ? N - 10000000 : N, lon0 = rad((zone - 1) * 6 - 180 + 3);
    const M = y / k0, mu = M / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const φ1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const N1 = a / Math.sqrt(1 - e2 * Math.sin(φ1) ** 2), T1 = Math.tan(φ1) ** 2, C1 = ep2 * Math.cos(φ1) ** 2;
    const R1 = a * (1 - e2) / (1 - e2 * Math.sin(φ1) ** 2) ** 1.5, D = x / (N1 * k0);
    const lat = φ1 - (N1 * Math.tan(φ1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(φ1);
    return { lat: deg(lat), lng: deg(lon) };
  }
  function toMGRS(lat, lon) {
    if (lat < -80 || lat > 84) return '—';
    const u = toUTM(lat, lon), band = BANDS[Math.min(19, Math.floor((lat + 80) / 8))];
    const col = COLS[(u.zone - 1) % 3][Math.floor(u.E / 100000) - 1];
    let r = Math.floor(u.N / 100000) % 20; if (u.zone % 2 === 0) r = (r + 5) % 20;
    const e = String(Math.floor(u.E % 100000)).padStart(5, '0'), n = String(Math.floor(u.N % 100000)).padStart(5, '0');
    return `${u.zone}${band} ${col}${ROWS[r]} ${e} ${n}`;
  }
  function fromMGRS(s) {
    const m = s.toUpperCase().replace(/\s+/g, '').match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/);
    if (!m || m[5].length % 2) return null;
    const zone = +m[1], band = m[2], digits = m[5], k = digits.length / 2;
    const scale = Math.pow(10, 5 - k);
    const e100 = COLS[(zone - 1) % 3].indexOf(m[3]) + 1;
    let r = ROWS.indexOf(m[4]); if (zone % 2 === 0) r = (r - 5 + 20) % 20;
    if (e100 < 1 || r < 0) return null;
    const E = e100 * 100000 + (k ? +digits.slice(0, k) * scale : 0) + scale / 2;
    let N = r * 100000 + (k ? +digits.slice(k) * scale : 0) + scale / 2;
    const bandLat = BANDS.indexOf(band) * 8 - 80, south = bandLat < 0;
    const minN = toUTM(bandLat, (zone - 1) * 6 - 180 + 3, zone).N;
    while (N < minN - 100000) N += 2000000;
    return fromUTM(zone, E, N, south);
  }
  // يقرأ إحداثيات مكتوبة: "33.3, 44.4" أو "33 18 20 44 22 10" أو MGRS
  function parse(text) {
    const t = text.trim().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/،/g, ',');
    const mg = fromMGRS(t); if (mg) return mg;
    const nums = t.match(/-?\d+(\.\d+)?/g); if (!nums) return null;
    const v = nums.map(Number);
    let lat, lng;
    if (v.length === 2) [lat, lng] = v;
    else if (v.length === 4) { lat = v[0] + v[1] / 60; lng = v[2] + v[3] / 60; }
    else if (v.length === 6) { lat = v[0] + v[1] / 60 + v[2] / 3600; lng = v[3] + v[4] / 60 + v[5] / 3600; }
    else return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  }
  return { distance, bearing, fmtDist, fmtBearing, fmtDMS, toMGRS, fromMGRS, parse };
})();
