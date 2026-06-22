import { compress, simulate } from "./compress.js";
import {
  TokenslimAuthError,
  TokenslimCompressError,
  TokenslimConnectionError,
  TokenslimError,
} from "./errors.js";
import type {
  CompressOptions,
  CompressResult,
  Message,
  SimulateResult,
} from "./types.js";

/** Configuration for a {@link TokenslimClient}. */
export interface TokenslimClientOptions {
  /**
   * API key for the hosted TokenSlim service. Optional in M0 — compression
   * runs locally — but validated eagerly so misconfiguration surfaces early
   * rather than on first network call.
   */
  apiKey?: string;
  /** Base URL of the hosted service, used by later milestones. */
  baseUrl?: string;
  /** Default compression options applied to every call. */
  defaults?: CompressOptions;
}

/**
 * High-level entry point that wraps {@link compress} / {@link simulate} with
 * shared configuration and the typed error hierarchy.
 *
 * In M0 the client performs compression locally; `apiKey`/`baseUrl` are stored
 * for the forthcoming hosted-service transport. All thrown errors are
 * instances of {@link TokenslimError} so callers can branch on subtype.
 */
export class TokenslimClient {
  readonly #apiKey: string | undefined;
  readonly #baseUrl: string;
  readonly #defaults: CompressOptions;

  constructor(options: TokenslimClientOptions = {}) {
    if (options.apiKey !== undefined && options.apiKey.trim().length === 0) {
      throw new TokenslimAuthError("`apiKey` was provided but is empty.");
    }
    this.#apiKey = options.apiKey;
    this.#baseUrl = options.baseUrl ?? "https://api.tokenslim.ai";
    this.#defaults = options.defaults ?? {};

    if (options.baseUrl !== undefined) {
      try {
        // eslint-disable-next-line no-new
        new URL(options.baseUrl);
      } catch (cause) {
        throw new TokenslimConnectionError(`Invalid baseUrl: ${options.baseUrl}`, { cause });
      }
    }
  }

  /** The configured base URL (read-only). */
  get baseUrl(): string {
    return this.#baseUrl;
  }

  /** Whether an API key was supplied. */
  get hasApiKey(): boolean {
    return this.#apiKey !== undefined;
  }

  /**
   * Compress a message array, merging per-call options over the client
   * defaults. Wraps any failure in a {@link TokenslimError} subtype.
   */
  async compress<M extends Message = Message>(
    messages: readonly M[],
    options: CompressOptions = {},
  ): Promise<CompressResult<M>> {
    try {
      return await compress<M>(messages, { ...this.#defaults, ...options });
    } catch (err) {
      throw this.#wrap(err);
    }
  }

  /** Count tokens without compressing. Wraps failures like {@link compress}. */
  async simulate(
    messages: readonly Message[],
    options: CompressOptions = {},
  ): Promise<SimulateResult> {
    try {
      return await simulate(messages, { ...this.#defaults, ...options });
    } catch (err) {
      throw this.#wrap(err);
    }
  }

  /** Normalize an arbitrary thrown value into the SDK error hierarchy. */
  #wrap(err: unknown): TokenslimError {
    if (err instanceof TokenslimError) return err;
    return new TokenslimCompressError(
      err instanceof Error ? err.message : "Unexpected compression failure.",
      { cause: err },
    );
  }
}
