// Inicio y departamentos: cada función de la plataforma se presenta como un producto con su
// equipo de agentes. Al entrar, la oficina isométrica muestra solo a ese equipo, y lo que
// pasa en el chat (derivar, usar herramientas, esperar aprobación) se ve en la escena.
//
// La oficina y los personajes vienen de la oficina virtual (ui/static). La ruta relativa
// funciona servida por FastAPI (/app -> /oficina) y en GitHub Pages (app/ -> oficina/).
import { Office } from "../../oficina/js/office.js";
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

// ------------------------------------------------------------------ retrato del equipo
/** Los agentes del departamento de pie, con los mismos personajes de la oficina. */
function retrato(el, team, color) {
  const canvas = el("canvas", { class: "team-portrait", "aria-hidden": "true" });
  const pintar = () => {
    const box = canvas.getBoundingClientRect();
    if (!box.width) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    const c = canvas.getContext("2d");
    c.scale(dpr, dpr);
    c.imageSmoothingEnabled = false;
    const px = Math.min(4, box.height / 30);
    const paso = Math.min(px * 17, (box.width - 24) / Math.max(team.length, 1));
    const x0 = box.width / 2 - (paso * (team.length - 1)) / 2;
    const piso = box.height - px * 3;
    c.fillStyle = "rgba(255,255,255,0.05)";
    c.fillRect(0, piso + px * 0.6, box.width, 1);
    team.forEach((a, i) => {
      const look = makeLook({ id: a.id, nivel: a.tipo === "orquestador" ? "general" : "departamento" }, a.color || color);
      drawPerson(c, Math.round(x0 + paso * i), Math.round(piso), look, { px });
    });
  };
  new ResizeObserver(pintar).observe(canvas);
  return canvas;
}

// ------------------------------------------------------------------ inicio
function saludo() {
  const h = Number(new Intl.DateTimeFormat("es-PE", { hour: "numeric", hour12: false, timeZone: "America/Lima" }).format(new Date()));
  return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
}

export function renderInicio(ctx) {
  const { el, $, state } = ctx;
  const nombre = state.me.nombre.split(/\s+/)[0];
  const tarjetas = deptosVisibles(state).map((d) => tarjeta(ctx, d));
  $("#main").replaceChildren(
    el(
      "div",
      { class: "inicio" },
      el("header", { class: "inicio-head" }, el("h1", {}, `${saludo()}, ${nombre}`), el("p", {}, "Toda la empresa trabajando, y abajo cada departamento con su equipo.")),
      empresa(ctx),
      el("div", { class: "deptos" }, tarjetas),
    ),
  );
}

/** Vista total: la oficina completa, con todos los equipos conectados a Lucía. */
function empresa(ctx) {
  const { el, api, state } = ctx;
  const canvas = el("canvas", { "aria-label": "Oficina de ISEG con todos los equipos de agentes" });
  const leyenda = el(
    "ul",
    { class: "empresa-leyenda" },
    deptosVisibles(state)
      .filter((d) => !d.href)
      .map((d) => {
        const team = equipo(state, d);
        return el("li", {}, el("a", { href: `#/depto/${d.id}`, color: team[0]?.color }, el("span", { class: "dot" }), d.nombre, el("small", {}, team.length === 1 ? team[0].personaje : `${team.length} agentes`)));
      }),
  );
  queueMicrotask(async () => {
    try {
      orgCache ||= await api("/org");
      if (!(await enPagina(canvas))) return;
      state.scene = new Office(canvas, orgCache);
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) state.scene.timeScale = 0.4;
    } catch {
      /* sin oficina: queda la leyenda */
    }
  });
  return el(
    "section",
    { class: "empresa", "aria-label": "Toda la empresa" },
    el("div", { class: "scene" }, canvas),
    el(
      "div",
      { class: "empresa-side" },
      el("h2", {}, "Toda la empresa"),
      el("p", { class: "faint" }, "Lucía recibe cada pedido y lo deriva al equipo que corresponde. Cuando un agente termina, vuelve a reportarle."),
      leyenda,
    ),
  );
}

function tarjeta(ctx, d) {
  const { el, state } = ctx;
  const team = equipo(state, d);
  const color = team[0]?.color || "#A3D4CC";
  const stats = el("div", { class: "card-stats", "aria-live": "polite" });
  const quienes =
    d.id === "oficina"
      ? "Todos los equipos"
      : team.length === 1
        ? `${team[0].personaje}, ${team[0].rol}`
        : `${team.length} analistas: ${team.map((a) => a.grupo_nombre).join(", ")}`;
  const portrait = d.id === "oficina" ? state.agents.filter((a) => a.tipo !== "control").concat(state.agents.filter((a) => a.tipo === "control").slice(0, 2)) : team;
  const card = el(
    "a",
    { class: `depto depto-${d.id}`, href: d.href || `#/depto/${d.id}`, color },
    el("div", { class: "depto-stage" }, retrato(el, portrait, color)),
    el("div", { class: "depto-body" }, el("h2", {}, d.nombre), el("p", { class: "depto-team" }, quienes), el("p", { class: "depto-lema" }, d.lema), stats),
  );
  if (!d.href) {
    indicadores(ctx, d)
      .then((datos) => stats.replaceChildren(...datos.slice(0, 2).map((x) => el("span", { class: `chip-stat${x.alerta ? " alerta" : ""}` }, el("strong", {}, x.valor), ` ${x.texto}`))))
      .catch(() => {});
  }
  return card;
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
