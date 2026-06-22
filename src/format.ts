import { TokenslimCompressError } from "./errors.js";
import type {
  AnthropicContentBlock,
  AnthropicMessage,
  AnthropicTextBlock,
  Message,
  MessageFormat,
  OpenAIMessage,
} from "./types.js";

/**
 * Heuristically detect whether a message array is in OpenAI or Anthropic form.
 *
 * The two formats overlap on `{ role, content }`, so detection keys off the
 * fields that are unique to each:
 *   - OpenAI: `tool` / `system` roles, `tool_calls`, `tool_call_id`.
 *   - Anthropic: array-valued `content` carrying `tool_use` / `tool_result`
 *     blocks.
 *
 * When a message array is ambiguous (e.g. a single user turn with string
 * content, valid in both), OpenAI is returned as the more common default.
 *
 * @throws {TokenslimCompressError} if `messages` is empty or not an array.
 */
export function detectFormat(messages: readonly Message[]): MessageFormat {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new TokenslimCompressError("Cannot detect format of an empty message array.");
  }

  for (const msg of messages) {
    const role = (msg as { role?: unknown }).role;

    // Roles unique to OpenAI chat-completions.
    if (role === "system" || role === "tool") return "openai";

    const openai = msg as OpenAIMessage;
    if (openai.tool_calls !== undefined || openai.tool_call_id !== undefined) {
      return "openai";
    }

    // Array content with Anthropic-only block types is a strong signal.
    const content = (msg as { content?: unknown }).content;
    if (Array.isArray(content)) {
      for (const block of content) {
        const type = (block as { type?: unknown }).type;
        if (type === "tool_use" || type === "tool_result") return "anthropic";
        if (type === "text") return "anthropic";
      }
    }
  }

  // Ambiguous (only string-content user/assistant turns): default to OpenAI.
  return "openai";
}

/** Coerce an Anthropic content value into a flat string for inspection. */
function anthropicBlockText(block: AnthropicContentBlock): string {
  switch (block.type) {
    case "text":
      return block.text;
    case "tool_use":
      return JSON.stringify(block.input ?? null);
    case "tool_result":
      return typeof block.content === "string"
        ? block.content
        : block.content.map((b) => b.text).join("");
    default:
      return "";
  }
}

/**
 * Convert an Anthropic message array into OpenAI chat-completions form.
 *
 * Mapping:
 *   - `text` blocks are concatenated into the message `content`.
 *   - assistant `tool_use` blocks become `tool_calls` entries.
 *   - user `tool_result` blocks are split out into standalone `tool` messages.
 */
export function toOpenAI(messages: readonly AnthropicMessage[]): OpenAIMessage[] {
  const out: OpenAIMessage[] = [];

  for (const msg of messages) {
    if (typeof msg.content === "string") {
      out.push({ role: msg.role, content: msg.content });
      continue;
    }

    const textParts: string[] = [];
    const toolCalls: NonNullable<OpenAIMessage["tool_calls"]> = [];
    const toolResults: OpenAIMessage[] = [];

    for (const block of msg.content) {
      switch (block.type) {
        case "text":
          textParts.push(block.text);
          break;
        case "tool_use":
          toolCalls.push({
            id: block.id,
            type: "function",
            function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) },
          });
          break;
        case "tool_result":
          toolResults.push({
            role: "tool",
            tool_call_id: block.tool_use_id,
            content: anthropicBlockText(block),
          });
          break;
      }
    }

    const text = textParts.join("");
    if (msg.role === "assistant") {
      const assistant: OpenAIMessage = {
        role: "assistant",
        content: text.length > 0 ? text : null,
      };
      if (toolCalls.length > 0) assistant.tool_calls = toolCalls;
      out.push(assistant);
    } else {
      // A user turn may carry plain text and/or tool results.
      if (text.length > 0 || toolResults.length === 0) {
        out.push({ role: "user", content: text });
      }
      out.push(...toolResults);
    }
  }

  return out;
}

/**
 * Convert an OpenAI chat-completions message array into Anthropic form.
 *
 * Mapping:
 *   - `system` messages are dropped (Anthropic carries the system prompt
 *     out-of-band) and reported separately is out of scope for M0.
 *   - assistant `tool_calls` become `tool_use` blocks.
 *   - `tool` messages become `tool_result` blocks attached to a user turn.
 */
export function fromOpenAI(messages: readonly OpenAIMessage[]): AnthropicMessage[] {
  const out: AnthropicMessage[] = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      // System content is represented separately in Anthropic; skip for M0.
      continue;
    }

    if (msg.role === "tool") {
      const block: AnthropicContentBlock = {
        type: "tool_result",
        tool_use_id: msg.tool_call_id ?? "",
        content: msg.content ?? "",
      };
      out.push({ role: "user", content: [block] });
      continue;
    }

    if (msg.role === "assistant") {
      const blocks: AnthropicContentBlock[] = [];
      if (msg.content) {
        blocks.push({ type: "text", text: msg.content });
      }
      for (const call of msg.tool_calls ?? []) {
        let input: unknown;
        try {
          input = JSON.parse(call.function.arguments);
        } catch {
          input = call.function.arguments;
        }
        blocks.push({ type: "tool_use", id: call.id, name: call.function.name, input });
      }
      out.push({ role: "assistant", content: blocks });
      continue;
    }

    // user
    out.push({ role: "user", content: msg.content ?? "" });
  }

  return out;
}

export type { AnthropicTextBlock };
