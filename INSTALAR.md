# Instalación rápida (Windows, Mac o Linux)

Son **3 pasos**. El instalador hace todo lo demás: crea la configuración con claves seguras, la base de datos, las tablas, los datos iniciales y compila el sistema.

## 1. Instalar los programas necesarios (una sola vez)

| Programa | Dónde | Nota |
|---|---|---|
| **Node.js 22 (LTS)** | https://nodejs.org | Instalación normal, "siguiente, siguiente". |
| **PostgreSQL 16** | https://www.postgresql.org/download/ | Anote la **contraseña del usuario `postgres`** que le pide el instalador. |
| **Google Authenticator** o **Microsoft Authenticator** | Tienda de su celular | Para el doble factor obligatorio. |

## 2. Instalar el sistema

Descomprima `gestorProyectos.zip`, abra una terminal **dentro de la carpeta `gestorProyectos`** y ejecute:

```
node scripts/instalar.mjs
```

> En Windows: abra la carpeta en el Explorador, escriba `cmd` en la barra de direcciones y presione Enter; se abre la terminal en esa carpeta.

El instalador le preguntará:

- **Datos de PostgreSQL**: servidor (`localhost`), puerto (`5432`), usuario (`postgres`) y la contraseña que anotó. La base de datos se crea sola.
- **Correo y contraseña del administrador**: si presiona Enter en la contraseña, se genera una segura y se muestra al final (**anótela**).

Tarda unos minutos la primera vez (descarga dependencias y compila).

## 3. Iniciar el sistema

```
node scripts/iniciar.mjs
```

Abra **http://localhost:3000** en el navegador. Para detenerlo, presione `Ctrl + C` en la terminal. Cada vez que quiera usarlo, repita solo este paso.

## Primer ingreso

1. Ingrese con el correo y la contraseña del administrador.
2. Escanee el código QR con la app autenticadora y escriba el código de 6 dígitos.
3. **Guarde los 10 códigos de recuperación** (se muestran una sola vez).
4. Registre el tipo de cambio en **Catálogo › Maestros › Tipos de cambio**; luego cargue marcas, distribuidores, componentes, empresas y proyectos.

## Problemas frecuentes

| Mensaje | Solución |
|---|---|
| `node` no se reconoce como comando | Instale Node.js y abra una **nueva** terminal. |
| No puede conectarse a la base de datos / autenticación fallida | Verifique que PostgreSQL esté iniciado y que la contraseña de `postgres` sea correcta. Vuelva a ejecutar el instalador. |
| El puerto 3000 o 4000 está en uso | Cierre la otra aplicación que lo usa o reinicie la computadora. |
| Perdí el celular con el autenticador | Ingrese con un código de recuperación, o pida a otro administrador que restablezca su doble factor (*Administración › Usuarios*). |

## Importante

- El archivo `apps/api/.env` contiene las claves del sistema: **no lo comparta ni lo suba a internet**. Si lo pierde, los usuarios deberán volver a activar el doble factor.
- Haga copias de seguridad de la base de datos PostgreSQL periódicamente.
- Para usarlo desde otras computadoras de la red o publicarlo en internet, se recomienda instalarlo en un servidor con HTTPS (ver `README.md`, sección Docker).
