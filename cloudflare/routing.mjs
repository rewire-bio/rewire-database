// Origins are fixed; request paths cannot select an arbitrary backend.
export const FUNCTIONS_ORIGIN = "https://europe-west2-rewire-it.cloudfunctions.net";
export const FUNCTIONS_PATH = "/contributions";
// Firebase Auth's hosted helper remains infrastructure for email-link sign-in.
// It is independent of our website Hosting deployment and contains no archive.
export const AUTH_ORIGIN = "https://rewire-it.firebaseapp.com";
export const PROXY_PREFIXES = ["/api", "/__/auth"];
/** Public catalogue procedures, served by the frontend from the release its image embeds.
 * A batch is routed there only if every procedure in it is a catalogue procedure. */
export function isCatalogueApi(pathname) {
  if (!pathname.startsWith("/api/trpc/")) return false;
  const procedures = pathname.slice("/api/trpc/".length).split(",");
  return procedures.every(name => /^catalogue\.[A-Za-z]+$/.test(name));
}
/** The keyless read-only JSON API (/api/v1), served by the frontend from the same release. */
export function isPublicApi(pathname) {
  return pathname === "/api/v1" || pathname.startsWith("/api/v1/");
}
/** The hosted read-only Streamable HTTP MCP endpoint (/mcp), served from the same release. */
export function isMcpEndpoint(pathname) {
  return pathname === "/mcp" || pathname === "/mcp/";
}
/** Submissions, curation and sign-in go to Firebase; everything else to the frontend. */
export function isProxied(pathname) {
  return !isCatalogueApi(pathname) && !isPublicApi(pathname) && !isMcpEndpoint(pathname) && PROXY_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
export function isDownload(pathname) {
  return pathname === "/omics" || pathname.startsWith("/omics/") || pathname === "/benchmark-literature" || pathname.startsWith("/benchmark-literature/");
}
export function backendUrl(url) {
  const api = url.pathname === "/api" || url.pathname.startsWith("/api/");
  return new URL((api ? FUNCTIONS_PATH : "") + url.pathname + url.search, api ? FUNCTIONS_ORIGIN : AUTH_ORIGIN);
}
