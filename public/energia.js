/* Energía: qué está generando la región ahora mismo y cómo están los embalses.

   Costa Rica — Boletín Intra-Diario del CENCE (ICE): generación por planta de la última hora
   publicada, en MWh. No hay demanda ni curva en vivo: el CENCE no las publica.

   Panamá — SITR del Centro Nacional de Despacho (ETESA): sitio público de tiempo real, con
   generación de cada unidad en MW, estado del sistema (demanda, intercambio, reserva,
   frecuencia), la curva de 24 h y 38 embalses con su mínimo y máximo de operación.

   Ojo con las unidades: Costa Rica da MWh de una hora ya cerrada y Panamá da MW de este
   instante. Son cosas distintas y por eso no se suman nunca en el mismo total.

   Las coordenadas de plantas y embalses NO vienen de esas fuentes (ninguna publica ubicación):
   se tomaron de OpenStreetMap y marcan la central, que a veces queda a alguna distancia de la
   presa. Lo que no se pudo ubicar con confianza NO se dibuja en un punto inventado: se lista
   en el panel con su generación, igual que los agregados (“Distribuidoras”, “Privada Hidro”…),
   que por definición no son un punto. */
(function () {
  const C = window.Celeste;
  const map = C.map, $ = C.$;
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&"));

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
  // Panamá: se emparejaron los nombres del SITR con plantas de OpenStreetMap exigiendo que
  // coincidiera el tipo (una solar no puede caer en las coordenadas de una hidro).
  const PLANTAS_PA = {
    Algarrobos: [8.72523, -82.28944], Baitún: [8.61437, -82.79344], "Bajo Mina": [8.68322, -82.8251],
    "Barro Blanco": [8.21447, -81.59393], Bayano: [9.17707, -78.88493], Bonyic: [9.34006, -82.61928],
    "Bugaba I": [8.52627, -82.66181], "Bugaba II": [8.49536, -82.64409], Changuinola: [9.23789, -82.49468],
    Cochea: [8.6097, -82.43005], Concepción: [8.56352, -82.60311], Dolega: [8.573, -82.42368],
    "El Alto": [8.72802, -82.83621], Estí: [8.5431, -82.29789], Estrella: [8.7165, -82.36454],
    Fraile: [8.56487, -80.58293], Gualaca: [8.50278, -82.29996], "La Cuchilla": [8.61281, -82.59352],
    "Las Cruces": [8.32265, -81.27061], Lorena: [8.45528, -82.33315], Macano: [8.62434, -82.58483],
    Mendre: [8.64858, -82.35039], "Mendre II": [8.62938, -82.36093], "Monte Lirio": [8.76909, -82.82186],
    Pando: [8.80326, -82.74377], "Paso Ancho": [8.80099, -82.64543], "Pedregalito I": [8.46726, -82.57786],
    "Pedregalito II": [8.43527, -82.57575], "Perlas Norte": [8.54022, -82.60701], "Perlas Sur": [8.51484, -82.5988],
    "Planetas I": [8.53504, -82.40854], "Planetas II": [8.5021, -82.40699], Prudencia: [8.42385, -82.3439],
    "RP-490": [8.58817, -82.5941], "San Andrés": [8.66813, -82.81719], Valles: [8.67782, -82.34758],
    "ACP Miraflores": [9.00153, -79.59003], "Cobre Panamá": [9.01742, -80.692], Pacora: [9.10552, -79.27303],
    "Pacora II": [9.07184, -79.24591], "Bejuco Solar": [8.61227, -79.88466], "Caoba Solar": [8.53097, -82.57438],
    "Cedro Solar": [8.53143, -82.57945], "El Espinal": [7.87498, -80.32399], "Macano Solar": [8.63853, -82.58137],
    "Oro Solar": [7.99731, -80.50017], Sarigua: [8.06703, -80.50825], "Solar Coclé": [8.456, -80.41291],
    "Solar Los Ángeles": [7.88355, -80.33939], "Solar Paris": [8.04219, -80.56084],
    // Fortuna es el nombre corriente de la Central Hidroeléctrica Edwin Fábrega.
    Fortuna: [8.67897, -82.26169],
  };

  // ---------- Fuentes de generación ----------
  // El CENCE escribe "Hídrico" y el SITR "Hídrica": se normaliza a una sola clave.
  const FUENTES = {
    hidrica: { color: "#2f7fbf", etiqueta: "Hidroeléctrica" },
    geotermica: { color: "#c4452f", etiqueta: "Geotérmica" },
    termica: { color: "#5c6b78", etiqueta: "Térmica" },
    eolica: { color: "#4fa3a5", etiqueta: "Eólica" },
    solar: { color: "#e0a73c", etiqueta: "Solar" },
    biomasa: { color: "#7a9b4e", etiqueta: "Biomasa y biogás" },
  };
  const ALIAS_FUENTE = { hidrico: "hidrica", geotermico: "geotermica", termico: "termica", eolico: "eolica", biogas: "biomasa", biomasa: "biomasa" };
  function fuenteKey(s) {
    const k = String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    return ALIAS_FUENTE[k] || (FUENTES[k] ? k : "otra");
  }
  const fuenteInfo = (s) => FUENTES[fuenteKey(s)] || { color: "#7d8b99", etiqueta: String(s || "Otra") };
  // Un agregado no es una planta: no tiene un punto en el mapa.
  const esAgregado = (n) => /^(BOT|Distribuidoras|Privada|Otras|ICE )/i.test(n);

  const PAIS = { CR: { nombre: "Costa Rica", unidad: "MWh", nota: "en esta hora" }, PA: { nombre: "Panamá", unidad: "MW", nota: "ahora" } };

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

  // ---------- Lista unificada de plantas ----------
  // Cada planta lleva su país porque las unidades no son comparables entre sí.
  function plantas() {
    const out = [];
    ((estado.cr && estado.cr.plantas) || []).forEach((p) => {
      out.push({ pais: "CR", nombre: p.nombre, fuente: fuenteKey(p.fuente), valor: p.mwh, xy: PLANTAS_CR[p.nombre] || null, agregado: esAgregado(p.nombre), clave: "CR:" + p.nombre });
    });
    ((estado.pa && estado.pa.plantas) || []).forEach((p) => {
      out.push({ pais: "PA", nombre: p.nombre, fuente: fuenteKey(p.tipo), valor: p.mw, unidades: p.unidades, xy: PLANTAS_PA[p.nombre] || null, agregado: false, clave: "PA:" + p.nombre });
    });
    return out;
  }

  // ---------- Filtros y orden (memoria de la sesión) ----------
  let filtroFuente = null; // null = todas
  let filtroPais = null; // null = los dos
  let ordenPlantas = "valor"; // "valor" | "nombre"
  let ordenEmbalses = "pct"; // "pct" | "nombre"
  let grupoPlantas = null, grupoEmbalses = null;
  const marcadores = new Map(); // clave -> marker

  function irA(clave) {
    const m = marcadores.get(clave);
    if (!m) { C.toast("Eso no tiene ubicación confirmada en el mapa; por eso no está dibujado."); return; }
    map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 10), { duration: 0.6 });
    setTimeout(() => m.openPopup(), 350);
  }

  function marcarActivo(clave) {
    $$(".ene-click li").forEach((li) => li.classList.remove("activa"));
    const li = $(`li[data-ir="${cssEsc(clave)}"]`, $("#enePanel"));
    if (!li) return;
    li.classList.add("activa");
    li.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // ---------- Capa: plantas generando ----------
  const radio = (v) => Math.max(4, Math.min(20, 3.5 + Math.sqrt(Math.abs(v)) * 1.5));
  function dibujarPlantas() {
    if (grupoPlantas) map.removeLayer(grupoPlantas);
    [...marcadores.keys()].forEach((k) => { if (!k.startsWith("EMB:")) marcadores.delete(k); });
    if (!estado.activo) return;
    const g = L.layerGroup();
    plantas().forEach((p) => {
      if (!p.xy) return;
      if (filtroFuente && p.fuente !== filtroFuente) return;
      if (filtroPais && p.pais !== filtroPais) return;
      const f = fuenteInfo(p.fuente);
      const pa = PAIS[p.pais];
      const activa = p.valor > 0.05;
      const m = L.circleMarker(p.xy, {
        pane: "energia", renderer: rend, bubblingMouseEvents: false,
        radius: activa ? radio(p.valor) : 4,
        fillColor: activa ? f.color : "#ffffff", fillOpacity: activa ? 0.85 : 1,
        color: activa ? "#ffffff" : "#8796a3", weight: activa ? 1.6 : 1.4, dashArray: activa ? null : "2 2",
      });
      if (activa) m.bindTooltip(`${C.fmtNum1.format(p.valor)}`, { permanent: true, direction: "right", offset: [6, 0], className: "est-lbl" });
      const sello = p.pais === "CR" ? ((estado.cr && estado.cr.hora) || "") : ((estado.pa && estado.pa.hora) || "");
      m.bindPopup(`<div class="pop"><div class="pop-head"><span class="pop-ico">${C.icon("rayo")}</span><div><b>${esc(p.nombre)}</b><div class="pop-meta">${esc(f.etiqueta)} · ${esc(pa.nombre)}</div></div></div>
        <table class="pop-vals"><tr><td>Generación ${esc(pa.nota)}</td><td><b>${C.fmtNum2.format(p.valor)} ${pa.unidad}</b></td></tr>
        ${p.unidades > 1 ? `<tr><td>Unidades</td><td>${p.unidades}</td></tr>` : ""}</table>
        ${activa ? "" : `<p class="aviso-nomapa">No estaba generando ${esc(pa.nota)}.</p>`}
        <div class="pop-foot">Ubicación: OpenStreetMap (marca la central, no siempre la presa).<br>${esc(sello)}</div></div>`, { maxWidth: 320, className: "pop-est" });
      m.on("click", () => marcarActivo(p.clave));
      marcadores.set(p.clave, m);
      m.addTo(g);
    });
    grupoPlantas = g.addTo(map);
  }

  // ---------- Capa: embalses ----------
  const LLENADO = [
    { min: 80, color: "#2f6fb0", txt: "casi lleno" },
    { min: 60, color: "#4f9fd0", txt: "alto" },
    { min: 40, color: "#8cc4a8", txt: "medio" },
    { min: 20, color: "#e0a73c", txt: "bajo" },
    { min: -Infinity, color: "#c4452f", txt: "muy bajo" },
  ];
  const nivelColor = (pct) => LLENADO.find((b) => pct >= b.min) || LLENADO[LLENADO.length - 1];

  // Los embalses del SITR se llaman casi como su planta, con sufijos ("Estí_Chiriquí",
  // "Cochea_Cámara", "Los Planetas I_Presa"). Se normaliza para reusar las coordenadas.
  const normNombre = (s) => String(s || "").split("_")[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(los|las|la|el|de|del)\b/g, " ").replace(/[^a-z0-9 ]/g, " ")
    .replace(/\biii\b/g, "3").replace(/\bii\b/g, "2").replace(/\bi\b/g, "1").replace(/\s+/g, " ").trim();
  const INDICE_PA = new Map();
  Object.keys(PLANTAS_PA).forEach((k) => {
    const n = normNombre(k);
    INDICE_PA.set(n, PLANTAS_PA[k]);
    INDICE_PA.set(n.replace(/\s+/g, ""), PLANTAS_PA[k]); // "RP-490" y "RP490" son el mismo sitio
  });
  function xyEmbalsePA(nombre) {
    const k = normNombre(nombre);
    return INDICE_PA.get(k) || INDICE_PA.get(k.replace(/\s+/g, "")) || INDICE_PA.get(k.replace(/\s*\d+$/, "")) || null;
  }

  function embalses() {
    const out = [];
    ((estado.pa && estado.pa.embalses) || []).forEach((e) => out.push({ ...e, pais: "PA", xy: xyEmbalsePA(e.nombre), clave: "EMB:PA:" + e.nombre }));
    ((estado.cr && estado.cr.embalses) || []).forEach((e) => { if (e.real != null) out.push({ ...e, pais: "CR", actual: e.real, pct: null, xy: EMBALSES_CR[e.nombre] || null, clave: "EMB:CR:" + e.nombre }); });
    return out;
  }

  function dibujarEmbalses() {
    if (grupoEmbalses) map.removeLayer(grupoEmbalses);
    [...marcadores.keys()].forEach((k) => { if (k.startsWith("EMB:")) marcadores.delete(k); });
    if (!estado.activo) return;
    const g = L.layerGroup();
    embalses().forEach((e) => {
      if (!e.xy) return;
      const conPct = e.pct != null;
      const b = conPct ? nivelColor(e.pct) : { color: "#8aa6bd", txt: "" };
      const bajo = conPct && e.pct < 0;
      const m = L.circleMarker(e.xy, { pane: "energia", renderer: rend, bubblingMouseEvents: false, radius: 9, fillColor: b.color, fillOpacity: 0.9, color: bajo ? "#8b1a1a" : "#ffffff", weight: bajo ? 2.4 : 1.8 });
      m.bindTooltip(conPct ? `${C.fmtNum.format(Math.round(e.pct))}%` : `${C.fmtNum1.format(e.actual)}`, { permanent: true, direction: "right", offset: [9, 0], className: "est-lbl" });
      const dif = e.pais === "CR" && e.programado != null ? e.real - e.programado : null;
      m.bindPopup(`<div class="pop"><div class="pop-head"><span class="pop-ico">${C.icon("wave")}</span><div><b>${esc(e.nombre)}</b><div class="pop-meta">${esc(PAIS[e.pais].nombre)} · ${e.pais === "PA" ? "CND / ETESA" : "ICE / CENCE"}</div></div></div>
        <table class="pop-vals">
          <tr><td>Nivel ahora</td><td><b>${C.fmtNum2.format(e.actual)} msnm</b></td></tr>
          ${conPct ? `<tr><td>Dentro de su rango útil</td><td><b>${C.fmtNum1.format(e.pct)}%</b> · ${b.txt}</td></tr>
          <tr><td>Mínimo y máximo</td><td>${C.fmtNum1.format(e.min)} – ${C.fmtNum1.format(e.max)} msnm</td></tr>` : ""}
          ${dif != null ? `<tr><td>Contra lo programado</td><td>${dif >= 0 ? "+" : ""}${C.fmtNum2.format(dif)} m</td></tr>` : ""}
        </table>
        ${bajo ? `<p class="aviso-nomapa">Está por debajo de su nivel mínimo de operación.</p>` : ""}
        <p class="ene-nota">${conPct
          ? "El porcentaje es del rango de nivel, no del volumen: un embalse no guarda el agua de forma pareja a lo alto."
          : "El CENCE no publica el mínimo ni el máximo de operación, así que aquí no se puede decir qué tan lleno está, solo a qué altura va."}</p>
        <div class="pop-foot">Ubicación: OpenStreetMap.</div></div>`, { maxWidth: 330, className: "pop-est" });
      m.on("click", () => marcarActivo(e.clave));
      marcadores.set(e.clave, m);
      m.addTo(g);
    });
    grupoEmbalses = g.addTo(map);
  }

  // ---------- Panel ----------
  function chips() {
    const vivos = plantas().filter((p) => p.valor > 0.05 && (!filtroPais || p.pais === filtroPais));
    const porFuente = new Map();
    vivos.forEach((p) => porFuente.set(p.fuente, (porFuente.get(p.fuente) || 0) + 1));
    const paises = `<button type="button" class="ene-chip${filtroPais ? "" : " activo"}" data-pais="">Los dos</button>` +
      ["CR", "PA"].map((k) => `<button type="button" class="ene-chip${filtroPais === k ? " activo" : ""}" data-pais="${k}">${PAIS[k].nombre}</button>`).join("");
    const fuentes = `<button type="button" class="ene-chip${filtroFuente ? "" : " activo"}" data-fuente="">Todas</button>` +
      [...porFuente.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => {
        const fu = fuenteInfo(f);
        return `<button type="button" class="ene-chip${filtroFuente === f ? " activo" : ""}" data-fuente="${esc(f)}"><span class="ene-punto" style="background:${fu.color}"></span>${esc(fu.etiqueta)}</button>`;
      }).join("");
    return { paises, fuentes };
  }

  const segmento = (grupo, ops, actual) =>
    `<div class="seg ene-seg" role="radiogroup" aria-label="Ordenar" data-orden-grupo="${grupo}">${ops.map(([k, n]) => `<button type="button" role="radio" data-orden="${k}" aria-checked="${k === actual}">${n}</button>`).join("")}</div>`;

  function listaPlantas() {
    const todas = plantas();
    if (!todas.length) return { total: "", lista: `<p class="aviso-vacio">No se pudieron leer los boletines de energía.</p>`, notas: "" };
    const pasa = (p) => (!filtroFuente || p.fuente === filtroFuente) && (!filtroPais || p.pais === filtroPais);
    const vivas = todas.filter((p) => p.valor > 0.05 && pasa(p));
    const dibujables = vivas.filter((p) => p.xy)
      .sort(ordenPlantas === "valor" ? (a, b) => b.valor - a.valor : (a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const items = dibujables.map((p) => {
      const f = fuenteInfo(p.fuente);
      return `<li data-ir="${esc(p.clave)}"><span class="ene-punto" style="background:${f.color}"></span>${esc(p.nombre)}
        <b>${C.fmtNum1.format(p.valor)} ${PAIS[p.pais].unidad}</b> <span class="aviso-sub">${esc(f.etiqueta)} · ${p.pais}</span></li>`;
    }).join("");
    // Totales por país, nunca sumados entre sí: no son la misma unidad.
    const totales = ["CR", "PA"].filter((k) => !filtroPais || filtroPais === k).map((k) => {
      const suma = vivas.filter((p) => p.pais === k).reduce((a, p) => a + p.valor, 0);
      return suma > 0 ? `${PAIS[k].nombre} ${C.fmtNum.format(Math.round(suma))} ${PAIS[k].unidad}` : null;
    }).filter(Boolean).join(" · ");
    const sinMapa = vivas.filter((p) => !p.xy && !p.agregado);
    const agregados = vivas.filter((p) => p.agregado);
    const inter = ((estado.cr && estado.cr.intercambio) || []).map((i) => `${esc(i.nombre.replace(/^Intercambio\s*/, ""))}: <b>${C.fmtNum1.format(i.mwh)} MWh</b>`).join(" · ");
    const notas = `${inter && !filtroFuente && filtroPais !== "PA" ? `<p class="ene-nota">Costa Rica, intercambio con los vecinos — ${inter}. En negativo, exporta.</p>` : ""}
      ${agregados.length ? `<p class="ene-nota">Sin punto en el mapa porque son grupos, no plantas: ${agregados.map((a) => `${esc(a.nombre)} (${C.fmtNum.format(Math.round(a.valor))} ${PAIS[a.pais].unidad})`).join(", ")}.</p>` : ""}
      ${sinMapa.length ? `<p class="ene-nota">Generando pero sin ubicación confirmada, así que no se dibujan (${sinMapa.length}): ${sinMapa.slice(0, 14).map((p) => esc(p.nombre)).join(", ")}${sinMapa.length > 14 ? " y otras" : ""}.</p>` : ""}`;
    return { total: totales ? "· " + totales : "", lista: items || `<p class="aviso-vacio">Nada que mostrar con este filtro.</p>`, notas };
  }

  function listaEmbalses() {
    const todos = embalses();
    if (!todos.length) return { lista: `<p class="aviso-vacio">No se pudieron leer los embalses.</p>`, notas: "" };
    const conPct = todos.filter((e) => e.pct != null);
    const sinPct = todos.filter((e) => e.pct == null);
    const orden = ordenEmbalses === "nombre"
      ? todos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
      : [...conPct.slice().sort((a, b) => a.pct - b.pct), ...sinPct.slice().sort((a, b) => b.actual - a.actual)];
    const items = orden.map((e) => {
      const b = e.pct != null ? nivelColor(e.pct) : { color: "#8aa6bd", txt: "sin rango" };
      const val = e.pct != null ? `${C.fmtNum.format(Math.round(e.pct))}%` : `${C.fmtNum1.format(e.actual)} msnm`;
      return `<li data-ir="${esc(e.clave)}"><span class="ene-punto" style="background:${b.color}"></span>${esc(e.nombre)}
        <b>${val}</b> <span class="aviso-sub">${esc(PAIS[e.pais].nombre)}${b.txt ? " · " + b.txt : ""}</span></li>`;
    }).join("");
    const bajos = conPct.filter((e) => e.pct < 20);
    const notas = `<p class="ene-nota">Panamá publica el mínimo y el máximo de cada embalse, así que de esos sí se sabe qué tan llenos están (${conPct.length}). De Costa Rica el CENCE solo da el nivel (${sinPct.length}), sin rango.</p>
      ${bajos.length ? `<p class="ene-nota">${bajos.length === 1 ? "Uno está" : `${bajos.length} están`} por debajo del 20% de su rango útil.</p>` : ""}`;
    return { lista: items, notas };
  }

  // ---------- El sistema de Panamá: tarjetas y curva de 24 h ----------
  function tilesPA() {
    const s = (estado.pa && estado.pa.sistema) || {};
    if (!s.generacion) return "";
    const t = [];
    const tile = (et, v, u, extra) => `<div class="ene-tile"><span class="ene-tile-lbl">${et}</span><b>${v}<span class="ene-tile-u">${u}</span></b>${extra ? `<span class="ene-tile-x">${extra}</span>` : ""}</div>`;
    t.push(tile("Generando", C.fmtNum.format(Math.round(s.generacion.valor)), " MW"));
    if (s.demanda) t.push(tile("Demanda", C.fmtNum.format(Math.round(s.demanda.valor)), " MW"));
    if (s.intercambio) t.push(tile("Intercambio", C.fmtNum1.format(s.intercambio.valor), " MW", s.intercambio.valor >= 0 ? "importa" : "exporta"));
    if (s.reserva) t.push(tile("Reserva rodante", C.fmtNum.format(Math.round(s.reserva.valor)), " MW", "margen disponible"));
    if (s.frecuencia) {
      const f = s.frecuencia.valor;
      t.push(tile("Frecuencia", C.fmtNum2.format(f), " Hz", Math.abs(f - 60) <= 0.1 ? "normal" : "fuera de lo normal"));
    }
    const mx = estado.pa && estado.pa.maxHistorico;
    return `<div class="ene-tiles">${t.join("")}</div>
      ${mx ? `<p class="ene-nota">Máximo histórico de demanda: ${C.fmtNum.format(mx.valor)} MW, el ${esc(mx.fecha)}.</p>` : ""}`;
  }

  // Gráfico de la curva de 24 h, dibujado a mano en SVG (sin librerías).
  function curvaPA() {
    const c = (estado.pa && estado.pa.curva) || [];
    const puntos = c.filter((p) => p.dem != null || p.gen != null);
    if (puntos.length < 4) return "";
    const W = 300, H = 104, mI = 26, mD = 4, mS = 8, mB = 16;
    const vals = puntos.flatMap((p) => [p.gen, p.dem, p.pron].filter((v) => v != null));
    const vMin = Math.min(...vals), vMax = Math.max(...vals);
    const lo = Math.floor((vMin * 0.97) / 100) * 100, hi = Math.ceil((vMax * 1.03) / 100) * 100;
    const x = (i) => mI + (i / (puntos.length - 1)) * (W - mI - mD);
    const y = (v) => mS + (1 - (v - lo) / (hi - lo || 1)) * (H - mS - mB);
    const linea = (campo) => {
      const d = puntos.map((p, i) => (p[campo] == null ? null : `${x(i).toFixed(1)},${y(p[campo]).toFixed(1)}`))
        .filter(Boolean).map((pt, k) => (k ? "L" : "M") + pt).join(" ");
      return d;
    };
    const hora = (iso) => { const d = new Date(iso); return d.toLocaleTimeString("es-CR", { hour: "numeric", timeZone: "America/Panama" }); };
    const ejes = [lo, Math.round((lo + hi) / 2), hi].map((v) => `<line x1="${mI}" y1="${y(v)}" x2="${W - mD}" y2="${y(v)}" class="ene-grid"/><text x="${mI - 3}" y="${y(v) + 3}" class="ene-eje" text-anchor="end">${C.fmtNum.format(v)}</text>`).join("");
    return `<div class="ene-curva">
      <p class="ficha-tit">Últimas 24 horas</p>
      <svg viewBox="0 0 ${W} ${H}" class="ene-svg" role="img" aria-label="Generación, demanda real y demanda pronosticada de Panamá en las últimas 24 horas">
        ${ejes}
        <path d="${linea("pron")}" class="ene-l-pron"/>
        <path d="${linea("gen")}" class="ene-l-gen"/>
        <path d="${linea("dem")}" class="ene-l-dem"/>
        <text x="${mI}" y="${H - 4}" class="ene-eje">${esc(hora(puntos[0].t))}</text>
        <text x="${W - mD}" y="${H - 4}" class="ene-eje" text-anchor="end">${esc(hora(puntos[puntos.length - 1].t))}</text>
      </svg>
      <p class="ene-leyenda"><span class="ene-k ene-k-dem"></span>Demanda real <span class="ene-k ene-k-gen"></span>Generación <span class="ene-k ene-k-pron"></span>Pronosticada</p>
    </div>`;
  }

  function render() {
    const panel = $("#enePanel");
    if (!panel) return;
    const hCR = (estado.cr && estado.cr.hora) || "";
    const hPA = (estado.pa && estado.pa.hora) || "";
    $("#eneStatus", panel).innerHTML = [
      hPA ? `Panamá: ${esc(hPA)}, al minuto.` : "",
      hCR ? `Costa Rica: ${esc(hCR)} (el boletín va unas horas atrás del reloj).` : "",
    ].filter(Boolean).join("<br>");

    const sis = tilesPA();
    const bloque = $("#eneBloqueSistema", panel);
    bloque.hidden = !sis;
    if (sis) $("#eneSistema", panel).innerHTML = sis + curvaPA();

    const ch = chips();
    const lp = listaPlantas();
    $("#eneTotal", panel).textContent = lp.total;
    $("#eneChipsPais", panel).innerHTML = ch.paises;
    $("#eneChips", panel).innerHTML = ch.fuentes;
    $("#eneSortPlantas", panel).innerHTML = segmento("plantas", [["valor", "Generación"], ["nombre", "Nombre"]], ordenPlantas);
    $("#eneListaPlantas", panel).innerHTML = lp.lista;
    $("#eneNotasPlantas", panel).innerHTML = lp.notas;

    const le = listaEmbalses();
    $("#eneLeyendaEmbalses", panel).innerHTML = [...LLENADO].reverse().map((b) =>
      `<span class="ene-leyenda-item"><span class="ene-punto" style="background:${b.color}"></span>${esc(b.txt)}</span>`
    ).join("") + `<span class="ene-leyenda-item"><span class="ene-punto" style="background:#8aa6bd"></span>sin rango</span>`;
    $("#eneSortEmbalses", panel).innerHTML = segmento("embalses", [["pct", "Qué tan lleno"], ["nombre", "Nombre"]], ordenEmbalses);
    $("#eneListaEmbalses", panel).innerHTML = le.lista;
    $("#eneNotasEmbalses", panel).innerHTML = le.notas;
  }

  // Delegación de eventos: un solo listener para chips, orden y clics en las listas.
  document.addEventListener("click", (e) => {
    const panel = $("#enePanel");
    if (!panel || panel.hidden || !panel.contains(e.target)) return;
    const pais = e.target.closest("[data-pais]");
    if (pais) { filtroPais = pais.dataset.pais || null; dibujarPlantas(); render(); return; }
    const chip = e.target.closest("[data-fuente]");
    if (chip) { filtroFuente = chip.dataset.fuente || null; dibujarPlantas(); render(); return; }
    const orden = e.target.closest("[data-orden]");
    if (orden) {
      const seg = orden.closest("[data-orden-grupo]");
      if (seg.dataset.ordenGrupo === "plantas") ordenPlantas = orden.dataset.orden; else ordenEmbalses = orden.dataset.orden;
      render();
      return;
    }
    const li = e.target.closest("[data-ir]");
    if (li) { irA(li.dataset.ir); marcarActivo(li.dataset.ir); }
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
    if (C.setIndiceActive) C.setIndiceActive(false);
    $("#eneStatus").textContent = "Cargando…";
    try {
      await cargar();
      dibujarPlantas();
      dibujarEmbalses();
      render();
    } catch (err) {
      console.error("energía", err);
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
