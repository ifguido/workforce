// Error envelope (MASTER_PLAN §4.4): code, message, retryable, operationId, safe details.
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryable = false,
    public readonly details?: Record<string, unknown>,
    public readonly operationId?: string,
  ) {
    super(message);
  }
}

export const errors = {
  validation: (message: string, details?: Record<string, unknown>) => new AppError(422, "VALIDATION_FAILED", message, false, details),
  policy: (message: string, details?: Record<string, unknown>) => new AppError(422, "POLICY_DENIED", message, false, details),
  notFound: (what: string) => new AppError(404, "NOT_FOUND", `${what} not found`),
  conflict: (message: string, details?: Record<string, unknown>) => new AppError(409, "CONFLICT", message, false, details),
  runtimeOffline: (message: string, details?: Record<string, unknown>) => new AppError(503, "RUNTIME_UNAVAILABLE", message, true, details),
  unauthorized: () => new AppError(401, "UNAUTHORIZED", "Sign in required"),
  forbidden: (message = "Request rejected") => new AppError(403, "FORBIDDEN", message),
};
