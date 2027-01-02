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
  function rejilla(variable) {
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
    return C.blur(g, AREA.w, AREA.h, 1.4);
  }

  function dibujar(key) {
    const capa = estado.capas[key];
    if (capa.group) map.removeLayer(capa.group);
    if (!capa.on) return;
    const cfg = CAPAS[key];
    const pal = C.PAL[cfg.pal];
    const g = rejilla(cfg.v);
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
      try {
        await cargar();
        dibujar(key);
        const st = $(".aire-stamp", box);
        if (st) st.textContent = `${horaTexto(estado.datos.hora)} Modelo CAMS de Copernicus, no medición en tierra.`;
      } catch (e) {
        console.error("aire", e);
        const st = $(".aire-stamp", box);
        if (st) st.textContent = "No se pudo cargar el modelo de calidad del aire.";
      }
    };
  });
})();
