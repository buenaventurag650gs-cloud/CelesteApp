/* Calidad del aire y UV de Costa Rica y Panamá.

   Viene del modelo CAMS del servicio europeo Copernicus, a través de Open-Meteo, sobre su propia
   rejilla de 0,15° (unos 17 km; más fina que la del pronóstico de lluvia). Es un MODELO, no
   estaciones en tierra: da una idea continua de todo el territorio (que ninguna red local puede
   dar hoy) pero no certifica el valor de un punto. El UV, además, se corrige por la altura de
   cada punto (el worker ya le suma el efecto de la elevación). Costa Rica tiene siete estaciones
   nuevas del IMN y Panamá unas pocas del IMHPA; cuando publiquen sus datos en vivo, esta capa será
   el relleno entre ellas, no su sustituto.

   Aun así la rejilla del modelo sigue siendo más gruesa que el dibujo final, así que se interpola
   a una rejilla de dibujo con resampleBBox y se suaviza antes de sacar las isobandas. */
(function () {
  const C = window.Celeste;
  const map = C.map, $ = C.$;

  // Área de dibujo: la misma que cubre el modelo, a ~2,5 km por celda.
  const AREA = C.extent(7.0, -86.4, 11.4, -77.0, 420);
  const AW = AREA.w, AH = AREA.h, AN = AW * AH;
  const cellLat = new Float32Array(AN), cellLng = new Float32Array(AN);
  (function () {
    const [x0, y0, x1, y1] = AREA.bbox;
    for (let j = 0; j < AH; j++) for (let i = 0; i < AW; i++) {
      const [lat, lng] = C.unmerc(x0 + ((i + 0.5) / AW) * (x1 - x0), y1 - ((j + 0.5) / AH) * (y1 - y0));
      cellLat[j * AW + i] = lat; cellLng[j * AW + i] = lng;
    }
  })();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const CAPAS = {
    // Niveles libres entre el índice (435) y los puntos de estaciones (454 en adelante).
    pm25: { v: "pm2_5", pal: "pm25", pane: "aire-pm25", z: 440 },
    ozono: { v: "ozone", pal: "ozono", pane: "aire-ozono", z: 441 },
    no2: { v: "nitrogen_dioxide", pal: "no2", pane: "aire-no2", z: 442 },
    polvoaire: { v: "dust", pal: "polvoaire", pane: "aire-polvo", z: 443 },
    uv: { v: "uv_index", pal: "uv", pane: "aire-uv", z: 444 },
  };

  const rend = {};
  Object.entries(CAPAS).forEach(([k, c]) => {
    map.createPane(c.pane).style.zIndex = c.z;
    map.getPane(c.pane).classList.add("capa-datos");
    map.getPane(c.pane).style.opacity = 0.75;
    rend[k] = L.canvas({ pane: c.pane, padding: 0.3 });
  });

  const estado = { datos: null, cargando: null, capas: {} };

  // ---------- Calibración en vivo del UV con estaciones y satélite ----------
  // Ideas 3 y 4 del plan: el UV del modelo (arriba) ya viene corregido por altura; esto además lo
  // corrige por la nubosidad de AHORA MISMO, comparando la radiación solar que miden de verdad las
  // estaciones del IMN y del IMHPA contra la que habría con cielo despejado, y usando esa diferencia
  // (el "sesgo") para ajustar el UV cerca de cada estación — el mismo truco que ya usa la lluvia
  // ±6 h. Donde no hay estaciones cerca, se apoya en la nube que ve el satélite GOES (la misma
  // imagen de 'Lluvia estimada por nubes frías'), si ya está disponible.

  // Posición solar (NOAA, aproximación estándar) → elevación del sol en grados.
  function elevacionSolar(lat, lon, utcMs) {
    const d = new Date(utcMs);
    const ini = Date.UTC(d.getUTCFullYear(), 0, 1);
    const doy = (utcMs - ini) / 86400000;
    const frac = (utcMs % 86400000) / 86400000;
    const gamma = (2 * Math.PI / 365) * doy;
    const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
    const tst = (frac * 1440 + eqtime + 4 * lon) % 1440;
    const ha = ((tst < 0 ? tst + 1440 : tst) / 4 - 180) * Math.PI / 180;
    const latR = lat * Math.PI / 180;
    const cosZ = clamp(Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(ha), -1, 1);
    return 90 - Math.acos(cosZ) * 180 / Math.PI;
  }
  // Radiación de cielo despejado (modelo de Haurwitz, 1945): una aproximación de libro de texto,
  // no una medición; sirve para saber qué tan lejos está lo medido de "sin ninguna nube".
  function ghiDespejado(elevDeg) {
    const cosZ = Math.sin(clamp(elevDeg, 0, 90) * Math.PI / 180);
    if (cosZ <= 0.01) return 0;
    return Math.max(0, 1098 * cosZ * Math.exp(-0.059 / cosZ));
  }
  // Transmisión que implica la nubosidad del modelo (Kasten & Czeplak, 1980), para comparar lo
  // medido contra lo que el modelo ya asumía — no contra cielo despejado otra vez.
  const transModelo = (coberturaPct) => clamp(1 - 0.75 * Math.pow(clamp(coberturaPct, 0, 100) / 100, 3.4), 0.05, 1);

  // Modelo de nubosidad (misma rejilla de 0,3° que usa el pronóstico de lluvia; caché propia de 10 min).
  let modeloClima = null, modeloAt = 0;
  async function cargarModeloClima() {
    if (modeloClima && Date.now() - modeloAt < 10 * 60000) return modeloClima;
    modeloClima = await fetch("/api/celeste/modelo?v=2").then((r) => r.json());
    modeloAt = Date.now();
    return modeloClima;
  }
  function coberturaModelo(model, tSec, lat, lon) {
    const { times, lats, lons, vars } = model;
    const arr = vars.cloud_cover, ny = lats.length, nx = lons.length, step = lats[1] - lats[0];
    let a = 0;
    while (a < times.length - 2 && times[a + 1] <= tSec) a++;
    const f = clamp((tSec - times[a]) / (times[a + 1] - times[a]), 0, 1);
    const fi = clamp((lon - lons[0]) / step, 0, nx - 1), fj = clamp((lat - lats[0]) / step, 0, ny - 1);
    const i0 = Math.floor(fi), j0 = Math.floor(fj), i1 = Math.min(nx - 1, i0 + 1), j1 = Math.min(ny - 1, j0 + 1), ux = fi - i0, uy = fj - j0;
    const v = (ti) => { const g = (j, i) => arr[(ti * ny + j) * nx + i] || 0; return g(j0, i0) * (1 - ux) * (1 - uy) + g(j0, i1) * ux * (1 - uy) + g(j1, i0) * (1 - ux) * uy + g(j1, i1) * ux * uy; };
    return v(a) * (1 - f) + v(a + 1) * f;
  }

  // Radiación solar reciente de las estaciones (no todas tienen ese sensor; se usan las que sí).
  function radiacionEstaciones(data) {
    const out = [], ahora = Date.now(), frescura = 70 * 60000;
    (data.imn || []).forEach((s) => {
      const iRad = (s.cols || []).findIndex((c) => /^rad[_ ]?max/i.test(c));
      if (iRad < 0 || !s.filas || !s.filas.length) return;
      const f = s.filas[0];
      if (ahora - f[0] > frescura) return;
      const v = f[iRad + 1];
      if (Number.isFinite(v) && v >= 0) out.push({ lat: s.lat, lon: s.lon, wm2: v * 1000, t: f[0] });
    });
    (data.pa || []).forEach((s) => {
      const v = s.v && s.v.rad;
      if (!v || v[0] == null || !s.time || ahora - s.time > frescura) return;
      out.push({ lat: s.lat, lon: s.lon, wm2: v[0], t: s.time });
    });
    return out;
  }

  // Sesgo (log de la razón transmisión medida / transmisión del modelo) en cada estación con datos.
  function puntosDeSesgo(estaciones, model) {
    return estaciones.map((s) => {
      const elev = elevacionSolar(s.lat, s.lon, s.t);
      const clear = ghiDespejado(elev);
      if (clear < 40) return null; // sol muy bajo: la razón se vuelve ruidosa, mejor no usarla
      const transMedida = clamp(s.wm2 / clear, 0.03, 1.3);
      const cob = coberturaModelo(model, s.t / 1000, s.lat, s.lon);
      const transMod = transModelo(cob);
      return { lat: s.lat, lon: s.lon, v: Math.log(clamp(transMedida / transMod, 0.2, 5)), w: 1 };
    }).filter(Boolean);
  }

  // Promedio gaussiano del sesgo sobre la rejilla de dibujo (mismo truco que la lluvia ±6 h, pero
  // con un alcance mayor porque hay muchas menos estaciones con sensor de radiación que con pluviómetro).
  function interpolarSesgo(puntos, kernelKm, cutoffKm) {
    const acc = new Float32Array(AN), ws = new Float32Array(AN);
    for (const p of puntos) {
      for (let k = 0; k < AN; k++) {
        const dx = (cellLng[k] - p.lon) * 111.32 * Math.cos(p.lat * Math.PI / 180), dy = (cellLat[k] - p.lat) * 110.6;
        const d2 = dx * dx + dy * dy;
        if (d2 > cutoffKm * cutoffKm) continue;
        const w = p.w * Math.exp(-d2 / (2 * kernelKm * kernelKm));
        acc[k] += w * p.v; ws[k] += w;
      }
    }
    return { sesgo: acc, ws };
  }

  // Nube vista por satélite ahora mismo (si ya se decodificó para otra capa): temperatura de tope
  // de nube más fría → más opaca. Devuelve una "transmisión implícita" 0-1 en nuestra rejilla.
  async function transmisionSatelite() {
    if (!C.nubeSatelite) return null;
    try {
      const d = await C.nubeSatelite();
      if (!d || !d.found) return null;
      const grid = C.resampleBBox(d.raw, d.w, d.h, d.bbox, AW, AH, AREA.bbox);
      const out = new Float32Array(AN);
      for (let k = 0; k < AN; k++) {
        const kelvin = grid[k];
        const opacidad = Number.isFinite(kelvin) ? clamp((273 - kelvin) / 40, 0, 1) : 0;
        out[k] = 1 - 0.8 * opacidad;
      }
      return out;
    } catch (e) { return null; }
  }

  // Junta estaciones + satélite en un solo factor multiplicativo por celda (1 = sin cambio).
  let sesgoUV = null, sesgoAt = 0, sesgoInfo = null;
  async function calibracionUV() {
    if (sesgoUV && Date.now() - sesgoAt < 10 * 60000) return { factor: sesgoUV, info: sesgoInfo };
    const [datos, model, satTrans] = await Promise.all([C.stations.load(), cargarModeloClima(), transmisionSatelite()]);
    const estaciones = radiacionEstaciones(datos);
    const puntos = puntosDeSesgo(estaciones, model);
    const { sesgo, ws } = interpolarSesgo(puntos, 35, 90);
    const factor = new Float32Array(AN);
    const ahora = Date.now() / 1000;
    for (let k = 0; k < AN; k++) {
      const wSt = clamp(ws[k] / (ws[k] + 0.4), 0, 1);
      let sesgoSat = 0;
      if (satTrans) {
        const cob = coberturaModelo(model, ahora, cellLat[k], cellLng[k]);
        sesgoSat = Math.log(clamp(satTrans[k] / transModelo(cob), 0.25, 4));
      }
      const total = wSt * (ws[k] > 0 ? sesgo[k] / ws[k] : 0) + (1 - wSt) * sesgoSat;
      factor[k] = Math.exp(clamp(total, -1.4, 1.4));
    }
    sesgoUV = factor; sesgoAt = Date.now();
    sesgoInfo = { nEstaciones: puntos.length, satelite: !!satTrans };
    return { factor, info: sesgoInfo };
  }

  async function cargar() {
    if (estado.datos) return estado.datos;
    if (estado.cargando) return estado.cargando;
    estado.cargando = fetch("/api/aire").then((r) => r.json()).then((d) => {
      if (!d || !d.vars) throw new Error("sin datos de aire");
      estado.datos = d;
      return d;
    });
    return estado.cargando;
  }

  // La rejilla del worker va de sur a norte; la de dibujo tiene la fila 0 al norte.
  function rejilla(variable, factor) {
    const d = estado.datos;
    const ny = d.lats.length, nx = d.lons.length;
    const src = new Float64Array(nx * ny);
    const arr = d.vars[variable] || [];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const v = arr[j * nx + i];
        src[(ny - 1 - j) * nx + i] = v == null ? NaN : v;
      }
    }
    // Los valores del modelo son puntos, pero resampleBBox trata la rejilla como celdas con el
    // valor en el centro: hay que agrandar el recuadro medio paso por lado para que cuadren.
    const pLat = (d.lats[ny - 1] - d.lats[0]) / Math.max(1, ny - 1) / 2;
    const pLon = (d.lons[nx - 1] - d.lons[0]) / Math.max(1, nx - 1) / 2;
    const sb = C.extent(d.lats[0] - pLat, d.lons[0] - pLon, d.lats[ny - 1] + pLat, d.lons[nx - 1] + pLon, nx).bbox;
    const g = C.resampleBBox(src, nx, ny, sb, AREA.w, AREA.h, AREA.bbox);
    const out = C.blur(g, AREA.w, AREA.h, 1.4);
    if (factor) for (let k = 0; k < out.length; k++) if (Number.isFinite(out[k])) out[k] *= factor[k];
    return out;
  }

  function dibujar(key, factor) {
    const capa = estado.capas[key];
    if (capa.group) map.removeLayer(capa.group);
    if (!capa.on) return;
    const cfg = CAPAS[key];
    const pal = C.PAL[cfg.pal];
    const g = rejilla(cfg.v, factor);
    const geo = C.polygons(g, AREA.w, AREA.h, AREA.bbox, pal);
    capa.group = L.geoJSON(geo, {
      pane: cfg.pane, renderer: rend[key], interactive: false, smoothFactor: 0.5,
      style: (f) => ({ fillColor: f.properties.c, fillOpacity: 1, color: f.properties.c, weight: 0.8, opacity: 1 }),
    }).addTo(map);
  }

  const horaTexto = (h) => {
    if (!h) return "";
    const d = new Date(h.length <= 16 ? h + ":00Z" : h);
    return Number.isNaN(+d) ? h : `Datos de las ${C.fmtHour.format(d)}.`;
  };

  Object.keys(CAPAS).forEach((key) => {
    estado.capas[key] = { on: false, group: null };
    C.ext[key] = async (on, box) => {
      estado.capas[key].on = on;
      const extra = $(".layer-extra", box);
      if (on && !extra.dataset.ready) {
        extra.dataset.ready = "1";
        extra.insertAdjacentHTML("beforeend", `<p class="stamp aire-stamp">Cargando el modelo…</p>`);
      }
      if (!on) { if (estado.capas[key].group) map.removeLayer(estado.capas[key].group); return; }
      const st = $(".aire-stamp", box);
      try {
        await cargar();
        if (key === "uv") {
          dibujar(key); // primero con el modelo solo, para no dejar el mapa vacío mientras calibra
          if (st) st.textContent = `${horaTexto(estado.datos.hora)} Calibrando con estaciones y satélite…`;
          const { factor, info } = await calibracionUV();
          if (!estado.capas.uv.on) return; // se apagó mientras calibraba
          dibujar(key, factor);
          if (st) st.textContent = `${horaTexto(estado.datos.hora)} Corregido por altura y, en vivo, con ${info.nEstaciones} estaciones con radiación solar${info.satelite ? " y la nube del satélite" : ""}. Modelo CAMS de Copernicus, no medición en tierra.`;
        } else {
          dibujar(key);
          if (st) st.textContent = `${horaTexto(estado.datos.hora)} Modelo CAMS de Copernicus, no medición en tierra.`;
        }
      } catch (e) {
        console.error("aire", e);
        if (st) st.textContent = "No se pudo cargar el modelo de calidad del aire.";
      }
    };
  });
})();
