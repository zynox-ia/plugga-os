const PUBLIC_PATHS = ["/login", "/auth/mfa", "/auth/accept-invite", "/auth/reset", "/privacidade", "/termos"];

export function paginaPublica(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}

/** Public background assets and pages except login do not need a session lookup. */
export function shouldBypassSessionCheck(pathname: string): boolean {
  return pathname.startsWith("/backgrounds/") || (pathname !== "/login" && PUBLIC_PATHS.includes(pathname));
}
