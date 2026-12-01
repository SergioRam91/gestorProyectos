/**
 * Instalador: deja el sistema listo para usar en esta computadora.
 *   node scripts/instalar.mjs
 *
 * Requisitos previos: Node.js 22 y un servidor PostgreSQL 16 en marcha.
 * Pasos: verifica Node → pregunta la conexión a PostgreSQL y el administrador → genera
 * apps/api/.env con claves aleatorias → instala dependencias → crea la base de datos y
 * sus tablas → carga los catálogos iniciales → compila la API y la web.
 *
 * Modo sin preguntas (ej. servidores): definir INSTALAR_DATABASE_URL, INSTALAR_ADMIN_EMAIL
 * e INSTALAR_ADMIN_PASSWORD y ejecutar con --sin-preguntas.
 */
import { randomBytes } from 'crypto';
import { existsSync, writeFileSync } from 'fs';
import { join } from 'path';
import { createInterface } from 'readline/promises';
import { c, leerEnv, pnpm, RAIZ } from './comun.mjs';

const SIN_PREGUNTAS = process.argv.includes('--sin-preguntas');
const RUTA_ENV = join(RAIZ, 'apps', 'api', '.env');

const rl = SIN_PREGUNTAS ? null : createInterface({ input: process.stdin, output: process.stdout });
async function preguntar(texto, porDefecto = '') {
  if (!rl) return porDefecto;
  const r = (await rl.question(`  ${texto}${porDefecto ? ` [${porDefecto}]` : ''}: `)).trim();
  return r || porDefecto;
}

const passwordValida = (p) => p.length >= 12 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p);
const generarPassword = () => `Nexo-${randomBytes(6).toString('hex')}-${randomBytes(2).toString('hex').toUpperCase()}a9`;

async function main() {
  console.log('\n\x1b[1mInstalación de Nexo — Preventa y costeo\x1b[0m');

  c.paso('1/6 Verificando requisitos');
  const mayor = Number(process.versions.node.split('.')[0]);
  if (mayor < 20) throw new Error(`Se requiere Node.js 22 (tiene ${process.versions.node}). Descárguelo de https://nodejs.org`);
  c.ok(`Node.js ${process.versions.node}`);

  c.paso('2/6 Configuración');
  let env = leerEnv(RUTA_ENV);
  let reutilizar = false;
  if (env.DATABASE_URL && env.JWT_SECRET && env.MFA_ENCRYPTION_KEY) {
    reutilizar = SIN_PREGUNTAS || (await preguntar('Ya existe una configuración (apps/api/.env). ¿Mantenerla? (s/n)', 's')).toLowerCase().startsWith('s');
  }
  let passwordGenerada = null;
  if (!reutilizar) {
    let databaseUrl = process.env.INSTALAR_DATABASE_URL;
    if (!databaseUrl) {
      console.log('  Datos del servidor PostgreSQL (el usuario debe poder crear bases de datos):');
      const host = await preguntar('Servidor', 'localhost');
      const puerto = await preguntar('Puerto', '5432');
      const usuario = await preguntar('Usuario', 'postgres');
      const clave = await preguntar('Contraseña de PostgreSQL');
      const base = await preguntar('Nombre de la base de datos a crear/usar', 'nexo');
      databaseUrl = `postgresql://${encodeURIComponent(usuario)}:${encodeURIComponent(clave)}@${host}:${puerto}/${base}?schema=public`;
    }
    const adminEmail = (process.env.INSTALAR_ADMIN_EMAIL ?? (await preguntar('Correo del administrador', 'admin@empresa.com'))).toLowerCase();
    let adminPassword = process.env.INSTALAR_ADMIN_PASSWORD ?? (await preguntar('Contraseña del administrador (Enter = generar una segura)'));
    if (!adminPassword) adminPassword = passwordGenerada = generarPassword();
    while (!passwordValida(adminPassword)) {
      if (SIN_PREGUNTAS) throw new Error('INSTALAR_ADMIN_PASSWORD debe tener 12+ caracteres con mayúsculas, minúsculas y números');
      c.aviso('La contraseña necesita 12 caracteres o más, con mayúsculas, minúsculas y números.');
      adminPassword = (await preguntar('Contraseña del administrador (Enter = generar una segura)')) || (passwordGenerada = generarPassword());
    }
    env = {
      NODE_ENV: 'production',
      PORT: '4000',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: randomBytes(48).toString('base64'),
      MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      COOKIE_SECURE: 'false',
      CORS_ORIGIN: 'http://localhost:3000',
      SEED_ADMIN_EMAIL: adminEmail,
      SEED_ADMIN_PASSWORD: adminPassword,
    };
    const contenido = [
      '# Generado por scripts/instalar.mjs. NO compartir ni subir a ningún repositorio.',
      '# COOKIE_SECURE=true cuando el sistema se publique detrás de HTTPS.',
      ...Object.entries(env).map(([k, v]) => `${k}=${v}`),
      '',
    ].join('\n');
    writeFileSync(RUTA_ENV, contenido, { mode: 0o600 });
    c.ok('Configuración guardada en apps/api/.env (con claves aleatorias nuevas)');
  } else c.ok('Se mantiene la configuración existente');
  rl?.close();

  c.paso('3/6 Instalando dependencias (puede tardar unos minutos)');
  await pnpm(['install', '--frozen-lockfile']);

  c.paso('4/6 Creando la base de datos y sus tablas');
  await pnpm(['--filter', '@erp/shared', 'build']);
  await pnpm(['--filter', '@erp/api', 'exec', 'prisma', 'generate']);
  await pnpm(['--filter', '@erp/api', 'exec', 'prisma', 'migrate', 'deploy'], { env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' } });

  c.paso('5/6 Cargando catálogos iniciales y el administrador');
  await pnpm(['--filter', '@erp/api', 'seed']);

  c.paso('6/6 Compilando la aplicación');
  await pnpm(['--filter', '@erp/api', 'build']);
  await pnpm(['--filter', '@erp/web', 'build'], { env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });

  console.log('\n\x1b[32m\x1b[1mInstalación completa.\x1b[0m\n');
  console.log('  Para iniciar el sistema:   node scripts/iniciar.mjs');
  console.log('  Luego abra:                http://localhost:3000');
  console.log(`  Usuario administrador:     ${env.SEED_ADMIN_EMAIL}`);
  if (passwordGenerada) console.log(`  Contraseña generada:       \x1b[1m${passwordGenerada}\x1b[0m   (anótela: no se vuelve a mostrar)`);
  console.log('\n  En el primer ingreso deberá activar el doble factor con Google o Microsoft Authenticator.\n');
}

main().catch((e) => {
  rl?.close();
  c.error(e.message);
  if (/P1000|P1001|authentication|ECONNREFUSED|Can't reach database/i.test(String(e.message))) {
    c.aviso('Revise que PostgreSQL esté en marcha y que usuario/contraseña sean correctos (vuelva a ejecutar el instalador).');
  }
  process.exit(1);
});
