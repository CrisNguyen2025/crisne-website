import { describe, expect, it } from "vitest";
import { containsSecret, hasMeaningfulText, maskPII } from "@/lib/ai/pii-mask";
import {
  OWNER_MEMORY_SOURCES,
  OWNER_MEMORY_TTL_PRESETS,
  cleanEvidenceSnippet,
  isOwnerMemoryTtlPreset,
  parseConfidence,
  parseSourceThreadId,
  parseValidTo,
  resolveMemoryExpiration,
  sanitizeMemoryTextForStorage,
} from "@/lib/roadmap/owner-memory";

describe("owner memory secret & PII guards", () => {
  it("detects API keys, PEM keys, credentialed URLs, high-entropy Bearer, and secret env assignments", () => {
    expect(containsSecret("sk-proj-abcdefghijklmnopqrstuvwxyz123456")).toBe(true);
    expect(containsSecret("-----BEGIN RSA PRIVATE KEY-----\nabc")).toBe(true);
    expect(containsSecret("postgres://admin:superSecretPass@db.internal:5432/app")).toBe(true);
    expect(containsSecret("Authorization: Bearer mF_9.B5f-4.1JqM99")).toBe(true);
    expect(containsSecret("BOT_ADMIN_KEY=my-very-secret-admin-key")).toBe(true);
  });

  it("does not false-positive on harmless study notes", () => {
    expect(containsSecret("Dùng Bearer JWT trong Authorization header")).toBe(false);
    expect(containsSecret("Kết nối local postgres://localhost:5432/app")).toBe(false);
    expect(containsSecret("Đọc biến API_KEY từ process.env")).toBe(false);
    expect(containsSecret("Học TypeScript strict mode và React Query")).toBe(false);
  });

  it("masks PII and distinguishes meaningful text from placeholder-only text", () => {
    const maskedEmailOnly = maskPII("Email: owner@example.com");
    expect(maskedEmailOnly).toBe("Email: [email]");
    expect(hasMeaningfulText(maskedEmailOnly)).toBe(false);
    expect(hasMeaningfulText("0912345678")).toBe(true);
    expect(hasMeaningfulText(maskPII("0912345678"))).toBe(false);
    expect(hasMeaningfulText("Học Go")).toBe(true);
    expect(hasMeaningfulText(maskPII("Dùng email owner@example.com cho môi trường staging"))).toBe(
      true,
    );
  });

  it("sanitizes memory text and parses provenance metadata", () => {
    expect(OWNER_MEMORY_SOURCES).toEqual(["explicit", "suggested", "observed"]);

    const rejected = sanitizeMemoryTextForStorage("ghp_1234567890abcdef123456");
    expect(rejected.ok).toBe(false);

    const piiOnly = sanitizeMemoryTextForStorage("SĐT: 0912345678");
    expect(piiOnly.ok).toBe(false);

    const valid = sanitizeMemoryTextForStorage("  Email test owner@example.com dùng cho CI  ");
    expect(valid).toEqual({
      ok: true,
      content: "Email test [email] dùng cho CI",
    });

    expect(cleanEvidenceSnippet("sk-proj-abcdefghijklmnopqrstuvwxyz123456")).toBeNull();
    expect(cleanEvidenceSnippet("Liên hệ owner@example.com khi deploy")).toBe(
      "Liên hệ [email] khi deploy",
    );

    expect(parseConfidence(0.8567)).toEqual({ ok: true, value: 0.857 });
    expect(parseConfidence(1.5).ok).toBe(false);
    expect(parseValidTo("2026-12-31T00:00:00.000Z").ok).toBe(true);
    expect(parseValidTo("not-a-date").ok).toBe(false);
    expect(parseSourceThreadId("thread_abc-123:01")).toBe("thread_abc-123:01");
    expect(parseSourceThreadId("bad thread id!")).toBeNull();
  });

  it("resolves ttl presets (1h, 24h, 7d, 30d, none) and explicit validTo", () => {
    expect(OWNER_MEMORY_TTL_PRESETS).toEqual(["1h", "24h", "7d", "30d", "none"]);
    expect(isOwnerMemoryTtlPreset("7d")).toBe(true);
    expect(isOwnerMemoryTtlPreset("2y")).toBe(false);

    const anchor = new Date("2026-12-14T00:00:00.000Z");
    expect(resolveMemoryExpiration({}, anchor)).toEqual({
      ok: true,
      provided: false,
      value: null,
    });
    expect(resolveMemoryExpiration({ ttl: "1h" }, anchor)).toEqual({
      ok: true,
      provided: true,
      value: new Date("2026-12-14T01:00:00.000Z"),
    });
    expect(resolveMemoryExpiration({ ttl: "24h" }, anchor)).toEqual({
      ok: true,
      provided: true,
      value: new Date("2026-12-15T00:00:00.000Z"),
    });
    expect(resolveMemoryExpiration({ ttl: "7d" }, anchor)).toEqual({
      ok: true,
      provided: true,
      value: new Date("2026-12-21T00:00:00.000Z"),
    });
    expect(resolveMemoryExpiration({ ttl: "30d" }, anchor)).toEqual({
      ok: true,
      provided: true,
      value: new Date("2027-01-13T00:00:00.000Z"),
    });
    expect(resolveMemoryExpiration({ ttl: "none", validTo: "2026-12-31T00:00:00.000Z" }, anchor)).toEqual({
      ok: true,
      provided: true,
      value: null,
    });
    expect(resolveMemoryExpiration({ validTo: "2026-12-20T00:00:00.000Z" }, anchor)).toEqual({
      ok: true,
      provided: true,
      value: new Date("2026-12-20T00:00:00.000Z"),
    });
    expect(resolveMemoryExpiration({ ttl: "99d" }, anchor).ok).toBe(false);
  });
});
