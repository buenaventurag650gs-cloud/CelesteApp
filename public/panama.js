/* Panamá (IMHPA): lo que se puede leer de los 30 días de historia que guarda cada estación.
   - Lluvia acumulada de 7, 15 y 30 días (capas del mapa).
   - Ficha de estación: resumen día a día del último mes, que usan los globos de red.js.
   La lluvia del IMHPA es un contador que crece mientras llueve y se reinicia al escampar; el
   Worker ya devuelve los milímetros reales, aquí solo se dibujan. */
(function () {
  const C = window.Celeste;
  const map = C.map, $ = C.$;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  map.createPane("acumpa").style.zIndex = 454;
  map.getPane("acumpa").classList.add("capa-datos", "capa-red");
  const rend = L.canvas({ pane: "acumpa", padding: 0.3 }).addTo(map);

  const COLORES = (C.PAL.rainDay || {}).colors || [];
  const PERIODOS = {
    acumpa7: { dias: 7, campo: "d7", label: "7 días", levels: [5, 15, 30, 60, 100, 150, 220, 300] },
    acumpa15: { dias: 15, campo: "d15", label: "15 días", levels: [10, 30, 60, 120, 200, 300, 450, 600] },
    acumpa30: { dias: 30, campo: "d30", label: "30 días", levels: [20, 60, 120, 240, 400, 600, 900, 1200] },
  };
  const paleta = (k) => ({ levels: PERIODOS[k].levels, colors: COLORES, units: `mm en los últimos ${PERIODOS[k].label}`, fmt: C.fmtNum, words: ["Poca", "Moderada", "Mucha", "Extrema"] });

  const estado = { datos: null, cargando: null, capas: {} };

  // Los acumulados se piden una sola vez y sirven para las tres capas.
  async function cargar() {
    if (estado.datos) return estado.datos;
    if (estado.cargando) return estado.cargando;
    estado.cargando = (async () => {
      const base = await C.stations.load();
      const lista = (base.pa || []).filter((s) => s.id);
      const lotes = [];
      for (let i = 0; i < lista.length; i += 12) lotes.push(lista.slice(i, i + 12)); // límite de subconsultas
      const partes = await Promise.all(lotes.map((c) =>
        fetch(`/api/estaciones/panama/acumulado?e=${c.map((s) => s.id).join(",")}`).then((r) => r.json()).catch(() => ({ estaciones: {} }))));
      const porId = new Map();
      partes.forEach((p) => Object.entries(p.estaciones || {}).forEach(([id, d]) => { if (d) porId.set(id, d); }));
      estado.datos = lista.map((s) => Object.assign({}, s, { acum: porId.get(s.id) || null })).filter((s) => s.acum);
      return estado.datos;
    })();
    return estado.cargando;
  }

  function dibujar(key) {
    const capa = estado.capas[key];
    if (!capa) return;
    if (capa.group) map.removeLayer(capa.group);
    if (!capa.on || !estado.datos) return;
    const per = PERIODOS[key], p = paleta(key);
    const g = L.layerGroup();
    estado.datos.forEach((s) => {
      const mm = s.acum[per.campo];
      if (!Number.isFinite(mm)) return;
      // Si la estación tiene menos historia que el período, el total queda corto: se marca aparte.
      const corto = s.acum.historia != null && s.acum.historia < per.dias - 1;
      const color = C.bandColor(p, mm) || "#dfe7ee";
      const m = L.circleMarker([s.lat, s.lon], {
        pane: "acumpa", renderer: rend, bubblingMouseEvents: false,
        radius: 6, fillColor: color, fillOpacity: 1, color: corto ? "#8796a3" : "#173247", weight: 1.6, dashArray: corto ? "2 2" : null,
      });
      m.bindTooltip(C.fmtNum.format(mm), { permanent: true, direction: "right", offset: [7, 0], className: "est-lbl" });
      m.bindPopup(() => popup(s, key), { maxWidth: 330, className: "pop-est" });
      m.addTo(g);
    });
    capa.group = g.addTo(map);
  }

  function popup(s, key) {
    const a = s.acum, per = PERIODOS[key];
    const corto = a.historia != null && a.historia < per.dias - 1;
    const fila = (lbl, v, fuerte) => `<tr><td>${lbl}</td><td>${fuerte ? "<b>" : ""}${C.fmtNum.format(v)} mm${fuerte ? "</b>" : ""}</td></tr>`;
    return `<div class="pop"><div class="pop-head"><span class="pop-ico">${C.icon("drop")}</span><div><b>${esc(s.n.replace(/\s*\([\d-]+\)$/, ""))}</b><div class="pop-meta">IMHPA · lluvia acumulada</div></div></div>
      <table class="pop-vals">
        ${fila("Últimos 7 días", a.d7, key === "acumpa7")}
        ${fila("Últimos 15 días", a.d15, key === "acumpa15")}
        ${fila("Últimos 30 días", a.d30, key === "acumpa30")}
      </table>
      ${corto ? `<p class="aviso-nomapa">Esta estación solo tiene ${a.historia} días de registro, así que los totales más largos quedan cortos.</p>` : ""}
      <div class="pop-ficha" data-est="${esc(s.id)}"></div>
      <div class="pop-foot">Fuente: IMHPA (Ley 209 de 2021).</div></div>`;
  }

  Object.keys(PERIODOS).forEach((key) => {
    estado.capas[key] = { on: false, group: null };
    C.ext[key] = async (on, box) => {
      const capa = estado.capas[key];
      capa.on = on;
      const extra = $(".layer-extra", box);
      if (on && !extra.dataset.ready) {
        extra.dataset.ready = "1";
        extra.insertAdjacentHTML("afterbegin", `<div class="red-legend">${C.legendHTML(paleta(key))}</div><p class="stamp acum-stamp">Cargando acumulados…</p>`);
      }
      if (!on) { if (capa.group) map.removeLayer(capa.group); return; }
      try {
        await cargar();
        dibujar(key);
        const n = estado.datos.length;
        const completas = estado.datos.filter((s) => s.acum.historia >= PERIODOS[key].dias - 1).length;
        $(".acum-stamp", box).textContent = `${n} estaciones; ${completas} con los ${PERIODOS[key].label} completos. El círculo punteado marca las que tienen menos registro.`;
      } catch (e) {
        console.error("acumulado PA", e);
        const st = $(".acum-stamp", box);
        if (st) st.textContent = "No se pudieron cargar los acumulados.";
      }
    };
  });

  // ---------- Ficha de estación: el último mes, día a día ----------
  const fichas = new Map();
  async function ficha(id) {
    if (fichas.has(id)) return fichas.get(id);
    const p = fetch(`/api/estaciones/panama/ficha?e=${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => null);
    fichas.set(id, p);
    return p;
  }

  // Gráfico simple: barras de lluvia por día y, si hay, la banda de temperatura mínima y máxima.
  function grafico(dias) {
    const W = 290, H = 96, pl = 26, pb = 16, pt = 6;
    const con = dias.filter((d) => d.mm != null || d.tmax != null);
    if (!con.length) return `<p class="aviso-vacio">Sin datos del último mes.</p>`;
    const n = con.length, aw = (W - pl - 4) / n;
    const maxMM = Math.max(10, ...con.map((d) => d.mm || 0));
    const temps = con.filter((d) => d.tmin != null && d.tmax != null);
    const tMin = temps.length ? Math.min(...temps.map((d) => d.tmin)) : 0;
    const tMax = temps.length ? Math.max(...temps.map((d) => d.tmax)) : 1;
    const y = (mm) => pt + (H - pt - pb) * (1 - mm / maxMM);
    const yT = (t) => pt + (H - pt - pb) * (1 - (t - tMin) / Math.max(0.1, tMax - tMin));
    const barras = con.map((d, i) => {
      if (!d.mm) return "";
      const x = pl + i * aw, alto = Math.max(1, H - pb - y(d.mm));
      return `<rect x="${(x + 0.4).toFixed(1)}" y="${y(d.mm).toFixed(1)}" width="${Math.max(1, aw - 0.8).toFixed(1)}" height="${alto.toFixed(1)}" fill="#2f7fbf"><title>${d.d}: ${d.mm} mm</title></rect>`;
    }).join("");
    let banda = "";
    if (temps.length > 2) {
      const arriba = con.map((d, i) => (d.tmax == null ? null : `${(pl + i * aw + aw / 2).toFixed(1)},${yT(d.tmax).toFixed(1)}`)).filter(Boolean);
      const abajo = con.map((d, i) => (d.tmin == null ? null : `${(pl + i * aw + aw / 2).toFixed(1)},${yT(d.tmin).toFixed(1)}`)).filter(Boolean).reverse();
      banda = `<polygon points="${arriba.concat(abajo).join(" ")}" fill="#d9822b" fill-opacity="0.18" stroke="#d9822b" stroke-width="0.8" stroke-opacity="0.5"/>`;
    }
    const prim = con[0].d.slice(8) + "/" + con[0].d.slice(5, 7), ult = con[n - 1].d.slice(8) + "/" + con[n - 1].d.slice(5, 7);
    return `<svg class="ficha-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lluvia diaria del último mes">
      <line x1="${pl}" y1="${H - pb}" x2="${W - 2}" y2="${H - pb}" stroke="#c7d2db" stroke-width="1"/>
      ${banda}${barras}
      <text x="2" y="${pt + 8}" class="ficha-eje">${C.fmtNum.format(maxMM)}</text>
      <text x="2" y="${H - pb - 1}" class="ficha-eje">0 mm</text>
      <text x="${pl}" y="${H - 4}" class="ficha-eje">${prim}</text>
      <text x="${W - 2}" y="${H - 4}" class="ficha-eje" text-anchor="end">${ult}</text>
    </svg>`;
  }

  function resumen(dias) {
    const mm = dias.filter((d) => d.mm != null);
    const total = mm.reduce((a, d) => a + d.mm, 0);
    const conLluvia = mm.filter((d) => d.mm >= 1).length;
    const pico = mm.reduce((b, d) => (b == null || d.mm > b.mm ? d : b), null);
    const t = dias.filter((d) => d.tmax != null);
    const partes = [];
    if (mm.length) partes.push(`${C.fmtNum.format(total)} mm en ${mm.length} días, ${conLluvia} con lluvia`);
    if (pico && pico.mm > 0) partes.push(`el día más lluvioso fue el ${pico.d.slice(8)}/${pico.d.slice(5, 7)} con ${C.fmtNum1.format(pico.mm)} mm`);
    if (t.length) partes.push(`temperatura entre ${C.fmtNum1.format(Math.min(...t.map((d) => d.tmin)))} y ${C.fmtNum1.format(Math.max(...t.map((d) => d.tmax)))} °C`);
    return partes.join(" · ");
  }

  // Rellena el hueco .pop-ficha de un globo abierto (lo usan esta capa y la de estaciones de red.js).
  function pintarFicha(globo) {
    const raiz = globo && globo.getElement ? globo.getElement() : null;
    const hueco = raiz ? raiz.querySelector(".pop-ficha:not([data-listo])") : null;
    if (!hueco || !hueco.dataset.est) return;
    const id = hueco.dataset.est;
    hueco.dataset.listo = "1";
    hueco.innerHTML = `<button type="button" class="ficha-btn">Ver el último mes</button>`;
    hueco.querySelector(".ficha-btn").addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = "Cargando…";
      const d = await ficha(id);
      hueco.innerHTML = !d || !Array.isArray(d.dias) || !d.dias.length
        ? `<p class="aviso-vacio">No se pudo leer el último mes de esta estación.</p>`
        : `<div class="ficha"><div class="ficha-tit">Último mes</div>${grafico(d.dias)}<p class="ficha-pie">${esc(resumen(d.dias))}</p></div>`;
      if (globo.update) globo.update(); // el globo se reajusta al nuevo alto
    });
  }

  map.on("popupopen", (e) => { try { pintarFicha(e.popup); } catch (err) { /* globo sin ficha */ } });

  C.panama = { ficha, grafico, resumen, pintarFicha };
})();
