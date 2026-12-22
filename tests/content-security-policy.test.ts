import { afterEach, describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { contentSecurityPolicy } from "@/lib/content-security-policy";
import { config } from "@/proxy";

const matches = (url: string) =>
  unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

afterEach(() => vi.unstubAllEnvs());

describe("politique de sécurité des scripts", () => {
  it("refuse les scripts en ligne sans jeton et eval", () => {
    vi.stubEnv("NODE_ENV", "production");
    const policy = contentSecurityPolicy("abc");
    expect(policy).toContain("'nonce-abc'");
    expect(policy).not.toContain("'unsafe-inline'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toContain("vercel.live");
    expect(policy).toContain("frame-ancestors 'none'");
  });

  it.each(["/", "/login", "/items/abc", "/apikeys", "/lieux/st.-mark"])(
    "couvre la page %s",
    (url) => expect(matches(url)).toBe(true),
  );

  it.each([
    "/api/items",
    "/mcp",
    "/.well-known/oauth-authorization-server",
    "/_next/static/chunks/a.js",
    "/draco/draco_decoder.wasm",
    "/robots.txt",
  ])("laisse passer %s", (url) => expect(matches(url)).toBe(false));
});
