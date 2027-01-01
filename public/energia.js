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

  const estado = { cr: null, pa: null, cargando: null, activo: false };

  async function cargar() {
    if (estado.cr || estado.pa) return;
    if (estado.cargando) return estado.cargando;
    estado.cargando = Promise.all([
      fetch("/api/energia/cr").then((r) => r.json()).catch(() => null),
      fetch("/api/energia/panama").then((r) => r.json()).catch(() => null),
    ]).then(([cr, pa]) => { estado.cr = cr; estado.pa = pa; });
    return estado.cargando;
  }

  // ---------- Filtro (por fuente) y orden (memoria de la sesión) ----------
  let filtroFuente = null; // null = todas
  let ordenPlantas = "mwh"; // "mwh" | "nombre"
  let ordenEmbalses = "pct"; // "pct" | "nombre"
  let grupoPlantas = null, grupoEmbalses = null;
  const markersPlantas = new Map(); // nombre -> marker
  const markersEmbalses = new Map(); // "CR:Cachí" -> marker

  function irA(marker) {
    if (!marker) { C.toast("Esa planta o embalse no tiene ubicación confirmada en el mapa."); return; }
    map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 10), { duration: 0.6 });
    setTimeout(() => marker.openPopup(), 350);
  }

  // ---------- Capa: plantas generando ahora ----------
  const radio = (mwh) => Math.max(4, Math.min(20, 3.5 + Math.sqrt(Math.abs(mwh)) * 1.5));
  function dibujarPlantas() {
    if (grupoPlantas) map.removeLayer(grupoPlantas);
    markersPlantas.clear();
    if (!estado.activo || !estado.cr || !estado.cr.plantas) return;
    const g = L.layerGroup();
    estado.cr.plantas.forEach((p) => {
      const xy = PLANTAS_CR[p.nombre];
      if (!xy) return;
      if (filtroFuente && p.fuente !== filtroFuente) return;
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
      m.on("click", () => marcarActivo("planta", p.nombre));
      markersPlantas.set(p.nombre, m);
      m.addTo(g);
    });
    grupoPlantas = g.addTo(map);
  }

  function chipsFuente() {
    const d = estado.cr;
    if (!d || !d.plantas) return "";
    const porFuente = new Map();
    d.plantas.forEach((p) => { if (PLANTAS_CR[p.nombre] && p.mwh > 0.05) porFuente.set(p.fuente, (porFuente.get(p.fuente) || 0) + p.mwh); });
    const orden = [...porFuente.entries()].sort((a, b) => b[1] - a[1]);
    const todas = `<button type="button" class="ene-chip${filtroFuente ? "" : " activo"}" data-fuente="">Todas</button>`;
    const resto = orden.map(([f]) => {
      const fu = FUENTES[f] || { color: "#7d8b99", etiqueta: f };
      return `<button type="button" class="ene-chip${filtroFuente === f ? " activo" : ""}" data-fuente="${esc(f)}"><span class="ene-punto" style="background:${fu.color}"></span>${esc(fu.etiqueta)}</button>`;
    }).join("");
    return todas + resto;
  }

  function segmento(grupo, opciones, actual) {
    return `<div class="seg ene-seg" role="radiogroup" aria-label="Ordenar" data-orden-grupo="${grupo}">${opciones.map(([k, n]) => `<button type="button" role="radio" data-orden="${k}" aria-checked="${k === actual}">${n}</button>`).join("")}</div>`;
  }

  function listaPlantas() {
    const d = estado.cr;
    if (!d || !d.plantas || !d.plantas.length) return { total: "", lista: `<p class="aviso-vacio">No se pudo leer el boletín del CENCE.</p>`, notas: "" };
    const total = d.plantas.reduce((a, p) => a + (p.mwh > 0 ? p.mwh : 0), 0);
    let activas = d.plantas.filter((p) => p.mwh > 0.05 && PLANTAS_CR[p.nombre] && (!filtroFuente || p.fuente === filtroFuente));
    activas = activas.sort(ordenPlantas === "mwh" ? (a, b) => b.mwh - a.mwh : (a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const items = activas.map((p) => {
      const f = FUENTES[p.fuente] || { color: "#7d8b99", etiqueta: p.fuente };
      return `<li data-plant="${esc(p.nombre)}"><span class="ene-punto" style="background:${f.color}"></span>${esc(p.nombre)}
        <b>${C.fmtNum1.format(p.mwh)} MWh</b> <span class="aviso-sub">${esc(f.etiqueta)}</span></li>`;
    }).join("");
    const sinMapa = d.plantas.filter((p) => p.mwh > 0.05 && !PLANTAS_CR[p.nombre] && !esAgregado(p.nombre) && (!filtroFuente || p.fuente === filtroFuente)).map((p) => p.nombre);
    const agregados = d.plantas.filter((p) => p.mwh > 0.05 && esAgregado(p.nombre) && (!filtroFuente || p.fuente === filtroFuente));
    const inter = (d.intercambio || []).map((i) => `${esc(i.nombre.replace(/^Intercambio\s*/, ""))}: <b>${C.fmtNum1.format(i.mwh)} MWh</b>`).join(" · ");
    const notas = `${inter && !filtroFuente ? `<p class="ene-nota">Intercambio con los vecinos — ${inter}. En negativo, Costa Rica exporta.</p>` : ""}
      ${agregados.length ? `<p class="ene-nota">Sin punto en el mapa porque son grupos, no plantas: ${agregados.map((a) => `${esc(a.nombre)} (${C.fmtNum.format(Math.round(a.mwh))} MWh)`).join(", ")}.</p>` : ""}
      ${sinMapa.length ? `<p class="ene-nota">Generando pero sin ubicación confirmada: ${sinMapa.map(esc).join(", ")}.</p>` : ""}`;
    return { total: total > 0 ? `· ${C.fmtNum.format(Math.round(total))} MWh` : "", lista: items || `<p class="aviso-vacio">Ninguna planta de este tipo está generando ahora.</p>`, notas };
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
    if (grupoEmbalses) map.removeLayer(grupoEmbalses);
    markersEmbalses.clear();
    if (!estado.activo) return;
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
      m.on("click", () => marcarActivo("embalse", `PA:${e.nombre}`));
      markersEmbalses.set(`PA:${e.nombre}`, m);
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
      m.on("click", () => marcarActivo("embalse", `CR:${e.nombre}`));
      markersEmbalses.set(`CR:${e.nombre}`, m);
      m.addTo(g);
    });
    grupoEmbalses = g.addTo(map);
  }

  function listaEmbalses() {
    const pa = ((estado.pa && estado.pa.embalses) || []).map((e) => ({ ...e, pais: "PA", k: `PA:${e.nombre}`, val: e.pct }));
    const cr = ((estado.cr && estado.cr.embalses) || []).filter((e) => e.real != null).map((e) => ({ ...e, pais: "CR", k: `CR:${e.nombre}`, val: null }));
    const todos = [...pa, ...cr];
    if (!todos.length) return { lista: `<p class="aviso-vacio">No se pudieron leer los embalses.</p>`, notas: "" };
    const bajos = pa.filter((e) => e.pct < 20);
    const orden = ordenEmbalses === "nombre"
      ? todos.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
      : [...pa.sort((a, b) => a.pct - b.pct), ...cr.sort((a, b) => b.real - a.real)];
    const items = orden.map((e) => {
      if (e.pais === "PA") {
        const b = nivelColor(e.pct);
        return `<li data-embalse="${esc(e.k)}"><span class="ene-punto" style="background:${b.color}"></span>${esc(e.nombre)}
          <b>${C.fmtNum.format(Math.round(e.pct))}%</b> <span class="aviso-sub">Panamá · ${b.txt}</span></li>`;
      }
      return `<li data-embalse="${esc(e.k)}"><span class="ene-punto" style="background:#8aa6bd"></span>${esc(e.nombre)}
        <b>${C.fmtNum1.format(e.real)} msnm</b> <span class="aviso-sub">Costa Rica · sin rango</span></li>`;
    }).join("");
    const notas = `<p class="ene-nota">Panamá publica mínimo y máximo, así que de esos sí se sabe qué tan llenos están. De Costa Rica el CENCE solo da el nivel, sin rango.</p>
      ${bajos.length ? `<p class="ene-nota">${bajos.length === 1 ? "Uno está" : `${bajos.length} están`} por debajo del 20% de su rango útil.</p>` : ""}`;
    return { lista: items, notas };
  }

  // ---------- Resaltar en la lista la planta/embalse cuyo globo está abierto ----------
  function marcarActivo(tipo, clave) {
    $$(".ene-click li").forEach((li) => li.classList.remove("activa"));
    const sel = tipo === "planta" ? `li[data-plant="${cssEsc(clave)}"]` : `li[data-embalse="${cssEsc(clave)}"]`;
    const li = $(sel, $("#enePanel"));
    if (li) li.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (li) li.classList.add("activa");
  }
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, "\\$&"));

  // ---------- Panel: renderizado completo ----------
  function render() {
    const panel = $("#enePanel");
    if (!panel) return;
    const hora = (estado.cr && estado.cr.hora) || "";
    $("#eneStatus", panel).textContent = hora ? `${hora} (el boletín va unas horas atrás del reloj).` : "";
    const lp = listaPlantas();
    $("#eneTotal", panel).textContent = lp.total;
    $("#eneChips", panel).innerHTML = chipsFuente();
    $("#eneSortPlantas", panel).innerHTML = segmento("plantas", [["mwh", "Generación"], ["nombre", "Nombre"]], ordenPlantas);
    $("#eneListaPlantas", panel).innerHTML = lp.lista;
    $("#eneNotasPlantas", panel).innerHTML = lp.notas;
    const le = listaEmbalses();
    $("#eneSortEmbalses", panel).innerHTML = segmento("embalses", [["pct", "Qué tan lleno"], ["nombre", "Nombre"]], ordenEmbalses);
    $("#eneListaEmbalses", panel).innerHTML = le.lista;
    $("#eneNotasEmbalses", panel).innerHTML = le.notas;
  }

  // Delegación de eventos: un solo listener para chips, orden y clics en la lista.
  document.addEventListener("click", (e) => {
    const panel = $("#enePanel");
    if (!panel || panel.hidden || !panel.contains(e.target)) return;
    const chip = e.target.closest("[data-fuente]");
    if (chip) { filtroFuente = chip.dataset.fuente || null; dibujarPlantas(); render(); return; }
    const orden = e.target.closest("[data-orden]");
    if (orden) {
      const seg = orden.closest("[data-orden-grupo]");
      if (seg.dataset.ordenGrupo === "plantas") ordenPlantas = orden.dataset.orden; else ordenEmbalses = orden.dataset.orden;
      render();
      return;
    }
    const liP = e.target.closest("[data-plant]");
    if (liP) { irA(markersPlantas.get(liP.dataset.plant)); marcarActivo("planta", liP.dataset.plant); return; }
    const liE = e.target.closest("[data-embalse]");
    if (liE) { irA(markersEmbalses.get(liE.dataset.embalse)); marcarActivo("embalse", liE.dataset.embalse); return; }
  });

  // ---------- Activar / desactivar la pestaña ----------
  async function activar(on) {
    estado.activo = on;
    document.body.classList.toggle("modo-energia", on);
    $("#btnEnergia").setAttribute("aria-pressed", String(on));
    $("#enePanel").hidden = !on;
    if (!on) {
      if (grupoPlantas) map.removeLayer(grupoPlantas);
      if (grupoEmbalses) map.removeLayer(grupoEmbalses);
      return;
    }
    if (window.Celeste.setIndiceActive) window.Celeste.setIndiceActive(false);
    $("#eneStatus").textContent = "Cargando…";
    try {
      await cargar();
      dibujarPlantas();
      dibujarEmbalses();
      render();
    } catch (e) {
      console.error("energía", e);
      $("#eneStatus").textContent = "";
      $("#eneListaPlantas").innerHTML = `<p class="aviso-vacio">No se pudieron cargar los datos de energía.</p>`;
    }
  }
  C.setEnergiaActive = activar;
  $("#btnEnergia").addEventListener("click", () => {
    activar(!estado.activo);
    if (estado.activo && window.innerWidth < 820) $("#panel").classList.add("open");
  });
})();
