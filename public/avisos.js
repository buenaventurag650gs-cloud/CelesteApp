/* Avisos oficiales (CAP) del IMN de Costa Rica y del IMHPA de Panamá.
   CAP es el formato estándar de la Organización Meteorológica Mundial para avisos oficiales:
   cada aviso trae evento, severidad, vigencia, zonas afectadas y, cuando la fuente lo incluye,
   el polígono del área bajo aviso. Los avisos sin polígono se listan igual en el panel. */
(function () {
  const C = window.Celeste;
  const map = C.map, $ = C.$;

  // Severidad según CAP, de mayor a menor
  const SEV = {
    extreme: { etiqueta: "Extrema", color: "#8b1a1a", orden: 0 },
    severe: { etiqueta: "Severa", color: "#c4452f", orden: 1 },
    moderate: { etiqueta: "Moderada", color: "#e08f3c", orden: 2 },
    minor: { etiqueta: "Menor", color: "#d7c23a", orden: 3 },
    unknown: { etiqueta: "Sin clasificar", color: "#7d8b99", orden: 4 },
  };
  const sevOf = (a) => SEV[String(a.severidad || "unknown").toLowerCase()] || SEV.unknown;

  const URGENCIA = { immediate: "inmediata", expected: "esperada", future: "a futuro", past: "pasada" };
  const CERTEZA = { observed: "observado", likely: "probable", possible: "posible", unlikely: "poco probable" };

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const cuando = (iso) => {
    const t = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(t)) return null;
    return new Date(t).toLocaleString("es-CR", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  };
  const vigencia = (a) => {
    const d = cuando(a.desde), h = cuando(a.hasta);
    if (d && h) return `Del ${d} al ${h}`;
    if (h) return `Vigente hasta el ${h}`;
    if (d) return `Desde el ${d}`;
    return "Sin vigencia indicada";
  };

  map.createPane("avisos").style.zIndex = 455;
  map.getPane("avisos").classList.add("capa-datos");

  const estado = { on: false, group: null, lista: [] };

  function popupAviso(a) {
    const s = sevOf(a);
    const zonas = (a.zonas || []).map((z) => z.nombre).filter(Boolean).join("; ");
    const extra = [
      a.urgencia ? `Urgencia ${URGENCIA[a.urgencia.toLowerCase()] || a.urgencia.toLowerCase()}` : null,
      a.certeza ? CERTEZA[a.certeza.toLowerCase()] || a.certeza.toLowerCase() : null,
    ].filter(Boolean).join(" · ");
    return `<div class="pop">
      <div class="pop-head"><span class="pop-ico" style="color:${s.color}">${C.icon("alerta")}</span>
        <div><b>${esc(a.evento || a.titulo || "Aviso")}</b>
        <div class="pop-meta">${esc(a.org)} · ${esc(a.pais)} · <span class="st" style="background:${s.color};color:#fff">${esc(s.etiqueta)}</span></div></div></div>
      <div class="pop-time">${esc(vigencia(a))}${extra ? ` · ${esc(extra)}` : ""}</div>
      ${zonas ? `<p class="aviso-zonas"><b>Zonas:</b> ${esc(zonas)}</p>` : ""}
      ${a.desc ? `<p class="aviso-desc">${esc(a.desc)}</p>` : ""}
      ${a.instruccion ? `<p class="aviso-inst"><b>Recomendación:</b> ${esc(a.instruccion)}</p>` : ""}
      <div class="pop-foot">Fuente: ${esc(a.org)}${a.web ? ` · <a href="${esc(a.web)}" target="_blank" rel="noopener">sitio oficial</a>` : ""}</div></div>`;
  }

  function dibujar() {
    if (estado.group) map.removeLayer(estado.group);
    if (!estado.on || !estado.lista.length) return;
    const g = L.layerGroup();
    // Los más severos se dibujan de último para que queden encima
    [...estado.lista].sort((a, b) => sevOf(b).orden - sevOf(a).orden).forEach((a) => {
      const s = sevOf(a);
      const estilo = { pane: "avisos", color: s.color, weight: 2, opacity: 0.95, fillColor: s.color, fillOpacity: 0.18 };
      (a.zonas || []).forEach((z) => {
        (z.poligonos || []).forEach((p) => L.polygon(p, estilo).bindPopup(() => popupAviso(a), { maxWidth: 340, className: "pop-est" }).addTo(g));
        (z.circulos || []).forEach(([lat, lon, km]) => L.circle([lat, lon], { ...estilo, radius: km * 1000 }).bindPopup(() => popupAviso(a), { maxWidth: 340, className: "pop-est" }).addTo(g));
      });
    });
    estado.group = g.addTo(map);
  }

  function listaHTML() {
    if (!estado.lista.length) return `<p class="aviso-vacio">No hay avisos vigentes en este momento para Costa Rica ni Panamá.</p>`;
    return `<ul class="aviso-lista">${estado.lista.map((a, i) => {
      const s = sevOf(a);
      const conMapa = (a.zonas || []).some((z) => (z.poligonos || []).length || (z.circulos || []).length);
      const zonas = (a.zonas || []).map((z) => z.nombre).filter(Boolean).join("; ");
      return `<li class="aviso-item" data-i="${i}">
        <span class="aviso-punto" style="background:${s.color}"></span>
        <div><b>${esc(a.evento || a.titulo || "Aviso")}</b> <span class="aviso-pais">${esc(a.pais)}</span>
        <div class="aviso-sub">${esc(vigencia(a))}</div>
        ${zonas ? `<div class="aviso-sub">${esc(zonas)}</div>` : ""}
        ${conMapa ? "" : `<div class="aviso-sub aviso-nomapa">Sin área dibujada por la fuente</div>`}</div></li>`;
    }).join("")}</ul>`;
  }

  // Al tocar un aviso de la lista, se acerca el mapa a su área (si la trae) y se abre su detalle
  function enlazarLista(box) {
    $(".aviso-lista", box)?.addEventListener("click", (ev) => {
      const li = ev.target.closest(".aviso-item");
      if (!li) return;
      const a = estado.lista[Number(li.dataset.i)];
      if (!a) return;
      const pts = (a.zonas || []).flatMap((z) => [...(z.poligonos || []).flat(), ...(z.circulos || []).map(([lat, lon]) => [lat, lon])]);
      if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.2));
      L.popup({ maxWidth: 340, className: "pop-est" })
        .setLatLng(pts.length ? L.latLngBounds(pts).getCenter() : map.getCenter())
        .setContent(popupAviso(a)).openOn(map);
    });
  }

  C.ext.avisos = async (on, box) => {
    estado.on = on;
    const extra = $(".layer-extra", box);
    if (on && !extra.dataset.ready) {
      extra.dataset.ready = "1";
      extra.insertAdjacentHTML("afterbegin", `<p class="stamp aviso-stamp">Cargando avisos…</p><div class="aviso-cont"></div>
        <p class="layer-desc">Avisos oficiales vigentes del IMN (Costa Rica) y del IMHPA (Panamá), en el formato CAP de la Organización Meteorológica Mundial. El color indica la severidad. Toca un aviso de la lista para ir a su área.</p>`);
    }
    if (!on) { if (estado.group) map.removeLayer(estado.group); return; }
    try {
      const r = await fetch("/api/avisos");
      const j = await r.json();
      estado.lista = (j.avisos || []).sort((a, b) => sevOf(a).orden - sevOf(b).orden);
      dibujar();
      const conArea = estado.lista.filter((a) => (a.zonas || []).some((z) => (z.poligonos || []).length || (z.circulos || []).length)).length;
      $(".aviso-stamp", box).textContent = estado.lista.length
        ? `${estado.lista.length} aviso${estado.lista.length === 1 ? "" : "s"} vigente${estado.lista.length === 1 ? "" : "s"}${conArea ? `, ${conArea} con área en el mapa` : ""}.`
        : "Sin avisos vigentes.";
      const cont = $(".aviso-cont", box);
      cont.innerHTML = listaHTML();
      enlazarLista(box);
    } catch (e) {
      console.error("avisos", e);
      $(".aviso-stamp", box).textContent = "No se pudieron cargar los avisos.";
    }
  };
})();
