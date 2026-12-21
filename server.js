// Servidor del Evaluador de terceros OTC.
// Sirve la página y consulta el RUES (datos.gov.co, dataset c82u-588k) desde el servidor.
const http = require('http');
const fs = require('fs');
const path = require('path');

const { loadSiis } = require('./siis');
const PORT = process.env.PORT || 3000;
const UPSTREAM = process.env.RUES_URL || 'https://www.datos.gov.co/resource/c82u-588k.json';
const TOKEN = process.env.SOCRATA_APP_TOKEN || '';
const USER = process.env.ACCESS_USER || '';
const PASS = process.env.ACCESS_PASS || '';
// Busca la página en public/index.html o, si no existe, en index.html en la raíz del repositorio.
const PAGE_PATH = [path.join(__dirname, 'public', 'index.html'), path.join(__dirname, 'index.html')].find(p => fs.existsSync(p));
if (!PAGE_PATH) { console.error('No se encontró index.html: súbelo a la raíz del repositorio o a la carpeta public.'); process.exit(1); }
const PAGE = fs.readFileSync(PAGE_PATH);

let SIIS = { byNit: new Map(), files: [] };
loadSiis([__dirname, path.join(__dirname, 'supersociedades')])
  .then(s => { SIIS = s; console.log(`SIIS: ${s.byNit.size} empresas cargadas de ${s.files.length} archivos`); })
  .catch(e => console.error('SIIS: error al cargar', e.message));

// Consulta en línea del SIIS (Supersociedades). Es el mismo servicio que usa su página pública;
// no es una API documentada, así que puede cambiar sin aviso. Si falla, se usan los Excel cargados.
const SIIS_URL = process.env.SIIS_URL || 'https://siis.ia.supersociedades.gov.co/siis_backend/api/v1/qr/siis_financieros/_search';
const PRIO_PUNTO = p => /individual/i.test(p) ? 3 : /separad/i.test(p) ? 2 : 1;
async function siisLive(nit) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(SIIS_URL, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ size: 50, query: { bool: { must: [{ term: { 'NIT.keyword': nit } }] } } }) });
    if (!r.ok) throw new Error('El SIIS respondió ' + r.status);
    const j = await r.json();
    const hits = (j.hits?.hits || []).map(h => h._source).filter(x => x && x.situacionFinanciera);
    if (!hits.length) return null;
    hits.sort((a, b) => String(b.fechaCorte).localeCompare(String(a.fechaCorte)) || PRIO_PUNTO(b.infoEmpresa?.puntoEntrada) - PRIO_PUNTO(a.infoEmpresa?.puntoEntrada));
    const x = hits[0], sf = x.situacionFinanciera || {}, ri = x.resultadoIntegral || {}, k = v => (v == null || v === '' ? null : Number(v) * 1000); // el SIIS publica en miles de pesos
    const anual = /-12-31$/.test(x.fechaCorte);
    return { nit, razon: x.infoEmpresa?.nombreEmpresa || x.nombreEmpresa || '', corte: x.fechaCorte, punto: x.infoEmpresa?.puntoEntrada || '', unidadOriginal: 'MILES DE PESOS',
      activos: k(sf.activo), pasivos: k(sf.pasivo), patrimonio: k(sf.patrimonio),
      ingresos: anual ? k(ri.ingreso) : null, ingresosParciales: anual ? null : k(ri.ingreso), ganancia: k(ri.gananciaPerdida),
      fuente: 'SIIS en línea', cortesDisponibles: [...new Set(hits.map(h => h.fechaCorte))].length };
  } finally { clearTimeout(t); }
}

const cache = new Map(); // consulta -> {t, data}
const hits = new Map();  // ip -> [tiempos]
const TTL = 10 * 60 * 1000;

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function authorized(req) {
  if (!USER || !PASS) return true;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const [u, p] = Buffer.from(h.slice(6), 'base64').toString().split(':');
  return u === USER && p === PASS;
}

function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 60;
}

async function socrata(params) {
  const url = UPSTREAM + '?' + params;
  const r = await fetch(url, { headers: TOKEN ? { 'X-App-Token': TOKEN } : {} });
  if (!r.ok) throw new Error('El RUES respondió ' + r.status);
  return r.json();
}

async function rues(query) {
  const nit = (query.get('nit') || '').replace(/\D/g, '');
  const q = (query.get('q') || '').trim();
  let tries = [];
  if (nit) {
    if (nit.length < 5 || nit.length > 15) return { status: 400, body: { error: 'NIT inválido.' } };
    tries.push(`nit=${nit}&$limit=50`);
    if (nit.length === 10) tries.push(`nit=${nit.slice(0, 9)}&$limit=50`); // NIT escrito con dígito de verificación
  } else if (q) {
    if (q.length < 3 || q.length > 80) return { status: 400, body: { error: 'Escribe entre 3 y 80 caracteres.' } };
    const where = `upper(razon_social) like '%${q.toUpperCase().replace(/'/g, "''")}%'`;
    tries.push(`$where=${encodeURIComponent(where)}&$limit=25&$order=razon_social`);
  } else {
    return { status: 400, body: { error: 'Falta nit o q.' } };
  }
  const key = tries.join('|');
  const c = cache.get(key);
  if (c && Date.now() - c.t < TTL) return { status: 200, body: { rows: c.data, cache: true } };
  let rows = [];
  for (const t of tries) { rows = await socrata(t); if (rows.length) break; }
  cache.set(key, { t: Date.now(), data: rows });
  return { status: 200, body: { rows, consultado: new Date().toISOString() } };
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/health') return send(res, 200, { ok: true, siis: SIIS.byNit.size, archivos: SIIS.files });
  if (!authorized(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Evaluador OTC"' });
    return res.end('Acceso restringido');
  }
  if (u.pathname === '/' || u.pathname === '/index.html') return send(res, 200, PAGE, 'text/html; charset=utf-8');
  if (u.pathname === '/api/rues') {
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (limited(ip)) return send(res, 429, { error: 'Demasiadas consultas. Espera un minuto.' });
    try { const r = await rues(u.searchParams); return send(res, r.status, r.body); }
    catch (e) { return send(res, 502, { error: 'No se pudo consultar el RUES: ' + e.message }); }
  }
  if (u.pathname === '/api/siis') {
    let nit = (u.searchParams.get('nit') || '').replace(/\D/g, '');
    if (nit.length < 5 || nit.length > 15) return send(res, 400, { error: 'NIT inválido.' });
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (limited(ip)) return send(res, 429, { error: 'Demasiadas consultas. Espera un minuto.' });
    const ck = 'siis|' + nit, c = cache.get(ck);
    if (c && Date.now() - c.t < TTL) return send(res, 200, c.data);
    let live = null, err = '';
    for (const n of nit.length === 10 ? [nit, nit.slice(0, 9)] : [nit]) {
      try { live = await siisLive(n); if (live) break; } catch (e) { err = e.message; break; }
    }
    const local = SIIS.byNit.get(nit) || (nit.length === 10 ? SIIS.byNit.get(nit.slice(0, 9)) : null);
    const out = live ? { encontrado: true, ...live } : local ? { encontrado: true, ...local, fuente: 'Excel cargado en el servidor', avisoEnLinea: err || undefined } : { encontrado: false, empresas: SIIS.byNit.size, avisoEnLinea: err || undefined };
    if (!err) cache.set(ck, { t: Date.now(), data: out });
    return send(res, 200, out);
  }
  send(res, 404, { error: 'No encontrado' });
}).listen(PORT, () => console.log('Evaluador OTC en el puerto ' + PORT));
