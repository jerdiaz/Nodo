# Innvita

Cartelera de eventos de la Red Global de Emprendimiento en Latinoamérica. Las comunidades publican sus eventos y la gente se inscribe (RSVP); además, la cartelera se alimenta sola con eventos externos (Luma, por ejemplo) que una IA modera antes de publicarlos.

El repositorio y la infraestructura conservan el nombre interno **Nodo** (`/opt/nodo`, contenedor `nodo-app`).

Producción: <https://innvita.funconceptos.org>

## Stack

- [Astro](https://astro.build) 100 % SSR (`output: 'server'`, adaptador [`@astrojs/node`](https://docs.astro.build/en/guides/integrations-guide/node/) en modo `standalone`), TypeScript estricto
- [Tailwind CSS v4](https://tailwindcss.com)
- [Firebase](https://firebase.google.com): `firebase` en el navegador solo para Auth; `firebase-admin` en el servidor para Firestore, que es el único almacén de datos
- [Vitest](https://vitest.dev) para los módulos puros y [`tsx`](https://tsx.is) para los scripts en TypeScript
- Moderación de eventos externos con la API de Meta (modelo `muse-spark-1.3-contributor`)

La arquitectura (sesiones con cookie verificada en servidor, lectura perezosa de secretos, zonas horarias, etc.) está explicada en [AGENTS.md](AGENTS.md).

## Estructura

```text
src/
├── components/      # ui/, events/, common/ (Navbar, Footer...), admin/
├── layouts/
├── lib/
│   ├── firebase/    # client.ts (Auth), server.ts (Admin SDK), events, sources, users...
│   ├── catalogo/    # catálogos cerrados de ciudades y categorías, limpieza de etiquetas (puro)
│   ├── ingesta/     # pipeline de eventos externos: adaptadores, normalizador, dedupe, IA (puro)
│   └── email/       # cola de correo transaccional (Resend)
├── pages/           # rutas y API (src/pages/api)
└── types/           # NodoEvent, EventSource...
scripts/             # seed, migraciones, ingesta y emulador (se ejecutan con node/tsx)
```

## Requisitos

- Node.js **>= 22.12.0** (ver `engines` en [package.json](package.json)) y npm
- Un proyecto de Firebase. Sin credenciales la app arranca igual: las páginas caen al estado vacío en vez de fallar.
- Para el emulador local: [Firebase CLI](https://firebase.google.com/docs/cli) y Java

## Desarrollo local

```bash
npm install
cp .env.example .env   # y completa las variables (ver abajo)
npm run dev            # http://localhost:4321
```

Antes de cada commit:

```bash
npm run check   # astro check + TypeScript estricto
npm test        # vitest (src/lib/catalogo, src/lib/ingesta)
npm run build   # build de producción a dist/
```

### Emulador de Firestore

Para probar la ingesta o el panel de admin sin tocar producción:

```bash
npm run emulador                                   # Firestore en 127.0.0.1:8080, UI en :4000
npm run emulador:sembrar -- --admin tu@correo.com  # copia (solo lectura) los datos de prod al emulador
npm run dev:emulador                               # la app apuntando al emulador
npm run ingesta:emulador -- --todas-iniciales      # sincroniza fuentes y modera con IA en el emulador
```

`FIRESTORE_EMULATOR_HOST` solo se define a través de `scripts/con-emulador.mjs`; los demás comandos van siempre contra el proyecto real.

## Variables de entorno

Todas están documentadas en [.env.example](.env.example). Los secretos de servidor se leen con `getSecret()` de `astro:env/server` y son opcionales: si falta uno, la función que lo usa se desactiva sin romper el resto.

| Variable | Cuándo se lee | Para qué |
| :--- | :--- | :--- |
| `PUBLIC_FIREBASE_*` (6), `PUBLIC_GOOGLE_MAPS_EMBED_KEY` | **build** | Config del SDK cliente y del mapa, incrustada en el bundle del navegador |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | runtime | Cuenta de servicio del Admin SDK (Firestore, Auth) |
| `GOOGLE_MAPS_SERVER_KEY` | runtime | Búsqueda de lugares en `/api/ubicacion` (sin ella usa Nominatim) |
| `VISION_*` | runtime | Moderación de imágenes con Cloud Vision (por defecto usa la cuenta de Firebase) |
| `INSTAGRAM_TOKEN`, `INSTAGRAM_USER_ID` | runtime | Publicaciones de Instagram en la home |
| `SYNC_SECRET` | runtime | Bearer que autoriza `POST /api/ingesta/sync` y `POST /api/instagram/sync` |
| `META_AI_API_KEY`, `META_AI_MODEL` | runtime | Moderación con IA de eventos externos (modelo por defecto `muse-spark-1.3-contributor`) |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | runtime | Correo transaccional |

`FIREBASE_PRIVATE_KEY` debe conservar los `\n` literales tal como los entrega la consola.

## Eventos externos (ingesta)

La cartelera mezcla eventos **nativos** (creados por comunidades) y **externos** (traídos de otras plataformas). Los externos se guardan en la misma colección `events` con `originType: 'external'`, la atribución de su fuente y un `moderationStatus` (`published`, `pending_review` o `rejected`). En la tarjeta y la ficha se muestran como "Vía Luma", el botón de inscripción lleva al sitio oficial y hay un enlace "¿Organizas este evento? Reclama tu comunidad".

Cómo funciona el pipeline (`src/lib/ingesta/`):

1. **Fuentes** en la colección `event_sources` (`ical` o `json_ld`, con `trustLevel` y `isActive`). Las iniciales están en `src/lib/ingesta/fuentesIniciales.ts` e incluyen Luma en varias ciudades de Latinoamérica.
2. **Adaptadores**: iCal y JSON-LD (`schema.org/Event`). Respetan `robots.txt`, se identifican como `InnvitaBot/1.0` y hacen una pausa por host. Si la lista no trae hora o descripción, piden la página del evento (con un tope por fuente).
3. **Normalizador**: fechas en UTC conservando la zona horaria, modalidad, ciudad contra el catálogo maestro (con alias) y categoría cerrada inferida.
4. **Deduplicación**: misma fuente por `event_external_keys/{fuente}__{hash}` (upsert si cambia hora, lugar o estado); entre fuentes por similitud de título + fecha + ciudad.
5. **Publicación**: las fuentes `trusted` publican directo; las `review_required` dejan el evento en revisión.
6. **Moderación con IA** de los pendientes: aprueba eventos reales y públicos con fecha, de cualquier tema en Latinoamérica; rechaza solo contenido adulto o sexual, spam, estafas y páginas sin evento real. Los casos dudosos quedan en revisión. Las reglas de seguridad se aplican en código (confianza < 0.7 o evento sin hora nunca se publican) y la decisión de un admin siempre prevalece. Desde `/admin` se ven los pendientes, el motivo de la IA y sus decisiones recientes, que se pueden invertir.

### Comandos

```bash
npm run ingesta -- --dry-run --todas-iniciales   # simula sin escribir nada
npm run ingesta -- --fuente luma-bogota          # sincroniza una fuente registrada
npm run ingesta -- --url <URL> --tipo json_ld    # prueba una URL suelta
npm run ingesta -- --sin-ia                      # sincroniza sin moderar
npm run ingesta -- --solo-ia --limite-ia 20      # solo modera pendientes
npm run ingesta -- --solo-ia --reabrir-rechazados-ia # reevalua rechazos previos de la IA
npm run db:fuentes -- --apply                    # registra/actualiza las fuentes iniciales
npm run db:migrar-taxonomia -- --apply           # cityId, categoría y etiquetas limpias en eventos existentes
```

Los scripts de base de datos simulan por defecto; solo escriben con `--apply`.

### Endpoint

```bash
curl -X POST https://innvita.funconceptos.org/api/ingesta/sync \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SYNC_SECRET"
```

Acepta `?fuente=<id>`, `?dryRun=1` y `?sinIa=1`. El `Content-Type` es obligatorio: sin él, la protección CSRF de Astro responde 403.

## Despliegue

Cada push a `main` dispara [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): entra por SSH al VPS (arm64), hace `git reset --hard origin/main` en `/opt/nodo`, reconstruye con `docker compose up -d --build` y espera a que el contenedor quede `healthy`. La imagen se construye en el propio VPS para que los binarios nativos (`sharp`) correspondan a su arquitectura.

- Los secretos viven en `/opt/nodo/.env` en el VPS, fuera de git.
- Las variables `PUBLIC_*` se incrustan al **construir** la imagen. Por eso [`docker-compose.yml`](docker-compose.yml) las pasa como `build.args` además de `env_file`; si se añade una nueva `PUBLIC_*`, hay que agregarla en el `Dockerfile` y en `docker-compose.yml`.
- El contenedor escucha solo en `127.0.0.1:4321`; nginx termina el TLS delante.
- `package-lock.json` debe estar sincronizado con el npm del contenedor (npm 10): si `npm ci` falla en el despliegue, regenera el lock con `npx npm@10 install --package-lock-only`.

### Sincronización periódica

Un cron del usuario `ubuntu` en el VPS ejecuta `/home/ubuntu/innvita-sync.sh` cada 6 horas (00:17, 06:17, 12:17 y 18:17, hora de Bogotá). El script lee `SYNC_SECRET` de `/opt/nodo/.env`, llama al endpoint de ingesta directamente en `127.0.0.1:4321` y deja el resultado en `/home/ubuntu/innvita-sync.log`.

### Docker a mano

Para construir y correr la imagen fuera del VPS:

```bash
docker build $(grep '^PUBLIC_' .env | sed 's/^/--build-arg /') -t nodo:latest .
docker run -d --name nodo -p 4321:4321 --env-file .env nodo:latest
```

Con `--env-file`, Docker no quita comillas como `dotenv`: pasa `FIREBASE_PRIVATE_KEY` sin comillas envolventes.

## Scripts

| Comando | Acción |
| :--- | :--- |
| `npm run dev` | Servidor de desarrollo en `localhost:4321` |
| `npm run build` / `npm run preview` | Build de producción a `dist/` y servirlo localmente |
| `npm run check` | `astro check` + TypeScript estricto |
| `npm test` | Tests de los módulos puros (vitest) |
| `npm run ingesta -- ...` | Sincroniza fuentes externas y modera con IA; `--reabrir-rechazados-ia` reevalúa rechazos de la IA |
| `npm run db:fuentes` | Registra las fuentes iniciales (`--apply` para escribir) |
| `npm run db:migrar-taxonomia` | Normaliza ciudad, categoría y etiquetas (`--apply` para escribir) |
| `npm run db:seed` | Siembra 4 eventos de ejemplo |
| `npm run db:backfill-rsvps` | Recalcula los contadores de asistentes |
| `npm run db:migrar-seguidores` | Pasa los antiguos "miembros" por Seguir a la colección de seguidores |
| `npm run emulador` | Emulador de Firestore |
| `npm run emulador:sembrar` | Copia datos de producción al emulador (`--admin <correo>`) |
| `npm run dev:emulador` | App en desarrollo contra el emulador |
| `npm run ingesta:emulador -- ...` | Ingesta contra el emulador |
