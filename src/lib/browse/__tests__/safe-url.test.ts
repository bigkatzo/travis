import { describe, expect, it } from "vitest";
import {
  isPrivateOrLocalIp,
  validateBrowseUrl,
} from "@/lib/browse/safe-url";

describe("validateBrowseUrl", () => {
  it("allows public https URLs", () => {
    const check = validateBrowseUrl("https://www.eater.com/maps/best-madrid-restaurants-38");
    expect(check.ok).toBe(true);
  });

  it("blocks non-http schemes", () => {
    expect(validateBrowseUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateBrowseUrl("ftp://example.com/a").ok).toBe(false);
  });

  it("blocks credentials in URL", () => {
    expect(validateBrowseUrl("https://user:pass@example.com/").ok).toBe(false);
  });

  it("blocks localhost and private IPs", () => {
    expect(validateBrowseUrl("http://localhost/admin").ok).toBe(false);
    expect(validateBrowseUrl("http://127.0.0.1/").ok).toBe(false);
    expect(validateBrowseUrl("http://10.0.0.5/").ok).toBe(false);
    expect(validateBrowseUrl("http://192.168.1.1/").ok).toBe(false);
    expect(validateBrowseUrl("http://169.254.169.254/latest").ok).toBe(false);
  });
});

describe("isPrivateOrLocalIp", () => {
  it("classifies RFC1918 and loopback", () => {
    expect(isPrivateOrLocalIp("10.1.2.3")).toBe(true);
    expect(isPrivateOrLocalIp("172.16.0.1")).toBe(true);
    expect(isPrivateOrLocalIp("8.8.8.8")).toBe(false);
    expect(isPrivateOrLocalIp("::1")).toBe(true);
  });
});
