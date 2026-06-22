/**
 * tokenslim-ai — TypeScript/Node SDK for TokenSlim context compression.
 *
 * Public surface:
 *   - {@link compress} / {@link simulate} — functional API.
 *   - {@link TokenslimClient} — configured wrapper.
 *   - {@link detectFormat} / {@link toOpenAI} / {@link fromOpenAI} — format helpers.
 *   - {@link estimateTokens} — default token estimator.
 *   - Error hierarchy rooted at {@link TokenslimError}.
 */

export { compress, simulate } from "./compress.js";
export { detectFormat, toOpenAI, fromOpenAI } from "./format.js";
export { estimateTokens } from "./tokens.js";
export { TokenslimClient } from "./client.js";
export type { TokenslimClientOptions } from "./client.js";
export {
  TokenslimError,
  TokenslimConnectionError,
  TokenslimAuthError,
  TokenslimCompressError,
} from "./errors.js";

export type {
  Message,
  MessageFormat,
  OpenAIMessage,
  OpenAIToolCall,
  AnthropicMessage,
  AnthropicContentBlock,
  AnthropicTextBlock,
  AnthropicToolUseBlock,
  AnthropicToolResultBlock,
  TokenCounter,
  CompressOptions,
  CompressStats,
  CompressResult,
  SimulateResult,
} from "./types.js";
