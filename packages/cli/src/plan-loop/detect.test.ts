import { describe, expect, it } from "vitest";
import { DETECT_ORDER, detectAgentBackend, INSTALL_HINTS, listDetectBackendIds } from "./detect.js";

describe("detectAgentBackend", () => {
  it("auto picks the first available binary in DETECT_ORDER", async () => {
    const seen: string[] = [];
    const result = await detectAgentBackend("auto", async (bin) => {
      seen.push(bin);
      if (bin === "claude") return "/usr/bin/claude";
      return null;
    });
    expect(DETECT_ORDER[0]).toBe("cursor-agent");
    expect(seen).toEqual(["cursor-agent", "claude"]);
    expect(result).toEqual({ ok: true, id: "claude", bin: "/usr/bin/claude" });
  });

  it("auto prefers cursor-agent when both exist", async () => {
    const result = await detectAgentBackend("auto", async (bin) =>
      bin === "cursor-agent" ? "/opt/cursor-agent" : "/usr/bin/claude",
    );
    expect(result).toEqual({ ok: true, id: "cursor-agent", bin: "/opt/cursor-agent" });
  });

  it("fails clearly when auto finds none", async () => {
    const result = await detectAgentBackend("auto", async () => null);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("No agent CLI found on PATH");
    expect(result.message).toContain(INSTALL_HINTS["cursor-agent"]);
    expect(result.message).toContain(INSTALL_HINTS.claude);
  });

  it("fails a pinned missing binary with an install hint", async () => {
    const result = await detectAgentBackend("cursor-agent", async () => null);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("cursor-agent not found on PATH");
    expect(result.message).toContain("cursor.com/docs/cli");
  });

  it("rejects unknown ids and GLM stubs", async () => {
    const unknown = await detectAgentBackend("ultracode", async () => "/fake");
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.message).toContain("Unknown backend 'ultracode'");
      expect(unknown.message).toContain("auto, cursor-agent, claude");
    }

    const glm = await detectAgentBackend("glm", async () => "/opt/glm");
    expect(glm.ok).toBe(false);
    if (!glm.ok) {
      expect(glm.message).toContain("No documented GLM CLI binary");
      expect(glm.message).not.toContain("/opt/glm");
    }
  });

  it("codex is explicit-only: auto never picks it, --backend codex resolves it", async () => {
    const seen: string[] = [];
    const auto = await detectAgentBackend("auto", async (bin) => {
      seen.push(bin);
      return bin === "codex" ? "/usr/bin/codex" : null;
    });
    expect(auto.ok).toBe(false);
    expect(seen).not.toContain("codex");
    expect(await detectAgentBackend("codex", async () => "/usr/bin/codex")).toEqual({
      ok: true,
      id: "codex",
      bin: "/usr/bin/codex",
    });
  });

  it("lists auto plus concrete backends", () => {
    expect(listDetectBackendIds()).toEqual([
      "auto",
      "cursor-agent",
      "claude",
      "codex",
      "cursor-acp",
      "openrouter",
      "local",
    ]);
  });

  it("openrouter is explicit-only: auto never picks it, and it resolves `ori` not `claude`", async () => {
    const seen: string[] = [];
    const auto = await detectAgentBackend("auto", async (bin) => {
      seen.push(bin);
      return bin === "ori" ? "/usr/local/bin/ori" : null;
    });
    expect(auto.ok).toBe(false);
    expect(seen).not.toContain("ori");
    // `ori` on PATH must not make `auto` resolve to openrouter: the id is
    // explicit-only because it bills an OpenRouter account.
    expect(
      await detectAgentBackend("openrouter", async (bin) =>
        bin === "ori" ? "/usr/local/bin/ori" : "/usr/bin/claude",
      ),
    ).toEqual({ ok: true, id: "openrouter", bin: "/usr/local/bin/ori" });
  });

  it("openrouter without ori fails with the Ori install hint and never falls back to claude", async () => {
    // A first-party `claude` IS on PATH: the backend must still refuse rather
    // than run it, which would bill Anthropic instead of OpenRouter.
    const result = await detectAgentBackend("openrouter", async (bin) =>
      bin === "claude" ? "/usr/bin/claude" : null,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("ori not found on PATH");
    expect(result.message).toContain("ori login");
    expect(result.message).toContain("instead of OpenRouter");
  });

  it("cursor-acp resolves cursor-agent, not an id-named binary", async () => {
    // BACKEND_BIN guard: a backend id is not always the binary name.
    const result = await detectAgentBackend("cursor-acp", async (bin) =>
      bin === "cursor-agent" ? "/opt/cursor-agent" : null,
    );
    expect(result).toEqual({ ok: true, id: "cursor-acp", bin: "/opt/cursor-agent" });
  });
});
