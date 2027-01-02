// CelesteApp — Worker de Cloudflare
// - Sirve los archivos estáticos de /public
// - Puente (proxy) hacia el radar de COCESNA, que solo responde por HTTP
// - Contraseña opcional: si existe el secreto SITE_PASSWORD, el sitio la pide

const COCESNA = "http://rainweb.cocesna.org:8080";

// Productos de radar permitidos y el estilo con que se dibujan
const RADAR_LAYERS = {
  LNB_CAPPI_Z_450Km_1Km_cappi_dBZ: "NEXRAD_dBZ",
  "LNB_CMAX_Z_450Km_0Km-18Km_cmax_dBZ": "NEXRAD_dBZ",
};

const COOKIE = "celeste_acceso";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Acceso con contraseña (solo si está configurada)
    if (env.SITE_PASSWORD) {
      if (url.pathname === "/entrar" && request.method === "POST") {
        return login(request, env);
      }
      const ok = await hasAccess(request, env);
      if (!ok) {
        if (url.pathname.startsWith("/api/")) {
          return json({ error: "Se necesita la contraseña." }, 401);
        }
        return loginPage(url.searchParams.get("e") === "1");
      }
    }

    try {
      if (url.pathname === "/api/radar/tiempos") return radarTimes(ctx);
      if (url.pathname === "/api/radar/mapa") return radarMap(url, ctx);
      if (url.pathname === "/api/radar/datos") return radarData(url, ctx);
      if (url.pathname === "/api/gibs/mapa") return gibsMap(url, ctx);
      if (url.pathname === "/api/gibs/paleta") return gibsPalette(url, ctx);
      if (url.pathname === "/api/gibs/tiempos" || url.pathname === "/api/goes/tiempos") return gibsTimes(url, ctx);
      if (url.pathname === "/api/celeste/modelo") return modelGrid(ctx);
      if (url.pathname === "/api/estaciones/imn") return imnStations(url, ctx);
      if (url.pathname === "/api/radar/imn") return imnRadar(ctx);
      if (url.pathname === "/api/imn/regiones") return imnRegions(ctx);
      if (url.pathname === "/api/estaciones/panama") return panamaStations(ctx);
      if (url.pathname === "/api/estaciones/panama/serie") return panamaSeries(url, ctx);
      if (url.pathname === "/api/estaciones/panama/acumulado") return panamaAcum(url, ctx);
      if (url.pathname === "/api/estaciones/panama/rios") return panamaRios(url, ctx);
      if (url.pathname === "/api/estaciones/panama/ficha") return panamaFicha(url, ctx);
      if (url.pathname === "/api/estaciones/aeropuertos") return airports(ctx);
      if (url.pathname === "/api/avisos") return avisos(ctx);
      if (url.pathname === "/api/energia/cr") return energiaCR(ctx);
      if (url.pathname === "/api/energia/panama") return energiaPA(ctx);
      if (url.pathname === "/api/aire") return aireGrid(ctx);
      if (url.pathname === "/api/mar") return marGrid(ctx);
      if (url.pathname === "/api/sismos") return sismos(ctx);
      if (url.pathname === "/api/incendios") return incendios(ctx, env);
      if (url.pathname === "/api/lugar") return placeName(url, ctx);
      if (url.pathname === "/api/salud") return json({ ok: true, hora: new Date().toISOString() });
    } catch (err) {
      return json({ error: "El servicio de radar no respondió.", detalle: String(err) }, 502);
    }

    const res = await env.ASSETS.fetch(request);
    return withHeaders(res);
  },
};

// ---------- Radar ----------

async function radarTimes(ctx) {
  const cache = caches.default;
  const key = new Request("https://celeste.cache/radar/tiempos");
  const hit = await cache.match(key);
  if (hit) return hit;

  const up = await fetch(`${COCESNA}/rainweb/RestService/getTimeDimension`, {
    headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)", Accept: "application/json" },
  });
  const type = up.headers.get("content-type") || "";
  if (!up.ok || !type.includes("json")) {
    return json({ error: "El radar de COCESNA no entregó la lista de imágenes." }, 502);
  }
  const all = await up.json();
  const out = {};
  for (const layer of Object.keys(RADAR_LAYERS)) {
    const list = (all[layer] || []).filter(Boolean).sort();
    out[layer] = list.slice(-36); // ~6 horas, una imagen cada 10 min
  }
  const res = json({ capas: out, consultado: new Date().toISOString() }, 200, {
    "Cache-Control": "public, max-age=60",
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

async function radarMap(url, ctx) {
  const layer = url.searchParams.get("capa");
  const time = url.searchParams.get("hora");
  const bbox = url.searchParams.get("bbox");
  const w = parseInt(url.searchParams.get("ancho") || "900", 10);
  const h = parseInt(url.searchParams.get("alto") || "800", 10);

  if (!RADAR_LAYERS[layer]) return json({ error: "Capa de radar no permitida." }, 400);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(time || "")) {
    return json({ error: "Hora inválida." }, 400);
  }
  const nums = (bbox || "").split(",").map(Number);
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n))) {
    return json({ error: "Área inválida." }, 400);
  }
  if (!(w > 0 && w <= 2048 && h > 0 && h <= 2048)) return json({ error: "Tamaño inválido." }, 400);

  const params = new URLSearchParams({
    SERVICE: "WMS",
    REQUEST: "GetMap",
    VERSION: "1.1.1",
    LAYERS: layer,
    STYLES: RADAR_LAYERS[layer],
    FORMAT: "image/png",
    TRANSPARENT: "true",
    SRS: "EPSG:3857",
    BBOX: nums.join(","),
    WIDTH: String(w),
    HEIGHT: String(h),
    TIME: time,
  });
  const upstream = `${COCESNA}/geoserver/geosolutions/wms?${params}`;

  const cache = caches.default;
  const key = new Request(`https://celeste.cache/radar/mapa?${params}`);
  const hit = await cache.match(key);
  if (hit) return hit;

  const up = await fetch(upstream, { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } });
  const type = up.headers.get("content-type") || "";
  if (!up.ok || !type.startsWith("image/")) {
    return json({ error: "El radar no entregó la imagen." }, 502);
  }
  // Una imagen de una hora fija no cambia: se guarda un día
  const res = new Response(up.body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400, immutable",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// Radar como datos: el valor en dBZ se codifica en escala de grises
// (0 dBZ -> 1, 85 dBZ -> 255) para que la página lea la intensidad real.
function valueSLD(layer) {
  return `<?xml version="1.0" encoding="UTF-8"?><StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc"><NamedLayer><Name>geosolutions:${layer}</Name><UserStyle><FeatureTypeStyle><Rule><RasterSymbolizer><ColorMap type="ramp"><ColorMapEntry color="#000000" quantity="-32" opacity="0"/><ColorMapEntry color="#000000" quantity="0" opacity="0"/><ColorMapEntry color="#010101" quantity="0.01" opacity="1"/><ColorMapEntry color="#FFFFFF" quantity="85" opacity="1"/></ColorMap></RasterSymbolizer></Rule></FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>`;
}

function checkMapParams(url) {
  const bbox = (url.searchParams.get("bbox") || "").split(",").map(Number);
  const w = parseInt(url.searchParams.get("ancho") || "0", 10);
  const h = parseInt(url.searchParams.get("alto") || "0", 10);
  if (bbox.length !== 4 || bbox.some((n) => !Number.isFinite(n))) return { error: "Área inválida." };
  if (!(w > 0 && w <= 1024 && h > 0 && h <= 1024)) return { error: "Tamaño inválido." };
  return { bbox: bbox.join(","), w, h };
}

async function cachedImage(key, upstream, init, maxAge, ctx) {
  const cache = caches.default;
  const k = new Request(key);
  const hit = await cache.match(k);
  if (hit) return hit;
  const up = await fetch(upstream, init);
  const type = up.headers.get("content-type") || "";
  if (!up.ok || !type.startsWith("image/")) return json({ error: "La fuente no entregó la imagen." }, 502);
  const res = new Response(up.body, {
    headers: { "Content-Type": type, "Cache-Control": `public, max-age=${maxAge}`, "X-Robots-Tag": "noindex, nofollow" },
  });
  ctx.waitUntil(cache.put(k, res.clone()));
  return res;
}

async function radarData(url, ctx) {
  const layer = url.searchParams.get("capa");
  const time = url.searchParams.get("hora");
  if (!RADAR_LAYERS[layer]) return json({ error: "Capa de radar no permitida." }, 400);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(time || "")) return json({ error: "Hora inválida." }, 400);
  const p = checkMapParams(url);
  if (p.error) return json(p, 400);
  const params = new URLSearchParams({
    SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.1.1", LAYERS: layer, FORMAT: "image/png", TRANSPARENT: "true",
    SRS: "EPSG:3857", BBOX: p.bbox, WIDTH: String(p.w), HEIGHT: String(p.h), TIME: time,
  });
  const upstream = `${COCESNA}/geoserver/geosolutions/wms?${params}&SLD_BODY=${encodeURIComponent(valueSLD(layer))}`;
  return cachedImage(`https://celeste.cache/radar/datos?${params}`, upstream,
    { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } }, 86400, ctx);
}

// Capas de NASA GIBS que se leen como datos, y la tabla de colores de cada una
const GIBS_LAYERS = {
  IMERG_Precipitation_Rate_30min: "GPM_Precipitation_Rate",
  IMERG_Precipitation_Rate: "GPM_Precipitation_Rate",
  GHRSST_L4_MUR_Sea_Surface_Temperature: "GHRSST_Sea_Surface_Temperature",
  GHRSST_L4_MUR_Sea_Surface_Temperature_Anomalies: "GHRSST_Sea_Surface_Temperature_Anomalies",
  MODIS_Terra_L3_Land_Surface_Temp_8Day_Day: "MODIS_Land_Surface_Temp",
  VIIRS_SNPP_L3_NDVI_16Day: "MODIS_L3_NDVI",
  MODIS_Combined_MAIAC_L2G_AerosolOpticalDepth: "MODIS_VIIRS_AOD",
  "GOES-East_ABI_Band13_Clean_Infrared": "Clean_Longwave_Infrared_Window_Band",
};

// Horas disponibles en GIBS para las capas con tiempo (GOES cada 10 min con ~20 min de retraso;
// IMERG cada 30 min con ~5 h de retraso). Últimas 12 horas.
const TIME_LAYERS = {
  "GOES-East_ABI_Band13_Clean_Infrared": "GoogleMapsCompatible_Level6",
  "GOES-East_ABI_GeoColor": "GoogleMapsCompatible_Level7",
  "GOES-East_ABI_Dust": "GoogleMapsCompatible_Level7",
  IMERG_Precipitation_Rate_30min: "GoogleMapsCompatible_Level6",
};
async function gibsTimes(url, ctx) {
  const layer = url.searchParams.get("capa");
  const matrix = TIME_LAYERS[layer];
  if (!matrix) return json({ error: "Capa no permitida." }, 400);
  const slot = Math.floor(Date.now() / 300000);
  return cachedJSON(`https://celeste.cache/gibs/tiempos/${layer}/${slot}`, 300, ctx, async () => {
    const end = new Date(Date.now() + 600000), start = new Date(Date.now() - 12 * 3600000);
    const iso = (d) => d.toISOString().slice(0, 17) + "00Z";
    const up = await fetch(`${GIBS}/wmts/epsg3857/best/1.0.0/${layer}/default/${matrix}/all/${iso(start)}--${iso(end)}.xml`);
    if (!up.ok) return { capa: layer, tiempos: [] };
    const xml = await up.text();
    const dom = (xml.match(/<Domain>([^<]*)<\/Domain>/) || [])[1] || "";
    const times = [];
    dom.split(",").forEach((part) => {
      const [a, b, per] = part.trim().split("/");
      if (!a) return;
      if (!b) { times.push(a); return; }
      const stepMin = parseInt((per || "PT10M").replace(/\D/g, ""), 10) || 10;
      for (let t = Date.parse(a); t <= Date.parse(b); t += stepMin * 60000) times.push(new Date(t).toISOString().slice(0, 19) + "Z");
    });
    return { capa: layer, tiempos: times.filter((t) => Date.parse(t) >= start.getTime()) };
  });
}
const GIBS = "https://gibs.earthdata.nasa.gov";

async function gibsMap(url, ctx) {
  const layer = url.searchParams.get("capa");
  if (!GIBS_LAYERS[layer]) return json({ error: "Capa no permitida." }, 400);
  const p = checkMapParams(url);
  if (p.error) return json(p, 400);
  const time = url.searchParams.get("hora");
  if (time && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$/.test(time)) return json({ error: "Hora inválida." }, 400);
  const params = new URLSearchParams({
    SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.3.0", LAYERS: layer, STYLES: "", FORMAT: "image/png",
    TRANSPARENT: "true", CRS: "EPSG:3857", BBOX: p.bbox, WIDTH: String(p.w), HEIGHT: String(p.h),
  });
  if (time) params.set("TIME", time);
  // Sin hora fija la imagen es "la más reciente": se guarda 30 minutos
  return cachedImage(`https://celeste.cache/gibs/mapa?${params}`, `${GIBS}/wms/epsg3857/best/wms.cgi?${params}`,
    {}, time ? 86400 : 1800, ctx);
}

async function gibsPalette(url, ctx) {
  const layer = url.searchParams.get("capa");
  const name = GIBS_LAYERS[layer];
  if (!name) return json({ error: "Capa no permitida." }, 400);
  const cache = caches.default;
  const key = new Request(`https://celeste.cache/gibs/paleta/${name}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  const up = await fetch(`${GIBS}/colormaps/v1.3/${name}.xml`);
  if (!up.ok) return json({ error: "No se pudo leer la tabla de colores." }, 502);
  const xml = await up.text();
  // Solo el primer ColorMap (el de datos; los siguientes son de "sin datos")
  const units = (xml.match(/<ColorMap[^>]*units="([^"]*)"/) || [])[1] || "";
  const entries = [];
  const re = /<ColorMapEntry\b([^>]*)\/?>/g;
  let m;
  while ((m = re.exec(xml))) {
    const a = m[1];
    const rgb = (a.match(/rgb="(\d+),(\d+),(\d+)"/) || []).slice(1).map(Number);
    if (rgb.length !== 3) continue;
    const transparent = /transparent="true"/.test(a);
    const v = (a.match(/value="([^"]*)"/) || [])[1];
    let lo = null, hi = null;
    if (v) {
      const r = v.match(/^[\[\(]\s*([^,]*),\s*([^\]\)]*)[\]\)]$/);
      if (r) { lo = parseNum(r[1]); hi = parseNum(r[2]); }
      else { lo = hi = parseNum(v); }
    }
    entries.push([rgb[0], rgb[1], rgb[2], transparent ? 1 : 0, lo, hi]);
  }
  const res = json({ capa: layer, unidades: units, entradas: entries }, 200, { "Cache-Control": "public, max-age=604800" });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

function parseNum(s) {
  s = String(s).trim();
  if (/^-?inf$/i.test(s) || s === "+INF") return s.startsWith("-") ? -1e30 : 1e30;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// ---------- Modelo numérico para el índice CELESTE ----------
// Rejilla de 0,3° sobre Costa Rica y Panamá (≈ resolución de los modelos globales).
// Se consulta una vez por hora y se guarda para todos los visitantes.
const MODEL_GRID = { lat0: 7.0, lat1: 11.4, lon0: -86.4, lon1: -77.0, step: 0.3 };
const MODEL_VARS = ["precipitation", "precipitation_probability", "cape", "wind_gusts_10m", "apparent_temperature", "cloud_cover"];

async function modelGrid(ctx) {
  const hourKey = new Date().toISOString().slice(0, 13);
  const cache = caches.default;
  const key = new Request(`https://celeste.cache/modelo2/${hourKey}`);
  const hit = await cache.match(key);
  if (hit) return hit;

  const g = MODEL_GRID;
  const lats = [], lons = [];
  for (let la = g.lat0; la <= g.lat1 + 1e-9; la += g.step) lats.push(+la.toFixed(3));
  for (let lo = g.lon0; lo <= g.lon1 + 1e-9; lo += g.step) lons.push(+lo.toFixed(3));
  const pts = [];
  lats.forEach((la) => lons.forEach((lo) => pts.push([la, lo])));

  const chunks = [];
  for (let i = 0; i < pts.length; i += 100) chunks.push(pts.slice(i, i + 100));
  const results = await Promise.all(chunks.map(async (c) => {
    const q = new URLSearchParams({
      latitude: c.map((p) => p[0]).join(","),
      longitude: c.map((p) => p[1]).join(","),
      hourly: MODEL_VARS.join(","),
      past_hours: "7",
      forecast_hours: "8",
      timezone: "GMT",
      timeformat: "unixtime",
    });
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
    if (!r.ok) throw new Error(`modelo ${r.status}`);
    const j = await r.json();
    return Array.isArray(j) ? j : [j];
  }));
  const all = results.flat();
  if (all.length !== pts.length) return json({ error: "Respuesta incompleta del modelo." }, 502);

  const times = all[0].hourly.time;
  const nt = times.length, ny = lats.length, nx = lons.length;
  const v = {};
  MODEL_VARS.forEach((name) => {
    const arr = new Array(nt * ny * nx);
    all.forEach((p, idx) => {
      const j = Math.floor(idx / nx), i = idx % nx;
      const series = p.hourly[name] || [];
      for (let k = 0; k < nt; k++) {
        const val = series[k];
        arr[(k * ny + j) * nx + i] = val == null ? null : Math.round(val * 10) / 10;
      }
    });
    v[name] = arr;
  });
  const res = json({ lats, lons, times, vars: v, generado: new Date().toISOString() }, 200, { "Cache-Control": "public, max-age=1800" });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// ---------- Calidad del aire ----------
// Modelo CAMS del servicio europeo Copernicus, servido por Open-Meteo. Es un modelo, no estaciones
// en tierra: da una idea continua de todo el territorio, pero no sustituye una medición oficial en
// un punto. Rejilla propia (más fina que la del pronóstico de lluvia: 0,15° en vez de 0,3°) porque
// aquí no hay que limitar las consultas por hora a las mismas que usa ese otro modelo.
const AIRE_GRID = { lat0: 7.0, lat1: 11.4, lon0: -86.4, lon1: -77.0, step: 0.15 };
const AIRE_VARS = ["pm2_5", "pm10", "ozone", "nitrogen_dioxide", "sulphur_dioxide", "carbon_monoxide", "dust", "uv_index"];
// El UV sube con la altura (atmósfera más delgada filtra menos radiación): ~11% más por cada 1.000 m.
// Es una regla de bolsillo citada en la literatura (varía 6-12%/km según estudio y época), no una ley
// física exacta, así que se aplica solo al UV y no a los contaminantes.
const UV_POR_KM = 0.11;

// Elevación de cada punto de la rejilla (SRTM vía Open-Meteo): no cambia, así que se guarda un mes.
async function elevacionGrid(lats, lons, ctx) {
  const key = `https://celeste.cache/elevacion/aire/${AIRE_GRID.lat0},${AIRE_GRID.lon0},${AIRE_GRID.step}`;
  const res = await cachedJSON(key, 2592000, ctx, async () => {
    const pts = [];
    lats.forEach((la) => lons.forEach((lo) => pts.push([la, lo])));
    const chunks = [];
    for (let i = 0; i < pts.length; i += 100) chunks.push(pts.slice(i, i + 100));
    const results = await Promise.all(chunks.map(async (c) => {
      const q = new URLSearchParams({ latitude: c.map((p) => p[0]).join(","), longitude: c.map((p) => p[1]).join(",") });
      const r = await fetch(`https://api.open-meteo.com/v1/elevation?${q}`);
      if (!r.ok) throw new Error(`elevación ${r.status}`);
      const j = await r.json();
      return j.elevation || [];
    }));
    return { elevation: results.flat() };
  });
  const data = await res.json();
  return data.elevation;
}

async function aireGrid(ctx) {
  const hourKey = new Date().toISOString().slice(0, 13);
  const cache = caches.default;
  const key = new Request(`https://celeste.cache/aire/v2/${hourKey}`);
  const hit = await cache.match(key);
  if (hit) return hit;

  const g = AIRE_GRID;
  const lats = [], lons = [];
  for (let la = g.lat0; la <= g.lat1 + 1e-9; la += g.step) lats.push(+la.toFixed(3));
  for (let lo = g.lon0; lo <= g.lon1 + 1e-9; lo += g.step) lons.push(+lo.toFixed(3));
  const pts = [];
  lats.forEach((la) => lons.forEach((lo) => pts.push([la, lo])));

  const chunks = [];
  for (let i = 0; i < pts.length; i += 100) chunks.push(pts.slice(i, i + 100));
  const [results, elevacion] = await Promise.all([
    Promise.all(chunks.map(async (c) => {
      const q = new URLSearchParams({
        latitude: c.map((p) => p[0]).join(","),
        longitude: c.map((p) => p[1]).join(","),
        current: AIRE_VARS.join(","),
        timezone: "GMT",
      });
      const r = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}`);
      if (!r.ok) throw new Error(`aire ${r.status}`);
      const j = await r.json();
      return Array.isArray(j) ? j : [j];
    })),
    elevacionGrid(lats, lons, ctx).catch(() => null), // sin elevación no se corrige el UV, pero el resto de la capa sigue sirviendo
  ]);
  const all = results.flat();
  if (all.length !== pts.length) return json({ error: "Respuesta incompleta del modelo de aire." }, 502);

  const ny = lats.length, nx = lons.length;
  const vars = {};
  AIRE_VARS.forEach((name) => {
    const arr = new Array(ny * nx);
    all.forEach((p, idx) => {
      let v = p.current ? p.current[name] : null;
      if (v != null && name === "uv_index" && elevacion && elevacion[idx] != null) {
        v *= 1 + UV_POR_KM * Math.max(0, elevacion[idx]) / 1000;
      }
      arr[idx] = v == null ? null : Math.round(v * 10) / 10;
    });
    vars[name] = arr;
  });
  const hora = (all[0] && all[0].current && all[0].current.time) || null;
  const res = json({ lats, lons, vars, hora, elevCorregida: !!elevacion, generado: new Date().toISOString() }, 200, { "Cache-Control": "public, max-age=1800" });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// ---------- Mar ----------
// Modelos de oleaje globales servidos por Open-Meteo. Sobre tierra devuelven nulo, así que la
// superficie queda recortada a la costa sin que haya que enmascararla.
// Aparte de la rejilla se piden las mareas de cuatro puertos, dos en cada océano: el nivel del
// mar no tiene sentido como mapa (sube y baja casi igual en toda la costa) pero sí como curva.
const MAR_VARS = ["wave_height", "wave_period", "wave_direction", "swell_wave_height", "ocean_current_velocity"];
const PUERTOS = [
  { nombre: "Puntarenas", pais: "Costa Rica", mar: "Pacífico", lat: 9.976, lon: -84.838 },
  { nombre: "Limón", pais: "Costa Rica", mar: "Caribe", lat: 9.99, lon: -83.03 },
  { nombre: "Ciudad de Panamá", pais: "Panamá", mar: "Pacífico", lat: 8.93, lon: -79.55 },
  { nombre: "Colón", pais: "Panamá", mar: "Caribe", lat: 9.37, lon: -79.9 },
];

async function marGrid(ctx) {
  const hourKey = new Date().toISOString().slice(0, 13);
  const cache = caches.default;
  const key = new Request(`https://celeste.cache/mar/v1/${hourKey}`);
  const hit = await cache.match(key);
  if (hit) return hit;

  const g = MODEL_GRID;
  const lats = [], lons = [];
  for (let la = g.lat0; la <= g.lat1 + 1e-9; la += g.step) lats.push(+la.toFixed(3));
  for (let lo = g.lon0; lo <= g.lon1 + 1e-9; lo += g.step) lons.push(+lo.toFixed(3));
  const pts = [];
  lats.forEach((la) => lons.forEach((lo) => pts.push([la, lo])));

  const chunks = [];
  for (let i = 0; i < pts.length; i += 100) chunks.push(pts.slice(i, i + 100));
  const [rejilla, mareas] = await Promise.all([
    Promise.all(chunks.map(async (c) => {
      const q = new URLSearchParams({
        latitude: c.map((p) => p[0]).join(","),
        longitude: c.map((p) => p[1]).join(","),
        current: MAR_VARS.join(","),
        timezone: "GMT",
      });
      const r = await fetch(`https://marine-api.open-meteo.com/v1/marine?${q}`);
      if (!r.ok) throw new Error(`mar ${r.status}`);
      const j = await r.json();
      return Array.isArray(j) ? j : [j];
    })),
    (async () => {
      const q = new URLSearchParams({
        latitude: PUERTOS.map((p) => p.lat).join(","),
        longitude: PUERTOS.map((p) => p.lon).join(","),
        hourly: "sea_level_height_msl",
        past_hours: "6",
        forecast_hours: "42",
        timezone: "GMT",
        timeformat: "unixtime",
      });
      const r = await fetch(`https://marine-api.open-meteo.com/v1/marine?${q}`);
      if (!r.ok) return [];
      const j = await r.json();
      const arr = Array.isArray(j) ? j : [j];
      return PUERTOS.map((p, i) => {
        const h = arr[i] && arr[i].hourly;
        if (!h) return null;
        const nivel = (h.sea_level_height_msl || []).map((v) => (v == null ? null : Math.round(v * 100) / 100));
        if (!nivel.some((v) => v != null)) return null;
        return { ...p, t: h.time || [], nivel };
      }).filter(Boolean);
    })(),
  ]);

  const all = rejilla.flat();
  if (all.length !== pts.length) return json({ error: "Respuesta incompleta del modelo de oleaje." }, 502);

  const ny = lats.length, nx = lons.length;
  const vars = {};
  MAR_VARS.forEach((name) => {
    const arr = new Array(ny * nx);
    all.forEach((p, idx) => {
      const v = p.current ? p.current[name] : null;
      arr[idx] = v == null ? null : Math.round(v * 100) / 100;
    });
    vars[name] = arr;
  });
  const hora = (all[0] && all[0].current && all[0].current.time) || null;
  const res = json({ lats, lons, vars, mareas, hora, generado: new Date().toISOString() }, 200, { "Cache-Control": "public, max-age=1800" });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// ---------- Estaciones ----------
async function cachedJSON(key, maxAge, ctx, produce) {
  const cache = caches.default;
  const k = new Request(key);
  const hit = await cache.match(k);
  if (hit) return hit;
  const data = await produce();
  const res = json(data, 200, { "Cache-Control": `public, max-age=${maxAge}` });
  ctx.waitUntil(cache.put(k, res.clone()));
  return res;
}

// IMN: tablas horarias de las estaciones automáticas (datos preliminares, sin control de calidad)
function parseIMNDate(s) {
  // "31/10/2026 10:00 a. m."
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])/i);
  if (!m) return null;
  let h = parseInt(m[4], 10) % 12;
  if (m[6].toLowerCase() === "p") h += 12;
  return `${m[3]}-${m[2]}-${m[1]}T${String(h).padStart(2, "0")}:${m[5]}:00-06:00`;
}
// Números en formato del IMN: "1.001,10", "1 006,83", "0,20"
const num = (s) => {
  let v = String(s).replace(/[\s\u00a0\u202f]/g, "");
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

async function imnTable(t, ctx) {
  return cachedJSON(`https://celeste.cache/imn3/${t}`, 600, ctx, async () => {
    const r = await fetch(`https://www.imn.ac.cr/especial/tablas/${t}.html`, { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } });
    if (!r.ok) return { t, filas: [] };
    const html = await r.text();
    const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
      [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => c[1].replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim()));
    if (!rows.length) return { t, filas: [] };
    // Todas las variables que publica la estación (temperatura, lluvia, viento, presión, radiación…)
    const cols = rows[0].slice(1).map((h) => h.trim());
    const filas = rows.slice(1, 25).map((c) => [parseIMNDate(c[0] || ""), ...cols.map((_, i) => num(c[i + 1]))]).filter((f) => f[0]);
    return { t, cols, filas };
  });
}

async function imnStations(url, ctx) {
  const list = (url.searchParams.get("t") || "").split(",").filter((t) => /^[a-z0-9]{2,30}$/.test(t)).slice(0, 12); // ≤ 12 × (consulta + caché) dentro del límite de subconsultas
  if (!list.length) return json({ error: "Sin estaciones." }, 400);
  const out = {};
  await Promise.all(list.map(async (t) => {
    try { const r = await imnTable(t, ctx); const j = await r.clone().json(); out[t] = { cols: j.cols || [], filas: j.filas }; } catch (e) { out[t] = { cols: [], filas: [] }; }
  }));
  return json({ estaciones: out }, 200, { "Cache-Control": "public, max-age=300" });
}

// Radar del IMN (Aranjuez, Valle Central): imagen pública; la fecha viene en Last-Modified
async function imnRadar(ctx) {
  const cache = caches.default;
  const key = new Request("https://celeste.cache/radar/imn");
  const hit = await cache.match(key);
  if (hit) return hit;
  const up = await fetch("https://www.imn.ac.cr/imagenes-sat/radar1m10.jpg", { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } });
  const type = up.headers.get("content-type") || "";
  if (!up.ok || !type.startsWith("image/")) return json({ error: "El radar del IMN no respondió." }, 502);
  const res = new Response(up.body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=120",
      "X-Fecha-Imagen": up.headers.get("last-modified") || "",
      "Access-Control-Expose-Headers": "X-Fecha-Imagen",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// Regiones climáticas oficiales del IMN (nodo IMN del SNIT, servidor SINIA), simplificadas
async function imnRegions(ctx) {
  return cachedJSON("https://celeste.cache/imn/regiones", 604800, ctx, async () => {
    const r = await fetch("https://geodatos.sinia.go.cr/geoserver/IMN/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=IMN:reg_climaticas_imn&outputFormat=application/json&srsName=EPSG:4326");
    if (!r.ok) return { type: "FeatureCollection", features: [] };
    const j = await r.json();
    const round = (ring) => {
      const out = [];
      let last = null;
      for (const [x, y] of ring) {
        const p = [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
        if (!last || p[0] !== last[0] || p[1] !== last[1]) out.push(p);
        last = p;
      }
      return out;
    };
    return {
      type: "FeatureCollection",
      features: j.features.map((f) => ({
        type: "Feature",
        properties: { region: String(f.properties.region || "").replace(/^Regi[oó]n\s*/i, "").replace(/^Central$/, "Valle Central").replace(/^Norte$/, "Zona Norte") },
        geometry: { type: "MultiPolygon", coordinates: (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).map((poly) => poly.map(round).filter((ring) => ring.length >= 4)) },
      })),
    };
  });
}

// Panamá (IMHPA): estaciones automáticas de todo el país (antes solo se tomaba el occidente,
// cerca de la frontera con Costa Rica; el servicio de IMHPA ya cubre la red nacional completa).
// Lluvia de 24 h y las demás variables que publica cada estación; niveles de ríos aparte.
const PA_SENSORS = {
  LLUVIA: "lluvia", TEMP_PROM: "temp", HR_PROM: "hr", P_BAROM: "pres", RAD_SOLAR: "rad",
  "VEL_VIENTO-VEL_VIENTO10": "viento", "DIR_VIENTO10-DIR_VIENTO": "dir", RAFAGA: "rafaga", NIVEL: "nivel",
};
function paDate(s) {
  const m = String(s || "").match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*([AP])M/i);
  if (!m) return null;
  let h = parseInt(m[4], 10) % 12;
  if (m[6].toUpperCase() === "P") h += 12;
  return `${m[3]}-${m[2]}-${m[1]}T${String(h).padStart(2, "0")}:${m[5]}:00-05:00`;
}
async function panamaStations(ctx) {
  return cachedJSON("https://celeste.cache/panama/v4", 900, ctx, async () => {
    const byId = new Map();
    const rios = [];
    await Promise.all(Object.entries(PA_SENSORS).map(async ([sensor, k]) => {
      try {
        const r = await fetch(`https://www.imhpa.gob.pa/es/estaciones-satelitales-data2?sensor=${encodeURIComponent(sensor)}`, { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } });
        if (!r.ok) return;
        const j = await r.json();
        Object.values(j.estaciones || {}).forEach((e) => {
          const lat = num(e.latitud), lon = num(e.longitud);
          // Cota de cordura (territorio de Panamá), no un recorte regional: descarta coordenadas erróneas.
          if (lat == null || lon == null || lat < 6.5 || lat > 10.0 || lon < -83.5 || lon > -76.5) return;
          const v = Number.isFinite(e.sensor_valor_sin_format) ? e.sensor_valor_sin_format : num(e.sensor_valor);
          const unit = String(e.sensor_valor || "").replace(/^[-\d.,\s]+/, "").trim();
          const iso = paDate(e.sensor_fecha);
          if (k === "nivel") { rios.push([e.nombre, lat, lon, v, unit, iso, String(e.numero_estacion || "")]); return; }
          const id = e.numero_estacion || e.nombre;
          if (!byId.has(id)) byId.set(id, { id: String(e.numero_estacion || ""), n: e.nombre, lat, lon, v: {} });
          byId.get(id).v[k] = [v, iso, unit];
        });
      } catch (err) { /* sensor sin respuesta */ }
    }));
    const est = [...byId.values()].map((s) => [s.n, s.lat, s.lon, s.v.lluvia ? s.v.lluvia[0] : null, s.v.lluvia ? s.v.lluvia[1] : null, s.v, s.id]);
    return { fuente: "IMHPA (Ley 209 de 2021, uso con cita de la fuente)", estaciones: est, rios };
  });
}

// Panamá (IMHPA): serie de un sensor de una estación. El servicio devuelve ~30 días de historia
// (lluvia y nivel cada 15 min; temperatura, humedad y radiación cada hora).
// IMHPA guarda la hora local de Panamá (UTC−5) como si fuera UTC: se corrige sumando 5 horas.
async function paSerie(id, sensor, ctx) {
  const r = await cachedJSON(`https://celeste.cache/panama/s2/${sensor}/${id}`, 900, ctx, async () => {
    const up = await fetch(`https://www.imhpa.gob.pa/es/estaciones-satelitales-data?estacion=${encodeURIComponent(id)}&sensor=${encodeURIComponent(sensor)}&ajax=1`, { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } });
    if (!up.ok) return { pts: [], unidad: "" };
    const j = await up.json();
    let d = j.datos;
    if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = []; } }
    if (!Array.isArray(d)) return { pts: [], unidad: "" };
    const pts = d
      .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(Number(p[1])))
      .map((p) => [p[0] + 5 * 3600000, Number(p[1])]);
    return { pts, unidad: String(j.unidad_medida || ""), nombre: String(j.estacion || "") };
  });
  return r.clone().json();
}

// La lluvia del IMHPA no viene en milímetros sueltos: es un acumulado que crece mientras llueve y
// vuelve a cero cuando escampa. Lo caído en cada paso es el incremento; cuando el contador se
// reinicia, el valor nuevo ya es lluvia nueva. Sumar los valores en bruto multiplica el total.
// Verificado contra la cifra de 24 h que publica el propio IMHPA: coincide estación por estación.
function paLluviaPasos(pts) {
  const out = [];
  let prev = null;
  for (const [t, v] of pts) {
    let inc = 0;
    if (prev != null) {
      if (v > prev) inc = v - prev;
      else if (v > 0 && v < prev) inc = v;
    }
    out.push([t, inc]);
    prev = v;
  }
  return out;
}

const paIds = (url) => (url.searchParams.get("e") || "").split(",").filter((t) => /^\d{4,9}$/.test(t)).slice(0, 12);
// Día local de Panamá (UTC−5) de una marca de tiempo ya corregida a UTC real.
const paDia = (t) => Math.floor((t - 5 * 3600000) / 86400000);
const paDiaISO = (k) => new Date(k * 86400000 + 5 * 3600000).toISOString().slice(0, 10);
const red1 = (v) => Math.round(v * 10) / 10;

// Lluvia por hora de las últimas 25 horas, para la superficie horaria y el índice.
async function panamaSeries(url, ctx) {
  const ids = paIds(url);
  if (!ids.length) return json({ error: "Sin estaciones." }, 400);
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const { pts } = await paSerie(id, "LLUVIA", ctx);
      if (!pts.length) { out[id] = { filas: [] }; return; }
      const last = pts[pts.length - 1][0];
      const endH = Math.floor(last / 3600000) * 3600000; // última hora completa
      const hours = new Map();
      paLluviaPasos(pts).forEach(([t, v]) => {
        if (t <= endH - 25 * 3600000 || t > endH) return;
        const h = Math.ceil(t / 3600000) * 3600000; // lluvia de la hora que termina en h
        const o = hours.get(h) || { s: 0, n: 0 };
        o.s += v; o.n++;
        hours.set(h, o);
      });
      const filas = [...hours.entries()].filter(([, o]) => o.n >= 3).sort((a, b) => b[0] - a[0]).map(([h, o]) => [new Date(h).toISOString(), red1(o.s)]);
      out[id] = { filas, ultimo: new Date(last).toISOString() };
    } catch (e) { out[id] = { filas: [] }; }
  }));
  return json({ estaciones: out }, 200, { "Cache-Control": "public, max-age=300" });
}

// Lluvia acumulada de los últimos 7, 15 y 30 días en cada estación.
async function panamaAcum(url, ctx) {
  const ids = paIds(url);
  if (!ids.length) return json({ error: "Sin estaciones." }, 400);
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const { pts } = await paSerie(id, "LLUVIA", ctx);
      if (!pts.length) { out[id] = null; return; }
      const fin = pts[pts.length - 1][0];
      const pasos = paLluviaPasos(pts);
      const suma = (dias) => {
        const desde = fin - dias * 86400000;
        let s = 0;
        for (const [t, v] of pasos) if (t > desde && t <= fin) s += v;
        return red1(s);
      };
      out[id] = {
        d7: suma(7), d15: suma(15), d30: suma(30),
        hasta: new Date(fin).toISOString(),
        // Cuántos días de historia hay de verdad: si son menos, el acumulado de 30 días queda corto.
        historia: Math.round((fin - pts[0][0]) / 86400000),
      };
    } catch (e) { out[id] = null; }
  }));
  return json({ estaciones: out }, 200, { "Cache-Control": "public, max-age=900" });
}

// Nivel de ríos y embalses: valor actual, cuánto cambió y una miniserie de las últimas 48 horas.
// Las unidades se mezclan (m de altura de agua en ríos, msnm en embalses), así que los valores no
// son comparables entre estaciones; el cambio en metros sí lo es, y es lo que importa para crecidas.
async function panamaRios(url, ctx) {
  const ids = paIds(url);
  if (!ids.length) return json({ error: "Sin estaciones." }, 400);
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const { pts, unidad } = await paSerie(id, "NIVEL", ctx);
      if (!pts.length) { out[id] = null; return; }
      const fin = pts[pts.length - 1];
      const antes = (ms) => { let v = null; for (const p of pts) { if (p[0] <= fin[0] - ms) v = p[1]; else break; } return v; };
      const v3 = antes(3 * 3600000), v24 = antes(24 * 3600000);
      const ult = pts.filter((p) => p[0] > fin[0] - 24 * 3600000).map((p) => p[1]);
      // Un punto por hora en las últimas 48 h, para dibujar la tendencia.
      const serie = [];
      const porHora = new Map();
      pts.forEach(([t, v]) => { if (t > fin[0] - 48 * 3600000) porHora.set(Math.floor(t / 3600000), v); });
      [...porHora.entries()].sort((a, b) => a[0] - b[0]).forEach(([h, v]) => serie.push([h * 3600000, Math.round(v * 100) / 100]));
      out[id] = {
        v: fin[1], t: new Date(fin[0]).toISOString(), unidad,
        d3: v3 == null ? null : Math.round((fin[1] - v3) * 100) / 100,
        d24: v24 == null ? null : Math.round((fin[1] - v24) * 100) / 100,
        min24: ult.length ? Math.min(...ult) : null,
        max24: ult.length ? Math.max(...ult) : null,
        serie,
      };
    } catch (e) { out[id] = null; }
  }));
  return json({ estaciones: out }, 200, { "Cache-Control": "public, max-age=600" });
}

// Ficha de una estación: resumen día a día del último mes (lluvia, temperatura y humedad).
async function panamaFicha(url, ctx) {
  const id = (url.searchParams.get("e") || "").trim();
  if (!/^\d{4,9}$/.test(id)) return json({ error: "Estación inválida." }, 400);
  const [lluvia, temp, hr] = await Promise.all([
    paSerie(id, "LLUVIA", ctx).catch(() => ({ pts: [] })),
    paSerie(id, "TEMP_PROM", ctx).catch(() => ({ pts: [] })),
    paSerie(id, "HR_PROM", ctx).catch(() => ({ pts: [] })),
  ]);
  const dias = new Map();
  const slot = (k) => {
    if (!dias.has(k)) dias.set(k, { d: paDiaISO(k), mm: null, tmin: null, tmax: null, hr: null, _hrS: 0, _hrN: 0 });
    return dias.get(k);
  };
  paLluviaPasos(lluvia.pts || []).forEach(([t, v]) => { const o = slot(paDia(t)); o.mm = (o.mm || 0) + v; });
  (temp.pts || []).forEach(([t, v]) => {
    const o = slot(paDia(t));
    o.tmin = o.tmin == null ? v : Math.min(o.tmin, v);
    o.tmax = o.tmax == null ? v : Math.max(o.tmax, v);
  });
  (hr.pts || []).forEach(([t, v]) => { const o = slot(paDia(t)); o._hrS += v; o._hrN++; });
  const filas = [...dias.entries()].sort((a, b) => a[0] - b[0]).map(([, o]) => ({
    d: o.d,
    mm: o.mm == null ? null : red1(o.mm),
    tmin: o.tmin == null ? null : red1(o.tmin),
    tmax: o.tmax == null ? null : red1(o.tmax),
    hr: o._hrN ? Math.round(o._hrS / o._hrN) : null,
  }));
  return json({ estacion: lluvia.nombre || temp.nombre || "", dias: filas }, 200, { "Cache-Control": "public, max-age=1800" });
}

// Nombre del lugar (OpenStreetMap Nominatim, geocodificación inversa). Se guarda 30 días por punto
// redondeado a ~100 m para no repetir consultas (política de uso: pocas consultas y con identificación).
async function placeName(url, ctx) {
  const lat = Number(url.searchParams.get("lat")), lon = Number(url.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: "Coordenadas inválidas." }, 400);
  const la = lat.toFixed(3), lo = lon.toFixed(3);
  return cachedJSON(`https://celeste.cache/lugar/${la},${lo}`, 2592000, ctx, async () => {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${la}&lon=${lo}&zoom=16&addressdetails=1&accept-language=es`, {
      headers: { "User-Agent": "CelesteApp/0.2 (+https://celeste.planoexactocr.com)", Referer: "https://celeste.planoexactocr.com/" },
    });
    if (!r.ok) return { nombre: null };
    const j = await r.json();
    const a = j.address || {};
    const local = a.neighbourhood || a.suburb || a.hamlet || a.village || a.quarter || a.town || a.city_district || a.city || null;
    const canton = a.county || a.city || a.town || null;
    const prov = a.state || null;
    const parts = [local, canton !== local ? canton : null, prov].filter(Boolean);
    const agua = !parts.length && /ocean|sea|bay|water/i.test(j.category || j.type || "");
    return { nombre: parts[0] || (agua ? "En el mar" : null), detalle: parts.slice(1).join(", "), pais: a.country || null };
  });
}

// Aeropuertos (METAR): estado del tiempo cada hora
async function airports(ctx) {
  // cr2: la forma del objeto cambió al agregar las demás variables del METAR; clave nueva para no servir la caché vieja
  return cachedJSON("https://celeste.cache/metar/ca1", 600, ctx, async () => {
    // Área: de Costa Rica a Panamá (antes solo Costa Rica, lo que dejaba fuera Tocumen, David, Bocas…)
    const r = await fetch("https://aviationweather.gov/api/data/metar?bbox=7,-86.2,11.3,-77&format=json&hours=3", { headers: { "User-Agent": "CelesteApp/0.2 (visor climatico)" } });
    if (!r.ok) return { aeropuertos: [] };
    const j = await r.json();
    const latest = {};
    j.forEach((m) => { if (!latest[m.icaoId] || m.obsTime > latest[m.icaoId].obsTime) latest[m.icaoId] = m; });
    return {
      aeropuertos: Object.values(latest).map((m) => ({
        id: m.icaoId, nombre: m.name, lat: m.lat, lon: m.lon, alt: m.elev, hora: m.obsTime, temp: m.temp,
        // Variables que el METAR ya traía y que antes se descartaban
        rocio: m.dewp,   // punto de rocío, °C
        vdir: m.wdir,    // dirección del viento, grados ("VRB" cuando es variable)
        vel: m.wspd,     // viento sostenido, nudos
        rafaga: m.wgst,  // ráfaga, nudos
        vis: m.visib,    // visibilidad horizontal, millas ("10+" cuando no hay límite)
        qnh: m.altim,    // presión reducida al nivel del mar (QNH), hPa
        wx: m.wxString || "", nubes: (m.clouds || []).map((c) => c.cover).join(" "),
        capas: (m.clouds || []).map((c) => [c.cover, c.base]), // nubosidad y altura de la base, en pies
        crudo: m.rawOb,
      })),
    };
  });
}

// ---------- Energía ----------
// Costa Rica: Boletín Intra-Diario del CENCE (ICE). La página entrega los datos ya armados en
// tablas HTML, así que se leen con expresiones regulares. Los identificadores de JSF cambian entre
// versiones del sitio, por eso se busca por el contenido (el rótulo de cada fuente) y no por id.
const CENCE_URL = "https://apps.grupoice.com/CenceWeb/CenceBoletinIntraDiario.jsf?init=true";
const CENCE_FUENTES = ["Hídrico", "Solar", "Biomasa", "Térmico", "Geotérmico", "Eólico", "Intercambio"];
// En el boletín los miles llevan coma y los decimales punto ("1,204.91").
const numICE = (s) => {
  const v = parseFloat(String(s || "").replace(/,/g, "").trim());
  return Number.isFinite(v) ? v : null;
};
async function energiaCR(ctx) {
  return cachedJSON("https://celeste.cache/energia/cr/v1", 900, ctx, async () => {
    const r = await fetch(CENCE_URL, { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)", "Accept-Language": "es" } });
    if (!r.ok) return { error: "El boletín del CENCE no respondió.", plantas: [], embalses: [] };
    const h = await r.text();
    const hora = (h.match(/Energía Horaria[^<]{0,80}/) || [""])[0].replace(/\s+/g, " ").trim() || null;
    // Cada fuente es una tabla cuyo encabezado lleva aria-label con su nombre.
    const cortes = CENCE_FUENTES.map((f) => ({ f, i: h.indexOf(`aria-label="${f}"`) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
    const plantas = [];
    const intercambio = [];
    cortes.forEach((c, k) => {
      const trozo = h.slice(c.i, k + 1 < cortes.length ? cortes[k + 1].i : h.length);
      const re = /<tr data-ri="\d+"[^>]*>\s*<td[^>]*>([^<]*)<\/td>\s*<td[^>]*class="right"[^>]*>([^<]*)<\/td>/g;
      let m;
      while ((m = re.exec(trozo))) {
        const nombre = m[1].replace(/\s+/g, " ").trim();
        const mwh = numICE(m[2]);
        if (!nombre || mwh == null) continue;
        if (c.f === "Intercambio") intercambio.push({ nombre, mwh });
        else plantas.push({ nombre, fuente: c.f, mwh });
      }
    });
    // Embalses: la tabla de tres columnas (nombre, programado, real).
    const embalses = [];
    const iEmb = h.indexOf("Programado (msnm)");
    if (iEmb >= 0) {
      const trozo = h.slice(iEmb, iEmb + 20000);
      const re = /<tr data-ri="\d+"[^>]*>\s*<td[^>]*>([^<]*)<\/td>\s*<td[^>]*>([^<]*)<\/td>\s*<td[^>]*>([^<]*)<\/td>\s*<\/tr>/g;
      let m;
      while ((m = re.exec(trozo))) {
        const nombre = m[1].replace(/\s+/g, " ").trim();
        if (!nombre) continue;
        embalses.push({ nombre, programado: numICE(m[2]), real: numICE(m[3]) });
      }
    }
    return {
      hora, plantas, intercambio, embalses,
      fuente: "CENCE (ICE), Boletín Intra-Diario. Datos del SCADA del DOCSE, no son medición comercial.",
    };
  });
}

// ---------- Panamá: SITR del Centro Nacional de Despacho (ETESA) ----------
// El SITR es el sitio público de tiempo real del operador del sistema eléctrico panameño.
// Publica dos JSON abiertos, así que no hay que raspar HTML para los datos vivos:
//   sin.json → estado del sistema, curva de 24 h minuto a minuto y niveles de 38 embalses
//   gen.json → mezcla por fuente y los MW de cada una de las ~271 unidades generadoras
// Lo único que sí hay que leer del HTML es a qué tipo pertenece cada unidad (el JSON no lo dice):
// la página las agrupa en secciones, así que se mira en qué sección cae cada nombre.
const SITR = {
  sin: "https://sitr.cnd.com.pa/m/pub/data/sin.json",
  gen: "https://sitr.cnd.com.pa/m/pub/data/gen.json",
  html: "https://sitr.cnd.com.pa/m/pub/gen.html",
};
const SITR_SECCIONES = [["Hidroeléctricas", "Hídrica"], ["Térmicas", "Térmica"], ["Solares", "Solar"], ["Eólicas", "Eólica"], ["Biogas", "Biogás"]];

// Tipo de cada unidad. Cambia solo cuando entra una planta nueva, así que se guarda 6 horas.
async function sitrTipos(ctx) {
  return cachedJSON("https://celeste.cache/energia/pa/tipos/v2", 21600, ctx, async () => {
    const r = await fetch(SITR.html, { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } });
    if (!r.ok) return {};
    const h = await r.text();
    const cortes = SITR_SECCIONES.map(([txt, tipo]) => ({ tipo, i: h.indexOf(txt + " (MW)") })).filter((c) => c.i >= 0).sort((a, b) => a.i - b.i);
    if (!cortes.length) return {};
    const tipos = {};
    // Los nombres van dentro de <td><span>Nombre</span></td> en las tablas de cada sección.
    const re = /<td[^>]*>\s*<span[^>]*>([^<]{2,60})<\/span>/g;
    let m;
    while ((m = re.exec(h))) {
      const nombre = m[1].replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
      if (!nombre) continue;
      let tipo = null;
      for (const c of cortes) if (m.index >= c.i) tipo = c.tipo;
      if (tipo) tipos[nombre] = tipo;
    }
    return tipos;
  });
}

// Una planta puede tener varias unidades (Baitún 1, 2 y 4). Para el mapa interesa la planta.
const sitrPlanta = (n) => String(n || "").replace(/\s+GGC\d+$/i, "").replace(/\s+U?\d+$/, "").trim();
const numPA = (v) => { const n = parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
// El SITR da la hora partida en campos, con el mes empezando en 0, y Panamá va en UTC−5.
function sitrHora(t) {
  if (!t) return null;
  const y = +t.y, mes = +t.m, d = +t.d, h = +t.h, mi = +t.mi;
  if (![y, mes, d, h, mi].every(Number.isFinite)) return null;
  return new Date(Date.UTC(y, mes, d, h + 5, mi)).toISOString();
}

async function energiaPA(ctx) {
  return cachedJSON("https://celeste.cache/energia/pa/v2", 300, ctx, async () => {
    const cab = { headers: { "User-Agent": "CelesteApp/0.1 (visor climatico)" } };
    const [rSin, rGen, tipos] = await Promise.all([fetch(SITR.sin, cab), fetch(SITR.gen, cab), sitrTipos(ctx)]);
    if (!rSin.ok || !rGen.ok) return { error: "El SITR del CND no respondió.", plantas: [], embalses: [] };
    const sin = await rSin.json();
    const gen = await rGen.json();

    // Estado del sistema: generación, demanda, intercambios, reserva y frecuencia de la red.
    const sistema = {};
    const claves = { "Generación total": "generacion", "Carga total": "demanda", "Intercambio neto": "intercambio", "Intercambio programado": "programado", "Reserva rodante": "reserva", "Frecuencia": "frecuencia" };
    (sin.data || []).forEach((d) => { const k = claves[d.name]; if (k) sistema[k] = { valor: numPA(d.value), unidad: d.engunit || "" }; });
    const maxHist = (sin.max || [])[0] ? { fecha: sin.max[0].date, valor: numPA(sin.max[0].value) } : null;

    // Mezcla por fuente. El nombre viene como "Hídrica 176.08 (12.62%)".
    const mezcla = (gen.pie || []).map((p) => {
      const nom = String(p.name || "").replace(/\s*[\d.,]+\s*\([^)]*\)\s*$/, "").trim();
      const pct = (String(p.name || "").match(/\(([\d.,]+)%\)/) || [])[1];
      return { fuente: nom, mw: numPA(p.value), pct: pct ? numPA(pct) : null };
    }).filter((x) => x.fuente && x.mw != null);

    // Unidades agrupadas en plantas, con su tipo.
    const porPlanta = new Map();
    (gen.unit || []).forEach((u) => {
      const mw = numPA(u.value);
      if (mw == null) return;
      const nombre = sitrPlanta(u.name);
      if (!nombre) return;
      const p = porPlanta.get(nombre) || { nombre, tipo: tipos[u.name] || "Otra", mw: 0, unidades: 0 };
      p.mw += mw;
      p.unidades += 1;
      if (p.tipo === "Otra" && tipos[u.name]) p.tipo = tipos[u.name];
      porPlanta.set(nombre, p);
    });
    const plantas = [...porPlanta.values()].map((p) => ({ ...p, mw: Math.round(p.mw * 100) / 100 }));

    // Embalses: el SITR ya publica mínimo y máximo de operación, así que el porcentaje es suyo.
    const embalses = (sin.water || []).map((w) => {
      const actual = numPA(w.value), min = numPA(w.lo), max = numPA(w.hi);
      if (actual == null || min == null || max == null || max <= min) return null;
      return { nombre: String(w.name || "").trim(), actual, min, max, pct: Math.round(((actual - min) / (max - min)) * 1000) / 10 };
    }).filter(Boolean);

    // Curva de 24 h: vienen ~1.441 puntos (uno por minuto). Se deja uno cada 15 para el gráfico.
    const serie = (sin.trend && sin.trend.series) || [];
    const curva = [];
    for (let i = 0; i < serie.length; i += 15) {
      const s = serie[i];
      const t = sitrHora(s && s.time);
      if (!t) continue;
      const v = s.value || [];
      curva.push({ t, gen: numPA(v[0]), dem: numPA(v[1]), pron: numPA(v[2]) });
    }

    return {
      hora: sin.update || gen.update || null,
      sistema, maxHistorico: maxHist, mezcla, plantas, embalses, curva,
      fuente: "CND / ETESA, Sistema de Información en Tiempo Real (SITR).",
    };
  });
}

// ---------- Avisos oficiales (CAP) ----------
// CAP (Common Alerting Protocol) es el formato estándar de la OMM para avisos oficiales.
// Cada país publica un RSS; cada entrada del RSS enlaza al archivo XML del aviso completo.
// Costa Rica (IMN) y Panamá (IMHPA) publican en el mismo servidor y con el mismo formato.
const CAP_FUENTES = [
  { pais: "Costa Rica", org: "IMN", url: "https://cap-sources.s3.amazonaws.com/cr-imn-es/rss.xml" },
  { pais: "Panamá", org: "IMHPA", url: "https://cap-sources.s3.amazonaws.com/pa-imhpa-es/rss.xml" },
];

// Los avisos vienen en XML. El Worker no trae un lector de XML, así que se extrae con
// expresiones regulares, tolerando prefijos de espacio de nombres (<cap:info> y <info> por igual).
function xmlText(s) {
  const codigo = (n) => (Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    // Las tildes suelen venir escritas como &#233; o &#xe9;; sin esto se verían crudas en pantalla
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => codigo(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => codigo(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&") // de último: si no, volvería a decodificar lo ya traducido
    .trim();
}
function xmlOne(xml, name) {
  const m = String(xml || "").match(new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, "i"));
  return m ? xmlText(m[1]) : null;
}
function xmlMany(xml, name) {
  const re = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, "gi");
  const out = [];
  let m;
  while ((m = re.exec(String(xml || "")))) out.push(m[1]);
  return out;
}
// CAP escribe los polígonos como "lat,lon lat,lon …"; Leaflet los quiere como [[lat, lon], …]
function capPolygon(s) {
  const pts = String(s || "").trim().split(/\s+/).map((p) => p.split(",").map(Number))
    .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  return pts.length >= 3 ? pts.map((p) => [p[0], p[1]]) : null;
}
function capCircle(s) {
  const [centro, radio] = String(s || "").trim().split(/\s+/);
  const [lat, lon] = String(centro || "").split(",").map(Number);
  const km = Number(radio);
  return Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(km) ? [lat, lon, km] : null;
}

async function avisos(ctx) {
  return cachedJSON("https://celeste.cache/avisos/v1", 300, ctx, async () => {
    const cab = { "User-Agent": "CelesteApp/0.2 (visor climatico)" };
    const listas = await Promise.all(CAP_FUENTES.map(async (f) => {
      try {
        const r = await fetch(f.url, { headers: cab });
        if (!r.ok) return [];
        const rss = await r.text();
        // Cada <item> (RSS) o <entry> (Atom) enlaza al XML del aviso
        const entradas = [...xmlMany(rss, "item"), ...xmlMany(rss, "entry")].slice(0, 15);
        const enlaces = entradas.map((it) => {
          const link = xmlOne(it, "link");
          if (link && /^https?:/i.test(link)) return link;
          const href = String(it).match(/<(?:[\w-]+:)?link[^>]*href=["']([^"']+)["']/i); // Atom
          return href ? xmlText(href[1]) : null;
        }).filter(Boolean);

        const avisosFuente = await Promise.all(enlaces.map(async (href) => {
          try {
            const ra = await fetch(href, { headers: cab });
            if (!ra.ok) return null;
            const xml = await ra.text();
            // Un aviso puede traer varios bloques <info> (idiomas); se toma el primero en español si lo hay
            const infos = xmlMany(xml, "info");
            const info = infos.find((i) => /^es/i.test(xmlOne(i, "language") || "es")) || infos[0];
            if (!info) return null;
            const estado = (xmlOne(xml, "status") || "").toLowerCase();
            const tipo = (xmlOne(xml, "msgType") || "").toLowerCase();
            // Se descartan ejercicios, pruebas y cancelaciones
            if (estado && estado !== "actual") return null;
            if (tipo === "cancel" || tipo === "ack") return null;

            const zonas = xmlMany(info, "area").map((a) => ({
              nombre: xmlOne(a, "areaDesc"),
              poligonos: xmlMany(a, "polygon").map((p) => capPolygon(xmlText(p))).filter(Boolean),
              circulos: xmlMany(a, "circle").map((c) => capCircle(xmlText(c))).filter(Boolean),
            }));
            return {
              id: xmlOne(xml, "identifier"),
              pais: f.pais, org: f.org,
              evento: xmlOne(info, "event"),
              severidad: xmlOne(info, "severity"),   // Extreme | Severe | Moderate | Minor | Unknown
              urgencia: xmlOne(info, "urgency"),
              certeza: xmlOne(info, "certainty"),
              titulo: xmlOne(info, "headline"),
              desc: xmlOne(info, "description"),
              instruccion: xmlOne(info, "instruction"),
              emitido: xmlOne(xml, "sent"),
              desde: xmlOne(info, "onset") || xmlOne(info, "effective"),
              hasta: xmlOne(info, "expires"),
              web: xmlOne(info, "web"),
              zonas,
            };
          } catch (e) { return null; }
        }));
        return avisosFuente.filter(Boolean);
      } catch (e) { return []; }
    }));

    const ahora = Date.now();
    const todos = listas.flat()
      // Fuera los vencidos (el RSS mantiene avisos ya pasados hasta por dos semanas)
      .filter((a) => { const t = a.hasta ? Date.parse(a.hasta) : NaN; return !Number.isFinite(t) || t >= ahora; })
      .sort((a, b) => Date.parse(b.emitido || 0) - Date.parse(a.emitido || 0));
    return { avisos: todos, fuentes: CAP_FUENTES.map((f) => ({ pais: f.pais, org: f.org })) };
  });
}

// ---------- Sismos ----------

// Servicio FDSN de eventos del USGS: catálogo mundial, dominio público, sin llave de acceso.
// Ni Costa Rica (RSN-UCR: solo boletines mensuales en PDF y catálogo histórico descargable) ni
// Panamá (Instituto de Geociencias-UP) publican un catálogo sísmico abierto en tiempo real con
// API propia; el USGS cubre ambos países en vivo con su red mundial, con un único formato.
async function sismos(ctx) {
  return cachedJSON("https://celeste.cache/sismos/v2", 300, ctx, async () => {
    const dias = 30;
    const fin = new Date();
    const inicio = new Date(fin.getTime() - dias * 86400000);
    const params = new URLSearchParams({
      format: "geojson",
      starttime: inicio.toISOString().slice(0, 19),
      endtime: fin.toISOString().slice(0, 19),
      // Caja que cubre Costa Rica y Panamá completos, con margen hacia el mar y las fronteras
      minlatitude: "6", maxlatitude: "12", minlongitude: "-87", maxlongitude: "-76",
      minmagnitude: "2.0",
      orderby: "time",
    });
    const r = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?${params}`, {
      headers: { "User-Agent": "CelesteApp/0.2 (visor climatico)" },
    });
    if (!r.ok) return { sismos: [] };
    const j = await r.json();
    return {
      sismos: (j.features || []).map((f) => {
        const p = f.properties || {}, g = f.geometry || {};
        const [lon, lat, prof] = g.coordinates || [];
        return {
          id: f.id, mag: p.mag, tipoMag: p.magType, lugar: p.place, hora: p.time,
          lon, lat, prof, // profundidad en km
          sentido: p.felt,      // reportes de "¿lo sintió?" recibidos por el USGS (casi siempre null en la región)
          alerta: p.alert,      // alerta PAGER de impacto (null si no aplica)
          tsunami: p.tsunami === 1,
          revisado: p.status === "reviewed",
          url: p.url,
        };
      }),
    };
  });
}

// NASA FIRMS (LANCE): focos de calor detectados por los satélites VIIRS (375 m, más sensible a
// fuegos pequeños y mejor de noche) y MODIS (1 km, con más años de historial). Cada satélite pasa
// varias veces al día; se combinan las dos fuentes para no perder detecciones de una sola pasada.
// Requiere una MAP_KEY gratuita (variable de entorno FIRMS_MAP_KEY), pedida una sola vez en
// firms.modaps.eosdis.nasa.gov/api/map_key — sin costo, hasta 5000 consultas cada 10 minutos.
async function incendios(ctx, env) {
  return cachedJSON("https://celeste.cache/incendios/v1", 900, ctx, async () => {
    const key = env.FIRMS_MAP_KEY;
    if (!key) return { incendios: [], error: "Falta configurar FIRMS_MAP_KEY." };
    const bbox = "-87,6,-76,12"; // Costa Rica y Panamá, con el mismo margen que los sismos
    const dias = 2; // focos activos recientes, no un historial largo
    const fuentes = ["VIIRS_SNPP_NRT", "MODIS_NRT"];
    const listas = await Promise.all(
      fuentes.map(async (fuente) => {
        const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${key}/${fuente}/${bbox}/${dias}`;
        const r = await fetch(url);
        if (!r.ok) return [];
        const texto = await r.text();
        const filas = texto.trim().split("\n");
        if (filas.length < 2 || !filas[0].startsWith("latitude")) return []; // CSV de error, no de datos
        const cabecera = filas[0].split(",");
        return filas.slice(1).map((linea) => {
          const valores = linea.split(",");
          const f = {};
          cabecera.forEach((c, i) => (f[c] = valores[i]));
          return focoFIRMS(f, fuente);
        });
      })
    );
    return { incendios: listas.flat() };
  });
}

// Normaliza un foco de VIIRS o MODIS a un formato común. La confianza viene en escalas distintas
// según el sensor: VIIRS la da como letra (l/n/h = baja/nominal/alta); MODIS, como número 0-100.
function focoFIRMS(f, fuente) {
  const lat = parseFloat(f.latitude), lon = parseFloat(f.longitude);
  const frp = parseFloat(f.frp); // potencia radiativa del fuego, en megavatios: a más MW, fuego más intenso o más grande
  let confianza;
  if (f.confidence === "l" || f.confidence === "n" || f.confidence === "h") {
    confianza = { l: "baja", n: "media", h: "alta" }[f.confidence];
  } else {
    const c = parseFloat(f.confidence);
    confianza = c >= 80 ? "alta" : c >= 50 ? "media" : "baja";
  }
  let hora = null;
  if (f.acq_date && f.acq_time) {
    const hhmm = String(f.acq_time).padStart(4, "0");
    hora = Date.parse(`${f.acq_date}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00Z`);
  }
  return {
    lat, lon,
    frp: Number.isFinite(frp) ? frp : null,
    confianza,
    instrumento: fuente.startsWith("VIIRS") ? "VIIRS" : "MODIS",
    satelite: f.satellite,
    hora,
    diaNoche: f.daynight === "D" ? "día" : f.daynight === "N" ? "noche" : null,
  };
}

// ---------- Acceso ----------

async function token(env) {
  const data = new TextEncoder().encode(`celeste:${env.SITE_PASSWORD}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hasAccess(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const m = cookie.match(new RegExp(`${COOKIE}=([a-f0-9]{64})`));
  return !!m && m[1] === (await token(env));
}

async function login(request, env) {
  const form = await request.formData();
  const pass = String(form.get("clave") || "");
  if (pass !== env.SITE_PASSWORD) {
    return new Response(null, { status: 303, headers: { Location: "/?e=1" } });
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/",
      "Set-Cookie": `${COOKIE}=${await token(env)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}

function loginPage(error) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Celeste — Entrar</title>
<style>
:root{--bg:#e9f1f7;--ink:#12324a;--muted:#5d7488;--line:#c7d6e2;--accent:#2f7fc1;--card:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#0c1b28;--ink:#e2edf5;--muted:#93a9bb;--line:#24405a;--accent:#6bb4ee;--card:#122739}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
form{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:28px;width:min(340px,calc(100vw - 32px));box-sizing:border-box}
h1{margin:0 0 4px;font-size:26px;letter-spacing:.02em}p{margin:0 0 18px;color:var(--muted);font-size:14px}
input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--ink);font:inherit}
button{margin-top:12px;width:100%;padding:11px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:600 15px system-ui;cursor:pointer}
.e{color:#c0392b;font-size:14px;margin:10px 0 0}
</style></head><body>
<form method="post" action="/entrar"><h1>Celeste</h1><p>El cielo de Costa Rica, en vivo. Este prototipo es privado.</p>
<label for="clave" style="font-size:14px">Contraseña</label>
<input id="clave" name="clave" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Entrar</button>${error ? '<p class="e">La contraseña no coincide. Inténtalo de nuevo.</p>' : ""}</form>
</body></html>`;
  return new Response(html, {
    status: 401,
    headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" },
  });
}

// ---------- Utilidades ----------

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "X-Robots-Tag": "noindex, nofollow", ...extra },
  });
}

function withHeaders(res) {
  const r = new Response(res.body, res);
  r.headers.set("X-Robots-Tag", "noindex, nofollow");
  r.headers.set("X-Content-Type-Options", "nosniff");
  r.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return r;
}
