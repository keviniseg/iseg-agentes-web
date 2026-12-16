// Mapa de procesos por área y modelador BPMN en la web (bpmn-js Modeler).
// El diagrama que se guarda vuelve al modelo del proceso en el servidor; aquí solo se
// dibuja. Todo texto que viene del servidor se inserta como texto, nunca como HTML.

import { downloadProps } from "./config.js";
const MODELER_URL = "https://unpkg.com/bpmn-js@17.11.1/dist/bpmn-modeler.production.min.js";
// Integridad (SRI): si el CDN sirviera otro archivo, el navegador no lo ejecuta.
const MODELER_SRI = "sha384-1v9u2TIAwKcIZ4hGlF0eIUQJ3rHQBz5H/iZDcL+oXUeeb3geapaU5zUtQQ4b++uq";

// El visor (cargado en index.html) y el modelador definen el mismo global `BpmnJS`.
// Se guarda el visor antes de cargar el modelador y se restaura después.
const Viewer = window.BpmnJS;
let Modeler = null;

function loadModeler() {
  if (Modeler) return Promise.resolve(Modeler);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = MODELER_URL;
    s.integrity = MODELER_SRI;
    s.crossOrigin = "anonymous";
    s.onload = () => {
      Modeler = window.BpmnJS;
      window.BpmnJS = Viewer;
      resolve(Modeler);
    };
    s.onerror = () => reject(new Error("No se pudo cargar el editor de diagramas. Revisa tu conexión."));
    document.head.append(s);
  });
}

// Textos del editor en español (los que no estén aquí quedan en inglés).
const ES = {
  "Activate hand tool": "Mover el lienzo",
  "Activate the hand tool": "Mover el lienzo",
  "Activate lasso tool": "Seleccionar varios",
  "Activate the lasso tool": "Seleccionar varios",
  "Activate create/remove space tool": "Abrir o cerrar espacio",
  "Activate the create/remove space tool": "Abrir o cerrar espacio",
  "Activate global connect tool": "Conectar",
  "Activate the global connect tool": "Conectar",
  "Create start event": "Inicio",
  "Create StartEvent": "Inicio",
  "Create end event": "Fin",
  "Create EndEvent": "Fin",
  "Create task": "Tarea",
  "Create Task": "Tarea",
  "Create gateway": "Decisión",
  "Create Gateway": "Decisión",
  "Create intermediate/boundary event": "Evento intermedio (espera)",
  "Create Intermediate/Boundary Event": "Evento intermedio (espera)",
  "Append task": "Agregar tarea",
  "Append end event": "Agregar fin",
  "Append EndEvent": "Agregar fin",
  "Append gateway": "Agregar decisión",
  "Append Gateway": "Agregar decisión",
  "Append intermediate/boundary event": "Agregar espera",
  "Append Intermediate/Boundary Event": "Agregar espera",
  "Connect using sequence/message flow or association": "Conectar con una flecha",
  "Connect to other element": "Conectar con una flecha",
  "Change type": "Cambiar tipo",
  "Change element": "Cambiar tipo",
  Delete: "Eliminar",
  Remove: "Eliminar",
  "Add lane above": "Agregar carril arriba",
  "Add lane below": "Agregar carril abajo",
  "Divide into two lanes": "Dividir en dos carriles",
  "Divide into three lanes": "Dividir en tres carriles",
  "Default flow": "Camino por defecto",
  "Conditional flow": "Camino con condición",
  "Sequence flow": "Camino normal",
  Task: "Tarea",
  "User task": "Tarea de una persona (con sistema)",
  "Manual task": "Tarea manual",
  "Service task": "Tarea de un sistema",
  "Script task": "Tarea automática",
  "Exclusive gateway": "Decisión (un camino)",
  "Parallel gateway": "En paralelo (todos los caminos)",
  "Inclusive gateway": "Decisión (uno o varios caminos)",
  "Start event": "Inicio",
  "End event": "Fin",
  "Timer intermediate catch event": "Espera de un tiempo",
  "Message intermediate catch event": "Espera de un mensaje",
  "Search in diagram": "Buscar en el diagrama",
};
const translateModule = {
  translate: [
    "value",
    (template, replacements = {}) =>
      (ES[template] || template).replace(/{([^}]+)}/g, (_, k) => replacements[k] ?? `{${k}}`),
  ],
};

const ESTADO = { borrador: "Borrador", revision: "En revisión", aprobado: "Aprobado" };

// Estado del modelador abierto (uno a la vez).
const ed = { modeler: null, dirty: false, hash: "", onKey: null, gen: 0 };

/** ¿Se puede salir del modelador? Pregunta si hay cambios sin guardar. */
export function canLeave() {
  if (!ed.modeler || !ed.dirty) return true;
  return window.confirm("Tienes cambios sin guardar en el diagrama. ¿Salir sin guardar?");
}

/** Hash del modelador abierto, para volver a él si la persona decide quedarse. */
export const modelerHash = () => ed.hash;

/** Cierra el modelador abierto (al cambiar de vista). */
export function closeModeler() {
  if (ed.onKey) document.removeEventListener("keydown", ed.onKey);
  ed.modeler?.destroy();
  Object.assign(ed, { modeler: null, dirty: false, hash: "", onKey: null });
}

window.addEventListener("beforeunload", (e) => {
  if (ed.modeler && ed.dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// ============================================================================ mapa
export async function renderMapa(ctx) {
  const { api, el, $, fmtDate } = ctx;
  ctx.markNav("__mapa");
  const main = $("#main");
  main.replaceChildren(
    el(
      "header",
      { class: "page-head" },
      el("div", {}, el("h1", {}, "Mapa de procesos"), el("p", {}, "Los procesos de tus áreas. Ábrelos para verlos o dibujarlos.")),
    ),
    el("div", { class: "mapa", id: "mapa" }, el("p", { class: "faint" }, "Cargando procesos…")),
  );
  $("#mapa").before(comoSeHace(ctx));
  let areas;
  try {
    areas = await api("/procesos/mapa");
  } catch (e) {
    $("#mapa").replaceChildren(el("p", { class: "error" }, e.message));
    return;
  }
  if (!areas.length) {
    $("#mapa").replaceChildren(el("p", { class: "faint" }, "No tienes acceso a ningún área. Pide acceso a un administrador."));
    return;
  }
  const todos = areas.flatMap((a) => a.procesos);
  const porRevisar = todos.filter((p) => p.estado === "revision").length;
  const total = el(
    "p",
    { class: "mapa-total" },
    todos.length
      ? [el("strong", {}, `${todos.length} ${todos.length === 1 ? "proceso" : "procesos"}`), ` en ${areas.length} ${areas.length === 1 ? "área" : "áreas"}`, porRevisar ? `; ${porRevisar} esperan revisión.` : "."]
      : `Todavía no hay procesos en tus ${areas.length} áreas.`,
  );
  $("#mapa").replaceChildren(
    total,
    ...areas.map((a) => {
      const enRevision = a.procesos.filter((p) => p.estado === "revision").length;
      const resumen =
        a.procesos.length === 0
          ? `Entrevista: ${a.responsable}`
          : `${a.procesos.length} ${a.procesos.length === 1 ? "proceso" : "procesos"}` + (enRevision ? `, ${enRevision} en revisión` : "") + `. Entrevista: ${a.responsable}`;
      const rows = a.procesos.map((p) =>
        el(
          "a",
          { class: "mapa-row", href: `#/modelar/${p.proceso_id}` },
          el("span", { class: "name" }, p.nombre),
          el("span", { class: `estado ${p.estado}` }, ESTADO[p.estado] || p.estado),
          el("span", { class: "ver", title: "Versión" }, `v${p.version}`),
          el("span", { class: "when" }, fmtDate(p.actualizado_at)),
        ),
      );
      return el(
        "section",
        { class: "mapa-area", color: a.color, "aria-label": a.nombre },
        el(
          "div",
          { class: "mapa-head" },
          el("span", { class: "dot", "aria-hidden": "true" }),
          el("div", { class: "who" }, el("h2", {}, a.nombre), el("p", {}, resumen)),
          el(
            "div",
            { class: "mapa-actions" },
            el("a", { class: "btn small quiet", href: `#/agente/${a.agente_id}` }, `Entrevistar con ${a.responsable.split(" ")[0]}`),
            el("button", { class: "btn small outline", type: "button", onclick: () => nuevoProceso(ctx, a) }, "Nuevo proceso"),
          ),
        ),
        rows.length
          ? el("div", { class: "mapa-rows" }, rows)
          : el("p", { class: "mapa-empty" }, `Sin procesos todavía. Dibuja el primero o cuéntaselo a ${a.responsable} en la entrevista.`),
      );
    }),
  );
}

/** "¿Cómo se hace?": busca en los procesos documentados y muestra los pasos. */
function comoSeHace(ctx) {
  const { api, el } = ctx;
  const input = el("input", { type: "search", id: "csh-q", minlength: 2, maxlength: 300, placeholder: "¿Cómo se hace…? Ej.: qué hago si falta un agente en el puesto", "aria-label": "¿Cómo se hace?" });
  const out = el("div", { class: "csh-out", "aria-live": "polite" });
  const form = el("form", { class: "csh", role: "search" }, input, el("button", { class: "btn small primary", type: "submit" }, "Buscar"));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q.length < 2) return;
    out.replaceChildren(el("p", { class: "faint" }, "Buscando…"));
    try {
      const res = await api(`/procesos/buscar?q=${encodeURIComponent(q)}`);
      if (!res.length) {
        out.replaceChildren(el("p", { class: "faint" }, "No hay un proceso documentado que responda eso. Puedes levantarlo con el agente de control de gestión del área."));
        return;
      }
      out.replaceChildren(
        ...res.map((p) =>
          el(
            "article",
            { class: "csh-item" },
            el(
              "header",
              {},
              el("h3", {}, p.nombre),
              el("span", { class: `estado ${p.estado}` }, p.oficial ? "Oficial" : "En revisión, aún no oficial"),
              el("a", { class: "btn small quiet", href: `#/modelar/${p.proceso_id}` }, "Ver diagrama"),
            ),
            p.disparador ? el("p", { class: "faint" }, `Empieza cuando: ${p.disparador}`) : "",
            el(
              "ol",
              {},
              ...p.pasos.map((s) =>
                el(
                  "li",
                  { class: s.tipo },
                  el("span", { class: "paso" }, s.tipo === "decision" ? `Decide: ${s.nombre}` : s.nombre),
                  s.quien ? el("span", { class: "quien" }, s.quien) : "",
                  s.sistema ? el("span", { class: "faint" }, ` en ${s.sistema}`) : "",
                ),
              ),
            ),
            p.resultado ? el("p", { class: "faint" }, `Termina con: ${p.resultado}`) : "",
          ),
        ),
      );
    } catch (err) {
      out.replaceChildren(el("p", { class: "error" }, err.message));
    }
  });
  return el("section", { class: "csh-box", "aria-label": "¿Cómo se hace?" }, form, out);
}

function nuevoProceso(ctx, area) {
  const { api, el, toast } = ctx;
  const nombre = el("input", { id: "np-nombre", required: true, minlength: 3, maxlength: 200, placeholder: "Ej.: Atención de una incidencia en el puesto" });
  const objetivo = el("textarea", { id: "np-obj", rows: 3, maxlength: 1000, placeholder: "Para qué sirve el proceso y qué resultado entrega." });
  const error = el("p", { class: "error", role: "alert" });
  const dlg = el(
    "dialog",
    { class: "pass-dialog", "aria-labelledby": "np-title" },
    el(
      "form",
      { method: "dialog" },
      el("h2", { id: "np-title" }, `Nuevo proceso de ${area.nombre}`),
      el("label", { for: "np-nombre" }, "Nombre del proceso"),
      nombre,
      el("label", { for: "np-obj" }, "Objetivo (opcional, puedes completarlo después)"),
      objetivo,
      error,
      el(
        "div",
        { class: "pass-actions" },
        el("button", { class: "btn", type: "button", onclick: () => dlg.close() }, "Cancelar"),
        el("button", { class: "btn primary", type: "submit" }, "Crear y dibujar"),
      ),
    ),
  );
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const r = await api("/procesos", {
        method: "POST",
        body: { area: area.area_id, nombre: nombre.value.trim(), objetivo: objetivo.value.trim() || null },
      });
      dlg.close();
      toast("Proceso creado. Ya puedes dibujarlo.");
      location.hash = `#/modelar/${r.proceso_id}`;
    } catch (err) {
      error.textContent = err.message;
    }
  });
  document.body.append(dlg);
  dlg.showModal();
  nombre.focus();
}

// ============================================================================ modelador
export async function renderModelador(ctx, id) {
  const { api, el, $, toast } = ctx;
  ctx.markNav("__mapa");
  closeModeler();
  ed.hash = location.hash;
  // Cada apertura tiene su número: si llega otra mientras esta espera al servidor,
  // esta se descarta y no toca la pantalla ni el estado del editor.
  const gen = ++ed.gen;
  const vigente = () => gen === ed.gen;

  let p;
  let xml;
  try {
    [p, xml] = await Promise.all([api(`/procesos/${id}`), api(`/procesos/${id}/bpmn`).catch(() => null)]);
  } catch (e) {
    if (vigente()) $("#main").replaceChildren(el("div", { class: "empty-chat" }, el("h2", {}, "No se pudo abrir el proceso"), e.message));
    return;
  }
  if (!vigente()) return;
  let version = p.version;
  let estado = p.estado;

  const nameInput = el("input", { class: "title-input", value: p.nombre, maxlength: 200, "aria-label": "Nombre del proceso" });
  const meta = el("span", { class: "faint" });
  const badge = el("span", { class: "estado" });
  const dirtyTag = el("span", { class: "dirty", hidden: true }, "Cambios sin guardar");
  const btnSave = el("button", { class: "btn small primary", type: "button", title: "Ctrl+S" }, "Guardar");
  const btnSend = el("button", { class: "btn small", type: "button" }, "Enviar a revisión");
  const btnFit = el("button", { class: "btn small", type: "button" }, "Ajustar");
  const download = el("a", { class: "btn small", ...downloadProps(`/procesos/${id}/bpmn`, "proceso.bpmn") }, "Descargar .bpmn");
  const banner = el("div", { class: "modeler-banner", hidden: true, role: "alert" });
  const canvas = el("div", { class: "modeler-canvas" });
  const objetivo = el("textarea", { rows: 6, maxlength: 1000, "aria-label": "Objetivo del proceso", placeholder: "Para qué sirve el proceso y qué resultado entrega." });
  objetivo.value = p.modelo?.objetivo || "";
  const findings = el("div", { class: "findings" });
  const pasoBox = el("div", { class: "paso" }, el("p", { class: "faint" }, "Selecciona una tarea para completar sus datos."));

  const side = el(
    "aside",
    { class: "modeler-side", "aria-label": "Datos y revisión del proceso" },
    el("h3", {}, "Objetivo"),
    objetivo,
    el("h3", {}, "Paso seleccionado"),
    pasoBox,
    el("h3", {}, "Revisión"),
    findings,
    el(
      "details",
      { class: "howto" },
      el("summary", {}, "Cómo dibujar"),
      el(
        "ul",
        {},
        el("li", {}, "Arrastra pasos desde la barra izquierda: inicio, tarea, decisión, espera y fin."),
        el("li", {}, "Cada carril es un rol o puesto. Usa los botones del pool para agregar carriles."),
        el("li", {}, "Doble clic sobre un paso o una flecha para escribir su nombre."),
        el("li", {}, "En una decisión, escribe la condición en cada flecha que sale (por ejemplo, Sí y No)."),
        el("li", {}, "La llave inglesa cambia el tipo: tarea manual, de sistema, o camino por defecto."),
        el("li", {}, "Ctrl+S guarda. Cada guardado crea una versión nueva."),
      ),
    ),
  );

  $("#main").replaceChildren(
    el(
      "header",
      { class: "page-head modeler-head" },
      el("a", { class: "btn small ghost", href: "#/procesos" }, "Mapa de procesos"),
      el("div", { class: "modeler-title" }, nameInput, el("div", { class: "modeler-meta" }, badge, meta, dirtyTag)),
      el("div", { class: "spacer" }),
      btnFit,
      download,
      btnSend,
      btnSave,
    ),
    el("div", { class: "modeler-wrap" }, el("div", { class: "modeler-stage" }, banner, canvas), side),
  );

  const area = ctx.state.agents.find((a) => a.id === `control_${p.area_id}`);
  const updateMeta = () => {
    badge.className = `estado ${estado}`;
    badge.textContent = ESTADO[estado] || estado;
    meta.textContent = `${area?.grupo_nombre || p.area_id}, versión ${version}`;
    dirtyTag.hidden = !ed.dirty;
  };
  const setDirty = (v) => {
    ed.dirty = v;
    updateMeta();
  };
  updateMeta();
  renderFindings(ctx, findings, p.validacion, null);

  let M;
  try {
    M = await loadModeler();
  } catch (e) {
    canvas.replaceChildren(el("div", { class: "empty" }, e.message));
    return;
  }
  if (!vigente()) return; // la persona ya abrió otra vista
  const modeler = new M({ container: canvas, additionalModules: [translateModule] });
  ed.modeler = modeler;
  try {
    if (!xml) throw new Error("Este proceso aún no tiene diagrama.");
    await modeler.importXML(xml);
    if (!vigente()) return;
    modeler.get("canvas").zoom("fit-viewport", "auto");
  } catch (e) {
    canvas.replaceChildren(el("div", { class: "empty" }, `No se pudo abrir el diagrama: ${e.message}`));
    return;
  }
  // "Cambios sin guardar" compara la posición de la pila de comandos con la del último
  // guardado (y los campos de texto con lo guardado): deshacer hasta ahí la limpia, y
  // los eventos que no son ediciones no la encienden.
  const stack = modeler.get("commandStack");
  let savedIdx = stack._stackIdx;
  // Datos de cada tarea (no se dibujan), por id del elemento en el editor.
  const datos = {};
  for (const t of p.modelo?.tareas || []) {
    datos[`Task_${t.id}`] = {
      descripcion: t.descripcion || "",
      sistema: t.sistema || "",
      duracion: t.duracion || "",
      entradas: t.entradas || [],
      salidas: t.salidas || [],
    };
  }
  let savedText = [nameInput.value, objetivo.value, JSON.stringify(datos)];
  const refreshDirty = () =>
    setDirty(
      stack._stackIdx !== savedIdx ||
        nameInput.value !== savedText[0] ||
        objetivo.value !== savedText[1] ||
        JSON.stringify(datos) !== savedText[2],
    );
  modeler.on("selection.changed", ({ newSelection }) => renderPaso(newSelection));
  // Cambiar el tipo de una tarea la recrea con otro id: sus datos la acompañan.
  const mover = (de, a) => {
    if (de && a && datos[de.id]) {
      datos[a.id] = datos[de.id];
      delete datos[de.id];
    }
  };
  modeler.on("commandStack.shape.replace.postExecuted", ({ context }) => mover(context?.oldShape, context?.newShape));
  modeler.on("commandStack.shape.replace.reverted", ({ context }) => mover(context?.newShape, context?.oldShape));
  const lista = (v) => v.split(",").map((x) => x.trim()).filter(Boolean);
  function renderPaso(sel) {
    const elem = sel?.length === 1 ? sel[0] : null;
    const esTarea = elem && /Task$/.test(elem.type) && elem.type !== "bpmn:SubProcess";
    if (!esTarea) {
      pasoBox.replaceChildren(el("p", { class: "faint" }, "Selecciona una tarea para completar sus datos."));
      return;
    }
    // La entrada se crea al escribir: seleccionar una tarea no debe mandar datos vacíos.
    const d = datos[elem.id] || { descripcion: "", sistema: "", duracion: "", entradas: [], salidas: [] };
    const campo = (label, key, attrs = {}, multi = false) => {
      const fid = `paso-${key}`;
      const input = multi
        ? el("textarea", { id: fid, rows: 3, maxlength: 2000, ...attrs })
        : el("input", { id: fid, maxlength: key === "duracion" ? 100 : 200, ...attrs });
      input.value = Array.isArray(d[key]) ? d[key].join(", ") : d[key];
      input.addEventListener("input", () => {
        d[key] = Array.isArray(d[key]) ? lista(input.value) : input.value;
        datos[elem.id] = d;
        refreshDirty();
      });
      return [el("label", { for: fid }, label), input];
    };
    pasoBox.replaceChildren(
      el("p", { class: "paso-nombre" }, elem.businessObject?.name || "Tarea sin nombre"),
      ...campo("Sistema o herramienta", "sistema", { placeholder: "Ej.: Ofisis, correo, WhatsApp" }),
      ...campo("Tiempo típico", "duracion", { placeholder: "Ej.: 2 h, 1 día" }),
      ...campo("Qué recibe", "entradas", { placeholder: "Separado por comas" }),
      ...campo("Qué entrega", "salidas", { placeholder: "Separado por comas" }),
      ...campo("Descripción", "descripcion", { placeholder: "Cómo se hace, en pocas líneas." }, true),
    );
  }
  modeler.on("commandStack.changed", () => {
    refreshDirty();
  });
  nameInput.addEventListener("input", refreshDirty);
  objetivo.addEventListener("input", refreshDirty);

  const select = (elementId) => {
    const reg = modeler.get("elementRegistry");
    const target = elementId && reg.get(elementId);
    if (!target) return;
    modeler.get("selection").select(target);
    modeler.get("canvas").scrollToElement(target);
  };

  async function guardar() {
    if (btnSave.disabled) return;
    btnSave.disabled = true;
    banner.hidden = true;
    try {
      const { xml: out } = await modeler.saveXML({ format: true });
      const r = await api(`/procesos/${id}/bpmn`, {
        method: "PUT",
        body: {
          version_base: version,
          xml: out,
          nombre: nameInput.value.trim() || undefined,
          objetivo: objetivo.value.trim(), // vacío borra el objetivo
          tareas: datos,
        },
      });
      version = r.version;
      estado = r.estado;
      savedIdx = stack._stackIdx;
      savedText = [nameInput.value, objetivo.value, JSON.stringify(datos)];
      refreshDirty();
      renderFindings(ctx, findings, r.validacion, select);
      toast(`Guardado como versión ${r.version}`);
    } catch (e) {
      if (e.status === 409) {
        showConflict(e.detail);
      } else if (e.status === 422 && e.detail?.errores) {
        renderErrors(ctx, findings, e.detail, select);
        toast("Revisa los puntos marcados antes de guardar.");
      } else {
        toast(e.message);
      }
    } finally {
      btnSave.disabled = false;
    }
  }

  function showConflict(detail) {
    const actual = detail?.version_actual;
    banner.replaceChildren(
      el("p", {}, detail?.mensaje || "El proceso cambió mientras editabas."),
      el(
        "div",
        { class: "banner-actions" },
        el(
          "button",
          {
            class: "btn small",
            type: "button",
            onclick: async () => {
              const { xml: mine } = await modeler.saveXML({ format: true });
              const a = el("a", { href: URL.createObjectURL(new Blob([mine], { type: "application/xml" })), download: `${p.clave}_mi_version.bpmn` });
              a.click();
              URL.revokeObjectURL(a.href);
            },
          },
          "Descargar mi versión",
        ),
        el(
          "button",
          {
            class: "btn small primary",
            type: "button",
            onclick: () => {
              ed.dirty = false;
              renderModelador(ctx, id);
            },
          },
          actual ? `Cargar la versión ${actual}` : "Cargar la versión vigente",
        ),
      ),
    );
    banner.hidden = false;
  }

  btnSave.addEventListener("click", guardar);
  btnFit.addEventListener("click", () => modeler.get("canvas").zoom("fit-viewport", "auto"));
  btnSend.addEventListener("click", async () => {
    if (ed.dirty) {
      toast("Guarda los cambios antes de enviarlo a revisión.");
      return;
    }
    try {
      const r = await api(`/procesos/${id}/enviar`, { method: "POST" });
      estado = r.estado;
      updateMeta();
      toast("Enviado a revisión");
    } catch (e) {
      toast(e.message);
    }
  });
  ed.onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      guardar();
    }
  };
  document.addEventListener("keydown", ed.onKey);
}

function renderFindings(ctx, box, v, select) {
  const { el } = ctx;
  if (!v) return box.replaceChildren();
  // replaceChildren del DOM no aplana listas: se arma dentro de un contenedor con el().
  box.replaceChildren(el("div", {},
    v.errores.length
      ? [el("p", { class: "bad-title" }, "Falta para enviarlo a revisión"), el("ul", { class: "bad" }, v.errores.map((e) => el("li", {}, e)))]
      : el("p", { class: "ok" }, "Sin errores bloqueantes. Se puede enviar a revisión."),
    v.advertencias.length ? [el("p", { class: "sub" }, "Para mejorar el control de gestión"), el("ul", {}, v.advertencias.map((a) => el("li", {}, a)))] : null,
    v.preguntas_sugeridas.length ? [el("p", { class: "sub" }, "Preguntas pendientes"), el("ul", {}, v.preguntas_sugeridas.map((q) => el("li", {}, q)))] : null,
  ));
  void select;
}

function renderErrors(ctx, box, detail, select) {
  const { el } = ctx;
  box.replaceChildren(
    el("p", { class: "bad-title" }, detail.mensaje || "No se pudo guardar."),
    el(
      "ul",
      { class: "bad" },
      detail.errores.map((e) =>
        el(
          "li",
          {},
          e.element_id
            ? el("button", { class: "link", type: "button", onclick: () => select(e.element_id) }, e.mensaje)
            : e.mensaje,
        ),
      ),
    ),
  );
}
