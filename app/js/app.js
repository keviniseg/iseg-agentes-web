// Agentes ISEG: ingreso, chat por agente (streaming), procesos con BPMN y administración.
// Sin build: módulo ES nativo. Todo texto de agentes se inserta como texto (nunca innerHTML).

import { crearVoz, vozDisponible } from "./voz.js";
import { DEPTOS, bandaDepto, deptoDe, renderDepto, renderInicio } from "./departamentos.js";
import { apiUrl, authHeaders, downloadProps, fetchCredentials, remote, download, setToken } from "./config.js";
import { designPanel, renderTablero } from "./disenos.js";
import { canLeave, closeModeler, modelerHash, renderMapa, renderModelador } from "./procesos.js";

const $ = (sel, root = document) => root.querySelector(sel);
const state = { me: null, agents: [], current: null, threads: {}, viewer: null, procesoSel: null };

// ------------------------------------------------------------------ utilidades
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "color") node.style.setProperty("--c", v);
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* almacenamiento no disponible: solo se pierde la conveniencia */
  }
}

function toast(text) {
  const t = el("div", { class: "toast", role: "status" }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" }) : "");

// Markdown mínimo y seguro: párrafos, listas, **negrita**, `código` y enlaces http(s).
function markdown(text) {
  const frag = document.createDocumentFragment();
  const inline = (line) => {
    const out = [];
    const re = /(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g;
    let last = 0;
    for (const m of line.matchAll(re)) {
      if (m.index > last) out.push(line.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith("**")) out.push(el("strong", {}, tok.slice(2, -2)));
      else if (tok.startsWith("`")) out.push(el("code", {}, tok.slice(1, -1)));
      else out.push(el("a", { href: tok, target: "_blank", rel: "noopener noreferrer" }, tok));
      last = m.index + tok.length;
    }
    if (last < line.length) out.push(line.slice(last));
    return out;
  };
  let list = null;
  for (const raw of String(text || "").split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const tag = bullet ? "ul" : "ol";
      if (!list || list.tagName.toLowerCase() !== tag) {
        list = el(tag);
        frag.append(list);
      }
      list.append(el("li", {}, inline((bullet || numbered)[1])));
      continue;
    }
    list = null;
    if (!line.trim()) continue;
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    frag.append(heading ? el("p", {}, el("strong", {}, heading[1])) : el("p", {}, inline(line)));
  }
  return frag;
}

// ------------------------------------------------------------------ API
async function api(path, { method = "GET", body } = {}) {
  const headers = authHeaders();
  if (method !== "GET") headers["X-ISEG-CSRF"] = "1";
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(apiUrl(path), {
    method,
    headers,
    credentials: fetchCredentials,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && path !== "/auth/login") {
    setToken("");
    showLogin();
    throw new Error("Sesión vencida");
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = (await res.json()).detail ?? detail;
    } catch {
      /* sin JSON */
    }
    const msg = typeof detail === "string" ? detail : detail?.mensaje || JSON.stringify(detail);
    const err = new Error(msg);
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  const type = res.headers.get("content-type") || "";
  return type.includes("json") ? res.json() : res.text();
}

/** POST con respuesta SSE (fetch + lector): EventSource no permite POST. */
async function streamChat(agentId, body, onEvent, signal) {
  const res = await fetch(apiUrl(`/agentes/${agentId}/chat`), {
    method: "POST",
    signal,
    credentials: fetchCredentials,
    headers: { ...authHeaders(), "Content-Type": "application/json", "X-ISEG-CSRF": "1" },
    body: JSON.stringify({ ...body, stream: true }),
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = (await res.json()).detail ?? detail;
    } catch {
      /* sin JSON */
    }
    throw new Error(detail);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
      let type = "message";
      const data = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) type = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (data.length) onEvent(type, JSON.parse(data.join("\n")));
    }
  }
}

// ------------------------------------------------------------------ ingreso
function showLogin() {
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#email").focus();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#login-error").textContent = "";
  try {
    const me = await api("/auth/login", {
      method: "POST",
      body: { email: $("#email").value, password: $("#password").value },
    });
    $("#password").value = "";
    // Solo llega token cuando las pantallas están en otro dominio (GitHub Pages).
    if (me.token) setToken(me.token);
    delete me.token;
    start(me);
  } catch (err) {
    $("#login-error").textContent = err.message;
  }
});

$("#logout").addEventListener("click", async () => {
  await api("/auth/logout", { method: "POST" }).catch(() => {});
  setToken("");
  location.hash = "";
  showLogin();
});

// ------------------------------------------------------------------ navegación
function start(me) {
  state.me = me;
  state.agents = me.agentes;
  state.threads = load(`iseg_threads_${me.email}`, {});
  $("#login").hidden = true;
  $("#app").hidden = false;
  $("#user-name").textContent = me.nombre;
  $("#user-mail").textContent = me.email;
  $("#avatar").textContent = me.nombre
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
  renderNav();
  route();
}

/** Menú de la cuenta: accesos de admin (panel y oficina con simulaciones). */
function renderNav() {
  const extra = $("#menu-admin");
  extra.replaceChildren();
  if (state.me.rol === "admin") {
    extra.append(
      el("a", { role: "menuitem", href: "#/admin" }, "Panel de administración"),
      // Relativo: funciona servido por FastAPI (/app -> /oficina) y en GitHub Pages.
      el("a", { role: "menuitem", href: "../oficina/" }, "Oficina virtual completa"),
    );
  }
}

/** Ruta de migas según la vista: Inicio / Departamento / Área o detalle. */
function markNav(id) {
  $("#user-menu").open = false;
  const migas = [["Inicio", "#/inicio"]];
  const depto = (d) => DEPTOS.find((x) => x.id === d);
  const agent = state.agents.find((a) => a.id === id);
  if (id === "__mapa") migas.push([depto("control").nombre, "#/depto/control"], ["Mapa de procesos"]);
  else if (id === "__admin") migas.push(["Panel de administración"]);
  else if (id?.startsWith("__depto_")) migas.push([depto(id.slice(8)).nombre]);
  else if (id === "diseno" && location.hash.startsWith("#/disenos")) migas.push([depto("diseno").nombre, "#/depto/diseno"], ["Tablero"]);
  else if (agent?.tipo === "control") migas.push([depto("control").nombre, "#/depto/control"], [agent.grupo_nombre]);
  else if (agent) migas.push([depto(deptoDe(agent)).nombre]);
  const nav = $("#crumbs");
  nav.replaceChildren(
    ...migas.flatMap(([t, href], i) => [
      ...(i ? [el("span", { class: "crumb-sep", "aria-hidden": "true" }, "/")] : []),
      href && i < migas.length - 1 ? el("a", { href }, t) : el("span", { "aria-current": i === migas.length - 1 ? "page" : null }, t),
    ]),
  );
}

const ctx = () => ({ api, el, $, toast, fmtDate, state, markNav, svgMic });

async function route() {
  if (!state.me) return;
  if (location.hash !== modelerHash() && !canLeave()) {
    history.replaceState(null, "", modelerHash()); // se queda en el modelador
    return;
  }
  const [, view, id] = (location.hash || "").split("/");
  if (view !== "modelar") closeModeler();
  if (view === "modelar" && id) return renderModelador(ctx(), id);
  if (view === "procesos" && !id) return renderMapa(ctx());
  if (view === "disenos" && id && state.agents.some((a) => a.id === "diseno")) return renderTablero(ctx(), id);
  if (view === "admin" && state.me.rol === "admin") return renderAdmin();
  if (view === "microsoft") {
    // Vuelta desde Microsoft: #/microsoft/ok | cancelado | error?motivo=…
    const [resultado, query] = (id || "").split("?");
    const motivo = new URLSearchParams(query || "").get("motivo");
    const aviso =
      resultado === "ok"
        ? { ok: true, texto: "Listo: tu cuenta Microsoft quedó conectada." }
        : resultado === "cancelado"
          ? { ok: false, texto: "Cancelaste la conexión. Puedes intentarlo de nuevo." }
          : { ok: false, texto: motivo || "No se pudo conectar la cuenta Microsoft." };
    history.replaceState(null, "", "#/procesos");
    renderMapa(ctx());
    return openMicrosoft(aviso);
  }
  if (view === "procesos" && id) {
    try {
      const p = await api(`/procesos/${id}`);
      state.procesoSel = id;
      return renderAgent(`control_${p.area_id}`);
    } catch (e) {
      toast(e.message);
    }
  }
  state.scene = null;
  state.voz?.detener();
  state.voz = null;
  if (!state.agents.length) {
    markNav();
    $("#main").replaceChildren(el("div", { class: "empty-chat" }, el("h2", {}, "Sin agentes asignados"), "Pide a un administrador que te dé acceso a un agente."));
    return;
  }
  if (view === "agente" && state.agents.some((a) => a.id === id)) return renderAgent(id);
  if (view === "depto" && id) {
    markNav(`__depto_${id}`);
    return renderDepto(ctx(), id, renderAgent);
  }
  markNav();
  renderInicio(ctx());
}
window.addEventListener("hashchange", route);

// ------------------------------------------------------------------ chat por agente
async function renderAgent(agentId) {
  const agent = state.agents.find((a) => a.id === agentId);
  state.current = agent;
  state.scene = null;
  markNav(agentId);
  const isControl = agent.tipo === "control";
  const isDiseno = agent.tipo === "diseno";
  const messages = el("div", { class: "messages", "aria-live": "polite" });
  const input = el("textarea", { rows: 2, placeholder: isControl ? "Cuéntame qué proceso quieres documentar…" : "Escribe tu mensaje…", "aria-label": "Mensaje" });
  const send = el("button", { class: "btn primary", type: "submit" }, "Enviar");
  const mic = vozDisponible()
    ? el(
        "button",
        { class: "mic", type: "button", "aria-label": `Hablarle a ${agent.personaje}` },
        el("span", { class: "mic-ring", "aria-hidden": "true" }),
        svgMic(),
      )
    : null;
  const vozEstado = el("p", { class: "voz-estado", role: "status", "aria-live": "polite" });
  const composer = el("form", { class: "composer" }, input, mic, send);
  const chat = el("section", { class: "chat", "aria-label": "Conversación" }, messages, ...(isControl ? [transcriptBar(agent, (text) => sendMessage(agent, text, messages, send))] : []), vozEstado, composer);
  if (state.voz) state.voz.detener();
  state.voz = mic
    ? crearVoz({
        boton: mic,
        nombre: agent.personaje.split(" ")[0],
        escribir: (t) => (input.value = t),
        estado: (t) => (vozEstado.textContent = t),
        enviar: async (texto, turno) => {
          const corte = new AbortController();
          let avisarRun;
          const runId = new Promise((r) => (avisarRun = r));
          // Cortar el turno: primero se espera el id de la corrida (llega en el primer evento),
          // luego se deja de escuchar la respuesta y se cancela en el servidor, esperando a que
          // termine de cancelarse para no pisar la conversación con el turno nuevo.
          turno.cancelar = async () => {
            const id = await Promise.race([runId, new Promise((r) => setTimeout(() => r(null), 8000))]);
            corte.abort();
            if (id) await api(`/corridas/${id}`, { method: "DELETE" }).catch(() => {});
          };
          let lectura = Promise.resolve();
          await sendMessage(agent, texto, messages, send, {
            signal: corte.signal,
            onRun: (id) => avisarRun(id),
            onText: (t) => (lectura = state.voz.responder(t)),
            onApproval: () => {
              state.voz.esperarAprobacion(true);
              lectura = state.voz.responder("Te dejé el borrador en pantalla. Revísalo y apruébalo o recházalo con el botón.");
            },
            onDecided: () => state.voz.esperarAprobacion(false),
          });
          avisarRun(null); // si falló antes de empezar, cancelar no espera en vano
          if (!corte.signal.aborted) await lectura;
        },
      })
    : null;
  const workspace = el("div", { class: `workspace${isControl || isDiseno ? " with-panel" : ""}` }, chat);
  if (isControl) workspace.append(processPanel(agent));
  if (isDiseno) workspace.append(designPanel(ctx()));

  const { banda, toggle } = await bandaDepto(ctx(), deptoDe(agent), { foco: agent.id });
  if (state.current !== agent) return; // se cambió de vista mientras cargaba
  const head = el(
    "header",
    { class: "page-head" },
    el("div", {}, el("h1", {}, isControl ? `${agent.grupo_nombre}: ${agent.personaje}` : agent.personaje), el("p", {}, isControl ? agent.rol : agent.descripcion)),
    el("div", { class: "spacer" }),
    toggle,
    el("button", { class: "btn small", type: "button", onclick: () => newConversation(agentId) }, "Nueva conversación"),
  );
  $("#main").replaceChildren(head, banda, workspace);

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      composer.requestSubmit();
    }
  });
  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    sendMessage(agent, text, messages, send);
  });
  await loadConversation(agent, messages);
  input.focus();
  if (state.pedidoInicial) {
    // Pedido hecho en el inicio: se envía apenas se abre el chat. Si fue hablado,
    // la conversación sigue por voz (responde en voz alta y vuelve a escuchar).
    const t = state.pedidoInicial;
    const porVoz = state.pedidoPorVoz && state.voz;
    state.pedidoInicial = null;
    state.pedidoPorVoz = false;
    if (porVoz) state.voz.conversar(t);
    else sendMessage(agent, t, messages, send);
  }
}

/** Subir la transcripción de una reunión (Teams u otra) para que el agente arme el proceso. */
function transcriptBar(agent, onReady) {
  const input = el("input", { type: "file", accept: ".vtt,.docx,.txt", class: "sr-only", id: "tr-file" });
  const status = el("span", { class: "faint" }, "¿Ya lo explicaron en una reunión? Sube la transcripción de Teams (.vtt o .docx) y el agente arma el proceso desde ahí.");
  const bar = el("div", { class: "transcript-bar" }, el("label", { class: "btn small quiet", for: "tr-file" }, "Subir transcripción"), status, input);
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    status.textContent = `Leyendo ${file.name}…`;
    try {
      const res = await fetch(apiUrl(`/procesos/transcripciones?area=${encodeURIComponent(agent.area)}&nombre=${encodeURIComponent(file.name)}`), {
        method: "POST",
        credentials: fetchCredentials,
        headers: { ...authHeaders(), "X-ISEG-CSRF": "1", "Content-Type": "application/octet-stream" },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : res.statusText);
      const quienes = data.hablantes?.length ? ` Participan: ${data.hablantes.join(", ")}.` : "";
      status.textContent = `${data.nombre}: ${data.caracteres.toLocaleString("es-PE")} caracteres.${quienes}`;
      onReady(`Subí la transcripción de una reunión: «${data.nombre}» (transcripcion_id: ${data.transcripcion_id}). Léela, arma el proceso con lo que se dijo y pregúntame solo lo que falte.`);
    } catch (e) {
      status.textContent = e.message;
    } finally {
      input.value = "";
    }
  });
  return bar;
}

function newConversation(agentId) {
  delete state.threads[agentId];
  save(`iseg_threads_${state.me.email}`, state.threads);
  renderAgent(agentId);
}

async function loadConversation(agent, messages) {
  const thread = state.threads[agent.id];
  if (!thread) return emptyChat(agent, messages);
  try {
    const conv = await api(`/conversaciones/${thread}`);
    messages.replaceChildren();
    for (const t of conv.turnos) {
      messages.append(el("div", { class: "msg user" }, t.entrada));
      const body = el("div", { class: "body" });
      body.append(markdown(t.salida || (t.estado === "en_curso" ? "Trabajando…" : "")));
      messages.append(el("div", { class: "msg agent" }, el("div", { class: "author" }, agent.personaje), body));
    }
    if (!conv.turnos.length) emptyChat(agent, messages);
    // Si se recargó la página con una acción esperando aprobación, se vuelve a mostrar.
    const pendientes = await api("/approvals/mias").catch(() => []);
    for (const a of pendientes) {
      if (!document.querySelector(`.approval-card[data-aprobacion="${a.aprobacion_id}"]`)) messages.append(approvalCard(a));
    }
    messages.scrollTop = messages.scrollHeight;
  } catch {
    delete state.threads[agent.id];
    emptyChat(agent, messages);
  }
}

function emptyChat(agent, messages) {
  const tips = {
    control: "Cuéntale qué proceso del área quieres documentar. Te hará preguntas, irá guardando el modelo y al final generará el diagrama, que podrás ver y editar en el modelador.",
    orquestador: "Dime qué necesitas y te derivo al agente adecuado.",
    diseno: "Cuéntale qué tablero necesitas y sube tu planilla en el panel de la derecha. Te hará preguntas para llenar el requerimiento y generará el tablero con la plantilla de InsightX.",
    admin: "Pregunta por usuarios, accesos, uso o auditoría de la plataforma.",
  };
  const voz = vozDisponible() ? el("p", { class: "voz-tip" }, "También puedes hablarle: toca el micrófono y conversa. Puedes interrumpirlo cuando quieras, como en una llamada.") : null;
  messages.replaceChildren(el("div", { class: "empty-chat" }, el("h2", {}, `Habla con ${agent.personaje}`), tips[agent.tipo] || agent.descripcion, voz));
}

function svgMic() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ["M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z", "M19 11a7 7 0 0 1-14 0", "M12 18v3"]) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

async function sendMessage(agent, text, messages, sendBtn, hooks = {}) {
  messages.querySelector(".empty-chat")?.remove();
  messages.append(el("div", { class: "msg user" }, text));
  const body = el("div", { class: "body thinking" }, "Pensando");
  const activity = el("div", { class: "activity" });
  const bubble = el("div", { class: "msg agent" }, el("div", { class: "author" }, agent.personaje), body, activity);
  messages.append(bubble);
  messages.scrollTop = messages.scrollHeight;
  sendBtn.disabled = true;
  let gotText = false;
  let threadId = state.threads[agent.id];
  let ultimo = "";
  const setText = (t) => {
    body.classList.remove("thinking");
    body.replaceChildren(markdown(t));
    gotText = true;
    ultimo = t;
  };
  try {
    await streamChat(agent.id, { mensaje: text, thread_id: threadId || null }, (type, ev) => {
      if (state.scene && ev.tipo) state.scene.apply(ev);
      if (type === "accepted") {
        hooks.onRun?.(ev.run_id);
        threadId = ev.thread_id;
        state.threads[agent.id] = threadId;
        save(`iseg_threads_${state.me.email}`, state.threads);
      } else if (type === "tool_used") {
        activity.append(el("span", { class: "chip live" }, `🔧 ${ev.tool.replaceAll("_", " ")}`));
      } else if (type === "delegation") {
        const to = state.agents.find((a) => a.id === ev.para);
        activity.append(el("span", { class: "chip live" }, `Consulta a ${to ? to.personaje : ev.para}`));
      } else if (type === "message" && !ev.para && ev.agent_id === agent.id) {
        setText(ev.texto);
        hooks.onText?.(ev.texto);
      } else if (type === "approval_wait") {
        bubble.after(approvalCard(ev));
        hooks.onApproval?.(ev);
      } else if (type === "approval_decided") {
        markDecided(ev);
        hooks.onDecided?.(ev);
      } else if (type === "tool_denied") {
        activity.append(el("span", { class: "chip" }, `⛔ ${ev.motivo}`));
      } else if (type === "run_finished" && ev.estado !== "completado") {
        activity.append(el("span", { class: "chip" }, `La respuesta terminó con estado ${ev.estado}`));
      }
      messages.scrollTop = messages.scrollHeight;
    }, hooks.signal);
    if (!gotText && threadId) {
      const conv = await api(`/conversaciones/${threadId}`);
      setText(conv.turnos.at(-1)?.salida || "(sin respuesta)");
      hooks.onText?.(ultimo);
    }
  } catch (err) {
    body.classList.remove("thinking");
    if (err.name === "AbortError") {
      // La persona lo interrumpió por voz: esta respuesta se descarta.
      bubble.classList.add("interrumpida");
      body.replaceChildren(el("p", { class: "muted" }, "Interrumpida. Respondo a lo que me dijiste después."));
    } else body.replaceChildren(el("p", { class: "error" }, err.message));
  } finally {
    sendBtn.disabled = false;
    if (agent.tipo === "control") refreshProcesses(agent);
  }
  return ultimo;
}

// ------------------------------------------------------------------ aprobaciones en el chat
// Correos, reuniones y mensajes salen con la cuenta Microsoft de la persona: el agente los
// prepara y ella los aprueba aquí antes de que se envíen.
const ACCIONES = {
  agendar_reunion: "Agendar reunión de Teams",
  enviar_correo: "Enviar correo",
  enviar_mensaje_teams: "Enviar mensaje de Teams",
};
const ACCIONES_OK = { agendar_reunion: "Aprobar y agendar", enviar_correo: "Aprobar y enviar", enviar_mensaje_teams: "Aprobar y enviar" };

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "2026-12-21T10:00" (hora de Lima, tal cual la aprueba la persona) -> "Lunes 21/12/2026, 10:00". */
function fechaLima(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(String(v || ""));
  if (!m) return String(v || "");
  const dia = DIAS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return `${dia[0].toUpperCase()}${dia.slice(1)} ${m[3]}/${m[2]}/${m[1]}, ${m[4]}`;
}

function cuandoReunion(e) {
  const fin = /T(\d{2}:\d{2})$/.exec(String(e.fin || ""));
  return `${fechaLima(e.inicio)} a ${fin ? fin[1] : e.fin || "?"} (hora de Lima)`;
}

function approvalCard(ev) {
  const e = ev.entrada || {};
  const fila = (k, v) => (v ? el("div", { class: "ap-row" }, el("span", { class: "ap-k" }, k), el("span", {}, v)) : null);
  const lista = (v) => (Array.isArray(v) ? v.join(", ") : v || "");
  let detalle;
  let texto = null;
  if (ev.tool === "agendar_reunion") {
    detalle = [fila("Asunto", e.asunto), fila("Cuándo", cuandoReunion(e)), fila("Invitados", lista(e.asistentes))];
    texto = e.descripcion;
  } else if (ev.tool === "enviar_correo") {
    detalle = [fila("Para", lista(e.para)), fila("CC", lista(e.cc)), fila("Asunto", e.asunto)];
    texto = e.cuerpo;
  } else if (ev.tool === "enviar_mensaje_teams") {
    detalle = [fila("Para", e.para)];
    texto = e.mensaje;
  } else {
    detalle = [el("pre", { class: "ap-json" }, JSON.stringify(e, null, 2))];
  }
  const estado = el("p", { class: "ap-status", role: "status" });
  const motivo = el("input", { class: "ap-motivo", type: "text", placeholder: "Si lo rechazas, dile qué cambiar", "aria-label": "Qué cambiar si lo rechazas" });
  const aprobar = el("button", { class: "btn small primary", type: "button" }, ACCIONES_OK[ev.tool] || "Aprobar");
  const rechazar = el("button", { class: "btn small quiet", type: "button" }, "Rechazar");
  const aviso = el("div", { class: "ap-aviso", hidden: true }, el("span", {}, "Tu cuenta Microsoft no está conectada. Conéctala y vuelve a este chat para aprobar."), el("button", { class: "btn small outline", type: "button", onclick: () => openMicrosoft() }, "Conectar cuenta"));
  const decide = async (aprobada) => {
    aprobar.disabled = rechazar.disabled = true;
    estado.textContent = aprobada ? "Enviando…" : "Avisando al agente…";
    try {
      const row = await api(`/approvals/${ev.aprobacion_id}`, { method: "POST", body: { aprobada, motivo: aprobada ? null : motivo.value.trim() || "La persona lo rechazó" } });
      markDecided({ aprobacion_id: ev.aprobacion_id, aprobada: row.estado === "aprobada", motivo: row.motivo, decidida_por: row.decidida_por });
    } catch (err) {
      estado.textContent = err.message;
      aprobar.disabled = rechazar.disabled = false;
    }
  };
  aprobar.addEventListener("click", () => decide(true));
  rechazar.addEventListener("click", () => decide(false));
  const card = el(
    "section",
    { class: "approval-card", "data-aprobacion": ev.aprobacion_id, "data-tool": ev.tool, "aria-label": "Acción por aprobar" },
    el("h3", {}, ACCIONES[ev.tool] || `Aprobar ${ev.tool.replaceAll("_", " ")}`),
    el("p", { class: "faint" }, "Sale desde tu cuenta Microsoft. Revisa antes de aprobar."),
    ...detalle.filter(Boolean),
    texto ? el("div", { class: "ap-text" }, texto) : null,
    aviso,
    el("div", { class: "ap-actions" }, motivo, el("div", { class: "ap-buttons" }, rechazar, aprobar)),
    estado,
  );
  api("/auth/microsoft").then((st) => {
    if (st.conectada) return;
    aviso.hidden = false;
    aprobar.disabled = true;
  }).catch(() => {});
  return card;
}

function markDecided(ev) {
  const card = document.querySelector(`.approval-card[data-aprobacion="${ev.aprobacion_id}"]`);
  if (!card) return;
  card.classList.add(ev.aprobada ? "ok" : "no");
  card.querySelector(".ap-actions")?.remove();
  card.querySelector(".ap-aviso")?.remove();
  const hecho = { agendar_reunion: "Aprobada: la reunión se está agendando en tu calendario.", enviar_correo: "Aprobado: el correo sale desde tu cuenta.", enviar_mensaje_teams: "Aprobado: el mensaje sale desde tu Teams." };
  const tool = card.dataset.tool;
  const quien = ev.decidida_por === "timeout" ? "Venció sin respuesta: no se envió nada." : ev.aprobada ? hecho[tool] || "Aprobado." : `Rechazado, no se envió nada.${ev.motivo ? ` Le dijiste al agente: «${ev.motivo}».` : ""}`;
  card.querySelector(".ap-status").textContent = quien;
}

// ------------------------------------------------------------------ procesos del área
function processPanel(agent) {
  const panel = el(
    "aside",
    { class: "panel", "aria-label": "Procesos del área" },
    el("div", { class: "panel-head" }, el("h2", {}, `Procesos de ${agent.grupo_nombre}`), el("button", { class: "btn small", type: "button", onclick: () => refreshProcesses(agent) }, "Actualizar")),
    el("ul", { class: "proc-list", id: "proc-list" }),
    el("div", { class: "proc-detail", id: "proc-detail" }, el("div", { class: "canvas" }, el("div", { class: "empty" }, "Cuando el agente genere el BPMN de un proceso, lo verás aquí."))),
  );
  queueMicrotask(() => refreshProcesses(agent));
  return panel;
}

async function refreshProcesses(agent) {
  const list = $("#proc-list");
  if (!list) return;
  let procesos = [];
  try {
    procesos = await api(`/procesos?area=${agent.area}`);
  } catch (e) {
    list.replaceChildren(el("li", { class: "faint" }, e.message));
    return;
  }
  if (!procesos.length) {
    list.replaceChildren(el("li", { class: "faint", style: "padding:8px 10px" }, "Todavía no hay procesos documentados en esta área."));
    return;
  }
  if (!state.procesoSel || !procesos.some((p) => p.proceso_id === state.procesoSel)) state.procesoSel = procesos[0].proceso_id;
  list.replaceChildren(
    ...procesos.map((p) =>
      el(
        "li",
        {},
        el(
          "button",
          { type: "button", "aria-current": p.proceso_id === state.procesoSel, onclick: () => { state.procesoSel = p.proceso_id; refreshProcesses(agent); } },
          el("span", { class: "name" }, p.nombre),
          el("span", { class: "faint" }, `v${p.version}`),
          el("span", { class: `estado ${p.estado}` }, p.estado),
        ),
      ),
    ),
  );
  showProcess(state.procesoSel);
}

async function showProcess(id) {
  const detail = $("#proc-detail");
  if (!detail) return;
  const p = await api(`/procesos/${id}`);
  const v = p.validacion;
  const canvas = el("div", { class: "canvas" });
  const actions = [];
  if (p.bpmn_disponible) {
    actions.push(el("a", { class: "btn small primary", href: `#/modelar/${id}` }, "Abrir en el modelador"));
    actions.push(el("button", { class: "btn small", type: "button", onclick: () => openFullDiagram(p) }, "Ver diagrama completo"));
    actions.push(el("a", { class: "btn small", ...downloadProps(`/procesos/${id}/bpmn`, "proceso.bpmn") }, "Descargar .bpmn"));
  }
  if (state.me.rol === "admin" && p.estado === "revision") {
    actions.push(el("button", { class: "btn small", type: "button", onclick: () => decide(id, "aprobar") }, "Aprobar"));
    actions.push(el("button", { class: "btn small danger", type: "button", onclick: () => decide(id, "devolver") }, "Devolver"));
  }
  const findings = el(
    "div",
    { class: "findings" },
    v.errores.length ? [el("h3", {}, "Falta para generar el BPMN"), el("ul", { class: "bad" }, v.errores.map((e) => el("li", {}, e)))] : el("p", { class: "ok" }, "Sin errores bloqueantes."),
    v.advertencias.length ? [el("h3", {}, "Para mejorar el control de gestión"), el("ul", {}, v.advertencias.map((a) => el("li", {}, a)))] : null,
    v.preguntas_sugeridas.length ? [el("h3", {}, "Preguntas pendientes"), el("ul", {}, v.preguntas_sugeridas.map((q) => el("li", {}, q)))] : null,
  );
  detail.replaceChildren(
    el("div", { class: "proc-meta" }, el("span", { class: "title" }, p.nombre), el("span", { class: `estado ${p.estado}` }, p.estado), el("span", { class: "faint" }, `versión ${p.version}, ${fmtDate(p.actualizado_at)}`), ...actions),
    canvas,
    findings,
  );
  if (!p.bpmn_disponible) {
    canvas.append(el("div", { class: "empty" }, "Este proceso aún no tiene BPMN. El agente lo genera cuando no quedan errores bloqueantes."));
    return;
  }
  const xml = await api(`/procesos/${id}/bpmn`);
  state.xml = xml;
  if (state.viewer) state.viewer.destroy();
  // eslint-disable-next-line no-undef
  state.viewer = new BpmnJS({ container: canvas });
  try {
    await state.viewer.importXML(xml);
    state.viewer.get("canvas").zoom("fit-viewport");
    canvas.title = "Doble clic para verlo en pantalla completa";
    canvas.addEventListener("dblclick", () => openFullDiagram(p));
  } catch (e) {
    canvas.replaceChildren(el("div", { class: "empty" }, `No se pudo dibujar el BPMN: ${e.message}`));
  }
}

// ------------------------------------------------------------------ diagrama completo
const fullDialog = $("#bpmn-full");
let fullViewer = null;

async function openFullDiagram(p) {
  $("#bpmn-full-title").textContent = p.nombre;
  $("#bpmn-full-meta").textContent = `versión ${p.version} · ${p.estado}`;
  const fullPath = `/procesos/${p.proceso_id}/bpmn`;
  $("#bpmn-full-download").href = apiUrl(fullPath);
  $("#bpmn-full-download").onclick = remote
    ? (e) => {
        e.preventDefault();
        download(fullPath, "proceso.bpmn").catch((err) => toast(err.message));
      }
    : null;
  fullDialog.showModal();
  const xml = state.xml ?? (await api(`/procesos/${p.proceso_id}/bpmn`));
  if (fullViewer) fullViewer.destroy();
  const container = $("#bpmn-full-canvas");
  container.replaceChildren();
  // eslint-disable-next-line no-undef
  fullViewer = new BpmnJS({ container });
  try {
    await fullViewer.importXML(xml);
    fullViewer.get("canvas").zoom("fit-viewport", "auto");
  } catch (e) {
    container.replaceChildren(el("div", { class: "empty" }, `No se pudo dibujar el BPMN: ${e.message}`));
  }
}

fullDialog.querySelectorAll("[data-zoom]").forEach((b) =>
  b.addEventListener("click", () => {
    if (!fullViewer) return;
    const canvas = fullViewer.get("canvas");
    const mode = b.dataset.zoom;
    if (mode === "fit") canvas.zoom("fit-viewport", "auto");
    else canvas.zoom(canvas.zoom() * (mode === "in" ? 1.25 : 0.8));
  }),
);
$("#bpmn-full-close").addEventListener("click", () => fullDialog.close());

// ------------------------------------------------------------------ cuenta Microsoft
const msDialog = $("#ms-dialog");
async function openMicrosoft(aviso) {
  const body = $("#ms-body");
  $("#ms-on").hidden = $("#ms-off").hidden = true;
  body.replaceChildren(el("p", { class: "faint" }, "Revisando…"));
  if (!msDialog.open) msDialog.showModal();
  try {
    const st = await api("/auth/microsoft");
    const out = [];
    if (aviso) out.push(el("p", { class: aviso.ok ? "ms-ok" : "error" }, aviso.texto));
    if (!st.disponible) out.push(el("p", { class: "faint" }, "El servidor todavía no tiene configurada la app de Microsoft."));
    else if (st.conectada) {
      out.push(el("p", {}, "Conectada como ", el("strong", {}, st.correo), "."));
      $("#ms-off").hidden = false;
    } else {
      out.push(el("p", {}, "No conectada."));
      $("#ms-on").hidden = false;
    }
    body.replaceChildren(...out);
  } catch (e) {
    body.replaceChildren(el("p", { class: "error" }, e.message));
  }
}
$("#ms-account").addEventListener("click", () => openMicrosoft());
// Menú de la cuenta: se cierra al elegir una opción, al hacer clic fuera o con Esc.
$("#user-menu .menu").addEventListener("click", (e) => {
  if (e.target.closest("button, a")) $("#user-menu").open = false;
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#user-menu")) $("#user-menu").open = false;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#user-menu").open) {
    $("#user-menu").open = false;
    $("#user-menu summary").focus();
  }
});
$("#ms-close").addEventListener("click", () => msDialog.close());
$("#ms-on").addEventListener("click", async () => {
  try {
    const { url } = await api("/auth/microsoft/conectar", { method: "POST" });
    const destino = new URL(url);
    if (destino.protocol !== "https:" || destino.hostname !== "login.microsoftonline.com") throw new Error("Respuesta inesperada del servidor.");
    location.href = url;
  } catch (e) {
    $("#ms-body").replaceChildren(el("p", { class: "error" }, e.message));
  }
});
$("#ms-off").addEventListener("click", async () => {
  await api("/auth/microsoft", { method: "DELETE" });
  toast("Cuenta Microsoft desconectada.");
  openMicrosoft();
});

// ------------------------------------------------------------------ contraseña
const passDialog = $("#pass-dialog");
$("#change-pass").addEventListener("click", () => {
  $("#pass-form").reset();
  $("#pass-error").textContent = "";
  passDialog.showModal();
  $("#pass-actual").focus();
});
$("#pass-cancel").addEventListener("click", () => passDialog.close());
$("#pass-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nueva = $("#pass-nueva").value;
  if (nueva !== $("#pass-confirma").value) {
    $("#pass-error").textContent = "Las dos contraseñas nuevas no coinciden.";
    return;
  }
  try {
    await api("/auth/contrasena", { method: "POST", body: { actual: $("#pass-actual").value, nueva } });
    passDialog.close();
    setToken(""); // el servidor cerró todas las sesiones
    $("#pass-form").reset();
    showLogin();
    toast("Contraseña cambiada. Ingresa con la nueva.");
  } catch (err) {
    $("#pass-error").textContent = err.message;
  }
});

async function decide(id, action) {
  try {
    await api(`/procesos/${id}/${action}`, { method: "POST", body: {} });
    toast(action === "aprobar" ? "Proceso aprobado" : "Proceso devuelto a borrador");
    if (state.current) refreshProcesses(state.current);
  } catch (e) {
    toast(e.message);
  }
}

// ------------------------------------------------------------------ administración
async function renderAdmin() {
  markNav("__admin");
  state.current = null;
  const [users, uso, audit] = await Promise.all([api("/admin/usuarios"), api("/admin/uso?dias=30"), api("/admin/auditoria?limite=40")]);
  const allAgents = (await api("/org")).agentes;

  const userRows = users.map((u) => {
    const checks = allAgents.map((a) => el("label", {}, el("input", { type: "checkbox", value: a.id, checked: u.agentes.includes(a.id) }), a.tipo === "control" ? a.grupo_nombre : a.personaje));
    const pick = el("div", { class: "agents-pick" }, checks);
    const rol = el("select", { "aria-label": `Rol de ${u.email}` }, ["usuario", "admin"].map((r) => el("option", { value: r, selected: r === u.rol }, r)));
    const activo = el("input", { type: "checkbox", checked: u.activo, "aria-label": `Activo ${u.email}` });
    const saveBtn = el("button", { class: "btn small", type: "button" }, "Guardar");
    saveBtn.addEventListener("click", async () => {
      saveBtn.disabled = true;
      try {
        await api(`/admin/usuarios/${u.usuario_id}`, { method: "PATCH", body: { rol: rol.value, activo: activo.checked } });
        const agentes = [...pick.querySelectorAll("input:checked")].map((i) => i.value);
        await api(`/admin/usuarios/${u.usuario_id}/agentes`, { method: "PUT", body: { agentes } });
        toast(`Accesos de ${u.email} guardados`);
      } catch (e) {
        toast(e.message);
      } finally {
        saveBtn.disabled = false;
      }
    });
    return el("tr", {}, el("td", {}, el("strong", {}, u.nombre), el("div", { class: "faint" }, u.email)), el("td", {}, rol), el("td", {}, activo), el("td", {}, u.rol === "admin" ? el("span", { class: "faint" }, "Todos (admin)") : pick), el("td", {}, saveBtn));
  });

  const form = el(
    "form",
    { class: "grid-form" },
    el("div", {}, el("label", { for: "nu-email" }, "Email"), el("input", { id: "nu-email", type: "email", required: true })),
    el("div", {}, el("label", { for: "nu-nombre" }, "Nombre"), el("input", { id: "nu-nombre", required: true })),
    el("div", {}, el("label", { for: "nu-pass" }, "Contraseña inicial (10+)"), el("input", { id: "nu-pass", type: "password", minlength: 10, required: true })),
    el("div", {}, el("label", { for: "nu-rol" }, "Rol"), el("select", { id: "nu-rol" }, el("option", { value: "usuario" }, "usuario"), el("option", { value: "admin" }, "admin"))),
    el("button", { class: "btn primary", type: "submit" }, "Crear usuario"),
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/admin/usuarios", { method: "POST", body: { email: $("#nu-email").value, nombre: $("#nu-nombre").value, password: $("#nu-pass").value, rol: $("#nu-rol").value } });
      toast("Usuario creado. Ahora asígnale agentes.");
      renderAdmin();
    } catch (err) {
      toast(err.message);
    }
  });

  const money = (x) => `US$ ${Number(x || 0).toFixed(4)}`;
  $("#main").replaceChildren(
    el("header", { class: "page-head" }, el("div", {}, el("h1", {}, "Panel de administración"), el("p", {}, "Usuarios, accesos a agentes, uso y auditoría."))),
    el(
      "div",
      { class: "admin" },
      el("section", { class: "card" }, el("h2", {}, "Usuarios y accesos"), el("table", {}, el("thead", {}, el("tr", {}, ["Usuario", "Rol", "Activo", "Agentes", ""].map((h) => el("th", {}, h)))), el("tbody", {}, userRows)), el("h2", { style: "margin-top:20px" }, "Nuevo usuario"), form),
      el(
        "section",
        { class: "card" },
        el("h2", {}, "Uso de los últimos 30 días (costo equivalente API)"),
        el("table", {}, el("thead", {}, el("tr", {}, ["Agente", "Corridas", "Costo", "Tokens entrada", "Tokens salida"].map((h) => el("th", {}, h)))), el("tbody", {}, uso.por_agente.map((r) => el("tr", {}, el("td", {}, r.agent_id), el("td", {}, r.corridas), el("td", {}, money(r.costo_usd)), el("td", {}, r.tokens_entrada), el("td", {}, r.tokens_salida))))),
      ),
      el("section", { class: "card" }, el("h2", {}, "Auditoría reciente"), el("table", {}, el("thead", {}, el("tr", {}, ["Fecha", "Quién", "Acción", "Objetivo"].map((h) => el("th", {}, h)))), el("tbody", {}, audit.map((a) => el("tr", {}, el("td", {}, fmtDate(a.ts)), el("td", {}, a.actor), el("td", {}, a.accion.replaceAll("_", " ")), el("td", { class: "faint" }, a.objetivo || "")))))),
    ),
  );
}

// ------------------------------------------------------------------ arranque
api("/auth/yo").then(start).catch(() => showLogin());
