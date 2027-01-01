# Celeste

Visor climático de Costa Rica y Panamá: radar de lluvia (COCESNA), satélite GOES, lluvia estimada
(IMERG), mar, suelo, vegetación y partículas (NASA GIBS), estaciones automáticas (IMN e IMHPA),
observaciones de aeropuertos (METAR del Aviation Weather Center de la NOAA), avisos oficiales
vigentes en formato CAP (IMN e IMHPA), nivel y tendencia de los ríos de Panamá, lluvia acumulada de
7 a 30 días, pronóstico y clima histórico de cualquier punto (Open-Meteo / ERA5), energía (ICE y
CND/SITR), calidad del aire y oleaje/mareas (Copernicus CAMS y Open-Meteo), sismos recientes (USGS)
y focos de calor (NASA FIRMS).

## Dirección
`https://celeste.planoexactocr.com` (dominio personalizado del Worker; configurado en `wrangler.jsonc`).

## Estructura
- `src/worker.js` — Worker de Cloudflare: puente al radar de COCESNA (`/api/radar/*`) y contraseña opcional.
- `public/` — la página (Leaflet).
- `wrangler.jsonc` — configuración del Worker.

## Contraseña
Si se define el secreto `SITE_PASSWORD` en Cloudflare, el sitio la pide. Sin él, queda abierto
(con `noindex`).

## Secretos
- `SITE_PASSWORD` (opcional): contraseña de acceso al sitio.
- `FIRMS_MAP_KEY`: llave gratuita de NASA FIRMS, pedida en `firms.modaps.eosdis.nasa.gov/api/map_key`.
  Sin ella, la capa de focos de calor queda vacía (el endpoint `/api/incendios` responde sin datos).

## Pendientes antes de uso comercial
- Convenio con COCESNA para el radar.
- Plan pago de Open-Meteo (el gratuito es solo no comercial).
- Licencias comerciales de mapas de fondo (Esri).
