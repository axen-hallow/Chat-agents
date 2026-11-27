export type WorkspaceView = "chat" | "agents";

export type AgentStatus =
  | "inactive"
  | "waiting"
  | "running"
  | "paused"
  | "complete"
  | "failed"
  | "blocked";

export interface HealthResponse {
  status: "ok";
  service: "cleo-api";
  timestamp: string;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
