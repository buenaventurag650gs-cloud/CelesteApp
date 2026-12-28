/* Energía: qué está generando la región ahora mismo y cómo están los embalses.
   Costa Rica: Boletín Intra-Diario del CENCE (ICE), generación por planta y nivel de embalses.
   Panamá: niveles de las centrales hidroeléctricas del IMHPA, con mínimo y máximo de operación.

   Las coordenadas de las plantas y embalses NO vienen de esas fuentes (ninguna publica ubicación):
   se tomaron de OpenStreetMap y marcan la central, que a veces queda a alguna distancia de la presa.
   Las plantas que no se pudieron ubicar con confianza no se dibujan, pero sí se listan en el panel,
   igual que los agregados (“Distribuidoras”, “Privada Hidro”…), que por definición no son un punto. */
(function () {
  const C = window.Celeste;
  const map = C.map, $ = C.$;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  map.createPane("energia").style.zIndex = 458;
  map.getPane("energia").classList.add("capa-datos", "capa-red");
  const rend = L.canvas({ pane: "energia", padding: 0.3 }).addTo(map);

  // ---------- Ubicaciones (OpenStreetMap) ----------
  const PLANTAS_CR = {
    Sandillal: [10.46448, -85.10349], Dengo: [10.46959, -85.07628], Arenal: [10.47544, -84.99895],
    "Toro III": [10.32633, -84.24942], "Toro I": [10.26175, -84.26513], "Río Macho": [9.77585, -83.84178],
    "Peñas Blancas": [10.38007, -84.58436], "La Joya": [9.85417, -83.6869], Garita: [9.94259, -84.34924],
    Echandi: [10.40496, -84.44293], Cariblanco: [10.30895, -84.17797], Reventazón: [10.08349, -83.55241],
    Pirrís: [9.6314, -84.19751], Cachí: [9.87008, -83.75335], Angostura: [9.92221, -83.64221],
    "Parque Solar Miravalles": [10.71828, -85.17961], Garabito: [10.04507, -84.75911],
    "PTA Garabito II": [10.04507, -84.75911], Orotina: [9.90483, -84.66871],
    "Moín II": [9.99334, -83.10045], "Moín III": [9.99334, -83.10045],
    Pailas: [10.75802, -85.35877], "Las Pailas II": [10.75772, -85.34642],
    "Miravalles I": [10.69935, -85.19451], "Miravalles II": [10.69935, -85.19451], "Miravalles III": [10.71786, -85.18142],
  };
  const EMBALSES_CR = { Cachí: [9.87008, -83.75335], Arenal: [10.47544, -84.99895], Pirrís: [9.6314, -84.19751], Reventazón: [10.08349, -83.55241] };
  const EMBALSES_PA = {
    Fortuna: [8.67897, -82.26169], Bayano: [9.17707, -78.88493], "Changuinola I": [9.23789, -82.49468],
    "Presa El Alto": [8.72802, -82.83621], "Presa Bajo Frío": [8.57966, -82.79289], "Presa Bugaba I": [8.52627, -82.66181],
    "Presa Cochea": [8.6097, -82.43005], "Presa Mendre": [8.64858, -82.35039], "Presa Las Cruces": [8.32265, -81.27061],
    "Presa Barro Blanco": [8.21447, -81.59393], "Presa Prudencia": [8.42385, -82.3439],
    "Presa Los Planetas II": [8.5021, -82.40699], "Presa El Fraile": [8.56487, -80.58293], "Presa Pando": [8.80326, -82.74377],
  };

  const FUENTES = {
    "Hídrico": { color: "#2f7fbf", etiqueta: "Hidroeléctrica" },
    "Geotérmico": { color: "#c4452f", etiqueta: "Geotérmica" },
    "Térmico": { color: "#5c6b78", etiqueta: "Térmica" },
    "Eólico": { color: "#4fa3a5", etiqueta: "Eólica" },
    "Solar": { color: "#e0a73c", etiqueta: "Solar" },
    "Biomasa": { color: "#7a9b4e", etiqueta: "Biomasa" },
  };
  // Un agregado no es una planta: no tiene un punto en el mapa.
  const esAgregado = (n) => /^(BOT|Distribuidoras|Privada|Otras|ICE )/i.test(n);

  const estado = { cr: null, pa: null, cargando: null, capas: {} };

  async function cargar() {
    if (estado.cr || estado.pa) return;
    if (estado.cargando) return estado.cargando;
    estado.cargando = Promise.all([
      fetch("/api/energia/cr").then((r) => r.json()).catch(() => null),
      fetch("/api/energia/panama").then((r) => r.json()).catch(() => null),
    ]).then(([cr, pa]) => { estado.cr = cr; estado.pa = pa; });
    return estado.cargando;
  }

  // ---------- Capa: plantas generando ahora ----------
  const radio = (mwh) => Math.max(4, Math.min(20, 3.5 + Math.sqrt(Math.abs(mwh)) * 1.5));
  function dibujarPlantas() {
    const capa = estado.capas.plantas;
    if (capa.group) map.removeLayer(capa.group);
    if (!capa.on || !estado.cr || !estado.cr.plantas) return;
    const g = L.layerGroup();
    estado.cr.plantas.forEach((p) => {
      const xy = PLANTAS_CR[p.nombre];
      if (!xy) return;
      const f = FUENTES[p.fuente] || { color: "#7d8b99", etiqueta: p.fuente };
      const activa = p.mwh > 0.05;
      const m = L.circleMarker(xy, {
        pane: "energia", renderer: rend, bubblingMouseEvents: false,
        radius: activa ? radio(p.mwh) : 4,
        fillColor: activa ? f.color : "#ffffff", fillOpacity: activa ? 0.85 : 1,
        color: activa ? "#ffffff" : "#8796a3", weight: activa ? 1.6 : 1.4, dashArray: activa ? null : "2 2",
      });
      if (activa) m.bindTooltip(`${C.fmtNum1.format(p.mwh)}`, { permanent: true, direction: "right", offset: [6, 0], className: "est-lbl" });
      m.bindPopup(`<div class="pop"><div class="pop-head"><span class="pop-ico">${C.icon("rayo")}</span><div><b>${esc(p.nombre)}</b><div class="pop-meta">${esc(f.etiqueta)} · ICE / CENCE</div></div></div>
        <table class="pop-vals"><tr><td>Generación en esta hora</td><td><b>${C.fmtNum2.format(p.mwh)} MWh</b></td></tr></table>
        ${activa ? "" : `<p class="aviso-nomapa">No estaba generando en esta hora.</p>`}
        <div class="pop-foot">Ubicación: OpenStreetMap (marca la central, no siempre la presa).<br>${esc(estado.cr.hora || "")}</div></div>`, { maxWidth: 320, className: "pop-est" });
      m.addTo(g);
    });
    capa.group = g.addTo(map);
  }

  function resumenCR() {
    const d = estado.cr;
    if (!d || !d.plantas || !d.plantas.length) return `<p class="aviso-vacio">No se pudo leer el boletín del CENCE.</p>`;
    const porFuente = new Map();
    d.plantas.forEach((p) => porFuente.set(p.fuente, (porFuente.get(p.fuente) || 0) + p.mwh));
    const total = [...porFuente.values()].reduce((a, v) => a + v, 0);
    const orden = [...porFuente.entries()].filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]);
    const barras = orden.map(([f, v]) => {
      const pct = total > 0 ? (v / total) * 100 : 0;
      const fu = FUENTES[f] || { color: "#7d8b99", etiqueta: f };
      return `<li><span class="ene-punto" style="background:${fu.color}"></span>${esc(fu.etiqueta)}
        <b>${C.fmtNum.format(Math.round(pct))}%</b> <span class="aviso-sub">${C.fmtNum.format(Math.round(v))} MWh</span></li>`;
    }).join("");
    const sinMapa = d.plantas.filter((p) => p.mwh > 0.05 && !PLANTAS_CR[p.nombre] && !esAgregado(p.nombre)).map((p) => p.nombre);
    const agregados = d.plantas.filter((p) => p.mwh > 0.05 && esAgregado(p.nombre));
    const inter = (d.intercambio || []).map((i) => `${esc(i.nombre.replace(/^Intercambio\s*/, ""))}: <b>${C.fmtNum1.format(i.mwh)} MWh</b>`).join(" · ");
    return `<ul class="ene-lista">${barras}</ul>
      ${inter ? `<p class="ene-nota">Intercambio con los vecinos — ${inter}. En negativo, Costa Rica exporta.</p>` : ""}
      ${agregados.length ? `<p class="ene-nota">Sin punto en el mapa porque son grupos, no plantas: ${agregados.map((a) => `${esc(a.nombre)} (${C.fmtNum.format(Math.round(a.mwh))} MWh)`).join(", ")}.</p>` : ""}
      ${sinMapa.length ? `<p class="ene-nota">Generando pero sin ubicación confirmada: ${sinMapa.map(esc).join(", ")}.</p>` : ""}`;
  }

  // ---------- Capa: embalses ----------
  const LLENADO = [
    { min: 80, color: "#2f6fb0", txt: "casi lleno" },
    { min: 60, color: "#4f9fd0", txt: "alto" },
    { min: 40, color: "#8cc4a8", txt: "medio" },
    { min: 20, color: "#e0a73c", txt: "bajo" },
    { min: -Infinity, color: "#c4452f", txt: "muy bajo" },
  ];
  const nivelColor = (pct) => (LLENADO.find((b) => pct >= b.min) || LLENADO[LLENADO.length - 1]);
  function dibujarEmbalses() {
    const capa = estado.capas.embalses;
    if (capa.group) map.removeLayer(capa.group);
    if (!capa.on) return;
    const g = L.layerGroup();
    // Panamá: hay mínimo y máximo, así que se puede decir qué tan lleno está.
    ((estado.pa && estado.pa.embalses) || []).forEach((e) => {
      const xy = EMBALSES_PA[e.nombre];
      if (!xy) return;
      const b = nivelColor(e.pct);
      const bajo = e.pct < 0;
      const m = L.circleMarker(xy, { pane: "energia", renderer: rend, bubblingMouseEvents: false, radius: 9, fillColor: b.color, fillOpacity: 0.9, color: bajo ? "#8b1a1a" : "#ffffff", weight: bajo ? 2.4 : 1.8 });
      m.bindTooltip(`${C.fmtNum.format(Math.round(e.pct))}%`, { permanent: true, direction: "right", offset: [9, 0], className: "est-lbl" });
      m.bindPopup(`<div class="pop"><div class="pop-head"><span class="pop-ico">${C.icon("wave")}</span><div><b>${esc(e.nombre)}</b><div class="pop-meta">Panamá · IMHPA</div></div></div>
        <table class="pop-vals">
          <tr><td>Nivel ahora</td><td><b>${C.fmtNum2.format(e.actual)} msnm</b></td></tr>
          <tr><td>Dentro de su rango útil</td><td><b>${C.fmtNum1.format(e.pct)}%</b> · ${b.txt}</td></tr>
          <tr><td>Mínimo y máximo</td><td>${C.fmtNum1.format(e.min)} – ${C.fmtNum1.format(e.max)} msnm</td></tr>
        </table>
        ${bajo ? `<p class="aviso-nomapa">Está por debajo de su nivel mínimo de operación.</p>` : ""}
        <p class="ene-nota">El porcentaje es del rango de nivel, no del volumen: un embalse no guarda el agua de forma pareja a lo alto.</p>
        <div class="pop-foot">Ubicación: OpenStreetMap.<br>Fuente: IMHPA (Ley 209 de 2021).</div></div>`, { maxWidth: 330, className: "pop-est" });
      m.addTo(g);
    });
    // Costa Rica: el CENCE da el nivel, no el mínimo ni el máximo, así que no hay porcentaje.
    ((estado.cr && estado.cr.embalses) || []).forEach((e) => {
      const xy = EMBALSES_CR[e.nombre];
      if (!xy || e.real == null) return;
      const m = L.circleMarker(xy, { pane: "energia", renderer: rend, bubblingMouseEvents: false, radius: 9, fillColor: "#8aa6bd", fillOpacity: 0.9, color: "#ffffff", weight: 1.8 });
      m.bindTooltip(`${C.fmtNum1.format(e.real)}`, { permanent: true, direction: "right", offset: [9, 0], className: "est-lbl" });
      const dif = e.programado != null ? e.real - e.programado : null;
      m.bindPopup(`<div class="pop"><div class="pop-head"><span class="pop-ico">${C.icon("wave")}</span><div><b>Embalse ${esc(e.nombre)}</b><div class="pop-meta">Costa Rica · ICE / CENCE</div></div></div>
        <table class="pop-vals">
          <tr><td>Nivel ahora</td><td><b>${C.fmtNum2.format(e.real)} msnm</b></td></tr>
          ${dif != null ? `<tr><td>Contra lo programado</td><td>${dif >= 0 ? "+" : ""}${C.fmtNum2.format(dif)} m</td></tr>` : ""}
        </table>
        <p class="ene-nota">El CENCE no publica el mínimo ni el máximo de operación, así que aquí no se puede decir qué tan lleno está, solo a qué altura va.</p>
        <div class="pop-foot">Ubicación: OpenStreetMap.<br>${esc((estado.cr && estado.cr.hora) || "")}</div></div>`, { maxWidth: 330, className: "pop-est" });
      m.addTo(g);
    });
    capa.group = g.addTo(map);
  }

  function resumenEmbalses() {
    const pa = (estado.pa && estado.pa.embalses) || [];
    const cr = (estado.cr && estado.cr.embalses) || [];
    if (!pa.length && !cr.length) return `<p class="aviso-vacio">No se pudieron leer los embalses.</p>`;
    const bajos = pa.filter((e) => e.pct < 20);
    const items = pa.slice().sort((a, b) => a.pct - b.pct).map((e) => {
      const b = nivelColor(e.pct);
      return `<li><span class="ene-punto" style="background:${b.color}"></span>${esc(e.nombre)} <b>${C.fmtNum.format(Math.round(e.pct))}%</b>${EMBALSES_PA[e.nombre] ? "" : ` <span class="aviso-nomapa">(sin ubicar)</span>`}</li>`;
    }).join("");
    return `<p class="ene-nota">Panamá publica el mínimo y el máximo de cada embalse, así que de esos sí se sabe qué tan llenos están. De Costa Rica el CENCE solo da el nivel (${cr.length} embalses), sin rango.</p>
      <ul class="ene-lista">${items}</ul>
      ${bajos.length ? `<p class="ene-nota">${bajos.length === 1 ? "Uno está" : `${bajos.length} están`} por debajo del 20% de su rango útil.</p>` : ""}`;
  }

  // ---------- Registro de las capas ----------
  const CAPAS = {
    plantas: { dibuja: dibujarPlantas, panel: resumenCR, clase: "ene-cr" },
    embalses: { dibuja: dibujarEmbalses, panel: resumenEmbalses, clase: "ene-emb" },
  };
  Object.entries(CAPAS).forEach(([key, def]) => {
    estado.capas[key] = { on: false, group: null };
    C.ext[key] = async (on, box) => {
      estado.capas[key].on = on;
      const extra = $(".layer-extra", box);
      if (on && !extra.dataset.ready) {
        extra.dataset.ready = "1";
        extra.insertAdjacentHTML("afterbegin", `<div class="${def.clase}"><p class="stamp">Cargando…</p></div>`);
      }
      if (!on) { if (estado.capas[key].group) map.removeLayer(estado.capas[key].group); return; }
      try {
        await cargar();
        def.dibuja();
        const caja = $("." + def.clase, box);
        if (caja) {
          const hora = (estado.cr && estado.cr.hora) || "";
          caja.innerHTML = `${hora ? `<p class="stamp">${esc(hora)} (el boletín va unas horas atrás del reloj).</p>` : ""}${def.panel()}`;
        }
      } catch (e) {
        console.error("energía", e);
        const caja = $("." + def.clase, box);
        if (caja) caja.innerHTML = `<p class="aviso-vacio">No se pudieron cargar los datos de energía.</p>`;
      }
    };
  });
})();
