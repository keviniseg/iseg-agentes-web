// Acceso a la API con la sesión de la app (cookie HttpOnly); sin tokens en la URL.

import { apiUrl, authHeaders, fetchCredentials, remote, setToken } from "./config.js";

const params = new URLSearchParams(location.search);

/** Solo enlaces http(s): un trace_url "javascript:..." no debe poder ejecutarse. */
export function safeUrl(value) {
  try {
    const u = new URL(value, location.origin);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export async function api(path, { method = "GET", body, headers = {} } = {}) {
  const h = { ...authHeaders(), ...headers };
  if (method !== "GET") h["X-ISEG-CSRF"] = "1"; // la API exige esta cabecera en mutaciones
  if (body !== undefined) h["Content-Type"] = "application/json";
  const res = await fetch(apiUrl(path), {
    method,
    headers: h,
    credentials: fetchCredentials,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) {
    // Sin sesión: la oficina usa la misma cuenta que la app (rol admin).
    location.href = "../app/";
    throw new Error("Inicia sesión");
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = (await res.json()).detail ?? detail;
    } catch {
      /* respuesta sin JSON */
    }
    throw new Error(`${res.status}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
  const type = res.headers.get("content-type") || "";
  return type.includes("json") ? res.json() : res.text();
}

/** URL del stream SSE (EventSource envía la cookie de sesión del mismo origen). */
export function eventsUrl(runId) {
  const q = new URLSearchParams();
  if (runId) q.set("run_id", runId);
  const s = q.toString();
  return apiUrl(`/events${s ? `?${s}` : ""}`);
}

/**
 * EventSource del mismo origen, o un equivalente sobre fetch cuando la API está en otro
 * dominio (EventSource no puede mandar la cabecera Bearer ni saltar el aviso de ngrok).
 * Expone lo que usa la oficina: addEventListener(tipo, fn({data})), onopen, onerror.
 */
export function openEvents(url) {
  if (!remote) return new EventSource(url);
  const listeners = new Map();
  const ctrl = new AbortController();
  const es = {
    onopen: null,
    onerror: null,
    addEventListener: (t, fn) => listeners.set(t, [...(listeners.get(t) || []), fn]),
    close: () => ctrl.abort(),
  };
  const emit = (type, data) => (listeners.get(type) || []).forEach((fn) => fn({ data }));
  (async function loop() {
    while (!ctrl.signal.aborted) {
      try {
        const res = await fetch(url, {
          headers: { ...authHeaders(), Accept: "text/event-stream" },
          credentials: fetchCredentials,
          signal: ctrl.signal,
        });
        if (res.status === 401 || res.status === 403) {
          // Sesión vencida o cerrada: reintentar no sirve, se vuelve a ingresar.
          setToken("");
          location.href = "../app/";
          return;
        }
        if (!res.ok || !res.body) throw new Error(String(res.status));
        es.onopen?.();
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
            if (data.length) emit(type, data.join("\n"));
          }
        }
      } catch {
        /* se reintenta abajo */
      }
      if (ctrl.signal.aborted) return;
      es.onerror?.();
      await new Promise((r) => setTimeout(r, 3000)); // como EventSource: reconecta solo
    }
  })();
  return es;
}

export const urlParams = params;
