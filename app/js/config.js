// Dónde está la API. Vacío = mismo origen (FastAPI sirve estas pantallas).
// Al publicar en GitHub Pages, scripts/publicar_pages.py reemplaza esta línea por la URL
// pública de la API (ngrok). En ese modo la sesión viaja como cabecera Bearer guardada en
// localStorage, porque una cookie de otro dominio sería de terceros.
export const API_BASE = "https://prisoners-fix-folding-night.trycloudflare.com";

export const remote = API_BASE !== "";
const KEY = "iseg_sesion";

export const apiUrl = (path) => API_BASE + path;
export const fetchCredentials = remote ? "omit" : "same-origin";

export function getToken() {
  try {
    return localStorage.getItem(KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {
    /* almacenamiento bloqueado: la sesión dura lo que la página */
  }
}

/** Cabeceras para la API remota: sesión Bearer y salto del aviso de ngrok. */
export function authHeaders() {
  if (!remote) return {};
  const h = { "ngrok-skip-browser-warning": "1" };
  const t = getToken();
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

/** GET autenticado que devuelve un Blob (descargas e iframes que no pueden llevar cabeceras). */
export async function fetchBlob(path) {
  const res = await fetch(apiUrl(path), { headers: authHeaders(), credentials: fetchCredentials });
  if (!res.ok) throw new Error(`No se pudo descargar (${res.status}).`);
  const name = /filename="?([^";]+)"?/.exec(res.headers.get("content-disposition") || "")?.[1];
  return { blob: await res.blob(), name };
}

/** Descarga un archivo de la API: en el mismo origen basta el enlace; remoto, va por fetch. */
export async function download(path, fallbackName) {
  if (!remote) {
    location.href = path;
    return;
  }
  const { blob, name } = await fetchBlob(path);
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name || fallbackName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Propiedades de un enlace de descarga a la API (sirven para el helper el()). */
export function downloadProps(path, fallbackName) {
  return {
    href: apiUrl(path),
    download: "",
    onclick: remote
      ? (e) => {
          e.preventDefault();
          download(path, fallbackName).catch((err) => alert(err.message));
        }
      : undefined,
  };
}

// Misma política que el servidor pone al tablero (TABLERO_CSP), para cuando el HTML llega
// por fetch y se muestra con srcdoc: sin red, sin formularios, solo su propio código.
const TABLERO_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; ' +
  "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; " +
  "connect-src 'none'; form-action 'none'; base-uri 'none'\">";

/** HTML del tablero con la CSP antes de cualquier contenido (solo el doctype va delante). */
export function withTableroCsp(html) {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return doctype + TABLERO_META + html.slice(doctype.length);
}
