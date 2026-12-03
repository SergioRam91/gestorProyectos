/** Etapa 7: rendimiento con volúmenes controlados. Mide tiempos reales; no estima. */
import { execFileSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { caso, Cliente, defecto, EVID, guardar, resumen, sql, sql1, totp } from './lib.mjs';

const ctxF = JSON.parse(readFileSync(join(EVID, 'contexto-funcional.json'), 'utf8'));
const A = new Cliente('admin-perf');
{
  const l = await A.post('/auth/login', { email: 'admin@auditoria.test', password: 'Auditoria-Admin-2026' });
  let v = await A.post('/auth/mfa/verificar', { token: l.body.token, codigo: totp(ctxF.secretos.admin, 2) });
  if (v.status !== 200) v = await A.post('/auth/mfa/verificar', { token: l.body.token, codigo: totp(ctxF.secretos.admin, 1) });
  if (v.status !== 200) throw new Error(resumen(v));
}
const M = 'Rendimiento';
// Las mediciones de carga rotan la IP simulada para no medir el limitador de 600 solicitudes/min por IP (ver informe)
A.rotarIp = true;
const pid = execFileSync('pgrep', ['-f', '^node dist/main.js$'], { encoding: 'utf8' }).trim().split('\n')[0];
const recursos = () => {
  const [rss, cpu] = execFileSync('ps', ['-o', 'rss=,%cpu=', '-p', pid], { encoding: 'utf8' }).trim().split(/\s+/);
  return { rssMB: Math.round(Number(rss) / 1024), cpu: Number(cpu) };
};
const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};
async function medir(nombre, ruta, n = 20) {
  const t = [];
  let errores = 0;
  let bytes = 0;
  for (let i = 0; i < n; i++) {
    const r = await A.get(ruta);
    t.push(r.ms);
    if (r.status >= 400) errores++;
    bytes = JSON.stringify(r.body).length;
  }
  return { nombre, ruta, n, p50: pct(t, 50), p95: pct(t, 95), max: Math.round(Math.max(...t)), errores, kb: Math.round(bytes / 1024) };
}
const resultados = { mediciones: [], recursos: [] };
const admin = sql1(`SELECT id_usuario FROM usuario WHERE email='admin@auditoria.test'`);
const emp = ctxF.e1;
const bateria = async (etiqueta) => {
  const m = [
    await medir('Dashboard', '/dashboard'),
    await medir('Listado de proyectos (página 1)', '/proyectos?page=1&pageSize=25'),
    await medir('Búsqueda de proyectos', '/proyectos?q=Volumen%20050&pageSize=25'),
    await medir('Opciones de proyectos (selector)', '/proyectos/opciones'),
    await medir('Búsqueda de componentes (texto)', '/componentes?q=switch%2024&pageSize=25'),
    await medir('Búsqueda de componentes (código)', '/componentes?q=PERF-0999&pageSize=25'),
    await medir('Listado de componentes (100 por página)', '/componentes?pageSize=100'),
    await medir('Trazabilidad (buscador)', '/trazabilidad/componentes?q=forti'),
  ];
  m.forEach((x) => (x.escenario = etiqueta));
  resultados.mediciones.push(...m);
  resultados.recursos.push({ escenario: etiqueta, ...recursos() });
  return m;
};

// ---------------------------------------------------------------- volumen
const crearProyectos = (desde, hasta) =>
  sql(`INSERT INTO proyecto (id_empresa, codigo_proyecto, nombre, estado, prioridad, creado_por, fecha_actualizacion)
       SELECT ${emp}, 'VOL-' || lpad(g::text,5,'0'), 'Volumen ' || lpad(g::text,4,'0'), (ARRAY['IDENTIFICADO','PREVENTA','ADJUDICADO','CERRADO'])[1 + g % 4]::"EstadoProyecto", 'MEDIA', ${admin}, now()
       FROM generate_series(${desde}, ${hasta}) g`);
const crearPlanillas = (desde, hasta) =>
  sql(`INSERT INTO planilla_costo (id_proyecto, codigo_planilla, nombre, tipo_cambio, fecha_tipo_cambio, creado_por, fecha_actualizacion)
       SELECT id_proyecto, 'PC-001', 'Planilla volumen', 7350, current_date, ${admin}, now() FROM proyecto p WHERE NOT EXISTS (SELECT 1 FROM planilla_costo x WHERE x.id_proyecto=p.id_proyecto) AND codigo_proyecto BETWEEN 'VOL-${String(desde).padStart(5, '0')}' AND 'VOL-${String(hasta).padStart(5, '0')}'`);

await caso('R01', M, 'Rendimiento 100 proyectos', 'Respuesta con 100 proyectos y 10.000 componentes', 'p95 < 1000 ms, sin errores', async (v) => {
  const un = ctxF.un.u;
  sql(`INSERT INTO componente (codigo_componente, descripcion, tipo_componente, costo_unitario_referencia, id_unidad_medida, modelo, fecha_actualizacion)
       SELECT 'PERF-' || lpad(g::text,5,'0'), (ARRAY['Switch 24 puertos PoE','Cámara IP domo 4MP','Firewall NGFW','Access point Wi-Fi 6','UPS online 3 kVA'])[1 + g % 5] || ' modelo ' || g, 'BIEN', (g % 5000) + 0.5, ${un}, 'M-' || g, now()
       FROM generate_series(1, 10000) g ON CONFLICT DO NOTHING`);
  crearProyectos(1, 100 - Number(sql1('SELECT count(*) FROM proyecto')));
  crearPlanillas(1, 100);
  const n = sql1('SELECT count(*) FROM proyecto');
  const m = await bateria(`${n} proyectos`);
  const peor = Math.max(...m.map((x) => x.p95));
  v(peor < 1000 && m.every((x) => !x.errores), `peor p95 ${peor} ms`);
  return { obtenido: m.map((x) => `${x.nombre}: p50 ${x.p50} / p95 ${x.p95} ms`).join('; '), evidencia: `${n} proyectos; ${sql1('SELECT count(*) FROM componente')} componentes` };
});

await caso('R02', M, 'Rendimiento 1.000 proyectos', 'Respuesta con 1.000 proyectos (y planillas)', 'p95 < 1000 ms, sin errores', async (v) => {
  crearProyectos(101, 1000 - Number(sql1('SELECT count(*) FROM proyecto')) + 100);
  crearPlanillas(101, 1000);
  const n = sql1('SELECT count(*) FROM proyecto');
  const m = await bateria(`${n} proyectos`);
  const peor = m.reduce((a, b) => (b.p95 > a.p95 ? b : a));
  v(peor.p95 < 1000 && m.every((x) => !x.errores), `peor: ${peor.nombre} p95 ${peor.p95} ms`);
  return { obtenido: m.map((x) => `${x.nombre}: p50 ${x.p50} / p95 ${x.p95} ms (${x.kb} KB)`).join('; '), evidencia: `${n} proyectos` };
});

await caso('R03', M, 'Consultas lentas', 'Plan de ejecución de la búsqueda de componentes (10.000)', 'Usa índice trigram; < 50 ms', async (v) => {
  const plan = sql(`EXPLAIN (ANALYZE, FORMAT TEXT) SELECT * FROM componente WHERE descripcion ILIKE '%switch 24%' OR codigo_componente ILIKE '%switch 24%' LIMIT 25`).map((x) => x[0]);
  const tiempo = Number(plan.find((l) => l.includes('Execution Time'))?.match(/[\d.]+/)?.[0]);
  const indice = plan.some((l) => /trgm/.test(l));
  writeFileSync(join(EVID, 'R03-plan-busqueda.txt'), plan.join('\n'));
  v(tiempo < 50, `ejecución ${tiempo} ms; índice trigram ${indice}`);
  return { obtenido: `ejecución ${tiempo} ms; usa índice trigram: ${indice}`, evidencia: 'auditoria/evidencias/R03-plan-busqueda.txt' };
});

// ---------------------------------------------------------------- planilla grande
const proyGrande = (await A.post('/proyectos', { idEmpresa: emp, nombre: 'Planilla grande' })).body.id;
const plG = (await A.post(`/proyectos/${proyGrande}/planillas`, { nombre: 'Planilla grande 100×10' })).body.id;
const compIds = sql(`SELECT id_componente FROM componente WHERE codigo_componente LIKE 'PERF-%' ORDER BY id_componente LIMIT 10`).map((x) => Number(x[0]));
const tiemposAlta = [];
await caso('R04', M, 'Planilla grande', 'Construir planilla de 100 ítems × 10 componentes (1.100 operaciones vía API)', 'Sin errores; latencia por operación no crece de forma desmedida', async (v) => {
  let errores = 0;
  for (let i = 0; i < 100; i++) {
    const it = await A.post(`/planillas/${plG}/items`, { descripcion: `Ítem de volumen ${i + 1}` });
    if (it.status !== 201) errores++;
    const idItem = it.body.items.at(-1).id;
    for (const c of compIds) {
      const r = await A.post(`/items/${idItem}/componentes`, { idComponente: c, cantidad: String(1 + (i % 7)) });
      tiemposAlta.push(r.ms);
      if (r.status !== 201) errores++;
    }
  }
  const primeros = tiemposAlta.slice(0, 100);
  const ultimos = tiemposAlta.slice(-100);
  resultados.altaPrimeros = { p50: pct(primeros, 50), p95: pct(primeros, 95) };
  resultados.altaUltimos = { p50: pct(ultimos, 50), p95: pct(ultimos, 95) };
  resultados.recursos.push({ escenario: 'tras planilla 1.000 líneas', ...recursos() });
  const lineas = sql1(`SELECT count(*) FROM item_componente ic JOIN costo_item ci USING(id_item) WHERE ci.id_planilla=:'p1'`, plG);
  v(errores === 0 && lineas === '1000', `errores ${errores}; líneas ${lineas}`);
  const crece = pct(ultimos, 50) / Math.max(1, pct(primeros, 50));
  v(crece < 10, `latencia final/inicial ×${crece.toFixed(1)}`);
  const d =
    pct(ultimos, 50) > 500
      ? defecto({
          codigo: 'D-R04',
          modulo: M,
          titulo: 'Cada edición de una planilla grande devuelve y recalcula la planilla completa (costo O(n) por operación)',
          descripcion: `Agregar un componente en una planilla de 1.000 líneas tarda p50 ${pct(ultimos, 50)} ms (al inicio ${pct(primeros, 50)} ms): cada operación recarga todas las líneas, recalcula y devuelve la planilla entera.`,
          pasos: 'Construir una planilla de 100 ítems × 10 componentes midiendo cada alta.',
          esperado: 'Latencia estable por operación',
          obtenido: `inicio p50 ${pct(primeros, 50)} ms / final p50 ${pct(ultimos, 50)} ms`,
          severidad: 'MEDIO',
          prioridad: 'Media',
          impacto: 'La edición se vuelve lenta en planillas grandes (licitaciones con cientos de renglones).',
          recomendacion: 'Devolver solo el ítem modificado y los totales; recalcular de forma incremental.',
        })
      : null;
  return { obtenido: `${lineas} líneas; alta inicial p50 ${pct(primeros, 50)}/p95 ${pct(primeros, 95)} ms; final p50 ${pct(ultimos, 50)}/p95 ${pct(ultimos, 95)} ms`, defectos: d ? [d] : [] };
});
await caso('R05', M, 'Planilla grande', 'Apertura, guardado, exportación y versionado de la planilla de 1.000 líneas', 'Apertura < 2 s; exportaciones < 5 s', async (v) => {
  const ap = await medir('Abrir planilla 1.000 líneas', `/planillas/${plG}`, 5);
  const t = {};
  let r = await A.patch(`/planillas/${plG}`, { tipoCambio: '7400' });
  t.cambioTc = Math.round(r.ms);
  r = await A.get(`/planillas/${plG}/exportar/excel`, { bin: true });
  t.excel = Math.round(r.ms);
  t.excelKB = Math.round(r.body.length / 1024);
  r = await A.get(`/planillas/${plG}/exportar/pdf`, { bin: true });
  t.pdf = Math.round(r.ms);
  t.pdfKB = Math.round(r.body.length / 1024);
  await A.post(`/planillas/${plG}/enviar-revision`);
  await A.post(`/planillas/${plG}/aprobar`);
  r = await A.post(`/planillas/${plG}/nueva-version`);
  t.nuevaVersion = Math.round(r.ms);
  t.nuevaVersionStatus = r.status;
  resultados.planillaGrande = { apertura: ap, ...t };
  resultados.mediciones.push({ ...ap, escenario: 'planilla 1.000 líneas' });
  v(ap.p95 < 2000 && t.excel < 5000 && t.pdf < 5000 && r.status === 201, JSON.stringify(t));
  return { obtenido: `apertura p50 ${ap.p50} ms (${ap.kb} KB); cambio de TC ${t.cambioTc} ms; Excel ${t.excel} ms (${t.excelKB} KB); PDF ${t.pdf} ms (${t.pdfKB} KB); nueva versión ${t.nuevaVersion} ms` };
});
await caso('R06', M, 'Concurrencia', 'Carga concurrente: 50 solicitudes simultáneas de lectura × 4 rondas', 'Sin errores HTTP; p95 < 3 s', async (v) => {
  const rutas = ['/dashboard', '/proyectos?pageSize=25', '/componentes?q=camara&pageSize=25', `/planillas/${plG}`];
  const t = [];
  let errores = 0;
  const cpu = [];
  for (let ronda = 0; ronda < 4; ronda++) {
    const ps = Array.from({ length: 50 }, (_, i) => A.get(rutas[i % rutas.length]));
    const muestreo = setInterval(() => cpu.push(recursos()), 200);
    const res = await Promise.all(ps);
    clearInterval(muestreo);
    for (const r of res) {
      t.push(r.ms);
      if (r.status >= 400) errores++;
    }
  }
  const pico = cpu.reduce((a, b) => (b.cpu > a.cpu ? b : a), { cpu: 0, rssMB: 0 });
  resultados.concurrencia = { solicitudes: t.length, p50: pct(t, 50), p95: pct(t, 95), max: Math.round(Math.max(...t)), errores, picoCpu: pico.cpu, rssMB: Math.max(...cpu.map((c) => c.rssMB)) };
  v(errores === 0 && pct(t, 95) < 3000, JSON.stringify(resultados.concurrencia));
  return { obtenido: `${t.length} solicitudes; p50 ${pct(t, 50)} ms; p95 ${pct(t, 95)} ms; máx ${Math.round(Math.max(...t))} ms; errores ${errores}; CPU pico ${pico.cpu}% (acumulado ps); RSS máx ${resultados.concurrencia.rssMB} MB` };
});
await caso('R07', M, 'Bloqueos', 'Escrituras concurrentes sobre la misma planilla (20 simultáneas)', 'Todas completas, sin interbloqueos, totales consistentes', async (v) => {
  const pl = (await A.post(`/proyectos/${proyGrande}/planillas`, { nombre: 'Concurrencia escrituras' })).body.id;
  const it = (await A.post(`/planillas/${pl}/items`, { descripcion: 'x' })).body.items[0].id;
  const res = await Promise.all(compIds.concat(compIds).map((c) => A.post(`/items/${it}/componentes`, { idComponente: c, cantidad: '1' })));
  const st = res.map((r) => r.status);
  const { recalculoIndependiente } = await import('./func-costeo.mjs');
  const rc = recalculoIndependiente(pl);
  const locks = sql1(`SELECT count(*) FROM pg_locks WHERE NOT granted`);
  v(st.every((s) => s === 201) && rc.consistente && locks === '0', `${st.join(',')}; consistente ${rc.consistente}`);
  return { obtenido: `${st.filter((s) => s === 201).length}/20 OK; máx ${Math.round(Math.max(...res.map((r) => r.ms)))} ms; totales consistentes ${rc.consistente}; bloqueos en espera ${locks}` };
});
await caso('R08', M, 'Memoria', 'Uso de memoria del proceso API durante la prueba', 'Sin crecimiento descontrolado', async (v) => {
  const r = recursos();
  resultados.recursos.push({ escenario: 'final', ...r });
  const ini = resultados.recursos[0].rssMB;
  v(r.rssMB < 600, `RSS ${ini} → ${r.rssMB} MB`);
  return { obtenido: resultados.recursos.map((x) => `${x.escenario}: ${x.rssMB} MB`).join('; ') };
});
writeFileSync(join(EVID, 'rendimiento.json'), JSON.stringify(resultados, null, 2));
guardar('rendimiento', { resultados });
