// Conversación por voz con el agente, de ida y vuelta (Web Speech API de Chrome y Edge).
//
// El micrófono queda abierto durante toda la conversación, también mientras el agente
// piensa o habla:
// - Si hablas mientras el agente habla, se calla al instante y te escucha.
// - Si hablas mientras piensa, se cancela esa respuesta y atiende lo nuevo, junto con lo
//   que le habías dicho antes (como cuando corriges a alguien a media frase).
// - Mientras hay un borrador esperando tu aprobación, lo que digas no cancela nada:
//   aprobar o rechazar se hace con el botón, para que nada salga sin que lo veas.
// Para no confundir su propia voz con la tuya, se descarta lo que el micrófono capte que
// repite lo que el agente está diciendo. Con audífonos funciona mejor.
// Todo queda escrito en el chat como siempre.

const Reconocedor = window.SpeechRecognition || window.webkitSpeechRecognition;
export const vozDisponible = () => Boolean(Reconocedor) && window.isSecureContext;

const PAUSA_MS = 900; // silencio que da por terminada tu frase antes de enviarla
const MIN_PALABRAS_INTERRUMPIR = 2;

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

/** Frases cortas: se interrumpen al instante y evitan el corte de Chrome en textos largos. */
function frases(texto) {
  return (texto.match(/[^.!?;:\n]+[.!?;:]?/g) || []).map((f) => f.trim()).filter(Boolean);
}

const palabras = (t) =>
  String(t)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .match(/[a-zñ0-9]{3,}/g) || [];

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
 * enviar(texto, turno): envía al agente y termina cuando acaba su turno. Debe asignar
 *   turno.cancelar = () => … para poder cortarlo si la persona lo interrumpe.
 * escribir(texto): muestra lo que vas diciendo en el cuadro de texto.
 * estado(texto): una línea con lo que está pasando.
 */
export function crearVoz({ enviar, escribir, estado, boton, nombre }) {
  let rec = null;
  let conversando = false;
  let hablando = false;
  let dicho = new Set(); // palabras que el agente dijo hace poco (para descartar su eco)
  let turno = null; // { texto, cancelar } mientras el agente piensa
  let esperandoAprobacion = false;
  let frase = ""; // lo que llevas dicho y aún no se envía
  let pausa = null;

  const pintar = (modo) => {
    boton.dataset.modo = modo;
    boton.setAttribute("aria-pressed", String(conversando));
    boton.title = conversando ? "Terminar la conversación por voz" : `Conversar por voz con ${nombre}`;
  };
  const modo = () => (hablando ? "hablando" : turno ? "pensando" : conversando ? "escuchando" : "inactivo");
  const refrescar = () => {
    pintar(modo());
    if (!conversando) return estado("");
    if (esperandoAprobacion) return estado("Revisa el borrador en pantalla y apruébalo o recházalo con el botón.");
    if (hablando) return estado(`${nombre} está hablando. Háblale para interrumpirlo.`);
    if (turno) return estado(`${nombre} está pensando. Si quieres cambiar algo, díselo.`);
    estado("Te escucho. Toca el micrófono para terminar.");
  };

  // ---------------------------------------------------------------- hablar
  let generacion = 0; // cada decir() es una generación; los avisos de una vieja se ignoran

  function callar() {
    generacion++;
    if (hablando || speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    hablando = false;
  }

  function decir(texto) {
    const partes = frases(paraLeer(texto));
    if (!partes.length || !("speechSynthesis" in window)) return Promise.resolve();
    callar();
    const mia = generacion;
    const vigente = () => mia === generacion;
    dicho = new Set(palabras(texto));
    const v = vozEspanol();
    hablando = true;
    refrescar();
    return new Promise((ok) => {
      partes.forEach((p, i) => {
        const u = new SpeechSynthesisUtterance(p);
        if (v) u.voice = v;
        u.lang = v?.lang || "es-PE";
        u.rate = 1.08;
        u.onerror = () => {
          if (vigente()) {
            hablando = false;
            refrescar();
          }
          ok();
        };
        if (i === partes.length - 1)
          u.onend = () => {
            if (!vigente()) return ok();
            hablando = false;
            setTimeout(() => !hablando && (dicho = new Set()), 1500); // el eco llega con retraso
            refrescar();
            ok();
          };
        speechSynthesis.speak(u);
      });
    });
  }

  /** ¿Lo que captó el micrófono es el propio agente hablando por los parlantes? */
  function esEco(texto) {
    const p = palabras(texto);
    if (!p.length) return true;
    if (!dicho.size) return false;
    const repetidas = p.filter((w) => dicho.has(w)).length;
    return repetidas / p.length >= 0.6;
  }

  // ---------------------------------------------------------------- escuchar
  function abrirMicrofono() {
    if (rec || !conversando) return;
    const este = new Reconocedor();
    rec = este;
    este.lang = "es-PE";
    este.interimResults = true;
    este.continuous = true;
    este.onresult = (e) => {
      if (rec !== este) return;
      if (esperandoAprobacion) return;
      let final = "";
      let parcial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript;
        else parcial += r[0].transcript;
      }
      const oido = (final || parcial).trim();
      if (!oido || esEco(oido)) return;
      // Te está escuchando: si el agente hablaba, se calla en cuanto dices algo.
      if (hablando && palabras(oido).length >= MIN_PALABRAS_INTERRUMPIR) {
        callar();
        refrescar();
      }
      clearTimeout(pausa);
      if (final) frase = `${frase} ${final}`.trim();
      escribir(`${frase} ${parcial}`.trim());
      pausa = setTimeout(cerrarFrase, PAUSA_MS);
    };
    este.onerror = (e) => {
      if (rec !== este) return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        conversando = false;
        estado("El navegador no tiene permiso para usar el micrófono. Actívalo en el candado de la barra de direcciones.");
        pintar("inactivo");
      }
    };
    // Chrome cierra el reconocimiento tras un rato de silencio: se reabre mientras dure la conversación.
    este.onend = () => {
      if (rec !== este) return; // un reconocedor viejo (abortado) no toca al actual
      rec = null;
      if (conversando) setTimeout(abrirMicrofono, 150);
    };
    este.start();
  }

  let cancelando = null; // { textos } mientras se corta un turno: lo que digas se suma

  async function cerrarFrase() {
    const texto = frase.trim();
    frase = "";
    if (!texto || !conversando) return;
    escribir("");
    if (cancelando) {
      cancelando.textos.push(texto);
      return;
    }
    if (turno) {
      // Lo interrumpiste mientras pensaba: se corta esa respuesta y va todo junto.
      const previo = turno;
      const corte = { textos: [texto] };
      cancelando = corte;
      estado(`Entendido, ${nombre} cambia de rumbo…`);
      try {
        await previo.cancelar?.();
      } finally {
        cancelando = null;
      }
      if (turno === previo) turno = null;
      if (!conversando) return refrescar();
      return procesar(`${previo.texto}\n\n(Te interrumpo) ${corte.textos.join(" ")}`);
    }
    callar();
    procesar(texto);
  }

  async function procesar(texto) {
    const mio = { texto, cancelar: null };
    turno = mio;
    refrescar();
    try {
      await enviar(texto, mio);
    } catch {
      /* el chat ya muestra el error */
    }
    if (turno === mio) turno = null;
    refrescar();
  }

  // ---------------------------------------------------------------- encender y apagar
  function conversar(primero) {
    conversando = true;
    speechSynthesis.getVoices(); // Chrome carga las voces la primera vez que se piden
    abrirMicrofono();
    refrescar();
    if (primero) procesar(primero);
  }

  function detener() {
    conversando = false;
    clearTimeout(pausa);
    frase = "";
    callar();
    rec?.abort();
    rec = null;
    refrescar();
  }

  boton.addEventListener("click", () => (conversando ? detener() : conversar()));
  pintar("inactivo");

  return {
    /** Lee en voz alta la respuesta del agente si la conversación es por voz. */
    responder: (texto) => (conversando ? decir(texto) : Promise.resolve()),
    /** Un borrador espera aprobación: la voz no corta el turno hasta que se decida. */
    esperarAprobacion: (si) => {
      esperandoAprobacion = si;
      if (si) {
        clearTimeout(pausa);
        frase = "";
        escribir("");
      }
      refrescar();
    },
    conversar,
    detener,
    get activa() {
      return conversando;
    },
  };
}
