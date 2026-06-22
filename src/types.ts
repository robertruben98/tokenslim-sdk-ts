/**
 * Shared message/content types for the TokenSlim SDK.
 *
 * The SDK speaks two wire formats — OpenAI chat-completions and Anthropic
 * messages. These types model just enough of each to walk the message arrays
 * and locate the large text/JSON blocks that are worth compressing.
 */

/** Supported chat-message wire formats. */
export type MessageFormat = "openai" | "anthropic";

/** A function/tool call carried on an OpenAI assistant message. */
export interface OpenAIToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    /** JSON-encoded arguments string. */
    arguments: string;
  };
}

/** A single OpenAI chat-completions message. */
export interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  /** String content, or `null` for assistant messages that only carry tool calls. */
  content: string | null;
  /** Present on `tool` messages — the id of the tool call being answered. */
  tool_call_id?: string;
  /** Present on `assistant` messages that invoke tools. */
  tool_calls?: OpenAIToolCall[];
  name?: string;
}

/** A text content block in an Anthropic message. */
export interface AnthropicTextBlock {
  type: "text";
  text: string;
}

/** A model-emitted tool-use block in an Anthropic message. */
export interface AnthropicToolUseBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: unknown;
}

/** A tool-result block returned to the model in an Anthropic message. */
export interface AnthropicToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  /** Anthropic allows a string or an array of text blocks here. */
  content: string | AnthropicTextBlock[];
  is_error?: boolean;
}

export type AnthropicContentBlock =
  | AnthropicTextBlock
  | AnthropicToolUseBlock
  | AnthropicToolResultBlock;

/** A single Anthropic message. */
export interface AnthropicMessage {
  role: "user" | "assistant";
  /** Anthropic accepts a bare string or an array of content blocks. */
  content: string | AnthropicContentBlock[];
}

/** Union of message shapes the SDK can consume. */
export type Message = OpenAIMessage | AnthropicMessage;

/** A token-counting function. Pluggable so callers can swap in a real tokenizer. */
export type TokenCounter = (text: string) => number;

/** Options accepted by {@link compress} and {@link simulate}. */
export interface CompressOptions {
  /** Wire format of the messages. Auto-detected when omitted. */
  format?: MessageFormat;
  /**
   * Minimum estimated token count a text block must reach before it is
   * considered for compression. Smaller blocks are passed through untouched.
   * @default 50
   */
  minBlockTokens?: number;
  /** Token counter to use. Defaults to a `chars / 4` estimator. */
  tokenCounter?: TokenCounter;
}

/** Per-call compression statistics. */
export interface CompressStats {
  /** Estimated tokens across all walked content before compression. */
  origTokens: number;
  /** Estimated tokens after compression. */
  newTokens: number;
  /**
   * `newTokens / origTokens`. `1` means no change; lower is better.
   * Defined as `1` when `origTokens` is `0`.
   */
  ratio: number;
  /** Number of content blocks that were actually rewritten. */
  compressedBlocks: number;
  /** Total number of text/JSON blocks inspected. */
  inspectedBlocks: number;
}

/** Result of {@link compress}. */
export interface CompressResult<M extends Message = Message> {
  /** The (possibly) rewritten message array, same shape as the input. */
  messages: M[];
  stats: CompressStats;
}

/** Result of {@link simulate} — token accounting with no mutation. */
export interface SimulateResult {
  /** Estimated tokens across all walked content. */
  origTokens: number;
  /** Number of text/JSON blocks inspected. */
  inspectedBlocks: number;
  /** Detected (or supplied) wire format. */
  format: MessageFormat;
}
