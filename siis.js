// Carga los reportes masivos de la Supersociedades (SIIS) que estén en el repositorio.
// Lee los archivos .xlsx cuyo encabezado corresponde a:
//  - Estado de situación financiera (formulario 210030): activos, pasivos, patrimonio
//  - Estado de resultado integral (formulario 310030): ingresos y ganancia
//  - Carátula (formulario 10000): unidad de diligenciamiento
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const text = v => (v && typeof v === 'object' ? (v.text ?? v.result ?? v.richText?.map(t => t.text).join('') ?? '') : v ?? '').toString().trim();
const num = v => { const s = text(v).replace(/\s/g, ''); if (s === '' || s === 'None') return null; const n = Number(s.replace(',', '.')); return isNaN(n) ? null : n; };
const col = (h, re) => h.findIndex(x => re.test(x));
const PRIO = p => /individual/i.test(p) ? 3 : /separad/i.test(p) ? 2 : 1; // preferimos estados de la sociedad sola

async function readSheet(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const rows = [];
  ws.eachRow({ includeEmpty: false }, r => rows.push(r.values.slice(1).map(text)));
  return { head: rows[0] || [], rows: rows.slice(1) };
}

async function loadSiis(dirs) {
  const files = [...new Set(dirs.filter(d => fs.existsSync(d)).flatMap(d => fs.readdirSync(d).filter(f => /\.xlsx$/i.test(f)).map(f => path.join(d, f))))];
  const bal = new Map(), inc = new Map(), unit = new Map(), used = [];
  for (const f of files) {
    let s; try { s = await readSheet(f); } catch (e) { console.error('SIIS: no se pudo leer', path.basename(f), e.message); continue; }
    const h = s.head, iNit = col(h, /^NIT$/i), iCorte = col(h, /^Fecha de Corte/i), iPunto = col(h, /^Punto de Entrada/i), iPer = col(h, /^Periodo$/i), iRaz = col(h, /^Raz[oó]n social/i);
    if (iNit < 0 || iCorte < 0) continue;
    const key = r => r[iNit] + '|' + r[iCorte] + '|' + (iPunto >= 0 ? r[iPunto] : '');
    const actual = r => iPer < 0 || /actual/i.test(r[iPer]);
    const iA = col(h, /^Total de activos \(Assets\)/i), iL = col(h, /^Total pasivos \(Liabilities\)/i), iE = col(h, /^Patrimonio total \(Equity\)/i);
    const iR = col(h, /^Ingresos de actividades ordinarias \(Revenue\)/i), iP = col(h, /^Ganancia \(pérdida\) \(ProfitLoss\)/i);
    const iU = col(h, /^Unidad de diligenciamiento/i);
    if (iA >= 0) { used.push(path.basename(f)); for (const r of s.rows) if (actual(r)) bal.set(key(r), { nit: r[iNit], corte: r[iCorte], punto: iPunto >= 0 ? r[iPunto] : '', razon: iRaz >= 0 ? r[iRaz] : '', activos: num(r[iA]), pasivos: num(r[iL]), patrimonio: num(r[iE]) }); }
    else if (iR >= 0) { used.push(path.basename(f)); for (const r of s.rows) if (actual(r)) inc.set(key(r), { ingresos: num(r[iR]), ganancia: iP >= 0 ? num(r[iP]) : null }); }
    else if (iU >= 0) { used.push(path.basename(f)); for (const r of s.rows) unit.set(key(r), r[iU]); }
  }
  const byNit = new Map();
  for (const [k, b] of bal) {
    const u = (unit.get(k) || 'MILES DE PESOS').toUpperCase();
    const f = /MILES/.test(u) ? 1000 : /MILLONES/.test(u) ? 1e6 : 1;
    const i = inc.get(k) || {};
    const anual = /-12-31$/.test(b.corte); // los cortes intermedios traen ingresos parciales del año
    const rec = {
      nit: b.nit, razon: b.razon, corte: b.corte, punto: b.punto, unidadOriginal: u,
      activos: b.activos == null ? null : b.activos * f,
      pasivos: b.pasivos == null ? null : b.pasivos * f,
      patrimonio: b.patrimonio == null ? null : b.patrimonio * f,
      ingresos: anual && i.ingresos != null ? i.ingresos * f : null,
      ingresosParciales: !anual && i.ingresos != null ? i.ingresos * f : null,
      ganancia: i.ganancia == null ? null : i.ganancia * f
    };
    const prev = byNit.get(b.nit);
    if (!prev || rec.corte > prev.corte || (rec.corte === prev.corte && PRIO(rec.punto) > PRIO(prev.punto))) byNit.set(b.nit, rec);
  }
  return { byNit, files: used };
}

module.exports = { loadSiis };
