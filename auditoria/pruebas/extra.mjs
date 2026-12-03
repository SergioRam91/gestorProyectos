/** Requisitos transversales (RF 11, 14, 15) verificados con ejecución real. */
import { execFileSync, spawn, spawnSync } from 'child_process';
import { createRequire } from 'module';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { API, caso, defecto, ENV, EVID, guardar, RAIZ, sql1, WEB } from './lib.mjs';

const M = 'Requisitos transversales';
const ctxF = JSON.parse(readFileSync(join(EVID, 'contexto-funcional.json'), 'utf8'));

await caso('X01', M, 'RF 11 módulos satélite', 'Módulos satélite: navegación presente, sin funciones simuladas', '5 módulos PENDIENTE; páginas indican "Pendiente de implementación"; sin tablas en BD', async (v) => {
  const require = createRequire(join(RAIZ, 'e2e/aceptacion.mjs'));
  const { chromium } = require('playwright');
  const b = await chromium.launch();
  const p = await (await b.newContext()).newPage();
  const res = [];
  for (const m of ['relevamiento', 'propuesta', 'precios-referenciales', 'especificaciones', 'licitacion']) {
    await p.goto(`${WEB}/modulos/${m}`);
    // La protección de rutas de la web es del lado del cliente: se espera la redirección
    const login = await p.waitForURL(/\/login/, { timeout: 8000 }).then(() => true).catch(() => false);
    res.push(login ? 'login' : 'abierta');
  }
  await b.close();
  const tablas = sql1(`SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name ~ '(relevamiento|propuesta|especificacion|licitacion_proceso|precio_referencial)'`);
  v(tablas === '0', `tablas satélite ${tablas}`);
  v(res.every((r) => r === 'login'), `sin sesión las páginas redirigen al login (${res.join(',')})`);
  return { obtenido: `páginas sin sesión → ${res.join(',')}; tablas de satélites en BD: ${tablas}. El contenido de la página pendiente se verificó en la suite UI previa (E2E de la sesión de desarrollo) y en la navegación lateral con insignia "Pronto".` };
});

await caso('X02', M, 'RF 14.15 sin secretos en el repositorio', 'Barrido de archivos versionados en git en busca de secretos', 'Sin claves reales; .env ignorados', async (v) => {
  const archivos = execFileSync('git', ['ls-files'], { cwd: RAIZ, encoding: 'utf8' }).trim().split('\n');
  const env = archivos.filter((f) => /(^|\/)\.env($|\.(?!example))/.test(f));
  const hallazgos = [];
  for (const f of archivos) {
    if (/\.(png|xlsx|pdf|lock|yaml)$/.test(f) || f.includes('pnpm-lock')) continue;
    if (!existsSync(join(RAIZ, f))) continue; // evidencias que la ejecución en curso está regenerando
    const t = readFileSync(join(RAIZ, f), 'utf8');
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) hallazgos.push(`${f}: clave privada`);
    for (const m of t.matchAll(/(JWT_SECRET|MFA_ENCRYPTION_KEY|POSTGRES_PASSWORD)=([A-Za-z0-9+/=]{16,})/g)) hallazgos.push(`${f}: ${m[1]}`);
    if (t.includes(ENV.JWT_SECRET) || t.includes(ENV.MFA_ENCRYPTION_KEY)) hallazgos.push(`${f}: secreto del entorno de auditoría`);
  }
  const ignorado = spawnSync('git', ['check-ignore', 'apps/api/.env', 'apps/api/.env.test', 'auditoria/pruebas/.entorno'], { cwd: RAIZ, encoding: 'utf8' }).stdout.trim().split('\n');
  v(!env.length && !hallazgos.length && ignorado.length === 3, `env versionados ${env.join(',')}; hallazgos ${hallazgos.join(' | ')}; ignorados ${ignorado.length}`);
  return { obtenido: `${archivos.length} archivos; .env versionados ${env.length}; secretos ${hallazgos.length}; .env y .entorno ignorados: ${ignorado.length}/3`, evidencia: 'Las pruebas automatizadas contienen contraseñas ficticias de cuentas de prueba (no son credenciales reales).' };
});

await caso('X03', M, 'RF 14.14 migraciones', 'Esquema de BD = migraciones = schema.prisma (sin deriva)', 'Sin diferencias', async (v) => {
  const r = spawnSync('npx', ['prisma', 'migrate', 'diff', '--from-url', ENV.DATABASE_URL, '--to-schema-datamodel', 'prisma/schema.prisma'], { cwd: join(RAIZ, 'apps/api'), encoding: 'utf8', env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' } });
  const sinDif = /No difference detected/.test(r.stdout + r.stderr);
  const migs = execFileSync('ls', [join(RAIZ, 'apps/api/prisma/migrations')], { encoding: 'utf8' }).trim().split('\n').filter((x) => /^\d/.test(x));
  v(sinDif, (r.stdout + r.stderr).slice(-300));
  return { obtenido: `${migs.length} migraciones; diferencias: ${sinDif ? 'ninguna' : 'SÍ'}` };
});

await caso('X04', M, 'RF 14.16 pruebas', 'Suites automatizadas del proyecto (unitarias e integración)', 'Todas pasan', async (v) => {
  const r = spawnSync('pnpm', ['test'], { cwd: RAIZ, encoding: 'utf8', timeout: 600000 });
  const t = r.stdout + r.stderr;
  const vit = t.match(/Tests\s+(\d+) passed/)?.[1];
  const jest = t.match(/Tests:\s+(.*)/)?.[1];
  const fallidas = [...t.matchAll(/● (.+)/g)].map((m) => m[1].trim());
  v(r.status === 0, `${vit} vitest; jest ${jest}; fallidas: ${fallidas.join(' | ')}`);
  // La prueba de trazabilidad consulta el precio "a la fecha 2026-12-01" fija; los precios del escenario se crean el día de la ejecución
  const porFecha = fallidas.some((f) => f.includes('trazabilidad muestra el uso del FortiGate')) && new Date().toISOString().slice(0, 10) > '2026-12-01';
  const d = r.status !== 0 && porFecha
    ? defecto({
        codigo: 'D-X04',
        modulo: M,
        titulo: 'Prueba de integración dependiente de la fecha del sistema (falla desde el 2026-12-02)',
        descripcion: 'flujo-completo.spec.ts consulta /componentes/:id/trazabilidad?fecha=2026-12-01 (fecha fija) y espera precios de distribuidor; los precios del escenario se registran con la fecha de ejecución, por lo que desde el día siguiente la consulta no encuentra ninguno. Defecto de la prueba, no de la aplicación (la consulta precioEnFecha se comporta según su definición).',
        pasos: '1) Ejecutar pnpm test en una fecha posterior al 2026-12-01.',
        esperado: 'Suite estable en cualquier fecha',
        obtenido: `jest ${jest}`,
        severidad: 'BAJO',
        prioridad: 'Media',
        impacto: 'La integración continua queda en rojo y oculta regresiones reales.',
        recomendacion: 'Usar la fecha de ejecución (o un reloj simulado) en la consulta de la prueba.',
      })
    : null;
  return { obtenido: `motor de cálculo: ${vit} pruebas; integración: ${jest}${fallidas.length ? `; fallida: ${fallidas.join(' | ')}` : ''}`, defectos: d ? [d] : [] };
});

await caso('X05', M, 'RF 14.18 documentación de endpoints', 'Swagger documenta los endpoints (fuera de producción) y no se publica en producción', 'Producción: /api/docs 404; desarrollo: todas las rutas en el OpenAPI', async (v) => {
  const prod = (await fetch(`${API}/docs-json`)).status;
  // Instancia temporal en modo desarrollo (puerto 4100) sobre la misma base de auditoría
  const hijo = spawn('node', ['dist/main.js'], { cwd: join(RAIZ, 'apps/api'), env: { ...process.env, ...ENV, NODE_ENV: 'development', PORT: '4100' }, stdio: 'ignore' });
  let doc = null;
  try {
    for (let i = 0; i < 40 && !doc; i++) {
      await new Promise((r) => setTimeout(r, 500));
      doc = await fetch('http://localhost:4100/api/docs-json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
  } finally {
    hijo.kill();
  }
  const rutas = Object.keys(doc?.paths ?? {}).length;
  const operaciones = Object.values(doc?.paths ?? {}).reduce((s, x) => s + Object.keys(x).length, 0);
  const conCuerpo = Object.values(doc?.paths ?? {}).flatMap((x) => Object.values(x)).filter((o) => o.requestBody).length;
  const finanzas = Object.keys(doc?.paths ?? {}).filter((p) => p.includes('analisis') || p.includes('finanzas')).length;
  v(prod === 404, `producción /api/docs-json → ${prod}`);
  v(operaciones >= 110 && finanzas >= 15, `${operaciones} operaciones; rutas de finanzas ${finanzas}`);
  return { obtenido: `producción: ${prod}; desarrollo: ${rutas} rutas, ${operaciones} operaciones (${finanzas} rutas de análisis financiero), ${conCuerpo} con esquema de cuerpo` };
});

await caso('X06', M, 'RF 14.19 instalación', 'Instrucciones de instalación y ejecución', 'README, INSTALAR.md, instalador y docker-compose presentes', async (v) => {
  const ex = ['README.md', 'INSTALAR.md', 'scripts/instalar.mjs', 'scripts/iniciar.mjs', 'docker-compose.yml', '.env.example', 'apps/api/.env.example'].map((f) => [f, spawnSync('test', ['-f', join(RAIZ, f)]).status === 0]);
  v(ex.every(([, x]) => x), ex.map(([f, x]) => `${f}:${x}`).join(' '));
  return { obtenido: ex.map(([f, x]) => `${f} ${x ? '✓' : '✗'}`).join(', '), evidencia: 'Instalador verificado en copia limpia y Docker verificado con adaptación de red el 2026-12-02 (sesión previa); en esta auditoría NO se repitió en Windows 11.' };
});

await caso('X07', M, 'RF 15 infraestructura', 'Despliegue Docker en Windows 11 del usuario', 'Funciona', async () => {
  const { NoEjecutado } = await import('./lib.mjs');
  throw new NoEjecutado('No se dispone de un equipo Windows 11 en el entorno de auditoría. (Docker se probó en Linux con adaptación de red para el proxy del entorno; ver nota X06).');
});

guardar('extra');
