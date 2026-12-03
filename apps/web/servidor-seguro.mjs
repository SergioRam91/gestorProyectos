/**
 * DEF-007 — Punto de entrada público del frontend.
 *
 * Next reenvía a la API la cabecera X-Forwarded-For que envía el navegador tal como llega, sin agregar
 * la IP real. Un atacante podía elegir su IP: evadía el límite de intentos y falseaba la auditoría.
 * Este servidor recibe las conexiones públicas, DESCARTA las cabeceras de IP del cliente y escribe la
 * IP real del socket; luego reenvía a Next, que escucha solo en 127.0.0.1.
 *
 * Uso: node servidor-seguro.mjs <comando que inicia Next...>
 *   next start:  node servidor-seguro.mjs next start -p 3101 -H 127.0.0.1
 *   standalone:  node servidor-seguro.mjs node apps/web/server.js   (PORT/HOSTNAME se fijan aquí)
 * Variables: PORT (público, 3000) · PUERTO_INTERNO (3101) · SALTOS_PROXY_CONFIABLES (0): cantidad de
 * proxies propios delante de este servidor cuyo X-Forwarded-For se acepta (p. ej. 1 detrás de nginx).
 */
import { spawn } from 'node:child_process';
import http from 'node:http';

const PUERTO = Number(process.env.PORT ?? 3000);
const INTERNO = Number(process.env.PUERTO_INTERNO ?? 3101);
const SALTOS = Number(process.env.SALTOS_PROXY_CONFIABLES ?? 0);
const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  console.error('Indique el comando que inicia Next (ver encabezado del archivo)');
  process.exit(1);
}

const hijo = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, PORT: String(INTERNO), HOSTNAME: '127.0.0.1' } });
hijo.on('exit', (code) => process.exit(code ?? 1));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => hijo.kill(s));

/** IP real del cliente: la del socket, o la que agregó el último proxy propio confiable. */
export function ipCliente(remota, xff, saltos = SALTOS) {
  const socket = String(remota ?? '').replace(/^::ffff:/, '');
  if (saltos <= 0) return socket;
  const cadena = String(xff ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return cadena.length >= saltos ? cadena[cadena.length - saltos] : socket;
}

const servidor = http.createServer((req, res) => {
  const headers = { ...req.headers };
  const ip = ipCliente(req.socket.remoteAddress, headers['x-forwarded-for']);
  for (const h of ['x-forwarded-for', 'x-real-ip', 'forwarded', 'x-client-ip', 'cf-connecting-ip', 'true-client-ip']) delete headers[h];
  headers['x-forwarded-for'] = ip;
  const destino = http.request({ host: '127.0.0.1', port: INTERNO, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  destino.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('El servidor web se está iniciando; reintente en unos segundos.');
  });
  req.pipe(destino);
});
servidor.listen(PUERTO, () => console.log(`Frontend en http://localhost:${PUERTO} (Next interno en 127.0.0.1:${INTERNO})`));
