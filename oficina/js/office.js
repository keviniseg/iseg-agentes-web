// Motor de la oficina virtual: planta generada desde /org, personajes y animaciones.
// El mundo mide 1600 x 900 unidades y se escala al tamaño del lienzo.

import {
  drawDeskBack,
  drawDeskFront,
  drawMeetingTable,
  drawPerson,
  drawPlant,
  makeLook,
  PERSON_H,
} from "./sprites.js";

export const WORLD_W = 1600;
export const WORLD_H = 1080;

const C = {
  // ISEG One: piso grafito sobre pasillo negro suave; el aqua marca lo que pide a una persona.
  floorA: "#262626",
  floorB: "#232323",
  corridor: "#161616",
  wall: "#454545",
  wallTop: "#303030",
  ink: "#1A1A1A",
  label: "#FFFFFF",
  labelSoft: "#A6A6A6",
  bubble: "#F2F2F2",
  amber: "#2BD6C5",
  gerencia: "#2BD6C5",
  red: "#C62828",
};
const FONT = '"Suisse Intl", "Segoe UI", system-ui, sans-serif';
const WALK_SPEED = 150; // unidades del mundo por segundo
const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- planta
function buildLayout(org) {
  const margin = 40;
  const gap = 48;
  const ger = { id: "gerencia", kind: "gerencia", x: (WORLD_W - 520) / 2, y: 18, w: 520, h: 196 };
  ger.door = { x: ger.x + ger.w / 2, y: ger.y + ger.h };
  ger.corridorY = ger.y + ger.h + gap / 2;

  const deps = org.departamentos;
  const cols = Math.min(3, Math.max(1, deps.length));
  const rows = Math.ceil(deps.length / cols);
  const top = ger.y + ger.h + gap;
  const zoneH = (WORLD_H - 18 - top - (rows - 1) * gap) / rows;
  const zoneW = (WORLD_W - 2 * margin - (cols - 1) * gap) / cols;
  const zones = [ger];
  const aisles = new Set([margin / 2, WORLD_W - margin / 2]);

  deps.forEach((dep, i) => {
    const r = Math.floor(i / cols);
    const inRow = Math.min(cols, deps.length - r * cols);
    const x0 = (WORLD_W - (inRow * zoneW + (inRow - 1) * gap)) / 2;
    const c = i % cols;
    const z = {
      id: dep.id,
      kind: "departamento",
      dep,
      x: x0 + c * (zoneW + gap),
      y: top + r * (zoneH + gap),
      w: zoneW,
      h: zoneH,
    };
    z.corridorY = z.y - gap / 2;
    z.door = { x: z.x + z.w * 0.32, y: z.y };
    if (c < inRow - 1) aisles.add(z.x + z.w + gap / 2);
    const signH = 34;
    const workW = z.w * 0.64;
    z.workW = workW;
    z.meeting = { x: z.x + z.w * 0.67, y: z.y + signH + 14, w: z.w * 0.305, h: z.h - signH - 28 };
    z.meeting.cx = z.meeting.x + z.meeting.w / 2;
    z.meeting.cy = z.meeting.y + z.meeting.h * 0.55;
    z.desks = {};
    z.desks[dep.orquestador.id] = {
      x: z.x + workW * 0.5,
      y: z.y + signH + (z.h - signH) * 0.3,
      colW: workW * 0.8,
    };
    const n = dep.especialistas.length;
    // Más columnas cuando hay muchos especialistas, para no salir de la zona.
    const sc = n <= 2 ? Math.max(1, n) : n <= 4 ? 2 : 3;
    const sr = Math.ceil(n / sc);
    dep.especialistas.forEach((s, j) => {
      const col = j % sc;
      const row = Math.floor(j / sc);
      z.desks[s.id] = {
        x: z.x + workW * ((col + 0.5) / sc),
        y: z.y + signH + (z.h - signH) * (0.72 + (sr > 1 ? (0.2 * row) / (sr - 1) : 0)),
        colW: workW / sc - 12,
      };
    });
    zones.push(z);
  });
  ger.desks = { [org.gerencia.id]: { x: ger.x + ger.w / 2, y: ger.y + 104, colW: 300 } };
  ger.workW = ger.w;
  return { zones, aisles: [...aisles] };
}

// ---------------------------------------------------------------- personaje
class Person {
  constructor(agent, zone, desk, color) {
    this.agent = agent;
    this.zone = zone;
    this.desk = desk;
    this.color = color;
    this.look = makeLook(agent, color);
    this.home = { x: desk.x, y: desk.y + 8 };
    this.pos = { ...this.home };
    this.path = [];
    this.queue = [];
    this.waitLeft = 0;
    this.frameClock = 0;
    this.frame = 0;
    this.bubble = null; // {text, left, kind}
    this.icon = null; // {text, left, color}
    this.thinking = false;
    this.sign = null; // texto del cartel de aprobación
    this.check = 0;
  }

  get atHome() {
    return Math.hypot(this.pos.x - this.home.x, this.pos.y - this.home.y) < 1 && !this.path.length;
  }

  get walking() {
    return this.path.length > 0;
  }

  enqueue(...actions) {
    this.queue.push(...actions);
  }

  update(dt, office) {
    if (this.bubble && (this.bubble.left -= dt) <= 0) this.bubble = null;
    if (this.icon && (this.icon.left -= dt) <= 0) this.icon = null;
    if (this.check > 0) this.check -= dt;

    if (this.path.length) {
      const target = this.path[0];
      const dx = target.x - this.pos.x;
      const dy = target.y - this.pos.y;
      const dist = Math.hypot(dx, dy);
      const step = REDUCED ? dist : WALK_SPEED * dt;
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
    if (!next) return;
    if (next.type === "walk") this.path = office.route(this.pos, next.to);
    else if (next.type === "wait") this.waitLeft = next.seconds;
    else if (next.type === "say") this.say(next.text, next.seconds, next.kind);
    else if (next.type === "call") next.fn();
  }

  say(text, seconds = 4, kind = "speech") {
    this.bubble = { text, left: seconds, kind };
  }

  showIcon(text, seconds = 2.6, color = C.ink) {
    this.icon = { text, left: seconds, color };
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
    this.colors = { [org.gerencia.id]: C.gerencia };
    for (const d of org.departamentos) {
      this.colors[d.orquestador.id] = d.color;
      for (const s of d.especialistas) this.colors[s.id] = d.color;
    }
    const { zones, aisles } = buildLayout(org);
    this.zones = zones;
    this.aisles = aisles;
    this.people = new Map();
    for (const z of zones) {
      for (const [id, desk] of Object.entries(z.desks)) {
        const agent = this.findAgent(id);
        this.people.set(id, new Person(agent, z, desk, this.colors[id]));
      }
    }
    this.last = performance.now();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    requestAnimationFrame((t) => this.loop(t));
  }

  findAgent(id) {
    const o = this.org;
    if (o.gerencia.id === id) return o.gerencia;
    for (const d of o.departamentos) {
      if (d.orquestador.id === id) return d.orquestador;
      const s = d.especialistas.find((x) => x.id === id);
      if (s) return s;
    }
    return { id, personaje: id, rol: "", nivel: "especialista" };
  }

  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(box.width * dpr);
    this.canvas.height = Math.round(box.height * dpr);
    this.canvas.style.width = `${box.width}px`;
    this.canvas.style.height = `${box.height}px`;
    const s = Math.min(box.width / WORLD_W, box.height / WORLD_H);
    this.view = {
      scale: s * dpr,
      ox: ((box.width - WORLD_W * s) / 2) * dpr,
      oy: ((box.height - WORLD_H * s) / 2) * dpr,
    };
  }

  // ------------------------------------------------------------ rutas por pasillos
  zoneOf(pt) {
    return (
      this.zones.find((z) => pt.x >= z.x && pt.x <= z.x + z.w && pt.y >= z.y && pt.y <= z.y + z.h) ||
      this.zones[0]
    );
  }

  route(from, to) {
    const za = this.zoneOf(from);
    const zb = this.zoneOf(to);
    if (za === zb) return [to];
    const path = [
      { x: za.door.x, y: za.kind === "gerencia" ? za.door.y - 6 : za.door.y + 6 },
      { x: za.door.x, y: za.corridorY },
    ];
    if (Math.abs(za.corridorY - zb.corridorY) > 1) {
      const aisle = this.aisles.reduce((best, a) =>
        Math.abs(a - za.door.x) < Math.abs(best - za.door.x) ? a : best,
      );
      path.push({ x: aisle, y: za.corridorY }, { x: aisle, y: zb.corridorY });
    }
    path.push(
      { x: zb.door.x, y: zb.corridorY },
      { x: zb.door.x, y: zb.kind === "gerencia" ? zb.door.y - 6 : zb.door.y + 6 },
      to,
    );
    return path;
  }

  // ------------------------------------------------------------ eventos -> animación
  reset() {
    this.papers = [];
    for (const z of this.zones) if (z.meeting) z.meeting.inUse = new Set();
    for (const p of this.people.values()) {
      p.pos = { ...p.home };
      p.path = [];
      p.queue = [];
      p.waitLeft = 0;
      p.bubble = p.icon = p.sign = null;
      p.thinking = false;
      p.check = 0;
    }
  }

  person(id) {
    return this.people.get(id);
  }

  visitSpot(target, slot = 0) {
    return { x: target.home.x + 62 + slot * 26, y: target.home.y + 2 };
  }

  apply(ev) {
    const who = this.person(ev.agent_id);
    switch (ev.tipo) {
      case "run_started":
        this.reset();
        break;
      case "agent_started":
        if (who) {
          who.thinking = true;
          if (!who.atHome && !who.queue.length) who.enqueue({ type: "walk", to: who.home });
        }
        break;
      case "delegation":
        this.delegation(ev);
        break;
      case "tool_used":
        if (who) who.showIcon(`🔧 ${ev.tool}`, 2.8, ev.critica ? C.red : C.ink);
        break;
      case "message":
        this.message(ev);
        break;
      case "approval_wait":
        if (who) who.sign = `Esperando aprobación: ${ev.tool}`;
        break;
      case "approval_decided":
        if (who) {
          who.sign = null;
          who.showIcon(ev.aprobada ? "✅ aprobada" : "⛔ rechazada", 3, ev.aprobada ? "#1E7A45" : C.red);
        }
        break;
      case "tool_denied":
        if (who) who.showIcon("⛔ denegada", 3, C.red);
        break;
      case "done":
        if (who) {
          who.thinking = false;
          who.check = 1.6;
          if (!who.atHome) who.enqueue({ type: "walk", to: who.home });
        }
        break;
      default:
        break;
    }
  }

  delegation(ev) {
    const from = this.person(ev.de);
    const to = this.person(ev.para);
    if (!from || !to) return;
    const sameZone = from.zone === to.zone && from.zone.meeting;
    const text = ev.resumen || "Nuevo encargo";
    if (from.walking || from.queue.length) {
      // Ya va camino a otra reunión: este encargo sale como documento (paralelismo real).
      from.say(text, 3.2);
      this.papers.push({ from: { ...from.pos }, to, t: 0, dur: 1.1 });
      to.showIcon("📨 encargo", 2.2, C.ink);
      return;
    }
    if (sameZone) {
      // Jefe y especialista se reúnen en la sala del departamento.
      const m = from.zone.meeting;
      // Asientos reservados al agendar (no al llegar): dos reuniones no comparten lugar.
      m.inUse = m.inUse || new Set();
      const seat = [0, 1, 2].find((s) => !m.inUse.has(s)) ?? 0;
      m.inUse.add(seat);
      const dy = seat * 34 - 24;
      const free = () => m.inUse.delete(seat);
      from.enqueue(
        { type: "walk", to: { x: m.cx - 46, y: m.cy + dy } },
        { type: "say", text, seconds: 3.2 },
        { type: "wait", seconds: 2.2 },
        { type: "call", fn: free },
        { type: "walk", to: from.home },
      );
      to.enqueue(
        { type: "walk", to: { x: m.cx + 46, y: m.cy + dy } },
        { type: "wait", seconds: 2.6 },
        { type: "walk", to: to.home },
      );
    } else {
      const slot = [...this.people.values()].filter(
        (p) => p !== from && Math.hypot(p.pos.x - this.visitSpot(to).x, p.pos.y - to.home.y) < 30,
      ).length;
      from.enqueue(
        { type: "walk", to: this.visitSpot(to, slot) },
        { type: "say", text, seconds: 3.2 },
        { type: "call", fn: () => to.showIcon("❗", 1.4, C.ink) },
        { type: "wait", seconds: 2.2 },
        { type: "walk", to: from.home },
      );
    }
  }

  message(ev) {
    const from = this.person(ev.de);
    if (!from || !ev.para) return;
    const to = this.person(ev.para);
    from.say(ev.resumen || "", 4.2, ev.ok === false ? "error" : "speech");
    if (to) this.papers.push({ from: { ...from.pos }, to, t: 0, dur: 0.9 });
  }

  // ------------------------------------------------------------ ciclo
  loop(now) {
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
    ctx.fillStyle = C.corridor;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(v.scale, 0, 0, v.scale, v.ox, v.oy);
    ctx.imageSmoothingEnabled = false;

    this.bubbleRects = [];
    this.drawFloor();
    for (const z of this.zones) this.drawZone(z);
    for (const z of this.zones) for (const [id, d] of Object.entries(z.desks)) drawDeskBack(ctx, d.x, d.y, this.colors[id]);

    const people = [...this.people.values()].sort((a, b) => a.pos.y - b.pos.y);
    for (const p of people) {
      drawPerson(ctx, p.pos.x, p.pos.y, p.look, { frame: p.frame, walking: p.walking, raised: !!p.sign });
    }
    for (const z of this.zones) for (const d of Object.values(z.desks)) drawDeskFront(ctx, d.x, d.y + 12);
    for (const p of people) this.drawLabels(p);
    for (const paper of this.papers) this.drawPaper(paper);
    // Por capas: indicadores de "pensando" debajo, globos y carteles encima, íconos al final.
    for (const p of people) this.drawThinkingLayer(p);
    for (const p of people) this.drawBubbleLayer(p);
    for (const p of people) this.drawIconLayer(p);
  }

  drawFloor() {
    const { ctx } = this;
    ctx.fillStyle = C.corridor;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (let y = 0; y < WORLD_H; y += 24) ctx.fillRect(0, y, WORLD_W, 1);
  }

  drawZone(z) {
    const { ctx } = this;
    const color = z.kind === "gerencia" ? C.gerencia : z.dep.color;
    // piso en baldosas
    for (let y = z.y; y < z.y + z.h; y += 20) {
      for (let x = z.x; x < z.x + z.w; x += 20) {
        ctx.fillStyle = ((x - z.x) / 20 + (y - z.y) / 20) % 2 === 0 ? C.floorA : C.floorB;
        ctx.fillRect(x, y, Math.min(20, z.x + z.w - x), Math.min(20, z.y + z.h - y));
      }
    }
    ctx.fillStyle = hexAlpha(color, 0.05);
    ctx.fillRect(z.x, z.y, z.w, z.h);
    // muros
    ctx.strokeStyle = C.wall;
    ctx.lineWidth = 6;
    ctx.strokeRect(z.x, z.y, z.w, z.h);
    // puerta
    ctx.fillStyle = C.corridor;
    const doorY = z.kind === "gerencia" ? z.y + z.h - 3 : z.y - 3;
    ctx.fillRect(z.door.x - 22, doorY, 44, 6);
    // letrero
    const name = z.kind === "gerencia" ? "Orquestación general" : z.dep.nombre;
    ctx.font = `600 15px ${FONT}`;
    const tw = ctx.measureText(name).width;
    const sx = z.kind === "gerencia" ? z.x + 18 : z.x + 14;
    ctx.fillStyle = C.wallTop;
    ctx.fillRect(sx - 8, z.y + 8, tw + 30, 26);
    ctx.fillStyle = color;
    ctx.fillRect(sx - 8, z.y + 8, 6, 26);
    ctx.fillStyle = "#E8E8E8";
    ctx.textBaseline = "middle";
    ctx.fillText(name, sx + 6, z.y + 22);

    if (z.kind === "gerencia") {
      drawPlant(ctx, z.x + z.w - 34, z.y + z.h - 14);
      drawPlant(ctx, z.x + 30, z.y + z.h - 14);
      ctx.fillStyle = "#3A3A3A"; // estante
      ctx.fillRect(z.x + z.w - 110, z.y + 14, 80, 22);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = ["#2BD6C5", "#648C88", "#A3D4CC", "#BFBFBF", "#454545", "#E8E8E8"][i];
        ctx.fillRect(z.x + z.w - 104 + i * 12, z.y + 17, 8, 16);
      }
      return;
    }
    // sala de reuniones
    const m = z.meeting;
    ctx.fillStyle = hexAlpha(color, 0.08);
    ctx.fillRect(m.x, m.y, m.w, m.h);
    ctx.strokeStyle = hexAlpha("#6A6A6A", 0.7);
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(m.x, m.y, m.w, m.h);
    ctx.setLineDash([]);
    ctx.fillStyle = C.labelSoft;
    ctx.font = `13px ${FONT}`;
    ctx.textBaseline = "top";
    ctx.fillText("Sala de reuniones", m.x + 10, m.y + 8);
    drawMeetingTable(ctx, m.cx, m.cy + 22, Math.min(110, m.w * 0.6), 34);
    drawPlant(ctx, m.x + m.w - 22, m.y + m.h - 8);
  }

  drawLabels(p) {
    if (!p.atHome) return;
    const { ctx } = this;
    const z = p.zone;
    const y = p.desk.y + 34;
    // El rol se ajusta al ancho de su columna (hasta 2 líneas) para no pisar al vecino.
    ctx.font = `12px ${FONT}`;
    const roleLines = wrap(ctx, p.agent.rol, p.desk.colW, 2);
    const roleW = Math.max(...roleLines.map((l) => ctx.measureText(l).width));
    ctx.font = `bold 14px ${FONT}`;
    const half = Math.max(ctx.measureText(p.agent.personaje).width, roleW) / 2;
    // La etiqueta nunca sale de su zona de trabajo (no la cortan muros ni la sala).
    const x = clamp(p.desk.x, z.x + half + 10, z.x + z.workW - half - 6);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = C.label;
    ctx.fillText(p.agent.personaje, x, y);
    ctx.font = `12px ${FONT}`;
    ctx.fillStyle = C.labelSoft;
    roleLines.forEach((l, i) => ctx.fillText(l, x, y + 17 + i * 14));
    ctx.textAlign = "left";
  }

  drawThinkingLayer(p) {
    if (!p.sign && !p.bubble && p.thinking && !p.walking) {
      this.drawThinking(p.pos.x, p.pos.y - PERSON_H - 6);
    }
  }

  drawBubbleLayer(p) {
    const headY = p.pos.y - PERSON_H - 6;
    if (p.sign) this.drawSign(p.pos.x, headY - 6, p.sign);
    else if (p.bubble) this.drawBubble(p.pos.x, headY, p.bubble);
  }

  drawIconLayer(p) {
    const { ctx } = this;
    if (p.icon) {
      ctx.font = `bold 13px ${FONT}`;
      const w = ctx.measureText(p.icon.text).width + 16;
      const x = p.pos.x + 22;
      const y = p.pos.y - PERSON_H + 6;
      roundRect(ctx, x, y, w, 24, 6, "#FFFFFF", p.icon.color);
      ctx.fillStyle = p.icon.color;
      ctx.textBaseline = "middle";
      ctx.fillText(p.icon.text, x + 8, y + 12);
    }
    if (p.check > 0) {
      ctx.font = `bold 20px ${FONT}`;
      ctx.fillStyle = "#A3D4CC";
      ctx.textBaseline = "bottom";
      ctx.fillText("✓", p.pos.x - 24, p.pos.y - PERSON_H + 10);
    }
  }

  drawBubble(x, y, bubble) {
    const { ctx } = this;
    ctx.font = `13px ${FONT}`;
    const lines = wrap(ctx, bubble.text, 230, 4);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
    const h = lines.length * 17 + 12;
    const bx = clamp(x - w / 2, 6, WORLD_W - w - 6);
    const by = this.placeBubble(bx, Math.max(6, y - h), w, h);
    const tailTop = by + h;
    const border = bubble.kind === "error" ? C.red : C.ink;
    // Cola hacia la cabeza (más larga si el globo se apiló hacia arriba).
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, tailTop);
    ctx.lineTo(x, Math.max(tailTop + 8, y));
    ctx.stroke();
    roundRect(ctx, bx, by, w, h, 8, C.bubble, border);
    ctx.fillStyle = C.ink;
    ctx.textBaseline = "top";
    lines.forEach((l, i) => ctx.fillText(l, bx + 10, by + 7 + i * 17));
  }

  /** Sube el globo hasta que no tape a otro globo ya dibujado en este cuadro. */
  placeBubble(x, y, w, h) {
    let top = y;
    for (let guard = 0; guard < 8; guard++) {
      const hit = this.bubbleRects.find(
        (r) => x < r.x + r.w + 4 && x + w + 4 > r.x && top < r.y + r.h + 4 && top + h + 4 > r.y,
      );
      if (!hit) break;
      top = hit.y - h - 6;
    }
    top = Math.max(4, top);
    this.bubbleRects.push({ x, y: top, w, h });
    return top;
  }

  drawThinking(x, y) {
    const { ctx } = this;
    roundRect(ctx, x - 22, y - 22, 44, 20, 10, C.bubble, C.ink);
    const phase = Math.floor(this.pulse * 3) % 3;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === phase ? C.ink : "#8F8F8F";
      ctx.fillRect(x - 12 + i * 10, y - 14, 5, 5);
    }
  }

  drawSign(x, y, text) {
    const { ctx } = this;
    ctx.font = `bold 13px ${FONT}`;
    const lines = wrap(ctx, `✋ ${text}`, 200, 2);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
    const h = lines.length * 17 + 12;
    const glow = 0.55 + 0.45 * Math.sin(this.pulse * 4);
    const bx = clamp(x - w / 2 + 18, 6, WORLD_W - w - 6);
    const by = y - h;
    ctx.fillStyle = `rgba(43,214,197,${0.22 * glow})`;
    ctx.fillRect(bx - 5, by - 5, w + 10, h + 10);
    roundRect(ctx, bx, by, w, h, 4, C.amber, "#1F8F84");
    ctx.fillStyle = "#1A1A1A";
    ctx.textBaseline = "top";
    lines.forEach((l, i) => ctx.fillText(l, bx + 10, by + 7 + i * 17));
  }

  drawPaper(paper) {
    const { ctx } = this;
    const k = paper.t / paper.dur;
    const x = paper.from.x + (paper.to.pos.x - paper.from.x) * k;
    const y = paper.from.y - 40 + (paper.to.pos.y - paper.from.y) * k - Math.sin(k * Math.PI) * 40;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x - 8, y - 10, 16, 20);
    ctx.fillStyle = "#8F8F8F";
    for (let i = 0; i < 3; i++) ctx.fillRect(x - 5, y - 6 + i * 5, 10, 2);
  }
}

// ---------------------------------------------------------------- utilidades de dibujo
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
  const words = String(text).replace(/\s+/g, " ").trim().split(" ");
  const lines = [];
  let line = "";
  let truncated = false;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) {
        truncated = true;
        break;
      }
    } else {
      line = test;
    }
  }
  if (!truncated && line) lines.push(line);
  if (truncated) lines[maxLines - 1] = shorten(ctx, `${lines[maxLines - 1]} …`, maxW);
  return lines.length ? lines : [""];
}

function shorten(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function hexAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
