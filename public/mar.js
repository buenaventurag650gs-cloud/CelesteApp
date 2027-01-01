/* Mar: altura de las olas, corrientes y marea de los puertos.

   Modelos globales de oleaje servidos por Open-Meteo. Sobre tierra no hay dato, así que las
   superficies se recortan solas en la costa. La marea va aparte, como curva de cuatro puertos:
   el nivel del mar sube y baja casi igual en toda una costa, así que dibujarlo como mapa no
   diría nada, pero verlo en el tiempo sí.

   Son pronósticos de modelo. Para navegar hay que usar las tablas oficiales de marea. */
(function () {
  const C = window.Celeste;
  const map = C.map, $ = C.$;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const AREA = C.extent(7.0, -86.4, 11.4, -77.0, 420);

  const CAPAS = {
    // Niveles entre el índice (435) y los puntos de estaciones (454 en adelante): las
    // superficies van sobre las imágenes de satélite pero debajo de cualquier marcador.
    oleaje: { v: "wave_height", pal: "ola", pane: "mar-oleaje", z: 436 },
    corriente: { v: "ocean_current_velocity", pal: "corriente", pane: "mar-corriente", z: 437 },
  };

  const rend = {};
  Object.entries(CAPAS).forEach(([k, c]) => {
    map.createPane(c.pane).style.zIndex = c.z;
    map.getPane(c.pane).classList.add("capa-datos");
    map.getPane(c.pane).style.opacity = 0.8;
    rend[k] = L.canvas({ pane: c.pane, padding: 0.3 });
  });

  const estado = { datos: null, cargando: null, capas: {} };

  async function cargar() {
    if (estado.datos) return estado.datos;
    if (estado.cargando) return estado.cargando;
    estado.cargando = fetch("/api/mar").then((r) => r.json()).then((d) => {
      if (!d || !d.vars) throw new Error("sin datos de mar");
      estado.datos = d;
      return d;
    });
    return estado.cargando;
  }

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
    // Igual que en el aire: los valores son puntos, así que el recuadro crece medio paso por lado.
    const pLat = (d.lats[ny - 1] - d.lats[0]) / Math.max(1, ny - 1) / 2;
    const pLon = (d.lons[nx - 1] - d.lons[0]) / Math.max(1, nx - 1) / 2;
    const sb = C.extent(d.lats[0] - pLat, d.lons[0] - pLon, d.lats[ny - 1] + pLat, d.lons[nx - 1] + pLon, nx).bbox;
    const g = C.resampleBBox(src, nx, ny, sb, AREA.w, AREA.h, AREA.bbox);
    return C.blur(g, AREA.w, AREA.h, 1.2);
  }

  function dibujar(key) {
    const capa = estado.capas[key];
    if (capa.group) map.removeLayer(capa.group);
    if (!capa.on) return;
    const cfg = CAPAS[key];
    const g = rejilla(cfg.v);
    const geo = C.polygons(g, AREA.w, AREA.h, AREA.bbox, C.PAL[cfg.pal]);
    capa.group = L.geoJSON(geo, {
      pane: cfg.pane, renderer: rend[key], interactive: false, smoothFactor: 0.5,
      style: (f) => ({ fillColor: f.properties.c, fillOpacity: 1, color: f.properties.c, weight: 0.8, opacity: 1 }),
    }).addTo(map);
  }

  // ---------- Mareas: una curva por puerto, dibujada a mano en SVG ----------
  function curva(p) {
    const vals = p.nivel.map((v) => (v == null ? null : v));
    const hay = vals.filter((v) => v != null);
    if (hay.length < 6) return "";
    const W = 260, H = 58, mS = 7, mB = 11, mI = 20;
    const lo = Math.min(...hay), hi = Math.max(...hay);
    const rango = hi - lo || 1;
    const x = (i) => mI + (i / (vals.length - 1)) * (W - mI - 3);
    const y = (v) => mS + (1 - (v - lo) / rango) * (H - mS - mB);
    const d = vals.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
      .filter(Boolean).map((pt, k) => (k ? "L" : "M") + pt).join(" ");
    // El momento actual: la serie arranca 6 horas antes de la hora en curso.
    const ahora = 6;
    const nivelAhora = vals[ahora];
    const hora = (t) => C.fmtHour.format(new Date(t * 1000));
    // Próxima pleamar y próxima bajamar, mirando solo hacia adelante.
    let subeHasta = null, bajaHasta = null;
    for (let i = ahora + 1; i < vals.length - 1; i++) {
      const a = vals[i - 1], b = vals[i], c = vals[i + 1];
      if (a == null || b == null || c == null) continue;
      if (!subeHasta && b >= a && b >= c) subeHasta = { i, v: b };
      if (!bajaHasta && b <= a && b <= c) bajaHasta = { i, v: b };
      if (subeHasta && bajaHasta) break;
    }
    const prox = [
      subeHasta ? `pleamar ${hora(p.t[subeHasta.i])} (${C.fmtNum2.format(subeHasta.v)} m)` : null,
      bajaHasta ? `bajamar ${hora(p.t[bajaHasta.i])} (${C.fmtNum2.format(bajaHasta.v)} m)` : null,
    ].filter(Boolean).sort().join(" · ");
    return `<div class="mar-puerto">
      <p class="mar-tit">${esc(p.nombre)} <span class="aviso-sub">${esc(p.mar)}</span>
        ${nivelAhora != null ? `<b>${C.fmtNum2.format(nivelAhora)} m</b>` : ""}</p>
      <svg viewBox="0 0 ${W} ${H}" class="mar-svg" role="img" aria-label="Marea de ${esc(p.nombre)} en las próximas horas">
        <line x1="${mI}" y1="${y(lo)}" x2="${W - 3}" y2="${y(lo)}" class="ene-grid"/>
        <line x1="${mI}" y1="${y(hi)}" x2="${W - 3}" y2="${y(hi)}" class="ene-grid"/>
        <text x="${mI - 3}" y="${y(hi) + 3}" class="ene-eje" text-anchor="end">${C.fmtNum1.format(hi)}</text>
        <text x="${mI - 3}" y="${y(lo) + 3}" class="ene-eje" text-anchor="end">${C.fmtNum1.format(lo)}</text>
        <path d="${d}" class="mar-linea"/>
        ${nivelAhora != null ? `<circle cx="${x(ahora).toFixed(1)}" cy="${y(nivelAhora).toFixed(1)}" r="2.6" class="mar-ahora"/>` : ""}
        <text x="${mI}" y="${H - 2}" class="ene-eje">${esc(hora(p.t[0]))}</text>
        <text x="${W - 3}" y="${H - 2}" class="ene-eje" text-anchor="end">${esc(hora(p.t[p.t.length - 1]))}</text>
      </svg>
      ${prox ? `<p class="ene-nota">Viene: ${esc(prox)}.</p>` : ""}
    </div>`;
  }

  function panelMareas() {
    const m = (estado.datos && estado.datos.mareas) || [];
    if (!m.length) return `<p class="aviso-vacio">No se pudo cargar la marea.</p>`;
    return m.map(curva).join("") +
      `<p class="ene-nota">Nivel respecto al promedio del mar, de un modelo astronómico: no incluye lo que el viento y la presión le suman o le restan. Para navegar, las tablas oficiales.</p>`;
  }

  // ---------- Registro de las capas ----------
  Object.keys(CAPAS).forEach((key) => {
    estado.capas[key] = { on: false, group: null };
    C.ext[key] = async (on, box) => {
      estado.capas[key].on = on;
      const extra = $(".layer-extra", box);
      if (on && !extra.dataset.ready) {
        extra.dataset.ready = "1";
        extra.insertAdjacentHTML("beforeend", `<p class="stamp mar-stamp">Cargando el modelo…</p>`);
      }
      if (!on) { if (estado.capas[key].group) map.removeLayer(estado.capas[key].group); return; }
      try {
        await cargar();
        dibujar(key);
        const st = $(".mar-stamp", box);
        if (st) st.textContent = "Modelo global de oleaje. En tierra no hay dato, por eso la capa llega solo hasta la costa.";
      } catch (e) {
        console.error("mar", e);
        const st = $(".mar-stamp", box);
        if (st) st.textContent = "No se pudo cargar el modelo de oleaje.";
      }
    };
  });

  // La capa de mareas no dibuja nada en el mapa: vive en el panel.
  C.ext.mareas = async (on, box) => {
    const extra = $(".layer-extra", box);
    if (!on) return;
    if (!extra.dataset.ready) {
      extra.dataset.ready = "1";
      extra.insertAdjacentHTML("beforeend", `<div class="mar-mareas"><p class="stamp">Cargando mareas…</p></div>`);
    }
    try {
      await cargar();
      const caja = $(".mar-mareas", box);
      if (caja) caja.innerHTML = panelMareas();
    } catch (e) {
      console.error("mareas", e);
      const caja = $(".mar-mareas", box);
      if (caja) caja.innerHTML = `<p class="aviso-vacio">No se pudo cargar la marea.</p>`;
    }
  };
})();
