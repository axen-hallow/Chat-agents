import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";

describe("GET /health", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns a machine-readable healthy status", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      service: "cleo-api"
    });
    expect(typeof response.json().timestamp).toBe("string");
  });

  it("does not expose implementation details", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.body).not.toContain("node_modules");
  });
});
