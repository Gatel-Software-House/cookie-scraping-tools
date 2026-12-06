/**
 * Custom error types for cookie operations
 */

export class CookieError extends Error {
  constructor(message: string, public code: string, public details?: unknown) {
    super(message);
    this.name = "CookieError";
  }
}

export class ValidationError extends CookieError {
  constructor(message: string, details?: unknown) {
    super(message, "VALIDATION_ERROR", details);
    this.name = "ValidationError";
  }
}

export class PermissionError extends CookieError {
  constructor(message: string, details?: unknown) {
    super(message, "PERMISSION_ERROR", details);
    this.name = "PermissionError";
  }
}

export class UnsupportedError extends CookieError {
  constructor(message: string, details?: unknown) {
    super(message, "UNSUPPORTED_ERROR", details);
    this.name = "UnsupportedError";
  }
}

export class SchemaError extends CookieError {
  constructor(message: string, details?: unknown) {
    super(message, "SCHEMA_ERROR", details);
    this.name = "SchemaError";
  }
}
