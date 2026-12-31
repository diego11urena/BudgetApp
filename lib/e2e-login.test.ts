import { describe, expect, it } from "vitest";
import { authorizeE2eLogin } from "@/lib/e2e-login";

function req(host: string | null, extra: Record<string, string> = {}): Request {
  const headers = new Headers(extra);
  if (host !== null) headers.set("host", host);
  return new Request("http://placeholder/api/auth/callback/e2e", { method: "POST", headers });
}

describe("authorizeE2eLogin", () => {
  it.each(["localhost:3000", "localhost", "127.0.0.1:3000", "[::1]:3000", "LOCALHOST:3000"])(
    "signs in on a loopback host (%s)",
    (host) => {
      expect(authorizeE2eLogin({ email: "a@e2e.test" }, req(host))).toEqual({
        email: "a@e2e.test",
        name: "E2E Tester",
      });
    },
  );

  it.each(["192.168.0.22:3000", "10.0.0.5", "balboa.example.com", "localhost.example.com", "127.0.0.1.nip.io"])(
    "refuses a non-loopback host (%s)",
    (host) => {
      expect(authorizeE2eLogin({ email: "a@e2e.test" }, req(host))).toBeNull();
    },
  );

  it("refuses when the Host header is missing", () => {
    expect(authorizeE2eLogin({ email: "a@e2e.test" }, req(null))).toBeNull();
  });

  it("refuses when a forwarded host isn't loopback", () => {
    expect(
      authorizeE2eLogin({ email: "a@e2e.test" }, req("localhost:3000", { "x-forwarded-host": "balboa.example.com" })),
    ).toBeNull();
  });

  it("refuses a missing or non-string email", () => {
    expect(authorizeE2eLogin({}, req("localhost:3000"))).toBeNull();
    expect(authorizeE2eLogin({ email: 42 }, req("localhost:3000"))).toBeNull();
  });
});
