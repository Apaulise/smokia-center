export const OPENBOT_PREFIX = "ob_ro_";

// Defensa adicional cuando el cliente también adjunta cookies o X-Agent.
// La autenticación real ocurre dentro de los dos handlers de lectura.
export function openBotForbidden(request: Request, pathname: string) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer\s+ob_ro_/i.test(authorization)) return false;
  return request.method !== "GET" || !/^\/api\/openbot\/leads(?:\/[a-f0-9-]{36})?\/?$/i.test(pathname);
}
