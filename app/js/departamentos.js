// Inicio y departamentos: cada función de la plataforma se presenta como un producto con su
// equipo de agentes. Al entrar, la oficina isométrica muestra solo a ese equipo, y lo que
// pasa en el chat (derivar, usar herramientas, esperar aprobación) se ve en la escena.
//
// La oficina y los personajes vienen de la oficina virtual (ui/static). La ruta relativa
// funciona servida por FastAPI (/app -> /oficina) y en GitHub Pages (app/ -> oficina/).
import { Office } from "../../oficina/js/office.js";
import { vozDisponible } from "./voz.js";
import { drawPerson, makeLook } from "../../oficina/js/sprites.js";

export const DEPTOS = [
  {
    id: "control",
    nombre: "Control de gestión",
    lema: "Un analista por área te entrevista, arma el proceso y lo deja en BPMN para revisar y editar.",
    tipo: "control",
  },
  {
    id: "coordinacion",
    nombre: "Coordinación",
    lema: "Lucía conecta a todos los equipos: deriva tu pedido, responde cómo se hace algo en ISEG y agenda reuniones con tu cuenta Microsoft.",
    tipo: "orquestador",
  },
  {
    id: "diseno",
    nombre: "Diseño de tableros",
    lema: "Valeria arma el tablero con la plantilla ISEG a partir de tu planilla, o lo maqueta con datos de ejemplo.",
    tipo: "diseno",
  },
  {
    id: "admin",
    nombre: "Administración",
    lema: "Fernando revisa usuarios, accesos, uso y auditoría de la plataforma.",
    tipo: "admin",
  },
  {
    id: "oficina",
    nombre: "Oficina virtual",
    lema: "Simula un día de trabajo y mira cómo se coordinan todos los equipos.",
    href: "../oficina/",
    soloAdmin: true,
  },
];

const TIPO_A_DEPTO = Object.fromEntries(DEPTOS.filter((d) => d.tipo).map((d) => [d.tipo, d.id]));
export const deptoDe = (agent) => TIPO_A_DEPTO[agent?.tipo];

function equipo(state, depto) {
  return state.agents.filter((a) => a.tipo === depto.tipo);
}

export function deptosVisibles(state) {
  return DEPTOS.filter((d) => (d.soloAdmin ? state.me.rol === "admin" : equipo(state, d).length > 0));
}

// ------------------------------------------------------------------ indicadores
const n = (v) => Number(v || 0).toLocaleString("es-PE");

/** Indicadores reales de cada departamento: [{valor, texto, alerta?}]. */
async function indicadores(ctx, depto) {
  const { api } = ctx;
  if (depto.id === "control") {
    const areas = await api("/procesos/mapa");
    const procesos = areas.flatMap((a) => a.procesos);
    const cuenta = (e) => procesos.filter((p) => p.estado === e).length;
    return [
      { valor: n(procesos.length), texto: procesos.length === 1 ? "proceso documentado" : "procesos documentados" },
      { valor: n(cuenta("revision")), texto: "en revisión", alerta: cuenta("revision") > 0 },
      { valor: n(cuenta("aprobado")), texto: cuenta("aprobado") === 1 ? "aprobado" : "aprobados" },
    ];
  }
  if (depto.id === "diseno") {
    const lista = await api("/disenos");
    const generados = lista.filter((d) => d.estado === "generado").length;
    return [
      { valor: n(lista.length), texto: lista.length === 1 ? "tablero en curso" : "tableros en curso" },
      { valor: n(generados), texto: generados === 1 ? "generado" : "generados" },
      { valor: n(lista.filter((d) => d.planilla).length), texto: "con planilla subida" },
    ];
  }
  if (depto.id === "coordinacion") {
    const [mias, ms] = await Promise.all([api("/approvals/mias").catch(() => []), api("/auth/microsoft").catch(() => ({}))]);
    return [
      { valor: n(mias.length), texto: mias.length === 1 ? "acción por aprobar" : "acciones por aprobar", alerta: mias.length > 0 },
      { valor: ms.conectada ? "Conectada" : "Sin conectar", texto: "tu cuenta Microsoft", alerta: !ms.conectada },
    ];
  }
  if (depto.id === "admin") {
    const [uso, usuarios] = await Promise.all([api("/admin/uso?dias=30"), api("/admin/usuarios")]);
    const corridas = uso.por_agente.reduce((s, r) => s + Number(r.corridas || 0), 0);
    return [
      { valor: n(usuarios.filter((u) => u.activo).length), texto: "usuarios activos" },
      { valor: n(corridas), texto: "conversaciones en 30 días" },
    ];
  }
  return [];
}

function statsList(el, datos) {
  return el(
    "dl",
    { class: "dept-stats" },
    datos.map((d) => el("div", { class: `stat${d.alerta ? " alerta" : ""}` }, el("dt", {}, d.texto), el("dd", {}, d.valor))),
  );
}

// ------------------------------------------------------------------ avatares
/** Avatar pixel-art (cabeza y hombros) con el mismo personaje de la oficina. */
function avatar(el, a) {
  const c = el("canvas", { class: "avatar", width: 56, height: 56, title: `${a.personaje}, ${a.tipo === "control" ? a.grupo_nombre : a.rol}`, role: "img", "aria-label": a.personaje });
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#2a2a2a";
  g.fillRect(0, 0, 56, 56);
  const look = makeLook({ id: a.id, nivel: a.tipo === "orquestador" ? "general" : "departamento" }, a.color || "#A3D4CC");
  drawPerson(g, 28, 86, look, { px: 4 }); // pies fuera del cuadro: queda el retrato
  return c;
}

function avatares(el, team, max = 5) {
  const extra = team.length - max;
  return el("div", { class: "avatares" }, team.slice(0, max).map((a) => avatar(el, a)), extra > 0 ? el("span", { class: "avatar mas" }, `+${extra}`) : null);
}

// ------------------------------------------------------------------ inicio
const ICONO = { control: "procesos", coordinacion: "coordinacion", diseno: "tableros", admin: "auditoria", oficina: "oficina" };
const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function saludo() {
  const h = Number(new Intl.DateTimeFormat("es-PE", { hour: "numeric", hour12: false, timeZone: "America/Lima" }).format(new Date()));
  return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
}

function hace(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

/** Inicio tipo centro de operaciones: la empresa en vivo, lo que te toca y cada departamento. */
export async function renderInicio(ctx) {
  const { el, $, state, api } = ctx;
  const nombre = state.me.nombre.split(/\s+/)[0];
  const fecha = new Intl.DateTimeFormat("es-PE", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Lima" }).format(new Date());
  const lucia = state.agents.find((a) => a.tipo === "orquestador");

  const pedir = lucia ? pedirBar(ctx, lucia) : null;
  const grid = el("div", { class: "bento", "aria-busy": "true" });
  $("#main").replaceChildren(
    el(
      "div",
      { class: "inicio" },
      el("header", { class: "inicio-head" }, el("div", {}, el("p", { class: "inicio-fecha" }, fecha[0].toUpperCase() + fecha.slice(1)), el("h1", {}, `${saludo()}, ${nombre}`)), pedir),
      grid,
    ),
  );

  let datos = null;
  try {
    datos = await api("/inicio");
  } catch {
    /* sin resumen: las tarjetas se muestran sin números */
  }
  if (!grid.isConnected) return;
  const visibles = deptosVisibles(state);
  const tiene = (id) => visibles.some((d) => d.id === id);
  grid.replaceChildren(
    ...[
      empresa(ctx, datos),
      pendientes(ctx, datos),
      actividadDias(ctx, datos),
      tiene("control") ? tileControl(ctx, datos) : null,
      tiene("coordinacion") ? tile(ctx, "coordinacion", datos?.por_aprobar ? { valor: datos.por_aprobar, texto: datos.por_aprobar === 1 ? "acción por aprobar" : "acciones por aprobar", alerta: true } : { valor: datos?.microsoft?.conectada ? "Conectada" : "Sin conectar", texto: "tu cuenta Microsoft" }) : null,
      tiene("diseno") ? tile(ctx, "diseno", datos?.disenos ? { valor: datos.disenos.total, texto: datos.disenos.total === 1 ? `tablero, ${datos.disenos.generados} generado` : `tableros, ${datos.disenos.generados} generados` } : null) : null,
      recientes(ctx, datos),
      tiene("admin") ? tile(ctx, "admin", null) : null,
      tiene("oficina") ? tile(ctx, "oficina", null) : null,
    ].filter(Boolean),
  );
  grid.removeAttribute("aria-busy");
  entrada(grid);
}

/** Un solo momento de movimiento: los bloques entran en orden y los números cuentan. */
function entrada(grid) {
  const M = window.Motion;
  if (!M || reduce()) return;
  M.animate(grid.querySelectorAll(".tile"), { opacity: [0, 1], transform: ["translateY(10px)", "none"] }, { duration: 0.45, delay: M.stagger(0.05), ease: [0.16, 1, 0.3, 1] });
  for (const n of grid.querySelectorAll("[data-cuenta]")) {
    const fin = Number(n.dataset.cuenta);
    if (!fin) continue;
    M.animate(0, fin, { duration: 0.9, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => (n.textContent = Math.round(v).toLocaleString("es-PE")) });
  }
}

const numero = (el, v, cls = "kpi") => (typeof v === "number" ? el("span", { class: cls, "data-cuenta": v }, v.toLocaleString("es-PE")) : el("span", { class: `${cls} kpi-texto` }, v));

function pedirBar(ctx, lucia) {
  const { el, state } = ctx;
  const input = el("input", { type: "text", placeholder: "Pídele algo a Lucía, o toca el micrófono y háblale", "aria-label": `Pídele algo a ${lucia.personaje}`, maxlength: 2000 });
  const ir = (t, porVoz = false) => {
    state.pedidoInicial = t; // renderAgent lo envía al abrir el chat
    state.pedidoPorVoz = porVoz;
    location.hash = `#/agente/${lucia.id}`;
  };
  const mic = vozDisponible() ? micInicio(ctx, input, lucia, (t) => ir(t, true)) : null;
  const form = el("form", { class: "pedir", role: "search" }, avatar(el, lucia), input, mic, el("button", { class: "btn primary", type: "submit" }, "Pedir"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = input.value.trim();
    if (!t) return input.focus();
    ir(t);
  });
  return form;
}

/** Micrófono del inicio: dictas el pedido y se abre el chat de Lucía en conversación por voz. */
function micInicio(ctx, input, lucia, listo) {
  const { el, svgMic } = ctx;
  const nombre = lucia.personaje.split(" ")[0];
  const boton = el("button", { class: "mic mic-sm", type: "button", "data-modo": "inactivo", "aria-pressed": "false", "aria-label": `Hablarle a ${nombre}`, title: `Hablarle a ${nombre}` }, el("span", { class: "mic-ring", "aria-hidden": "true" }), svgMic());
  let rec = null;
  boton.addEventListener("click", () => {
    if (rec) return rec.stop();
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    rec = new R();
    rec.lang = "es-PE";
    rec.interimResults = true;
    let final = "";
    const placeholder = input.placeholder;
    rec.onstart = () => {
      boton.dataset.modo = "escuchando";
      boton.setAttribute("aria-pressed", "true");
      input.placeholder = "Te escucho…";
    };
    rec.onresult = (e) => {
      let parcial = "";
      for (const r of e.results) (r.isFinal ? (final += r[0].transcript) : (parcial += r[0].transcript));
      input.value = (final + parcial).trim();
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") input.placeholder = "Activa el micrófono en el candado de la barra de direcciones.";
    };
    rec.onend = () => {
      rec = null;
      boton.dataset.modo = "inactivo";
      boton.setAttribute("aria-pressed", "false");
      if (input.placeholder === "Te escucho…") input.placeholder = placeholder;
      const t = final.trim();
      if (t) listo(t);
    };
    rec.start();
  });
  return boton;
}

function empresa(ctx, datos) {
  const { el, api, state } = ctx;
  const canvas = el("canvas", { "aria-label": "Oficina de ISEG con todos los equipos de agentes trabajando" });
  queueMicrotask(async () => {
    try {
      orgCache ||= await api("/org");
      if (!(await enPagina(canvas))) return;
      state.scene = new Office(canvas, orgCache);
      if (reduce()) state.scene.timeScale = 0.4;
    } catch {
      /* sin oficina: queda la leyenda */
    }
  });
  const equipos = deptosVisibles(state).filter((d) => !d.href);
  return el(
    "section",
    { class: "tile tile-empresa", "aria-label": "Toda la empresa" },
    el("div", { class: "scene" }, canvas),
    el("div", { class: "empresa-top" }, el("h2", {}, "Toda la empresa"), el("p", {}, "Lucía recibe cada pedido, lo deriva al equipo que corresponde y recibe su reporte.")),
    el(
      "nav",
      { class: "empresa-equipos", "aria-label": "Entrar a un departamento" },
      equipos.map((d) => {
        const team = equipo(state, d);
        return el("a", { href: `#/depto/${d.id}`, color: team[0]?.color }, el("span", { class: "dot" }), d.nombre, el("small", {}, team.length));
      }),
    ),
  );
}

function pendientes(ctx, datos) {
  const { el } = ctx;
  const items = [];
  if (datos?.por_aprobar) items.push(el("li", {}, el("a", { href: "#/agente/orquestador" }, el("strong", {}, datos.por_aprobar), datos.por_aprobar === 1 ? " acción espera tu aprobación" : " acciones esperan tu aprobación")));
  for (const p of datos?.en_revision || []) items.push(el("li", {}, el("a", { href: `#/procesos/${p.proceso_id}` }, el("span", { class: "pend-tag" }, "En revisión"), p.nombre)));
  if (datos?.microsoft?.disponible && !datos.microsoft.conectada) {
    items.push(el("li", {}, el("button", { type: "button", class: "linkish", onclick: () => document.getElementById("ms-account").click() }, "Conecta tu cuenta Microsoft para agendar y enviar correos")));
  }
  return el(
    "section",
    { class: "tile tile-pend", "aria-label": "Tus pendientes" },
    el("header", { class: "tile-head" }, el("img", { src: "iconos/aprobar.svg", alt: "", class: "ico" }), el("h2", {}, "Lo que te toca")),
    items.length ? el("ul", { class: "pend-list" }, items) : el("p", { class: "vacio" }, "Estás al día. No hay nada esperando por ti."),
  );
}

function actividadDias(ctx, datos) {
  const { el } = ctx;
  const serie = datos?.por_dia || [];
  const total = serie.reduce((s, d) => s + Number(d.n), 0);
  const canvas = el("canvas", { role: "img", "aria-label": `Conversaciones por día en las últimas dos semanas: ${total} en total` });
  queueMicrotask(async () => {
    if (!window.Chart || !serie.length || !(await enPagina(canvas))) return;
    const g = canvas.getContext("2d");
    const grad = g.createLinearGradient(0, 0, 0, canvas.clientHeight || 90);
    grad.addColorStop(0, "rgba(43, 214, 197, 0.32)");
    grad.addColorStop(1, "rgba(43, 214, 197, 0)");
    const dias = serie.map((d) => new Intl.DateTimeFormat("es-PE", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(d.dia)));
    new window.Chart(canvas, {
      type: "line",
      data: { labels: dias, datasets: [{ data: serie.map((d) => d.n), borderColor: "#2BD6C5", backgroundColor: grad, fill: true, tension: 0.35, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4 }] },
      options: {
        maintainAspectRatio: false,
        animation: reduce() ? false : { duration: 700 },
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (c) => `${c.parsed.y} ${c.parsed.y === 1 ? "conversación" : "conversaciones"}` } } },
        scales: { x: { display: false }, y: { display: false, beginAtZero: true } },
      },
    });
  });
  const hoy = Number(serie.at(-1)?.n || 0);
  return el(
    "section",
    { class: "tile tile-dias", "aria-label": "Actividad de las últimas dos semanas" },
    el("header", { class: "tile-head" }, el("img", { src: "iconos/fecha.svg", alt: "", class: "ico" }), el("h2", {}, datos?.alcance === "plataforma" ? "Actividad de la plataforma" : "Tu actividad")),
    el("div", { class: "kpi-row" }, numero(el, total), el("span", { class: "kpi-label" }, `conversaciones en 14 días${hoy ? `, ${hoy} hoy` : ""}`)),
    el("div", { class: "spark" }, canvas),
  );
}

function tileControl(ctx, datos) {
  const { el, state } = ctx;
  const d = DEPTOS.find((x) => x.id === "control");
  const team = equipo(state, d);
  const areas = datos?.por_area || [];
  const total = areas.reduce((s, a) => s + a.borrador + a.revision + a.aprobado, 0);
  const rev = areas.reduce((s, a) => s + a.revision, 0);
  const canvas = el("canvas", { role: "img", "aria-label": `Procesos por área: ${areas.map((a) => `${a.nombre} ${a.borrador + a.revision + a.aprobado}`).join(", ")}` });
  queueMicrotask(async () => {
    if (!window.Chart || !areas.length || !(await enPagina(canvas))) return;
    const serie = (k, color, label) => ({ label, data: areas.map((a) => a[k]), backgroundColor: color, borderRadius: 4, borderSkipped: false, barThickness: 12 });
    new window.Chart(canvas, {
      type: "bar",
      data: { labels: areas.map((a) => a.nombre), datasets: [serie("aprobado", "#A3D4CC", "Aprobados"), serie("revision", "#2BD6C5", "En revisión"), serie("borrador", "#454545", "Borrador")] },
      options: {
        indexAxis: "y",
        maintainAspectRatio: false,
        animation: reduce() ? false : { duration: 700 },
        plugins: { legend: { position: "bottom", align: "start", labels: { color: "#BFBFBF", boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 2, font: { size: 12 } } }, tooltip: { mode: "index" } },
        scales: {
          x: { stacked: true, display: false, beginAtZero: true },
          y: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { color: "#E8E8E8", font: { size: 12.5 } } },
        },
        onClick: (_e, els) => {
          if (els[0]) location.hash = `#/agente/${areas[els[0].index].agente_id}`;
        },
      },
    });
  });
  return el(
    "a",
    { class: "tile tile-depto tile-control", href: "#/depto/control", color: team[0]?.color },
    headDepto(el, d),
    el("p", { class: "tile-lema" }, d.lema),
    el("div", { class: "kpi-row" }, numero(el, total), el("span", { class: "kpi-label" }, `procesos en ${areas.length} áreas`), rev ? el("span", { class: "badge" }, `${rev} en revisión`) : null),
    el("div", { class: "bars" }, canvas),
    el("footer", { class: "tile-foot" }, avatares(el, team), el("span", { class: "entrar" }, "Entrar")),
  );
}

function headDepto(el, d) {
  return el("header", { class: "tile-head" }, el("img", { src: `iconos/${ICONO[d.id]}.svg`, alt: "", class: "ico" }), el("h2", {}, d.nombre));
}

function tile(ctx, id, kpi) {
  const { el, state } = ctx;
  const d = DEPTOS.find((x) => x.id === id);
  const team = id === "oficina" ? state.agents : equipo(state, d);
  const quien = id === "oficina" ? `${state.agents.length} agentes` : team.map((a) => a.personaje).join(", ");
  return el(
    "a",
    { class: `tile tile-depto tile-${id}`, href: d.href || `#/depto/${id}`, color: team[0]?.color },
    headDepto(el, d),
    el("p", { class: "tile-lema" }, d.lema),
    kpi ? el("div", { class: "kpi-row" }, numero(el, kpi.valor, kpi.alerta ? "kpi alerta" : "kpi"), el("span", { class: "kpi-label" }, kpi.texto)) : null,
    el("footer", { class: "tile-foot" }, avatares(el, team, 4), el("span", { class: "quien" }, quien), el("span", { class: "entrar" }, id === "oficina" ? "Abrir" : "Entrar")),
  );
}

function recientes(ctx, datos) {
  const { el, state } = ctx;
  const lista = datos?.actividad || [];
  const nombre = (id) => state.agents.find((a) => a.id === id) || { personaje: id, color: "#648C88" };
  return el(
    "section",
    { class: "tile tile-recientes", "aria-label": "Conversaciones recientes" },
    el("header", { class: "tile-head" }, el("img", { src: "iconos/personal.svg", alt: "", class: "ico" }), el("h2", {}, "Conversaciones recientes")),
    lista.length
      ? el(
          "ol",
          { class: "feed" },
          lista.map((r) => {
            const a = nombre(r.agent_id);
            return el(
              "li",
              {},
              el(
                "a",
                { href: `#/agente/${r.agent_id}`, color: a.color },
                el("span", { class: "dot" }),
                el("span", { class: "feed-who" }, a.tipo === "control" ? `${a.grupo_nombre}` : a.personaje, datos.alcance === "plataforma" && r.usuario ? el("small", {}, ` con ${r.usuario.split("@")[0]}`) : null),
                el("span", { class: "feed-what" }, r.entrada || "(sin mensaje)"),
                el("time", { datetime: r.started_at }, r.estado === "en_curso" ? "en curso" : hace(r.started_at)),
              ),
            );
          }),
        )
      : el("p", { class: "vacio" }, "Todavía no hay conversaciones. Pídele algo a Lucía arriba para empezar."),
  );
}

// ------------------------------------------------------------------ escena del departamento
let orgCache = null;

/** /org recortado al equipo del departamento. Lucía queda en el escritorio de gerencia:
 * es quien recibe los reportes de todos. Coordinación muestra la oficina completa. */
function orgDe(org, deptoId) {
  if (deptoId === "coordinacion") return org;
  const keep = (dep) => (deptoId === "control" ? !["diseno", "admin"].includes(dep.id) : dep.id === deptoId);
  return { ...org, departamentos: org.departamentos.filter(keep) };
}

const BANDA_KEY = "iseg_banda_oculta";

/** Espera a que el canvas esté en la página (la banda se arma antes de insertarse). */
async function enPagina(canvas, frames = 120) {
  for (let i = 0; i < frames && !canvas.isConnected; i++) await new Promise(requestAnimationFrame);
  return canvas.isConnected;
}

/** Banda superior del departamento: la oficina viva y sus indicadores. */
export async function bandaDepto(ctx, deptoId, { foco } = {}) {
  const { el, api, state } = ctx;
  const depto = DEPTOS.find((d) => d.id === deptoId);
  const canvas = el("canvas", { "aria-label": `Oficina de ${depto.nombre}: los agentes trabajando` });
  const scene = el("div", { class: "scene" }, canvas);
  const stats = el("div", { class: "dept-side" }, el("p", { class: "faint" }, "Cargando…"));
  const oculta = localStorage.getItem(BANDA_KEY) === "1";
  const toggle = el("button", { class: "btn small quiet banda-toggle", type: "button", "aria-expanded": String(!oculta) }, oculta ? "Ver la oficina" : "Ocultar la oficina");
  const banda = el("section", { class: `banda${oculta ? " oculta" : ""}${foco ? " compacta" : ""}`, "aria-label": `Equipo de ${depto.nombre}` }, scene, stats);
  toggle.addEventListener("click", () => {
    const ahora = !banda.classList.toggle("oculta");
    localStorage.setItem(BANDA_KEY, ahora ? "0" : "1");
    toggle.textContent = ahora ? "Ocultar la oficina" : "Ver la oficina";
    toggle.setAttribute("aria-expanded", String(ahora));
  });

  queueMicrotask(async () => {
    try {
      orgCache ||= await api("/org");
      if (!(await enPagina(canvas))) return;
      state.scene = new Office(canvas, orgDe(orgCache, deptoId));
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) state.scene.timeScale = 0.4;
    } catch {
      scene.replaceChildren(el("p", { class: "faint scene-off" }, "No se pudo cargar la oficina."));
    }
  });
  indicadores(ctx, depto)
    .then((datos) => {
      const team = equipo(state, depto);
      stats.replaceChildren(
        ...[
          statsList(el, datos),
          team.length > 1
          ? el(
              "div",
              { class: "dept-team" },
              team.map((a) => el("a", { class: `team-link${a.id === foco ? " active" : ""}`, href: `#/agente/${a.id}`, color: a.color }, el("span", { class: "dot" }), a.grupo_nombre)),
            )
          : null,
        ].filter(Boolean),
      );
    })
    .catch((e) => stats.replaceChildren(el("p", { class: "faint" }, e.message)));
  return { banda, toggle };
}

// ------------------------------------------------------------------ página de departamento
/** Control de gestión: oficina + áreas. Los demás departamentos abren el chat de su agente. */
export async function renderDepto(ctx, deptoId, renderAgent) {
  const { el, $, state, api } = ctx;
  const depto = DEPTOS.find((d) => d.id === deptoId);
  const team = depto ? equipo(state, depto) : [];
  if (!depto || !team.length) {
    location.hash = "#/inicio";
    return;
  }
  if (depto.id !== "control") return renderAgent(team[0].id);

  const { banda, toggle } = await bandaDepto(ctx, deptoId);
  const grid = el("div", { class: "areas" });
  $("#main").replaceChildren(
    el(
      "header",
      { class: "page-head" },
      el("div", {}, el("h1", {}, depto.nombre), el("p", {}, "Elige el área con la que vas a trabajar.")),
      el("div", { class: "spacer" }),
      toggle,
      el("a", { class: "btn small", href: "#/procesos" }, "Mapa de procesos"),
    ),
    banda,
    grid,
  );
  let porArea = {};
  try {
    porArea = Object.fromEntries((await api("/procesos/mapa")).map((a) => [a.agente_id, a.procesos]));
  } catch {
    /* las tarjetas se muestran sin números */
  }
  grid.replaceChildren(
    ...team.map((a) => {
      const ps = porArea[a.id] || [];
      const rev = ps.filter((p) => p.estado === "revision").length;
      const detalle = ps.length ? `${ps.length} ${ps.length === 1 ? "proceso" : "procesos"}${rev ? `, ${rev} en revisión` : ""}` : "Sin procesos todavía";
      return el(
        "a",
        { class: "area-card", href: `#/agente/${a.id}`, color: a.color },
        el("span", { class: "dot" }),
        el("span", { class: "area-name" }, a.grupo_nombre),
        el("span", { class: "area-who" }, a.personaje),
        el("span", { class: `area-count${rev ? " alerta" : ""}` }, detalle),
      );
    }),
  );
}
