// Hablarle al agente: dictado y modo conversación por voz, con lo que trae el navegador
// (Web Speech API en Chrome y Edge, que usan el reconocimiento de Google y Microsoft).
//
// - Un toque en el micrófono: dicta un mensaje y lo envía al terminar de hablar.
// - Modo conversación (mantener o doble toque): escucha, envía, lee la respuesta en voz
//   alta y vuelve a escuchar, hasta que la persona lo apaga. Hablar o tocar el micrófono
//   mientras el agente habla lo interrumpe.
// Nada sale por voz sin que se vea en pantalla: el texto queda en el chat como siempre.

const Reconocedor = window.SpeechRecognition || window.webkitSpeechRecognition;
export const vozDisponible = () => Boolean(Reconocedor) && window.isSecureContext;

/** Texto para leer en voz alta: sin markdown, enlaces ni bloques de código. */
export function paraLeer(md) {
  return String(md || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "el enlace en pantalla")
    .replace(/[*_`#>|]/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+\n/g, "\n")
    .trim()
    .slice(0, 1500);
}

function vozEspanol() {
  const voces = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("es"));
  const orden = ["es-pe", "es-419", "es-mx", "es-us", "es-co", "es-es"];
  voces.sort((a, b) => {
    const ia = orden.indexOf(a.lang.toLowerCase());
    const ib = orden.indexOf(b.lang.toLowerCase());
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || Number(b.localService) - Number(a.localService);
  });
  return voces[0] || null;
}

/**
 * Controlador de voz de un chat.
 * opts.enviar(texto) -> Promise que termina cuando el agente terminó su turno.
 * opts.escribir(texto) muestra lo dictado en el cuadro de texto.
 * opts.estado(texto) muestra en qué está la voz.
 */
export function crearVoz({ enviar, escribir, estado, boton, nombre }) {
  let rec = null;
  let conversando = false;
  let hablando = false;
  let ocupado = false; // esperando la respuesta del agente

  const pintar = (modo) => {
    boton.dataset.modo = modo;
    boton.setAttribute("aria-pressed", String(modo !== "inactivo"));
    boton.title = conversando ? "Terminar la conversación por voz" : "Hablar (doble clic: conversación por voz)";
  };

  function callar() {
    if (hablando || speechSynthesis.speaking) speechSynthesis.cancel();
    hablando = false;
  }

  function decir(texto) {
    return new Promise((ok) => {
      const limpio = paraLeer(texto);
      if (!limpio || !("speechSynthesis" in window)) return ok();
      callar();
      const u = new SpeechSynthesisUtterance(limpio);
      const v = vozEspanol();
      if (v) u.voice = v;
      u.lang = v?.lang || "es-PE";
      u.rate = 1.05;
      u.onend = u.onerror = () => {
        hablando = false;
        if (ocupado) pintar("pensando");
        ok();
      };
      hablando = true;
      pintar("hablando");
      estado(`${nombre} está hablando. Toca el micrófono para interrumpir.`);
      speechSynthesis.speak(u);
    });
  }

  function escuchar() {
    if (ocupado) return;
    callar();
    rec = new Reconocedor();
    rec.lang = "es-PE";
    rec.interimResults = true;
    rec.continuous = false;
    let final = "";
    rec.onresult = (e) => {
      let parcial = "";
      for (const r of e.results) (r.isFinal ? (final += r[0].transcript) : (parcial += r[0].transcript));
      escribir((final + parcial).trim());
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        conversando = false;
        estado("El navegador no tiene permiso para usar el micrófono. Actívalo en el candado de la barra de direcciones.");
      } else if (e.error === "no-speech") {
        estado(conversando ? "No te escuché. Sigo atento." : "No te escuché. Toca el micrófono para intentar de nuevo.");
      }
    };
    rec.onend = () => {
      rec = null;
      const texto = final.trim();
      if (!texto) {
        if (conversando && !ocupado) return escuchar();
        pintar("inactivo");
        return;
      }
      procesar(texto);
    };
    pintar("escuchando");
    estado(conversando ? "Conversación por voz: te escucho. Doble clic en el micrófono para terminar." : "Te escucho…");
    rec.start();
  }

  async function procesar(texto) {
    escribir("");
    ocupado = true;
    pintar("pensando");
    estado(`${nombre} está respondiendo…`);
    try {
      await enviar(texto);
    } finally {
      ocupado = false;
    }
    if (conversando) escuchar();
    else {
      pintar("inactivo");
      estado("");
    }
  }

  function detener() {
    conversando = false;
    callar();
    rec?.abort();
    rec = null;
    pintar("inactivo");
    estado("");
  }

  let ultimoToque = 0;
  boton.addEventListener("click", () => {
    const ahora = Date.now();
    const doble = ahora - ultimoToque < 350;
    ultimoToque = ahora;
    if (doble) {
      // doble clic: entra o sale del modo conversación
      if (conversando) return detener();
      conversando = true;
      rec?.abort();
      return setTimeout(escuchar, 50);
    }
    if (hablando) {
      callar();
      return conversando ? escuchar() : (pintar("inactivo"), estado(""));
    }
    if (rec) {
      rec.stop(); // termina de dictar y envía
      return;
    }
    if (!ocupado) setTimeout(() => !rec && !conversando && escuchar(), 360); // espera por si es doble clic
  });

  pintar("inactivo");
  return {
    /** Lee en voz alta la respuesta del agente si la persona está hablando por voz. */
    responder: (texto) => (conversando || ocupado ? decir(texto) : Promise.resolve()),
    detener,
    /** Entra en modo conversación; si trae un primer pedido (dictado en el inicio), lo envía. */
    conversar: (primero) => {
      conversando = true;
      return primero ? procesar(primero) : escuchar();
    },
    get activa() {
      return conversando || Boolean(rec) || ocupado;
    },
  };
}
