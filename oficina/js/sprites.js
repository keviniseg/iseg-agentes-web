// Sprites pixel-art generados por código (sin assets externos: sin licencias que gestionar).
// Un personaje es una grilla de 12 x 22 "píxeles" que se escala al dibujar.
// Para cambiar el aspecto: editar LOOKS / makeLook, o reemplazar drawPerson por un
// spritesheet (ver docs/oficina.md).

export const PX = 3.2; // tamaño de un píxel del sprite, en unidades del mundo
export const PERSON_W = 12 * PX;
export const PERSON_H = 22 * PX;

const SKIN = ["#F1C9A5", "#E0AC84", "#C68B63", "#A86F4C", "#8A5A3B"];
const HAIR = ["#2B2420", "#4A3426", "#6E4A2E", "#1F1F2A", "#8C6A4F", "#3B2F2F"];
const PANTS = ["#2F3B55", "#3A3A44", "#2D4A47", "#4B3B33"];
const STYLES = ["corto", "largo", "mono", "corto", "rapado"];

function hash(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((n >> 16) & 255) + amount);
  const g = clamp(((n >> 8) & 255) + amount);
  const b = clamp((n & 255) + amount);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** Aspecto estable por agente: el mismo id siempre produce la misma persona. */
export function makeLook(agent, color) {
  const h = hash(agent.id);
  const isGerencia = agent.nivel === "general";
  return {
    skin: SKIN[h % SKIN.length],
    hair: HAIR[(h >> 3) % HAIR.length],
    style: STYLES[(h >> 6) % STYLES.length],
    shirt: isGerencia ? "#303030" : color,
    pants: PANTS[(h >> 9) % PANTS.length],
    tie: isGerencia ? "#2BD6C5" : null,
    lead: agent.nivel !== "especialista", // jefes y gerencia llevan saco
  };
}

/**
 * Dibuja a una persona de frente con los pies en (x, y).
 * frame: 0/1 alterna las piernas al caminar. raised: brazo levantado (cartel).
 */
export function drawPerson(ctx, x, y, look, { frame = 0, walking = false, raised = false, px = PX, cup = false } = {}) {
  const k = px;
  const ox = Math.round(x - 6 * k);
  const oy = Math.round(y - 22 * k);
  const p = (cx, cy, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(ox + cx * k, oy + cy * k, w * k, h * k);
  };

  // sombra
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.ellipse(x, y, 5.5 * k, 1.6 * k, 0, 0, Math.PI * 2);
  ctx.fill();

  // piernas y zapatos
  const leftLift = walking && frame === 1 ? 1 : 0;
  const rightLift = walking && frame === 0 ? 1 : 0;
  p(3, 17, 3, 4 - leftLift, look.pants);
  p(6, 17, 3, 4 - rightLift, look.pants);
  p(2, 21 - leftLift, 4, 1, "#1E1E26");
  p(6, 21 - rightLift, 4, 1, "#1E1E26");

  // torso
  const shirtDark = shade(look.shirt, -28);
  p(2, 9, 8, 7, look.shirt);
  if (look.lead) {
    p(5, 9, 2, 6, look.tie ? "#F4F4F0" : shade(look.shirt, 40)); // camisa bajo el saco
    if (look.tie) p(5, 10, 1, 5, look.tie);
  } else {
    p(5, 9, 2, 1, shade(look.shirt, 45)); // cuello
  }
  p(2, 16, 8, 1, "#22222C"); // cinturón

  // brazos
  p(1, 9, 1, 6, shirtDark);
  p(1, 15, 1, 1, look.skin);
  if (raised) {
    p(10, 5, 1, 5, shirtDark);
    p(10, 4, 1, 1, look.skin);
  } else {
    p(10, 9, 1, 6, shirtDark);
    p(10, 15, 1, 1, look.skin);
  }

  if (cup) {
    p(10, 12, 2, 3, "#F2F2F2"); // taza
    p(10, 12, 2, 1, "#6B4A32");
  }

  // cabeza
  p(5, 8, 2, 1, look.skin);
  p(3, 2, 6, 6, look.skin);
  p(4, 5, 1, 1, "#26262E");
  p(7, 5, 1, 1, "#26262E");
  p(5, 7, 2, 1, shade(look.skin, -35));

  // pelo
  if (look.style !== "rapado") p(3, 1, 6, 2, look.hair);
  else p(3, 1, 6, 1, shade(look.hair, 30));
  p(2, 2, 1, 2, look.hair);
  p(9, 2, 1, 2, look.hair);
  if (look.style === "largo") {
    p(2, 2, 1, 7, look.hair);
    p(9, 2, 1, 7, look.hair);
  } else if (look.style === "mono") {
    p(5, -1, 2, 2, look.hair);
  }
}
