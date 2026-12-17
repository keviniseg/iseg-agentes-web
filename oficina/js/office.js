// Motor de la oficina virtual: planta isométrica abierta generada desde /org.
// Cada agente trabaja en su escritorio; sin trabajo va por un café, al terminar camina a
// reportarle a la orquestadora, y el tablero de la pared sigue el avance de la corrida.
// Coordenadas: el piso es una grilla (gx hacia la derecha-abajo, gy hacia la izquierda-abajo)
// que se proyecta con iso(); todo lo que se mueve vive en esa grilla.

import { drawPerson, makeLook } from "./sprites.js";

const FONT = '"Suisse Intl", "Segoe UI", system-ui, sans-serif';
const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const HALF_W = 32; // media baldosa en x (pantalla)
const HALF_H = 16; // media baldosa en y
const WALL_H = 150;
const SPEED = 3.2; // baldosas por segundo
const PXS = 2.8; // tamaño de un "píxel" del personaje
const PERSON_TOP = 22 * PXS;

// ISEG One: grafito y carbón alrededor, aqua solo para lo activo y lo que pide a una persona.
const C = {
  bg: "#161616",
  floorA: "#7A6450",
  floorB: "#735E4B",
  plank: "rgba(38, 26, 16, 0.32)",
  slabL: "#4A3B2E",
  slabR: "#3E3127",
  wallL: "#C9D1D0",
  wallR: "#B8C2C1",
  wallTop: "#7E8A88",
  base: "#5C6463",
  glass: "#22302F",
  frame: "#5C6463",
  deskTop: "#E4E7E7",
  deskSide: "#B3B9B9",
  deskFront: "#A3A9A9",
  leg: "#6E7676",
  monitor: "#2A2E2F",
  monitorSide: "#1C1F20",
  chair: "#2C3133",
  ink: "#1A1A1A",
  white: "#FFFFFF",
  bubble: "#F2F2F2",
  aqua: "#2BD6C5",
  mint: "#A3D4CC",
  red: "#C62828",
};

// Lo que hace cada herramienta, como lo diría una persona.
const TOOL_LABEL = {
  listar_disenos: "Revisando tableros",
  iniciar_diseno: "Creando un tablero",
  ver_diseno: "Leyendo el requerimiento",
  guardar_requerimiento: "Guardando el requerimiento",
  generar_tablero: "Generando el tablero",
  proponer_tablero: "Proponiendo un tablero",
  crear_datos_ejemplo: "Creando datos de ejemplo",
  listar_procesos: "Revisando procesos",
  iniciar_proceso: "Creando un proceso",
  ver_proceso: "Leyendo el proceso",
  guardar_borrador_proceso: "Guardando el modelo",
  validar_proceso: "Validando el proceso",
  generar_bpmn: "Dibujando el BPMN",
  enviar_a_revision: "Enviando a revisión",
  leer_transcripcion: "Leyendo la reunión",
  consultar_procesos: "Buscando cómo se hace",
  buscar_personas: "Buscando a un colega",
  ver_disponibilidad: "Revisando agendas",
  agendar_reunion: "Agendando reunión de Teams",
  enviar_correo: "Enviando correo",
  enviar_mensaje_teams: "Escribiendo por Teams",
  consultar_agentes_disponibles: "Viendo quién está libre",
  consultar_uso: "Revisando el consumo",
  consultar_accesos: "Revisando accesos",
  consultar_auditoria: "Revisando la auditoría",
};

const iso = (gx, gy, z = 0) => ({ x: (gx - gy) * HALF_W, y: (gx + gy) * HALF_H - z });
const nearest = (list, v) => list.reduce((b, a) => (Math.abs(a - v) < Math.abs(b - v) ? a : b));
const firstName = (n) => String(n || "").split(" ")[0];

// ---------------------------------------------------------------- planta
function buildLayout(org) {
  const deps = org.departamentos;
  const admin = deps.find((d) => d.id === "admin");
  const seats = deps
    .filter((d) => d !== admin)
    .flatMap((d) => [d.orquestador, ...d.especialistas].map((a) => ({ agent: a, dep: d })));
  const rows = Math.max(1, Math.ceil(seats.length / 3));
  const W = 21;
  const D = 7 + rows * 4;
  const COLS = [4.5, 9.7, 14.9];
  // La persona se sienta detrás del escritorio, hacia la izquierda, para asomarse entre
  // los dos monitores; sale y entra por el costado izquierdo (exit).
  const desk = (agent, gx, gy, opts = {}) => {
    const w = opts.w ?? 2.4;
    const c = opts.c ?? 0.5;
    return {
      agent,
      gx,
      gy,
      w,
      d: opts.d ?? 1,
      c,
      kind: opts.kind ?? "area",
      plate: opts.plate,
      home: { x: gx + c, y: gy - 0.55 },
      exit: { x: gx - 0.45, y: gy - 0.55 },
    };
  };
  const desks = [desk(org.gerencia, 9.2, 2.2, { w: 3, d: 1.2, c: 0.9, kind: "manager", plate: "Orquestación" })];
  if (admin) desks.push(desk(admin.orquestador, 15.5, 2.2, { plate: admin.nombre }));
  for (let r = 0; r < rows; r++) {
    const inRow = seats.slice(r * 3, r * 3 + 3);
    const cols = inRow.length === 1 ? [1] : inRow.length === 2 ? [0, 2] : [0, 1, 2];
    inRow.forEach((s, i) => desks.push(desk(s.agent, COLS[cols[i]], 7 + r * 4, { plate: s.dep.nombre })));
  }
  return {
    W,
    D,
    desks,
    aisles: [4.4, ...Array.from({ length: rows }, (_, r) => 7 + r * 4 + 2.2)],
    corridors: [3.0, 8.3, 13.5, 18.4],
    coffeeSpots: [
      { x: 1.7, y: 1.2 },
      { x: 1.8, y: 2.5 },
      { x: 2.9, y: 1.8 },
    ],
    reportSpots: [
      { x: 10.2, y: 4.0 },
      { x: 11.2, y: 4.0 },
      { x: 9.2, y: 4.0 },
      { x: 12.2, y: 4.0 },
    ],
    board: { gx0: 2.6, gx1: 8.2, z0: 42, z1: 128 },
    sign: { gx0: 12.6, gx1: 17.6, z0: 98, z1: 126 },
    door: { gx0: 18.7, gx1: 20.1, h: 86 },
    decor: [
      { kind: "counter", gx: 0.1, gy: 0.5, w: 0.9, d: 2.7 },
      { kind: "cooler", gx: 0.2, gy: 3.5 },
      { kind: "plant", gx: 7.4, gy: 1.0 },
      { kind: "plant", gx: 20.4, gy: 1.1 },
      { kind: "plant", gx: 0.8, gy: D - 0.9 },
      { kind: "plant", gx: W - 0.8, gy: D - 0.9 },
      { kind: "printer", gx: 19.4, gy: 3.2 },
    ],
  };
}

// ---------------------------------------------------------------- personaje
class Person {
  constructor(agent, desk, color) {
    this.agent = agent;
    this.desk = desk;
    this.color = color;
    this.look = makeLook(agent, color);
    this.home = { ...desk.home };
    this.pos = { ...this.home };
    this.path = [];
    this.queue = [];
    this.waitLeft = 0;
    this.frameClock = 0;
    this.frame = 0;
    this.bubble = null; // {text, left, kind}
    this.temp = null; // estado pasajero {text, left|null, critical}
    this.base = null; // estado de fondo mientras trabaja
    this.thinking = false;
    this.sign = null; // texto del cartel de aprobación
    this.check = 0;
    this.cup = false;
    this.spot = null; // lugar reservado en el café o frente a la orquestadora
    this.idleIn = 5 + Math.random() * 20;
    this.screen = { x: 0, top: 0 };
  }

  get atHome() {
    return Math.hypot(this.pos.x - this.home.x, this.pos.y - this.home.y) < 0.02 && !this.path.length;
  }

  get walking() {
    return this.path.length > 0;
  }

  get status() {
    return this.temp?.text ?? this.base;
  }

  setTemp(text, seconds = null, critical = false) {
    this.temp = { text, left: seconds, critical };
  }

  enqueue(...actions) {
    this.queue.push(...actions);
  }

  update(dt, office) {
    if (dt <= 0) return; // replay en pausa: nada avanza, tampoco con movimiento reducido
    if (this.bubble && (this.bubble.left -= dt) <= 0) this.bubble = null;
    if (this.temp && this.temp.left != null && (this.temp.left -= dt) <= 0) this.temp = null;
    if (this.check > 0) this.check -= dt;

    if (this.path.length) {
      const target = this.path[0];
      const dx = target.x - this.pos.x;
      const dy = target.y - this.pos.y;
      const dist = Math.hypot(dx, dy);
      const step = REDUCED ? dist : SPEED * dt;
      if (dist <= step) {
        this.pos = { ...target };
        this.path.shift();
      } else {
        this.pos.x += (dx / dist) * step;
        this.pos.y += (dy / dist) * step;
      }
      this.frameClock += dt;
      if (this.frameClock > 0.16) {
        this.frameClock = 0;
        this.frame ^= 1;
      }
      return;
    }
    if (this.waitLeft > 0) {
      this.waitLeft -= dt;
      return;
    }
    const next = this.queue.shift();
    if (next) {
      if (next.type === "walk") this.path = office.route(this.pos, next.to);
      else if (next.type === "wait") this.waitLeft = next.seconds;
      else if (next.type === "say") this.say(next.text, next.seconds, next.kind);
      else if (next.type === "call") next.fn();
      return;
    }
    // Sin nada que hacer: de vez en cuando, un café.
    if (!REDUCED && dt > 0 && this.atHome && !this.thinking && !this.sign && this !== office.manager) {
      this.idleIn -= dt;
      if (this.idleIn <= 0) office.coffee(this);
    }
  }

  say(text, seconds = 4, kind = "speech") {
    this.bubble = { text, left: seconds, kind };
  }
}

// ---------------------------------------------------------------- oficina
export class Office {
  constructor(canvas, org) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.org = org;
    this.timeScale = 1;
    this.papers = [];
    this.pulse = 0;
    this.tasks = new Map(); // agent_id -> {estado, color, ini}
    this.colors = { [org.gerencia.id]: C.aqua };
    for (const d of org.departamentos) {
      this.colors[d.orquestador.id] = d.color;
      for (const s of d.especialistas) this.colors[s.id] = d.color;
    }
    this.layout = buildLayout(org);
    this.people = new Map();
    for (const desk of this.layout.desks) {
      this.people.set(desk.agent.id, new Person(desk.agent, desk, this.colors[desk.agent.id] || C.aqua));
    }
    this.manager = this.people.get(org.gerencia.id);
    const { W, D } = this.layout;
    this.bounds = { x0: -D * HALF_W - 24, x1: W * HALF_W + 24, y0: -WALL_H - 22, y1: (W + D) * HALF_H + 34 };
    this.last = performance.now();
    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement);
    requestAnimationFrame((t) => this.loop(t));
  }

  resize() {
    if (!this.canvas.parentElement) return;
    const box = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(box.width * dpr);
    this.canvas.height = Math.round(box.height * dpr);
    this.canvas.style.width = `${box.width}px`;
    this.canvas.style.height = `${box.height}px`;
    const b = this.bounds;
    const bw = b.x1 - b.x0;
    const bh = b.y1 - b.y0;
    const s = Math.min(box.width / bw, box.height / bh);
    this.view = {
      scale: s * dpr,
      ox: ((box.width - bw * s) / 2 - b.x0 * s) * dpr,
      oy: ((box.height - bh * s) / 2 - b.y0 * s) * dpr,
    };
  }

  // ------------------------------------------------------------ rutas por pasillos
  exitAt(pt) {
    const d = this.layout.desks.find((k) => Math.abs(k.home.x - pt.x) < 0.05 && Math.abs(k.home.y - pt.y) < 0.05);
    return d ? { ...d.exit } : null;
  }

  /** Camino en L por pasillos: nadie atraviesa escritorios ni muebles. */
  route(from, to) {
    const L = this.layout;
    const pts = [];
    let start = from;
    const out = this.exitAt(from);
    if (out) {
      pts.push(out);
      start = out;
    }
    const entry = this.exitAt(to);
    const goal = entry || to;
    const ay = nearest(L.aisles, start.y);
    const by = nearest(L.aisles, goal.y);
    pts.push({ x: start.x, y: ay });
    if (ay !== by) {
      const cx = nearest(L.corridors, start.x);
      pts.push({ x: cx, y: ay }, { x: cx, y: by });
    }
    pts.push({ x: goal.x, y: by }, goal);
    if (entry) pts.push({ ...to });
    return pts;
  }

  // ------------------------------------------------------------ eventos -> animación
  reset() {
    this.papers = [];
    this.tasks.clear();
    for (const s of [...this.layout.coffeeSpots, ...this.layout.reportSpots]) s.taken = null;
    for (const p of this.people.values()) {
      p.pos = { ...p.home };
      p.path = [];
      p.queue = [];
      p.waitLeft = 0;
      p.bubble = p.temp = p.base = p.sign = p.spot = null;
      p.thinking = p.cup = false;
      p.check = 0;
      p.idleIn = 5 + Math.random() * 20;
    }
  }

  person(id) {
    return this.people.get(id);
  }

  setTask(p, estado) {
    if (!p || p === this.manager) return;
    this.tasks.set(p.agent.id, { estado, color: p.color, ini: initials(p.agent.personaje) });
  }

  release(p) {
    if (p.spot) p.spot.taken = null;
    p.spot = null;
  }

  coffee(p) {
    p.idleIn = 16 + Math.random() * 28;
    const spot = this.layout.coffeeSpots.find((s) => !s.taken);
    if (!spot) return;
    spot.taken = p;
    p.spot = spot;
    p.enqueue(
      { type: "walk", to: spot },
      { type: "call", fn: () => ((p.cup = true), p.setTemp("Pausa de café")) },
      { type: "wait", seconds: 5 + Math.random() * 5 },
      { type: "call", fn: () => this.endCoffee(p) },
      { type: "walk", to: p.home },
    );
  }

  endCoffee(p) {
    p.cup = false;
    if (p.temp?.text === "Pausa de café") p.temp = null;
    this.release(p);
  }

  /** Si estaba en el café, vuelve a su escritorio de inmediato. */
  recall(p) {
    if (!p.cup && !(p.spot && this.layout.coffeeSpots.includes(p.spot))) return;
    // El tramo en curso termina en un punto de pasillo o en el café: cortarlo a la mitad
    // podría dejar a la persona en un lugar desde donde la ruta cruce muebles.
    p.queue = [];
    p.waitLeft = 0;
    this.endCoffee(p);
    p.enqueue({ type: "walk", to: p.home });
  }

  report(p) {
    const boss = this.manager;
    if (this.layout.reportSpots.some((s) => s.taken === p)) return; // ya va a reportar
    const spot = this.layout.reportSpots.find((s) => !s.taken);
    if (!boss || !spot) {
      p.setTemp("Listo", 2.5);
      return;
    }
    spot.taken = p;
    p.enqueue(
      { type: "call", fn: () => ((p.spot = spot), p.setTemp(`Reportando a ${firstName(boss.agent.personaje)}`)) },
      { type: "walk", to: spot },
      { type: "call", fn: () => ((p.temp = null), (p.check = 1.8)) },
      { type: "say", text: "Listo, te dejo el resultado.", seconds: 2.4 },
      { type: "wait", seconds: 2.4 },
      { type: "call", fn: () => this.release(p) },
      { type: "walk", to: p.home },
    );
  }

  apply(ev) {
    const who = this.person(ev.agent_id);
    switch (ev.tipo) {
      case "run_started":
        this.reset();
        break;
      case "agent_started":
        if (who) {
          this.recall(who);
          who.thinking = true;
          who.base = "Pensando";
          this.setTask(who, "doing");
          if (!who.atHome && !who.queue.length && !who.walking) who.enqueue({ type: "walk", to: who.home });
        }
        break;
      case "delegation":
        this.delegation(ev);
        break;
      case "tool_used":
        if (who) who.setTemp(TOOL_LABEL[ev.tool] || `Usando ${ev.tool}`, 5, !!ev.critica);
        break;
      case "message":
        this.message(ev);
        break;
      case "approval_wait":
        if (who) who.sign = `Esperando aprobación: ${TOOL_LABEL[ev.tool] || ev.tool}`;
        break;
      case "approval_decided":
        if (who) {
          who.sign = null;
          who.setTemp(ev.aprobada ? "Aprobada" : "Rechazada", 3, !ev.aprobada);
        }
        break;
      case "tool_denied":
        if (who) who.setTemp("Herramienta denegada", 3, true);
        break;
      case "done":
        if (who) {
          who.thinking = false;
          who.base = null;
          this.setTask(who, "done");
          if (who !== this.manager) this.report(who);
          else who.check = 1.8;
        }
        break;
      default:
        break;
    }
  }

  delegation(ev) {
    const from = this.person(ev.de);
    const to = this.person(ev.para);
    if (!to) return;
    this.setTask(to, "todo");
    this.recall(to);
    if (!from) return;
    const text = ev.resumen || "Nuevo encargo";
    if (from.walking || from.queue.length || from.spot) {
      // Ya va camino a otro lado: el encargo sale como documento (paralelismo real).
      from.say(text, 3.2);
      this.papers.push({ from: { ...from.pos }, to, t: 0, dur: 1.1 });
      to.setTemp("Encargo recibido", 2.4);
      return;
    }
    const spot = { x: to.desk.exit.x, y: to.desk.exit.y + 0.3 };
    from.enqueue(
      { type: "walk", to: spot },
      { type: "say", text, seconds: 3.2 },
      { type: "call", fn: () => to.setTemp("Encargo recibido", 2.4) },
      { type: "wait", seconds: 2.4 },
      { type: "walk", to: from.home },
    );
  }

  message(ev) {
    const from = this.person(ev.de);
    if (!from || !ev.para) return;
    const to = this.person(ev.para);
    if (ev.resumen) from.say(ev.resumen, 4.2, ev.ok === false ? "error" : "speech");
    if (to) this.papers.push({ from: { ...from.pos }, to, t: 0, dur: 0.9 });
  }

  // ------------------------------------------------------------ ciclo
  loop(now) {
    // Sacada de la página (cambio de vista en la app): se detiene y suelta el observador.
    if (!this.canvas.isConnected) {
      this.observer.disconnect();
      return;
    }
    const raw = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const dt = raw * this.timeScale;
    this.pulse += raw;
    for (const p of this.people.values()) p.update(dt, this);
    for (const paper of this.papers) paper.t += dt;
    this.papers = this.papers.filter((p) => p.t < p.dur);
    this.draw();
    requestAnimationFrame((t) => this.loop(t));
  }

  draw() {
    const { ctx } = this;
    const v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(v.scale, 0, 0, v.scale, v.ox, v.oy);
    ctx.imageSmoothingEnabled = false;
    this.bubbleRects = [];

    this.drawRoom();
    // Pintado por profundidad: lo más cercano a la cámara (gx + gy mayor) va encima.
    const items = [];
    for (const d of this.layout.desks) {
      items.push({ z: d.home.x + d.home.y - 0.05, f: () => this.drawChair(d) });
      items.push({ z: d.gx + d.w / 2 + d.gy + d.d / 2, f: () => this.drawDesk(d) });
    }
    for (const o of this.layout.decor) items.push({ z: o.gx + (o.w || 0.6) / 2 + o.gy + (o.d || 0.6) / 2, f: () => this.drawDecor(o) });
    for (const p of this.people.values()) items.push({ z: p.pos.x + p.pos.y, f: () => this.drawPersonAt(p) });
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.f();

    for (const d of this.layout.desks) this.drawPlate(d);
    for (const paper of this.papers) this.drawPaper(paper);
    const people = [...this.people.values()].sort((a, b) => a.pos.x + a.pos.y - (b.pos.x + b.pos.y));
    for (const p of people) this.drawLabels(p);
    for (const p of people) this.drawTop(p);
  }

  // ------------------------------------------------------------ ambiente
  drawRoom() {
    const { ctx } = this;
    const { W, D } = this.layout;
    const t = 0.28;
    // losa del piso (canto visible) y piso
    poly(ctx, [iso(0, D), iso(W, D), iso(W, D, -12), iso(0, D, -12)], C.slabL);
    poly(ctx, [iso(W, 0), iso(W, D), iso(W, D, -12), iso(W, 0, -12)], C.slabR);
    poly(ctx, [iso(0, 0), iso(W, 0), iso(W, D), iso(0, D)], C.floorA);
    // tablones a lo largo de gx, con uniones alternadas
    ctx.strokeStyle = C.plank;
    ctx.lineWidth = 1;
    for (let y = 0.5, row = 0; y < D; y += 0.5, row++) line(ctx, iso(0, y), iso(W, y));
    for (let y = 0, row = 0; y < D; y += 0.5, row++) {
      for (let x = (row % 2) * 1.3 + 1.1; x < W; x += 2.6) line(ctx, iso(x, y), iso(x, y + 0.5));
    }
    // luz de las ventanas sobre el piso
    for (let gy = 1.2; gy < D - 1; gy += 2.6) {
      poly(ctx, [iso(0.05, gy), iso(0.05, gy + 1.8), iso(5.4, gy + 3.2), iso(5.4, gy + 1.4)], "rgba(255, 246, 225, 0.07)");
    }

    // muros: izquierdo (gx = 0, con ventanales) y derecho (gy = 0)
    poly(ctx, [iso(0, 0), iso(0, D), iso(0, D, WALL_H), iso(0, 0, WALL_H)], C.wallL);
    poly(ctx, [iso(0, 0), iso(W, 0), iso(W, 0, WALL_H), iso(0, 0, WALL_H)], C.wallR);
    poly(ctx, [iso(0, 0), iso(0, D), iso(0, D, 9), iso(0, 0, 9)], C.base);
    poly(ctx, [iso(0, 0), iso(W, 0), iso(W, 0, 9), iso(0, 0, 9)], C.base);
    this.drawWindows();
    this.drawBoard();
    this.drawSign();
    this.drawDoor();
    // cantos de los muros
    poly(ctx, [iso(0, 0, WALL_H), iso(W, 0, WALL_H), iso(W, -t, WALL_H), iso(-t, -t, WALL_H)], C.wallTop);
    poly(ctx, [iso(0, 0, WALL_H), iso(0, D, WALL_H), iso(-t, D, WALL_H), iso(-t, -t, WALL_H)], C.wallTop);
    poly(ctx, [iso(W, 0), iso(W, -t), iso(W, -t, WALL_H), iso(W, 0, WALL_H)], C.wallTop);
    poly(ctx, [iso(0, D), iso(-t, D), iso(-t, D, WALL_H), iso(0, D, WALL_H)], C.wallTop);
  }

  drawWindows() {
    const { ctx } = this;
    const { D } = this.layout;
    const z0 = 34;
    const z1 = 134;
    for (let gy = 0.6; gy + 2.2 <= D - 0.4; gy += 2.5) {
      const a = gy;
      const b = gy + 2.2;
      const pane = [iso(0, a, z0), iso(0, b, z0), iso(0, b, z1), iso(0, a, z1)];
      poly(ctx, pane, C.glass);
      // la ciudad por la ventana (estable: depende solo de la posición)
      ctx.save();
      clipPoly(ctx, pane);
      for (let i = 0; i < 5; i++) {
        const s = Math.sin(gy * 12.9898 + i * 78.233) * 43758.5453;
        const h = 22 + (s - Math.floor(s)) * 52;
        const ba = a + i * 0.46;
        const bb = ba + 0.38;
        poly(ctx, [iso(0, ba, z0), iso(0, bb, z0), iso(0, bb, z0 + h), iso(0, ba, z0 + h)], i % 2 ? "#33403F" : "#2C3837");
        for (let w = 8; w < h - 6; w += 10) {
          if ((i + Math.floor(w / 10)) % 3 === 0) continue;
          const p = iso(0, ba + 0.12, z0 + w);
          ctx.fillStyle = (i + w) % 4 ? "rgba(163, 212, 204, 0.55)" : "rgba(43, 214, 197, 0.6)";
          ctx.fillRect(p.x - 3, p.y - 2, 3, 2);
        }
      }
      // reflejo
      poly(ctx, [iso(0, a + 0.3, z1 - 8), iso(0, a + 0.7, z1 - 8), iso(0, a + 0.2, z0 + 10), iso(0, a - 0.2 + 0.2, z0 + 10)], "rgba(255,255,255,0.08)");
      ctx.restore();
      ctx.strokeStyle = C.frame;
      ctx.lineWidth = 3;
      strokePoly(ctx, pane);
      ctx.lineWidth = 2;
      line(ctx, iso(0, (a + b) / 2, z0), iso(0, (a + b) / 2, z1));
    }
  }

  /** Sobre el muro derecho: transforma para dibujar "pegado" a la pared. */
  onRightWall(gx0, fn) {
    const { ctx } = this;
    const o = iso(gx0, 0, 0);
    ctx.save();
    ctx.transform(1, 0.5, 0, 1, o.x, o.y);
    fn(ctx);
    ctx.restore();
  }

  drawBoard() {
    const b = this.layout.board;
    const w = (b.gx1 - b.gx0) * HALF_W;
    const h = b.z1 - b.z0;
    const cols = [
      ["todo", "Por hacer"],
      ["doing", "En curso"],
      ["done", "Hecho"],
    ];
    this.onRightWall(b.gx0, (ctx) => {
      ctx.fillStyle = "#5C6463";
      ctx.fillRect(-3, -b.z1 - 3, w + 6, h + 6);
      ctx.fillStyle = "#F4F6F6";
      ctx.fillRect(0, -b.z1, w, h);
      const cw = w / 3;
      ctx.font = `600 9px ${FONT}`;
      ctx.textBaseline = "top";
      cols.forEach(([key, title], i) => {
        const x = i * cw;
        if (i) {
          ctx.fillStyle = "#D5DBDA";
          ctx.fillRect(x, -b.z1 + 4, 1, h - 8);
        }
        ctx.fillStyle = C.ink;
        ctx.fillText(title, x + 6, -b.z1 + 5);
        const cards = [...this.tasks.values()].filter((t) => t.estado === key);
        cards.slice(0, 8).forEach((t, j) => {
          const cx = x + 6 + (j % 3) * 18;
          const cy = -b.z1 + 20 + Math.floor(j / 3) * 18;
          ctx.fillStyle = t.color;
          ctx.fillRect(cx, cy, 15, 14);
          ctx.fillStyle = C.ink;
          ctx.font = `600 7px ${FONT}`;
          ctx.fillText(t.ini, cx + 2, cy + 4);
          ctx.font = `600 9px ${FONT}`;
        });
      });
      // bandeja de plumones
      ctx.fillStyle = "#8E9A98";
      ctx.fillRect(4, -b.z0, w - 8, 3);
    });
  }

  drawSign() {
    const s = this.layout.sign;
    const w = (s.gx1 - s.gx0) * HALF_W;
    const h = s.z1 - s.z0;
    this.onRightWall(s.gx0, (ctx) => {
      ctx.fillStyle = C.ink;
      ctx.fillRect(0, -s.z1, w, h);
      ctx.fillStyle = C.aqua;
      ctx.fillRect(0, -s.z1, 4, h);
      ctx.textBaseline = "middle";
      ctx.fillStyle = C.white;
      ctx.font = `700 15px ${FONT}`;
      ctx.fillText("ISEG", 12, -s.z1 + h / 2);
      const iw = ctx.measureText("ISEG").width;
      ctx.font = `400 11px ${FONT}`;
      ctx.fillStyle = "#BFBFBF";
      ctx.fillText("Agentes de IA", 18 + iw, -s.z1 + h / 2 + 1);
    });
  }

  drawDoor() {
    const d = this.layout.door;
    const w = (d.gx1 - d.gx0) * HALF_W;
    this.onRightWall(d.gx0, (ctx) => {
      ctx.fillStyle = "#4E5655";
      ctx.fillRect(-3, -d.h - 3, w + 6, d.h + 3);
      ctx.fillStyle = "#3A302A";
      ctx.fillRect(0, -d.h, w, d.h);
      ctx.fillStyle = "#463A33";
      ctx.fillRect(4, -d.h + 6, w - 8, d.h - 12);
      ctx.fillStyle = "#C9D1D0";
      ctx.fillRect(w - 10, -d.h / 2, 4, 3);
    });
  }

  drawDecor(o) {
    const { ctx } = this;
    if (o.kind === "counter") {
      box(ctx, o.gx, o.gy, o.w, o.d, 0, 30, "#DADFDE", "#9FA7A6", "#8C9493");
      // cafetera
      box(ctx, o.gx + 0.2, o.gy + 0.5, 0.5, 0.55, 30, 22, "#3A3F40", "#2A2E2F", "#232627");
      const p = iso(o.gx + 0.45, o.gy + 1.05, 40);
      ctx.fillStyle = C.aqua;
      ctx.fillRect(p.x - 1, p.y - 6, 3, 2);
      // tazas
      for (let i = 0; i < 3; i++) {
        const q = iso(o.gx + 0.45, o.gy + 1.6 + i * 0.28, 30);
        ctx.fillStyle = "#F2F2F2";
        ctx.fillRect(q.x - 2, q.y - 5, 5, 5);
      }
      return;
    }
    if (o.kind === "cooler") {
      box(ctx, o.gx, o.gy, 0.55, 0.55, 0, 36, "#E4E7E7", "#B3B9B9", "#A3A9A9");
      box(ctx, o.gx + 0.08, o.gy + 0.08, 0.4, 0.4, 36, 20, "rgba(163,212,204,0.75)", "rgba(120,180,172,0.8)", "rgba(100,160,152,0.8)");
      return;
    }
    if (o.kind === "printer") {
      box(ctx, o.gx, o.gy, 0.8, 0.6, 0, 24, "#5C6463", "#454B4A", "#3B4140");
      box(ctx, o.gx + 0.05, o.gy + 0.05, 0.7, 0.5, 24, 10, "#E4E7E7", "#B3B9B9", "#A3A9A9");
      box(ctx, o.gx + 0.2, o.gy + 0.1, 0.4, 0.3, 34, 2, "#FFFFFF", "#DDDDDD", "#D0D0D0");
      return;
    }
    if (o.kind === "plant") {
      box(ctx, o.gx - 0.22, o.gy - 0.22, 0.44, 0.44, 0, 16, "#E4E7E7", "#B3B9B9", "#A3A9A9");
      const p = iso(o.gx, o.gy, 16);
      ctx.fillStyle = "#2F6B47";
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 14, 13, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#3F8A5C";
      ctx.beginPath();
      ctx.ellipse(p.x - 4, p.y - 20, 8, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#57A672";
      ctx.fillRect(p.x + 2, p.y - 28, 3, 6);
    }
  }

  drawChair(d) {
    const { ctx } = this;
    const h = d.home;
    box(ctx, h.x - 0.28, h.y - 0.28, 0.56, 0.56, 13, 4, "#3A4042", C.chair, "#24282A");
    box(ctx, h.x - 0.3, h.y - 0.36, 0.6, 0.1, 15, 26, "#3A4042", C.chair, "#24282A");
    const p = iso(h.x, h.y);
    ctx.fillStyle = "#1E2224";
    ctx.fillRect(p.x - 1, p.y - 13, 3, 13);
  }

  drawDesk(d) {
    const { ctx } = this;
    const p = this.person(d.agent.id);
    const manager = d.kind === "manager";
    const top = manager ? "#3A3A3A" : C.deskTop;
    const side = manager ? "#2E2E2E" : C.deskSide;
    const front = manager ? "#262626" : C.deskFront;
    // patas laterales y tablero
    box(ctx, d.gx + 0.08, d.gy + 0.1, 0.1, d.d - 0.2, 0, 24, C.leg, C.leg, "#5E6666");
    box(ctx, d.gx + d.w - 0.18, d.gy + 0.1, 0.1, d.d - 0.2, 0, 24, C.leg, C.leg, "#5E6666");
    if (manager) box(ctx, d.gx + 0.15, d.gy + d.d - 0.12, d.w - 0.3, 0.06, 4, 20, "#2A2A2A", "#222222", "#1E1E1E");
    box(ctx, d.gx, d.gy, d.w, d.d, 24, 4, top, side, front);
    if (manager) poly(ctx, [iso(d.gx, d.gy + d.d, 24), iso(d.gx + d.w, d.gy + d.d, 24), iso(d.gx + d.w, d.gy + d.d, 26), iso(d.gx, d.gy + d.d, 26)], C.aqua);
    // dos monitores de espaldas a la cámara, a cada lado de la cara
    const on = p?.thinking;
    for (const mc of [d.c + 0.24, d.c + 1.36]) {
      const mx = d.gx + mc - 0.3;
      const my = d.gy + 0.22;
      box(ctx, mx + 0.25, my + 0.02, 0.1, 0.06, 28, 6, C.monitor, C.monitorSide, C.monitorSide);
      box(ctx, mx, my, 0.6, 0.08, 34, 20, on ? p.color : "#3A3F40", C.monitor, C.monitorSide);
      if (on) {
        // la luz de la pantalla se ve sobre el borde superior
        const g = iso(mx + 0.3, my, 54);
        ctx.fillStyle = hexAlpha(p.color, 0.22 + 0.12 * Math.sin(this.pulse * 3));
        ctx.fillRect(g.x - 12, g.y - 5, 24, 5);
      }
    }
    // teclado y taza
    box(ctx, d.gx + d.c + 0.45, d.gy + 0.45, 0.5, 0.18, 28, 1.5, "#CFD4D4", "#9AA1A1", "#9AA1A1");
    if (!manager) {
      const m = iso(d.gx + d.w - 0.35, d.gy + 0.55, 28);
      ctx.fillStyle = "#F2F2F2";
      ctx.fillRect(m.x - 2, m.y - 5, 5, 5);
    }
  }

  drawPlate(d) {
    const { ctx } = this;
    const p = iso(d.gx + d.w / 2, d.gy + d.d, 0);
    const color = this.colors[d.agent.id] || C.aqua;
    ctx.font = `600 11px ${FONT}`;
    const w = ctx.measureText(d.plate).width + 22;
    const x = p.x - w / 2;
    const y = p.y + 8;
    roundRect(ctx, x, y, w, 18, 9, "rgba(26, 26, 26, 0.82)");
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + 9, y + 9, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#E8E8E8";
    ctx.textBaseline = "middle";
    ctx.fillText(d.plate, x + 16, y + 9.5);
  }

  // ------------------------------------------------------------ personas y etiquetas
  drawPersonAt(p) {
    const s = iso(p.pos.x, p.pos.y);
    const seated = p.atHome;
    const y = s.y + (seated ? 7 : 0);
    drawPerson(this.ctx, s.x, y, p.look, { frame: p.frame, walking: p.walking, raised: !!p.sign, px: PXS, cup: p.cup });
    p.screen = { x: s.x, top: y - PERSON_TOP };
  }

  drawLabels(p) {
    const { ctx } = this;
    let y = p.screen.top - 5;
    // nombre (oscuro, con el punto del área)
    ctx.font = `600 11px ${FONT}`;
    const name = p.agent.personaje;
    const nw = ctx.measureText(name).width + 22;
    let r = this.place(p.screen.x - nw / 2, y - 18, nw, 18);
    roundRect(ctx, r.x, r.y, nw, 18, 9, "rgba(26, 26, 26, 0.9)");
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(r.x + 9, r.y + 9, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.textBaseline = "middle";
    ctx.fillText(name, r.x + 16, r.y + 9.5);
    y = r.y - 3;
    // estado (claro), solo cuando hace algo
    const st = p.status;
    if (st) {
      const text = st === "Pensando" ? `Pensando${".".repeat(1 + (Math.floor(this.pulse * 2.5) % 3))}` : st;
      ctx.font = `500 11px ${FONT}`;
      const sw = Math.max(ctx.measureText("Pensando...").width, ctx.measureText(text).width) + 22;
      r = this.place(p.screen.x - sw / 2, y - 18, sw, 18);
      const critical = p.temp?.critical;
      roundRect(ctx, r.x, r.y, sw, 18, 9, C.white, critical ? C.red : null);
      ctx.fillStyle = critical ? C.red : p.thinking ? C.aqua : "#8F8F8F";
      ctx.beginPath();
      ctx.arc(r.x + 9, r.y + 9, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.ink;
      ctx.fillText(text, r.x + 16, r.y + 9.5);
      y = r.y - 3;
    }
    p.labelTop = y;
  }

  /** Ubica un rectángulo subiéndolo hasta que no tape a otro ya dibujado en este cuadro. */
  place(x, y, w, h) {
    let top = y;
    for (let guard = 0; guard < 10; guard++) {
      const hit = this.bubbleRects.find((r) => x < r.x + r.w + 2 && x + w + 2 > r.x && top < r.y + r.h + 2 && top + h + 2 > r.y);
      if (!hit) break;
      top = hit.y - h - 3;
    }
    const r = { x, y: top, w, h };
    this.bubbleRects.push(r);
    return r;
  }

  drawTop(p) {
    const y = p.labelTop ?? p.screen.top;
    if (p.sign) this.drawSign2(p.screen.x, y - 2, p.sign);
    else if (p.bubble) this.drawBubble(p.screen.x, y - 2, p.bubble);
    if (p.check > 0) {
      const { ctx } = this;
      ctx.font = `700 18px ${FONT}`;
      ctx.fillStyle = C.mint;
      ctx.textBaseline = "bottom";
      ctx.fillText("✓", p.screen.x + 16, p.screen.top + 14);
    }
  }

  drawBubble(x, y, bubble) {
    const { ctx } = this;
    const b = this.bounds;
    ctx.font = `13px ${FONT}`;
    const lines = wrap(ctx, bubble.text, 220, 4);
    if (!lines.length) return;
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
    const h = lines.length * 17 + 12;
    const bx = clamp(x - w / 2, b.x0 + 6, b.x1 - w - 6);
    const r = this.place(bx, Math.max(b.y0 + 4, y - h - 6), w, h);
    const border = bubble.kind === "error" ? C.red : C.ink;
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(clamp(x, r.x + 10, r.x + w - 10), r.y + h);
    ctx.lineTo(x, Math.max(r.y + h + 6, y));
    ctx.stroke();
    roundRect(ctx, r.x, r.y, w, h, 8, C.bubble, border);
    ctx.fillStyle = C.ink;
    ctx.textBaseline = "top";
    lines.forEach((l, i) => ctx.fillText(l, r.x + 10, r.y + 7 + i * 17));
  }

  /** Cartel de "mano levantada": la persona espera una aprobación. */
  drawSign2(x, y, text) {
    const { ctx } = this;
    const b = this.bounds;
    ctx.font = `600 13px ${FONT}`;
    const lines = wrap(ctx, `✋ ${text}`, 210, 2);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
    const h = lines.length * 17 + 12;
    const glow = 0.55 + 0.45 * Math.sin(this.pulse * 4);
    const r = this.place(clamp(x - w / 2, b.x0 + 6, b.x1 - w - 6), Math.max(b.y0 + 4, y - h - 6), w, h);
    ctx.fillStyle = `rgba(43,214,197,${0.22 * glow})`;
    ctx.fillRect(r.x - 5, r.y - 5, w + 10, h + 10);
    roundRect(ctx, r.x, r.y, w, h, 4, C.aqua, "#1F8F84");
    ctx.fillStyle = C.ink;
    ctx.textBaseline = "top";
    lines.forEach((l, i) => ctx.fillText(l, r.x + 10, r.y + 7 + i * 17));
  }

  drawPaper(paper) {
    const { ctx } = this;
    const k = paper.t / paper.dur;
    const a = iso(paper.from.x, paper.from.y, 40);
    const bpos = iso(paper.to.pos.x, paper.to.pos.y, 40);
    const x = a.x + (bpos.x - a.x) * k;
    const y = a.y + (bpos.y - a.y) * k - Math.sin(k * Math.PI) * 40;
    ctx.fillStyle = C.white;
    ctx.fillRect(x - 6, y - 8, 12, 15);
    ctx.fillStyle = "#8F8F8F";
    for (let i = 0; i < 3; i++) ctx.fillRect(x - 4, y - 5 + i * 4, 8, 1.5);
  }
}

// ---------------------------------------------------------------- utilidades de dibujo
function poly(ctx, pts, fill) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokePoly(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.stroke();
}

function clipPoly(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();
}

function line(ctx, a, b) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Caja isométrica: tapa, cara frontal izquierda (gy + d) y cara frontal derecha (gx + w). */
function box(ctx, gx, gy, w, d, z0, h, top, left, right) {
  poly(ctx, [iso(gx, gy + d, z0), iso(gx + w, gy + d, z0), iso(gx + w, gy + d, z0 + h), iso(gx, gy + d, z0 + h)], left);
  poly(ctx, [iso(gx + w, gy, z0), iso(gx + w, gy + d, z0), iso(gx + w, gy + d, z0 + h), iso(gx + w, gy, z0 + h)], right);
  poly(ctx, [iso(gx, gy, z0 + h), iso(gx + w, gy, z0 + h), iso(gx + w, gy + d, z0 + h), iso(gx, gy + d, z0 + h)], top);
}

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function wrap(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > maxW && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines) break;
    } else cur = t;
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/\s*\S*$/, "")}…`;
  }
  return lines;
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function initials(name) {
  return String(name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}

function hexAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
