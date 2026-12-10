# TeamTask - DevOps e infraestructura

## Responsable

Cristopher Mauricio Cuevas Medina.

Ingeniería en Sistemas Computacionales.
Universidad Autónoma de Aguascalientes.

## Objetivo

Configurar la infraestructura de TeamTask,
automatizar las pruebas del sistema y preparar
el proceso de integración y despliegue continuo.

## Tecnologías utilizadas

- Node.js
- Express
- MySQL
- Docker
- Docker Compose
- GitHub Actions
- Jest
- Supertest
- Playwright
- Caddy

## Arquitectura

TeamTask utiliza un backend desarrollado con
Node.js y Express, conectado a una base de
datos MySQL.

Docker Compose permite administrar ambos
servicios dentro de un entorno reproducible.

La información de MySQL se conserva mediante
un volumen persistente.

## Requisitos de instalación

- Git.
- Docker Desktop o Docker Engine.
- Docker Compose.
- Node.js 22 para desarrollo local.

## Configuración de variables de entorno

Copiar el archivo .env.example y crear
un archivo llamado .env.

Configurar las siguientes variables:

- PORT
- APP_PORT
- DB_HOST
- DB_PORT
- DB_USER
- DB_PASSWORD
- DB_NAME
- DB_ROOT_PASSWORD
- JWT_SECRET

Variables opcionales:

- LOGIN_RATE_LIMIT: intentos de inicio de sesión
  fallidos permitidos por IP cada 15 minutos (10 por omisión).
- TRUST_PROXY: definir como true cuando la aplicación
  está detrás de Caddy, para que el límite de intentos
  use la IP real del cliente.

Las contraseñas deben ser diferentes y seguras.

El archivo .env no debe incluirse en GitHub.

## Instalación y ejecución

Desde la carpeta Project-TT ejecutar:

    docker compose config --quiet

Al crearse por primera vez, el contenedor de MySQL
ejecuta los cuatro scripts del esquema en orden:

1. db/createUsersTable.sql
2. db/createProjectsAndMembersTables.sql
3. db/createTasksTable.sql
4. db/createHistoryTable.sql
5. db/createUserSkillsTable.sql
6. db/createTaskCommentsTable.sql
7. db/createNotificationsTable.sql
8. db/createTaskAttachmentsTable.sql

Construir e iniciar los contenedores:

    docker compose up -d --build --wait

Consultar el estado de los servicios:

    docker compose ps

Consultar los registros del backend:

    docker compose logs app

Consultar los registros de MySQL:

    docker compose logs db

Detener los servicios:

    docker compose down

## Acceso a la aplicación

Frontend:

    http://localhost:3000/login.html

Verificación del servidor:

    http://localhost:3000/api/health

La ruta de verificación comprueba la
disponibilidad del backend y la conexión
con la base de datos.

## Pruebas automatizadas

Se utilizan Jest y Supertest para comprobar
el comportamiento del backend.

Playwright permite realizar pruebas E2E
mediante un navegador.

Scripts disponibles (desde Project-TT):

    npm test                 # pruebas de integración (Jest)
    npm run test:coverage    # integración con reporte de cobertura
    npm run seed:e2e         # crea los usuarios de prueba E2E
    npm run test:e2e         # E2E por HTTP contra el servidor en ejecución
    npm run test:browser     # E2E en navegador con Playwright

Las pruebas de integración y la siembra sólo se
ejecutan con NODE_ENV=test y DB_NAME=teamtask_test,
para no tocar datos reales.

La configuración de Jest está en package.json
(tests/**/*.test.js, excluye tests/e2e); la E2E por
HTTP usa jest.e2e.config.js y Playwright usa
playwright.config.cjs (carpeta browser-tests,
Chromium, URL base en E2E_BASE_URL).

Escenarios implementados:

- Disponibilidad del servidor y conexión con MySQL.
- Disponibilidad de la pantalla de login.
- Login correcto e incorrecto, token expirado o falsificado.
- Registro de usuarios sólo por administradores.
- Límite de intentos de inicio de sesión.
- Proyectos: creación, permisos del líder, integrantes.
- Tareas: creación, asignación, cambios de estado e historial.
- Flujo completo en navegador: el líder crea un proyecto,
  agrega un integrante, crea y asigna una tarea, y el
  integrante cambia su estado.

El detalle de pruebas por archivo está en
docs/Sprint3.md.

## Integración continua (CI)

El archivo .github/workflows/ci.yml define
el pipeline de integración continua.

El pipeline realiza las siguientes actividades:

1. Descarga el repositorio.
2. Configura Node.js.
3. Instala las dependencias.
4. Prepara una base de datos MySQL temporal con
   los cuatro scripts del esquema.
5. Ejecuta las pruebas de integración y genera
   el reporte de cobertura.
6. Crea los usuarios de prueba E2E (seed).
7. Inicia el servidor y ejecuta las pruebas E2E
   por HTTP y en navegador (Playwright).
8. Almacena las evidencias de las pruebas.

La integración continua se activa mediante
push y pull request en las ramas configuradas.

## Despliegue continuo (CD) en Railway

La aplicación de producción corre en Railway con dos servicios: la app
(construida desde `Project-TT/Dockerfile`) y un MySQL administrado. Railway
da la URL pública con HTTPS, así que en producción no se usa Caddy; el
`compose.yaml` y el `Caddyfile` se conservan para levantar el mismo
entorno en un servidor propio o en local.

El archivo `.github/workflows/deploy.yml` despliega automáticamente cuando
el CI termina con éxito en `main` (también puede ejecutarse a mano desde
`main` en la pestaña Actions):

1. Sube `Project-TT` a Railway con `railway up`.
2. Railway construye la imagen de producción del `Dockerfile`.
3. Al arrancar, el contenedor ejecuta `node scripts/initSchema.js`, que
   crea las tablas que falten sin tocar los datos, y luego inicia el
   servidor.
4. El workflow comprueba `/api/health` en la URL pública.

### Configuración inicial (una sola vez)

En Railway:

1. Crear un proyecto vacío y agregar una base de datos **MySQL**
   (New → Database → MySQL). Su nombre por omisión es `MySQL`.
2. Agregar un servicio vacío (New → Empty Service) llamado `teamtask`.
   **No** conectarlo al repositorio de GitHub: el despliegue lo hace el
   workflow, sólo después de que el CI pasa.
3. En el servicio `teamtask` → Variables, definir:

   | Variable | Valor |
   |---|---|
   | `DB_HOST` | `${{MySQL.MYSQLHOST}}` |
   | `DB_PORT` | `${{MySQL.MYSQLPORT}}` |
   | `DB_USER` | `${{MySQL.MYSQLUSER}}` |
   | `DB_PASSWORD` | `${{MySQL.MYSQLPASSWORD}}` |
   | `DB_NAME` | `${{MySQL.MYSQLDATABASE}}` |
   | `JWT_SECRET` | Valor nuevo y aleatorio: `openssl rand -hex 48` |
   | `TRUST_PROXY` | `true` |
   | `LOGIN_RATE_LIMIT` | `10` |

   `NODE_ENV=production` ya viene en la imagen y Railway define `PORT`.
4. En el servicio `teamtask` → Settings → Networking → Generate Domain.
5. En Project Settings → Tokens, crear un **token de proyecto** para el
   entorno `production`.

En GitHub (Settings → Environments → `production`):

| Tipo | Nombre | Valor |
|---|---|---|
| Secret | `RAILWAY_TOKEN` | Token de proyecto del paso 5 |
| Variable | `RAILWAY_SERVICE` | `teamtask` |
| Variable | `TEAMTASK_URL` | `https://<dominio generado>.up.railway.app` |

Después, ejecutar el workflow **TeamTask CD** a mano desde `main` (o
fusionar a `main`).

### Primer administrador en producción

Los usuarios de demostración (`npm run seed:demo`) tienen contraseñas
públicas y el script se niega a correr en producción. El primer
administrador se crea con una contraseña propia, dentro del contenedor:

    npm install --global @railway/cli
    railway login
    railway link            # elegir el proyecto y el servicio teamtask
    railway ssh
    node src/createAdmin.js

Si la red bloquea SSH (puerto 22), el administrador se crea al desplegar
con variables de entorno, que `src/bootstrapAdmin.js` lee al arrancar:

    railway variable set --service teamtask --skip-deploys ADMIN_EMAIL=<correo> ADMIN_NAME=<nombre>
    railway variable set --service teamtask --stdin ADMIN_PASSWORD

(`--stdin` evita que la contraseña quede en el historial de la terminal.)
Por omisión sólo actúa si la base no tiene usuarios. Para agregar un
administrador cuando ya hay otros usuarios, definir también
`ADMIN_ALLOW_EXISTING=true`: lo crea sólo si ese correo no está registrado
y nunca modifica una cuenta existente. Nunca imprime la contraseña.
Railway redespliega al cambiar variables; al ver en los registros
(`railway logs`) "Administrador inicial creado", borrar las variables:

    railway variable delete --service teamtask ADMIN_EMAIL
    railway variable delete --service teamtask ADMIN_PASSWORD
    railway variable delete --service teamtask ADMIN_NAME
    railway variable delete --service teamtask ADMIN_ALLOW_EXISTING

Desde el panel, el administrador registra a los líderes e integrantes.
Las credenciales para la evaluación se entregan por un medio privado,
nunca en el repositorio.

### Secretos

- Ningún secreto está en el repositorio: los de producción viven en las
  variables de Railway y en el entorno `production` de GitHub; el CI usa
  valores de prueba que sólo sirven para su MySQL temporal.
- `Project-TT/.env` llegó a versionarse en el pasado (commit `4fb457a`) y
  se retiró en `9c032e7`. Su `JWT_SECRET` sólo se usó en equipos de
  desarrollo y no se reutiliza: producción usa uno nuevo generado con
  `openssl rand -hex 48`. Cada integrante debe cambiar también el
  `JWT_SECRET` de su `.env` local.

### Despliegue alternativo en servidor propio

Con un servidor Linux con Docker, el mismo entorno se levanta con
`docker compose --env-file <archivo> up -d --build --wait` y Caddy
(`Caddyfile`, variable `TEAMTASK_DOMAIN`) como proxy inverso con HTTPS.

## Seguridad

Las medidas de infraestructura incluyen:

- Protección de variables de entorno (Railway y entorno `production`
  de GitHub; `.env` excluido por `.gitignore` y `.dockerignore`).
- Exclusión de credenciales del repositorio.
- Separación de pruebas y producción (`teamtask_test`, `NODE_ENV=test`).
- Contenedor del backend sin privilegios root (usuario `node`).
- Base de datos sin puerto público (red privada de Railway; en Compose
  sólo la app expone su puerto, y únicamente en `127.0.0.1`).
- Verificación de disponibilidad (`/api/health`) antes y después de
  cada despliegue.
- HTTPS (dominio de Railway, o Caddy en servidor propio).

## Control de versiones

El equipo sigue Gitflow: `feature/*` → pull request a `develop` (con el CI
en verde) → pull request de release de `develop` a `main`, que dispara
el despliegue.

## Conclusión

La infraestructura permite levantar TeamTask de forma reproducible
(Docker Compose en local, Railway en producción). El CI ejecuta las
pruebas de integración con un umbral de cobertura del 90% y las E2E en
cada push y pull request, y el CD sólo despliega en producción el commit
de `main` que pasó el CI.
