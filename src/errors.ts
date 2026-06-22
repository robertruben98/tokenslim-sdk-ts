/**
 * Typed error hierarchy for the TokenSlim SDK.
 *
 * All errors raised by the SDK extend {@link TokenslimError}, so callers can
 * `catch (e) { if (e instanceof TokenslimError) ... }` to handle SDK failures
 * distinctly from arbitrary runtime errors.
 */

/** Base class for every error raised by the SDK. */
export class TokenslimError extends Error {
  /** Optional underlying cause (network error, parse error, etc.). */
  public override readonly cause?: unknown;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "TokenslimError";
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
    // Restore prototype chain across the ES5 transpilation boundary.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Raised when the SDK cannot reach an upstream provider/transport. */
export class TokenslimConnectionError extends TokenslimError {
  constructor(message = "Failed to connect to the upstream provider.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TokenslimConnectionError";
  }
}

/** Raised when credentials are missing or rejected. */
export class TokenslimAuthError extends TokenslimError {
  constructor(message = "Authentication failed: missing or invalid credentials.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TokenslimAuthError";
  }
}

/** Raised when compression itself fails (e.g. malformed messages). */
export class TokenslimCompressError extends TokenslimError {
  constructor(message = "Compression failed.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TokenslimCompressError";
  }
}
