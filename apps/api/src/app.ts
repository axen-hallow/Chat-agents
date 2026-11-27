import Fastify from "fastify";
import type { HealthResponse } from "@cleo/contracts";

export function buildApp() {
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test"
  });

  app.get<{ Reply: HealthResponse }>("/health", async () => ({
    status: "ok",
    service: "cleo-api",
    timestamp: new Date().toISOString()
  }));

  return app;
}
