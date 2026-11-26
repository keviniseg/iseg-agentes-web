// Oficina virtual: arranque, modo en vivo (SSE), modo repetición y controles.
//
// Parámetros de URL útiles para demos:
//   ?repetir=<run_id>&velocidad=2   repite una corrida guardada
//   ?ensayo=nuevo_cliente           lanza un ensayo (sin modelo) apenas abre
//   &aprobacion=esperar             ...y las herramientas críticas esperan tu clic

import { api, eventsUrl, openEvents, safeUrl, urlParams } from "./api.js";
import { Office } from "./office.js";
import { el, Panels } from "./panels.js";

const EVENT_TYPES = [
  "run_started",
  "agent_started",
  "delegation",
  "tool_used",
  "message",
  "approval_wait",
  "approval_decided",
  "tool_denied",
  "done",
  "turn_end",
  "run_finished",
];
const MAX_GAP_S = 2.5; // en repetición, silencios largos se acortan a esto (a 1x)
const SECONDS_PER_EVENT = 0.8; // ritmo mínimo de la repetición a 1x
const SIGNIFICANT = new Set(["delegation", "message", "tool_used", "approval_wait"]);

const $ = (id) => document.getElementById(id);
const state = {
  mode: "idle", // idle | live | replay
  runId: null,
  awaitingLaunch: false,
  lastEventId: 0,
  startedAt: 0,
  replay: null,
  replayGen: 0, // descarta cargas de repetición viejas
  syncing: false, // mientras se resincroniza, los eventos en vivo esperan en buffer
  buffer: [],
  scenarios: [],
};
let office;
let panels;

// ------------------------------------------------------------------ arranque
async function main() {
  await Promise.allSettled([
    document.fonts.load('14px "Suisse Intl"'),
    document.fonts.load('600 15px "Suisse Intl"'),
  ]);
  let org;
  try {
    [org, state.scenarios] = await Promise.all([api("/org"), api("/escenarios")]);
  } catch (e) {
    $("stage-error").hidden = false;
    $("stage-error").textContent = `No se pudo cargar la organización (${e.message}). Revisa que la API esté corriendo: make dev.`;
    return;
  }
  document.title = `Oficina virtual · ${org.empresa.nombre}`;
  office = new Office($("office"), org);
  panels = new Panels(org, { onApprove: approve });
  setupControls();
  connectLive();
  await loadRuns();
  setStatus();

  const replayId = urlParams.get("repetir");
  const demo = urlParams.get("ensayo");
  if (replayId) startReplay(replayId, Number(urlParams.get("velocidad")) || 1);
  else if (demo) {
    const aprobacion = urlParams.get("aprobacion") === "esperar" ? "esperar" : "auto_aprobar";
    launch({ escenario: demo, dry_run: true, velocidad: Number(urlParams.get("velocidad")) || 1, aprobacion });
  }
  requestAnimationFrame(tick);
}

function dispatch(ev) {
  if (ev.evento_id) {
    if (ev.evento_id <= state.lastEventId) return; // ya mostrado (resincronización)
    state.lastEventId = ev.evento_id;
  }
  office.apply(ev);
  panels.apply(ev);
  if (ev.tipo === "run_started") {
    state.startedAt = performance.now();
    $("case-title").textContent = scenarioTitle(ev.escenario) || "Conversación";
    const trace = safeUrl(ev.trace_url);
    $("trace-link").hidden = !trace;
    if (trace) $("trace-link").href = trace;
    showTab("tab-log");
  }
  if (ev.tipo === "run_finished") finish(ev.run_id);
}

async function finish(runId) {
  const mode = state.mode;
  let d = null;
  try {
    d = await api(`/simulaciones/${runId}`);
  } catch {
    /* la corrida pudo no persistirse: el log ya muestra lo ocurrido */
  }
  // Mientras se esperaba, pudo empezar otra corrida: no se toca su estado.
  if (state.runId !== runId || state.mode !== mode) return;
  if (d) {
    panels.applyUsage(d.run.uso_por_agente);
    panels.showSummary(d.run);
  }
  if (state.mode === "live") state.mode = "idle";
  setStatus("Corrida terminada");
  loadRuns();
}

// ------------------------------------------------------------------ en vivo
function adopt(runId) {
  state.mode = "live";
  state.runId = runId;
  state.lastEventId = 0;
  office.timeScale = 1;
  setStatus();
}

function connectLive() {
  const es = openEvents(eventsUrl());
  let opened = false;
  const onEvent = (msg) => {
    const ev = JSON.parse(msg.data);
    if (state.mode === "replay") return;
    // Corridas externas (CLI, otra pestaña) se adoptan solo si no hay un lanzamiento
    // propio pendiente: el nuestro se identifica por el run_id que devuelve el POST.
    if (ev.tipo === "run_started" && !state.awaitingLaunch && state.mode !== "live") adopt(ev.run_id);
    if (ev.run_id !== state.runId || state.mode !== "live") return;
    if (state.syncing) state.buffer.push(ev);
    else dispatch(ev);
  };
  for (const t of EVENT_TYPES) es.addEventListener(t, onEvent);
  es.addEventListener("gap", resync);
  es.onerror = () => setStatus(state.mode === "live" ? "Reconectando…" : undefined);
  es.onopen = () => {
    setStatus();
    if (opened) resync(); // tras una reconexión se recupera lo perdido desde Postgres
    opened = true;
  };
}

/** Trae de Postgres lo que falte de la corrida actual, sin desordenar el vivo. */
async function resync() {
  if (!state.runId || state.mode !== "live" || state.syncing) return;
  const runId = state.runId;
  state.syncing = true;
  try {
    const missing = await api(`/simulaciones/${runId}/eventos?desde=${state.lastEventId}`);
    if (state.runId === runId) missing.forEach(dispatch);
  } catch {
    /* la corrida aún no existe en Postgres: el buffer conserva lo recibido */
  } finally {
    state.syncing = false;
    const pending = state.buffer.splice(0).sort((a, b) => (a.evento_id || 0) - (b.evento_id || 0));
    pending.filter((e) => e.run_id === state.runId).forEach(dispatch);
  }
}

async function launch(body) {
  state.awaitingLaunch = true;
  if (state.mode === "replay") stopReplay();
  $("start").disabled = true;
  try {
    const res = await api("/simulaciones", { method: "POST", body });
    adopt(res.run_id);
    state.awaitingLaunch = false;
    await resync(); // lo que ocurrió mientras el POST respondía
  } catch (e) {
    state.awaitingLaunch = false;
    $("launch-error").textContent = e.message;
  } finally {
    $("start").disabled = false;
  }
}

async function approve(id, ok) {
  await api(`/approvals/${id}`, { method: "POST", body: { aprobada: ok } });
}

// ------------------------------------------------------------------ repetición
async function startReplay(runId, speed = 1) {
  const gen = ++state.replayGen;
  let events;
  try {
    events = await api(`/simulaciones/${runId}/eventos`);
  } catch (e) {
    setStatus(`No se pudo cargar la corrida: ${e.message}`);
    return;
  }
  if (gen !== state.replayGen || state.awaitingLaunch) return; // otra acción la reemplazó
  if (!events.length) {
    setStatus("Esa corrida no tiene eventos guardados");
    return;
  }
  let rel = 0;
  let prev = Date.parse(events[0].ts);
  for (const ev of events) {
    const t = Date.parse(ev.ts);
    rel += Math.min(MAX_GAP_S, Math.max(0, (t - prev) / 1000));
    prev = t;
    ev._rel = rel;
  }
  // Corridas muy rápidas (ensayos acelerados) se estiran hasta un ritmo legible,
  // conservando el orden y el paralelismo (todo se escala por el mismo factor).
  const visibles = events.filter((e) => SIGNIFICANT.has(e.tipo)).length;
  const stretch = Math.max(1, (visibles * SECONDS_PER_EVENT) / Math.max(rel, 0.001));
  for (const ev of events) ev._rel *= stretch;
  rel *= stretch;
  state.mode = "replay";
  state.runId = runId;
  state.replay = { events, i: 0, t: 0, speed, paused: false, total: rel };
  office.reset();
  panels.reset();
  office.timeScale = speed;
  markSpeed(speed);
  $("replay-controls").hidden = false;
  $("pause").textContent = "Pausar";
  setStatus();
}

function stopReplay() {
  state.replayGen += 1;
  state.replay = null;
  state.mode = "idle";
  office.timeScale = 1;
  $("replay-controls").hidden = true;
}

let lastFrame = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  const r = state.replay;
  if (r && !r.paused) {
    r.t += dt * r.speed;
    while (r.i < r.events.length && r.events[r.i]._rel <= r.t) dispatch(r.events[r.i++]);
    if (r.i >= r.events.length && !r.ended) {
      r.ended = true;
      setStatus("Repetición terminada");
    }
  }
  updateClock();
  requestAnimationFrame(tick);
}

function updateClock() {
  let secs = 0;
  if (state.replay) secs = state.replay.t;
  else if (state.mode === "live" && state.startedAt) secs = (performance.now() - state.startedAt) / 1000;
  else return;
  $("clock").textContent = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;
}

// ------------------------------------------------------------------ controles
function setupControls() {
  const select = $("scenario");
  select.replaceChildren(...state.scenarios.map((s) => el("option", { value: s.id }, s.titulo)));
  const describe = () => {
    const s = state.scenarios.find((x) => x.id === select.value);
    $("scenario-desc").textContent = s ? s.descripcion : "";
  };
  select.addEventListener("change", describe);
  describe();

  const syncMode = () => {
    const real = document.querySelector('input[name="modo"]:checked').value === "real";
    $("speed-field").hidden = real;
    $("real-warning").hidden = !real;
  };
  document.querySelectorAll('input[name="modo"]').forEach((r) => r.addEventListener("change", syncMode));
  syncMode();

  $("launch").addEventListener("submit", (e) => {
    e.preventDefault();
    $("launch-error").textContent = "";
    const real = document.querySelector('input[name="modo"]:checked').value === "real";
    const manual = document.querySelector('input[name="aprob"]:checked').value === "manual";
    launch({
      escenario: select.value,
      dry_run: !real,
      velocidad: Number($("velocidad").value),
      aprobacion: manual ? "esperar" : "auto_aprobar",
    });
  });

  document.querySelectorAll("[data-speed]").forEach((b) =>
    b.addEventListener("click", () => {
      const s = Number(b.dataset.speed);
      if (state.replay) state.replay.speed = s;
      office.timeScale = s;
      markSpeed(s);
      setStatus();
    }),
  );
  $("pause").addEventListener("click", () => {
    const r = state.replay;
    if (!r) return;
    r.paused = !r.paused;
    office.timeScale = r.paused ? 0 : r.speed;
    $("pause").textContent = r.paused ? "Continuar" : "Pausar";
    setStatus();
  });
  $("restart").addEventListener("click", () => state.replay && startReplay(state.runId, state.replay.speed));
  $("refresh-runs").addEventListener("click", loadRuns);

  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => showTab(t.id));
    // Patrón ARIA de pestañas: flechas, Inicio y Fin mueven el foco y la selección.
    t.addEventListener("keydown", (e) => {
      const keys = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 };
      if (!(e.key in keys)) return;
      e.preventDefault();
      const next = tabs[(keys[e.key] + tabs.length) % tabs.length];
      showTab(next.id);
      next.focus();
    });
  });
}

function showTab(id) {
  document.querySelectorAll('[role="tab"]').forEach((t) => {
    const on = t.id === id;
    t.setAttribute("aria-selected", on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = !on;
  });
}

function markSpeed(s) {
  document.querySelectorAll("[data-speed]").forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.speed) === s));
}

async function loadRuns() {
  let runs = [];
  try {
    runs = await api("/simulaciones?limite=15");
  } catch {
    return;
  }
  const list = $("runs");
  if (!runs.length) {
    list.replaceChildren(el("li", { class: "empty" }, "Todavía no hay corridas guardadas."));
    return;
  }
  list.replaceChildren(
    ...runs.map((r) =>
      el(
        "li",
        {},
        el(
          "button",
          { class: "run", onclick: () => startReplay(r.run_id, 1), disabled: r.estado === "en_curso" },
          el("span", { class: "run-title" }, scenarioTitle(r.escenario) || r.escenario),
          el(
            "span",
            { class: "run-meta" },
            new Date(r.started_at).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" }),
            el("span", { class: `badge ${r.dry_run ? "dry" : "real"}` }, r.dry_run ? "Ensayo" : "Real"),
            r.estado !== "completado" ? el("span", { class: "badge warn" }, r.estado) : null,
          ),
        ),
      ),
    ),
  );
}

function scenarioTitle(id) {
  return state.scenarios.find((s) => s.id === id)?.titulo;
}

function setStatus(message) {
  const chip = $("mode-chip");
  const r = state.replay;
  if (state.mode === "live") {
    chip.textContent = "En vivo";
    chip.dataset.mode = "live";
  } else if (state.mode === "replay" && r) {
    chip.textContent = r.paused ? "Repetición en pausa" : `Repetición ${r.speed}x`;
    chip.dataset.mode = "replay";
  } else {
    chip.textContent = "En espera";
    chip.dataset.mode = "idle";
    if (!state.runId) $("case-title").textContent = "Sin corrida activa";
  }
  $("status-msg").textContent = message || "";
}

main();
