// Paneles laterales: bitácora de reuniones, tablero por departamento y aprobaciones.
// Todo texto que viene de los agentes se inserta como nodo de texto (nunca innerHTML).

import { safeUrl } from "./api.js";

const fmtTime = (iso) =>
  new Date(iso).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const money = (x) => (x || 0).toFixed(4);
const num = (x) => (x || 0).toLocaleString("es-PE");

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "color") node.style.setProperty("--c", v); // sin cssText: no inyecta estilos
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export class Panels {
  constructor(org, { onApprove }) {
    this.org = org;
    this.onApprove = onApprove;
    this.agents = new Map();
    this.agents.set(org.gerencia.id, { ...org.gerencia, depId: null, color: "#D4A373" });
    for (const d of org.departamentos) {
      this.agents.set(d.orquestador.id, { ...d.orquestador, depId: d.id, color: d.color });
      for (const s of d.especialistas) this.agents.set(s.id, { ...s, depId: d.id, color: d.color });
    }
    this.logEl = document.getElementById("log");
    this.boardEl = document.getElementById("board");
    this.approvalsEl = document.getElementById("approvals");
    this.reset();
  }

  who(id) {
    return this.agents.get(id) || { id, personaje: id, rol: "", color: "#9AA8C1" };
  }

  name(id) {
    const a = this.who(id);
    return el("span", { class: "who", color: a.color }, a.personaje);
  }

  // ------------------------------------------------------------ estado
  reset() {
    this.entries = new Map(); // tool_use_id -> {node, para, tools, answer}
    this.open = []; // entradas aún sin respuesta
    this.stats = new Map(this.org.departamentos.map((d) => [d.id, { tareas: 0, tools: 0, tokens: 0, costo: 0 }]));
    this.stats.set("gerencia", { tareas: 0, tools: 0, tokens: 0, costo: 0 });
    this.logEl.replaceChildren(
      el(
        "p",
        { class: "empty" },
        "Inicia una simulación o repite una corrida para ver a los equipos trabajar. Cada reunión aparece aquí con su pedido y su respuesta.",
      ),
    );
    this.approvalsEl.replaceChildren();
    this.approvalsEl.hidden = true;
    this.renderBoard();
  }

  // ------------------------------------------------------------ eventos
  apply(ev) {
    const a = this.who(ev.agent_id);
    const dep = a.depId || "gerencia";
    switch (ev.tipo) {
      case "run_started":
        this.reset(); // nada de la corrida anterior: entradas, métricas ni aprobaciones
        this.logEl.replaceChildren();
        this.addNote(ev.ts, "📥", [this.name(ev.agent_id), " recibe el caso."], ev.entrada);
        break;
      case "delegation":
        this.addDelegation(ev);
        break;
      case "tool_used": {
        this.stats.get(dep).tools += 1;
        const entry = this.entryFor(ev.agent_id);
        if (entry) {
          entry.tools.append(
            el("li", { class: ev.critica ? "critical" : "" }, `🔧 ${ev.tool}${ev.critica ? " (crítica)" : ""}`),
          );
        }
        this.renderBoard();
        break;
      }
      case "message":
        if (ev.para) this.addAnswer(ev);
        break;
      case "approval_wait":
        this.addApproval(ev);
        break;
      case "approval_decided":
        this.removeApproval(ev.aprobacion_id);
        this.addNote(ev.ts, ev.aprobada ? "✅" : "⛔", [
          `${ev.tool} ${ev.aprobada ? "aprobada" : "rechazada"} por ${ev.decidida_por || "?"}`,
        ]);
        break;
      case "tool_denied":
        this.addNote(ev.ts, "⛔", [this.name(ev.agent_id), ` no pudo usar ${ev.tool}: ${ev.motivo}`]);
        break;
      case "done":
        if (ev.agent_id !== this.org.gerencia.id) {
          this.stats.get(dep).tareas += 1;
          this.renderBoard();
        }
        break;
      default:
        break;
    }
  }

  entryFor(agentId) {
    for (let i = this.open.length - 1; i >= 0; i--) {
      if (this.open[i].para === agentId) return this.open[i];
    }
    return null;
  }

  addDelegation(ev) {
    const tools = el("ul", { class: "tools" });
    const answer = el("div", { class: "answer pending" }, "Trabajando…");
    const node = el(
      "article",
      { class: "meeting", color: this.who(ev.para).color },
      el("time", {}, fmtTime(ev.ts)),
      el(
        "div",
        { class: "body" },
        el("p", { class: "line" }, this.name(ev.de), " le pide a ", this.name(ev.para), ":"),
        el("p", { class: "summary" }, ev.resumen || ""),
        el("details", {}, el("summary", {}, "Pedido completo"), el("p", { class: "full" }, ev.solicitud || "")),
        tools,
        answer,
      ),
    );
    this.logEl.append(node);
    const entry = { node, para: ev.para, tools, answer };
    this.entries.set(ev.tool_use_id, entry);
    this.open.push(entry);
    node.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  addAnswer(ev) {
    const entry = this.entries.get(ev.tool_use_id);
    if (!entry) return;
    this.open = this.open.filter((e) => e !== entry);
    const secs = ev.duracion_ms ? ` en ${(ev.duracion_ms / 1000).toFixed(1)} s` : "";
    entry.answer.className = `answer${ev.ok === false ? " failed" : ""}`;
    entry.answer.replaceChildren(
      el("p", { class: "line" }, this.name(ev.de), ` responde${secs}:`),
      el("p", { class: "summary" }, ev.resumen || ""),
      el("details", {}, el("summary", {}, "Respuesta completa"), el("pre", { class: "full" }, ev.texto || "")),
    );
  }

  addNote(ts, icon, parts, detail) {
    const body = el("div", { class: "body" }, el("p", { class: "line" }, `${icon} `, ...parts));
    if (detail) body.append(el("details", {}, el("summary", {}, "Ver caso"), el("pre", { class: "full" }, detail)));
    this.logEl.append(el("article", { class: "note" }, el("time", {}, fmtTime(ts || new Date())), body));
  }

  showSummary(run) {
    if (!run?.salida) return;
    const node = el(
      "article",
      { class: "summary-card" },
      el("h3", {}, "Resumen ejecutivo"),
      el("pre", {}, run.salida),
      safeUrl(run.trace_url)
        ? el(
            "a",
            { href: safeUrl(run.trace_url), target: "_blank", rel: "noopener noreferrer", referrerpolicy: "no-referrer" },
            "Abrir traza en Langfuse",
          )
        : null,
    );
    this.logEl.append(node);
    node.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // ------------------------------------------------------------ aprobaciones
  addApproval(ev) {
    if (ev.politica !== "esperar") {
      this.addNote(ev.ts, "✋", [this.name(ev.agent_id), ` pide aprobación para ${ev.tool} (se aprueba automáticamente en esta corrida).`]);
      return;
    }
    const decide = async (ok, row) => {
      row.querySelectorAll("button").forEach((b) => (b.disabled = true));
      try {
        await this.onApprove(ev.aprobacion_id, ok);
      } catch (e) {
        row.querySelector(".err").textContent = e.message;
        row.querySelectorAll("button").forEach((b) => (b.disabled = false));
      }
    };
    const row = el(
      "div",
      { class: "approval", "data-id": ev.aprobacion_id },
      el(
        "p",
        {},
        this.name(ev.agent_id),
        ` pide aprobación para `,
        el("strong", {}, ev.tool),
        el(
          "span",
          { class: "args" },
          ` (${Object.entries(ev.entrada || {})
            .map(([k, v]) => `${k.replaceAll("_", " ")}: ${v}`)
            .join(", ")})`,
        ),
      ),
      el("button", { class: "approve", onclick: () => decide(true, row) }, "Aprobar"),
      el("button", { class: "reject", onclick: () => decide(false, row) }, "Rechazar"),
      el("span", { class: "err", role: "alert" }),
    );
    this.approvalsEl.append(row);
    this.approvalsEl.hidden = false;
  }

  removeApproval(id) {
    this.approvalsEl.querySelector(`[data-id="${id}"]`)?.remove();
    this.approvalsEl.hidden = !this.approvalsEl.children.length;
  }

  // ------------------------------------------------------------ tablero
  applyUsage(usoPorAgente) {
    for (const s of this.stats.values()) {
      s.tokens = 0;
      s.costo = 0;
    }
    for (const [id, u] of Object.entries(usoPorAgente || {})) {
      const dep = this.who(id).depId || "gerencia";
      const s = this.stats.get(dep);
      if (!s) continue;
      s.tokens +=
        (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_tokens || 0) + (u.cache_creation_tokens || 0);
      s.costo += u.cost_usd || 0;
    }
    this.renderBoard();
  }

  renderBoard() {
    const rows = [["gerencia", "Gerencia", "#D4A373"], ...this.org.departamentos.map((d) => [d.id, d.nombre, d.color])];
    let tot = { tareas: 0, tools: 0, tokens: 0, costo: 0 };
    const body = rows.map(([id, nombre, color]) => {
      const s = this.stats.get(id);
      tot = { tareas: tot.tareas + s.tareas, tools: tot.tools + s.tools, tokens: tot.tokens + s.tokens, costo: tot.costo + s.costo };
      return el(
        "tr",
        {},
        el("th", { scope: "row" }, el("span", { class: "dot", color }), nombre),
        el("td", {}, num(s.tareas)),
        el("td", {}, num(s.tools)),
        el("td", {}, s.tokens ? num(s.tokens) : "–"),
        el("td", {}, s.costo ? money(s.costo) : "–"),
      );
    });
    this.boardEl.replaceChildren(
      el(
        "table",
        {},
        el("thead", {}, el("tr", {}, ...["Equipo", "Tareas", "Herram.", "Tokens", "Costo US$"].map((h) => el("th", { scope: "col" }, h)))),
        el("tbody", {}, body),
        el(
          "tfoot",
          {},
          el(
            "tr",
            {},
            el("th", { scope: "row" }, "Total"),
            el("td", {}, num(tot.tareas)),
            el("td", {}, num(tot.tools)),
            el("td", {}, tot.tokens ? num(tot.tokens) : "–"),
            el("td", {}, tot.costo ? money(tot.costo) : "–"),
          ),
        ),
      ),
      el("p", { class: "hint" }, "Tokens y costo se completan al terminar la corrida. En ensayos (sin modelo) son simulados."),
    );
  }
}

export { el, fmtTime };
