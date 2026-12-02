#!/usr/bin/env bash
# Ejecuta la auditoría completa sobre un entorno limpio, en orden. Requiere la web en :3000 (next start).
set -uo pipefail
cd "$(dirname "$0")"
E=../evidencias
rm -f $E/resultados-*.json
# Pausa entre suites: el anti-replay TOTP rechaza un paso ya usado; se espera a que avance el reloj
pausa() { sleep 65; }
./reiniciar-entorno.sh > /dev/null
node ejecutar-funcional.mjs > $E/salida-funcional.txt 2>&1; tail -1 $E/salida-funcional.txt
pausa; node tecnica.mjs > $E/salida-tecnica.txt 2>&1; tail -1 $E/salida-tecnica.txt
pausa; node rendimiento.mjs > $E/salida-rendimiento.txt 2>&1; tail -1 $E/salida-rendimiento.txt
pausa; WEB_EXT="${WEB_EXT:-http://$(hostname -I | awk '{print $1}'):3000}" node adversarial.mjs > $E/salida-adversarial.txt 2>&1; tail -1 $E/salida-adversarial.txt
pausa; node ui.mjs > $E/salida-ui.txt 2>&1; tail -1 $E/salida-ui.txt
pausa; node sonda-venta.mjs > $E/salida-sonda-venta.txt 2>&1; cat $E/salida-sonda-venta.txt
pausa; node extra.mjs > $E/salida-extra.txt 2>&1; tail -1 $E/salida-extra.txt
