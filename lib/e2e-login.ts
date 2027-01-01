const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLoopback(host: string | null): boolean {
  if (!host) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/**
 * The E2E-only credentials provider's authorize(): any email, no secret.
 * Besides the env gate in lib/auth.ts, it only answers requests addressed
 * to a loopback host, so a test server is only usable from its own machine.
 */
export function authorizeE2eLogin(
  credentials: Partial<Record<string, unknown>>,
  request: Request,
): { email: string; name: string } | null {
  const forwarded = request.headers.get("x-forwarded-host");
  if (!isLoopback(request.headers.get("host")) || (forwarded !== null && !isLoopback(forwarded))) return null;
  return typeof credentials.email === "string" ? { email: credentials.email, name: "E2E Tester" } : null;
}
