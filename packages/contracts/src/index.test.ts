import { describe, expect, it } from "vitest";
import type { AgentStatus, HealthResponse, WorkspaceView } from "./index.js";

describe("shared contracts", () => {
  it("exposes the two principal workspaces", () => {
    const views: WorkspaceView[] = ["chat", "agents"];
    expect(views).toHaveLength(2);
  });

  it("defines the supported agent lifecycle states", () => {
    const statuses: AgentStatus[] = [
      "inactive", "waiting", "running", "paused", "complete", "failed", "blocked"
    ];
    expect(new Set(statuses).size).toBe(7);
  });

  it("keeps the health response shape stable", () => {
    const response: HealthResponse = {
      status: "ok",
      service: "cleo-api",
      timestamp: new Date(0).toISOString()
    };
    expect(response.service).toBe("cleo-api");
  });
});
