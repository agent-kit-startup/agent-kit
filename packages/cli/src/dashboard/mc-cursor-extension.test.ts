import { describe, expect, it } from "vitest";
import {
  extractStartUrl,
  generateSessionToken,
  isLoopbackLiteralHost,
  pickFramedSource,
  withToken,
} from "../../../mc-cursor-extension/src/logic.mjs";

describe("mc-cursor-extension logic (p3 spike)", () => {
  describe("isLoopbackLiteralHost", () => {
    it("accepts exactly the three loopback literals (and their bracket form)", () => {
      expect(isLoopbackLiteralHost("127.0.0.1")).toBe(true);
      expect(isLoopbackLiteralHost("localhost")).toBe(true);
      expect(isLoopbackLiteralHost("LOCALHOST")).toBe(true);
      expect(isLoopbackLiteralHost("::1")).toBe(true);
      expect(isLoopbackLiteralHost("[::1]")).toBe(true);
    });
    it("refuses rebinding-shaped names and empty input", () => {
      expect(isLoopbackLiteralHost("evil.example")).toBe(false);
      expect(isLoopbackLiteralHost("localhost.evil.example")).toBe(false);
      expect(isLoopbackLiteralHost("")).toBe(false);
      expect(isLoopbackLiteralHost(null)).toBe(false);
      expect(isLoopbackLiteralHost("0.0.0.0")).toBe(false);
    });
  });

  describe("pickFramedSource", () => {
    it("local workspace: frames the printed URL and adds the token once", () => {
      const src = pickFramedSource({
        url: "http://127.0.0.1:3333/",
        token: "tok123",
      });
      expect(src).toEqual({ kind: "frame", href: "http://127.0.0.1:3333/?token=tok123" });
      const again = pickFramedSource({
        url: "http://127.0.0.1:3333/?token=existing",
        token: "tok123",
      });
      expect(again).toEqual({ kind: "frame", href: "http://127.0.0.1:3333/?token=existing" });
    });

    it("remote workspace with a loopback forward: frames the resolved URI", () => {
      const src = pickFramedSource({
        url: "http://127.0.0.1:3333/",
        token: "tok123",
        resolvedUriString: "http://127.0.0.1:4123/",
      });
      expect(src).toEqual({ kind: "frame", href: "http://127.0.0.1:4123/?token=tok123" });
    });

    it("remote workspace whose forward is not a loopback literal: copies, frames nothing", () => {
      const src = pickFramedSource({
        url: "http://127.0.0.1:3333/",
        token: "tok123",
        resolvedUriString: "http://tunnel-host.example:4123/",
      });
      expect(src.kind).toBe("copy");
      if (src.kind === "copy") {
        expect(src.text).toBe("http://127.0.0.1:3333/?token=tok123");
        expect(src.reason).toContain("not a loopback literal");
      }
    });

    it("unparseable resolved URI: copies, frames nothing", () => {
      const src = pickFramedSource({
        url: "http://127.0.0.1:3333/",
        token: null,
        resolvedUriString: "not a uri",
      });
      expect(src.kind).toBe("copy");
    });

    it("no URL yet: copy with a reason", () => {
      const src = pickFramedSource({ url: null });
      expect(src.kind).toBe("copy");
      if (src.kind === "copy") expect(src.reason).toBeTruthy();
    });
  });

  describe("withToken", () => {
    it("appends ?token= only when absent and does not double-encode", () => {
      expect(withToken("http://127.0.0.1:3333/", "abc")).toBe("http://127.0.0.1:3333/?token=abc");
      expect(withToken("http://127.0.0.1:3333/?a=1", "abc")).toBe(
        "http://127.0.0.1:3333/?a=1&token=abc",
      );
      expect(withToken("http://127.0.0.1:3333/?token=old", "new")).toBe(
        "http://127.0.0.1:3333/?token=old",
      );
      expect(withToken("http://127.0.0.1:3333/", null)).toBe("http://127.0.0.1:3333/");
    });
  });

  describe("extractStartUrl", () => {
    it("finds the bare URL line the starter prints", () => {
      expect(extractStartUrl("http://127.0.0.1:3333/\n")).toBe("http://127.0.0.1:3333/");
      expect(
        extractStartUrl("starting...\nhttp://127.0.0.1:3402/\nMission Control running\n"),
      ).toBe("http://127.0.0.1:3402/");
    });
    it("returns null when no URL line is present", () => {
      expect(extractStartUrl("no url here\n")).toBe(null);
      expect(extractStartUrl("")).toBe(null);
      expect(extractStartUrl(null)).toBe(null);
      // A mention inside a longer line is not the starter's bare URL line.
      expect(extractStartUrl("see http://127.0.0.1:3333/ in the log\n")).toBe(null);
    });
  });

  describe("generateSessionToken", () => {
    it("uses the same 24-byte base64url format as the broadcast token", () => {
      const fake = (n) => Buffer.alloc(n, 7);
      const token = generateSessionToken(fake);
      expect(token).toHaveLength(32); // 24 bytes -> 32 base64url chars
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    });
  });
});
