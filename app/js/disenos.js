// Tableros (agente de diseño): lista, planilla, requerimiento, generación y vista previa.
// El tablero se muestra en un iframe con sandbox (y el servidor además lo sirve con CSP
// sandbox), así sus scripts y los datos de la planilla quedan aislados de la app.

import { apiUrl, authHeaders, downloadProps, fetchBlob, fetchCredentials, remote, withTableroCsp } from "./config.js";
const ESTADO = { borrador: "Borrador", generado: "Generado" };
const sel = { id: null };

/** Panel derecho del chat con la diseñadora. */
export function designPanel(ctx) {
  const { el } = ctx;
  const panel = el(
    "aside",
    { class: "panel", "aria-label": "Tableros" },
    el(
      "div",
      { class: "panel-head" },
      el("h2", {}, "Tableros"),
      el("div", { class: "spacer" }),
      el("button", { class: "btn small", type: "button", onclick: () => nuevo(ctx) }, "Nuevo tablero"),
      el("button", { class: "btn small", type: "button", onclick: () => refresh(ctx) }, "Actualizar"),
    ),
    el("ul", { class: "proc-list", id: "dis-list" }),
    el("div", { class: "dis-detail", id: "dis-detail" }),
  );
  queueMicrotask(() => refresh(ctx));
  return panel;
}

export async function refresh(ctx) {
  const { api, el, $ } = ctx;
  const list = $("#dis-list");
  if (!list) return;
  let disenos = [];
  try {
    disenos = await api("/disenos");
  } catch (e) {
    list.replaceChildren(el("li", { class: "faint" }, e.message));
    return;
  }
  if (!disenos.length) {
    list.replaceChildren(el("li", { class: "faint", style: "padding:8px 10px" }, "Todavía no hay tableros. Pídeselo a Valeria o crea uno con \"Nuevo tablero\"."));
    $("#dis-detail").replaceChildren();
    return;
  }
  if (!sel.id || !disenos.some((d) => d.diseno_id === sel.id)) sel.id = disenos[0].diseno_id;
  list.replaceChildren(
    ...disenos.map((d) =>
      el(
        "li",
        {},
        el(
          "button",
          { type: "button", "aria-current": d.diseno_id === sel.id, onclick: () => { sel.id = d.diseno_id; refresh(ctx); } },
          el("span", { class: "name" }, d.nombre),
          el("span", { class: "faint" }, d.planilla || "sin planilla"),
          el("span", { class: `estado ${d.estado}` }, ESTADO[d.estado] || d.estado),
        ),
      ),
    ),
  );
  showDetail(ctx, sel.id);
}

async function showDetail(ctx, id) {
  const { api, el, $, toast, fmtDate } = ctx;
  const box = $("#dis-detail");
  if (!box) return;
  let d;
  try {
    d = await api(`/disenos/${id}`);
  } catch (e) {
    box.replaceChildren(el("p", { class: "error" }, e.message));
    return;
  }
  const v = d.validacion;
  const req = d.requerimiento;

  // Planilla: se elige o se arrastra; el cuerpo de la petición es el archivo tal cual.
  const input = el("input", { type: "file", accept: ".xlsx,.xlsm,.csv", class: "sr-only", id: "dis-file" });
  const drop = el(
    "label",
    { class: "drop", for: "dis-file" },
    d.planilla ? `Planilla: ${d.planilla.nombre}. Arrastra otra o haz clic para reemplazarla.` : "Arrastra tu planilla (Excel o CSV) o haz clic para elegirla.",
  );
  const subir = async (file) => {
    if (!file) return;
    drop.textContent = `Subiendo ${file.name}…`;
    try {
      const res = await fetch(apiUrl(`/disenos/${id}/planilla?nombre=${encodeURIComponent(file.name)}`), {
        method: "POST",
        credentials: fetchCredentials,
        headers: { ...authHeaders(), "X-ISEG-CSRF": "1", "Content-Type": "application/octet-stream" },
        body: file,
      });
      if (!res.ok) {
        let msg = res.statusText;
        try {
          msg = (await res.json()).detail ?? msg;
        } catch {
          /* sin JSON */
        }
        throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
      }
      toast("Planilla subida. Valeria ya puede ver sus columnas.");
      refresh(ctx);
    } catch (e) {
      drop.textContent = e.message;
    }
  };
  input.addEventListener("change", () => subir(input.files[0]));
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    subir(e.dataTransfer.files[0]);
  });

  const columnas = d.planilla
    ? el(
        "div",
        { class: "chips" },
        d.planilla.perfil.columnas.map((c) => el("span", { class: "chip", title: (c.ejemplos || []).join(", ") }, c.nombre, el("small", {}, c.rol || ""))),
      )
    : null;

  const etiqueta = d.tablero ? "Volver a generar" : "Generar tablero";
  const generar = el("button", { class: `btn small${d.tablero ? "" : " primary"}`, type: "button", disabled: !v.listo_para_generar || !d.motor_disponible }, etiqueta);
  generar.addEventListener("click", async () => {
    generar.disabled = true;
    generar.textContent = "Generando…";
    try {
      await api(`/disenos/${id}/generar`, { method: "POST" });
      toast("Tablero generado");
      refresh(ctx);
    } catch (e) {
      toast(e.message);
      generar.disabled = false;
      generar.textContent = etiqueta;
    }
  });

  const resumen = el(
    "div",
    { class: "req" },
    req.negocio?.objetivo ? el("p", {}, el("strong", {}, "Objetivo: "), req.negocio.objetivo) : null,
    req.calculos?.length ? el("p", {}, el("strong", {}, "KPIs: "), req.calculos.map((k) => k.kpi + (k.meta ? ` (${k.meta})` : "")).join(", ")) : null,
    req.indicadores?.length ? el("p", {}, el("strong", {}, "Pestañas: "), req.indicadores.map((i) => i.nombre).join(", ")) : null,
  );

  box.replaceChildren(
    el(
      "div",
      { class: "proc-meta" },
      el("span", { class: "title" }, d.nombre),
      el("span", { class: `estado ${d.estado}` }, ESTADO[d.estado] || d.estado),
      el("span", { class: "faint" }, `versión ${d.version}, ${fmtDate(d.actualizado_at)}`),
      generar,
      d.tablero ? el("a", { class: "btn small", href: `#/disenos/${id}` }, "Ver tablero") : null,
      d.tablero ? el("a", { class: "btn small", ...downloadProps(`/disenos/${id}/tablero?descargar=1`, "tablero.html") }, "Descargar HTML") : null,
    ),
    el(
      "div",
      { class: "dis-body" },
      d.motor_disponible ? null : el("p", { class: "error" }, "El motor de tableros no está configurado (CAG_DIR)."),
      input,
      drop,
      columnas,
      resumen,
      v.errores.length ? el("div", {}, el("h3", {}, "Falta para generar"), el("ul", { class: "bad" }, v.errores.map((e) => el("li", {}, e)))) : el("p", { class: "ok" }, "Listo para generar."),
      v.advertencias.length ? el("div", {}, el("h3", {}, "Para mejorar"), el("ul", {}, v.advertencias.map((a) => el("li", {}, a)))) : null,
      d.tablero?.avisos?.length ? el("div", {}, el("h3", {}, "Avisos del motor"), el("ul", {}, d.tablero.avisos.map((a) => el("li", {}, a)))) : null,
    ),
  );
}

function nuevo(ctx) {
  const { api, el, toast } = ctx;
  const nombre = el("input", { id: "nd-nombre", required: true, minlength: 3, maxlength: 200, placeholder: "Ej.: Ausentismo por sede" });
  const area = el("input", { id: "nd-area", maxlength: 120, placeholder: "Ej.: Recursos Humanos" });
  const error = el("p", { class: "error", role: "alert" });
  const dlg = el(
    "dialog",
    { class: "pass-dialog", "aria-labelledby": "nd-title" },
    el(
      "form",
      { method: "dialog" },
      el("h2", { id: "nd-title" }, "Nuevo tablero"),
      el("label", { for: "nd-nombre" }, "Nombre del tablero"),
      nombre,
      el("label", { for: "nd-area" }, "Área que lo pide (opcional)"),
      area,
      error,
      el(
        "div",
        { class: "pass-actions" },
        el("button", { class: "btn", type: "button", onclick: () => dlg.close() }, "Cancelar"),
        el("button", { class: "btn primary", type: "submit" }, "Crear"),
      ),
    ),
  );
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const r = await api("/disenos", { method: "POST", body: { nombre: nombre.value.trim(), area: area.value.trim() || null } });
      sel.id = r.diseno_id;
      dlg.close();
      toast("Tablero creado. Sube la planilla y cuéntale a Valeria qué necesitas.");
      refresh(ctx);
    } catch (err) {
      error.textContent = err.message;
    }
  });
  document.body.append(dlg);
  dlg.showModal();
  nombre.focus();
}

/** Página con el tablero generado, a pantalla completa. */
export async function renderTablero(ctx, id) {
  const { api, el, $ } = ctx;
  ctx.markNav("diseno");
  let d;
  try {
    d = await api(`/disenos/${id}`);
  } catch (e) {
    $("#main").replaceChildren(el("div", { class: "empty-chat" }, el("h2", {}, "No se pudo abrir el tablero"), e.message));
    return;
  }
  const frame = d.tablero
    ? el("iframe", {
        class: "tablero-frame",
        title: `Tablero ${d.nombre}`,
        // Remoto, el iframe no puede mandar la sesión: el HTML llega por fetch y va en srcdoc,
        // con el mismo sandbox (origen opaco) y la CSP del servidor como <meta>.
        src: remote ? undefined : `/disenos/${id}/tablero`,
        sandbox: "allow-scripts allow-downloads",
        referrerpolicy: "no-referrer",
      })
    : el("div", { class: "empty-chat" }, el("h2", {}, "Todavía no hay tablero"), "Genéralo desde el panel de Valeria cuando el requerimiento esté completo.");
  if (remote && d.tablero) {
    fetchBlob(`/disenos/${id}/tablero`)
      .then(async ({ blob }) => {
        frame.srcdoc = withTableroCsp(await blob.text());
      })
      .catch((e) => frame.replaceWith(el("p", { class: "error" }, e.message)));
  }
  $("#main").replaceChildren(
    el(
      "header",
      { class: "page-head" },
      el("a", { class: "btn small ghost", href: "#/agente/diseno" }, "Volver con Valeria"),
      el("div", {}, el("h1", {}, d.nombre), el("p", {}, `Versión ${d.tablero?.version ?? d.version}. Es el HTML que se publica en el Playground de InsightX.`)),
      el("div", { class: "spacer" }),
      d.tablero ? el("a", { class: "btn small primary", ...downloadProps(`/disenos/${id}/tablero?descargar=1`, "tablero.html") }, "Descargar HTML") : null,
    ),
    frame,
  );
}
