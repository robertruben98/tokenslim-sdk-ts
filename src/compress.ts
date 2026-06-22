import { detectFormat } from "./format.js";
import { estimateTokens } from "./tokens.js";
import { TokenslimCompressError } from "./errors.js";
import type {
  AnthropicContentBlock,
  AnthropicMessage,
  CompressOptions,
  CompressResult,
  CompressStats,
  Message,
  MessageFormat,
  OpenAIMessage,
  SimulateResult,
  TokenCounter,
} from "./types.js";

const DEFAULT_MIN_BLOCK_TOKENS = 50;

/**
 * Attempt to compress a single text block.
 *
 * M0 strategy: if the text is valid JSON with insignificant whitespace,
 * re-serialize it minified. Otherwise the text is passed through unchanged.
 * Real text-compression algorithms land in a later milestone — the block walk
 * and stats plumbing here are what they will hook into.
 *
 * Returns the (possibly) rewritten text and whether it actually changed.
 */
function compressText(text: string): { text: string; changed: boolean } {
  const trimmed = text.trim();
  if (trimmed.length === 0) return { text, changed: false };

  const looksJson =
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"));

  if (looksJson) {
    try {
      const minified = JSON.stringify(JSON.parse(trimmed));
      if (minified.length < text.length) {
        return { text: minified, changed: true };
      }
    } catch {
      // Not valid JSON — fall through to passthrough.
    }
  }

  return { text, changed: false };
}

interface WalkAccumulator {
  origTokens: number;
  newTokens: number;
  compressedBlocks: number;
  inspectedBlocks: number;
}

/**
 * Decide whether a block is large enough to bother compressing, and if so
 * compress it. Always accounts the block's tokens into `acc`.
 */
function processBlock(
  text: string,
  minBlockTokens: number,
  count: TokenCounter,
  acc: WalkAccumulator,
  mutate: boolean,
): string {
  acc.inspectedBlocks += 1;
  const origTokens = count(text);
  acc.origTokens += origTokens;

  if (!mutate || origTokens < minBlockTokens) {
    acc.newTokens += origTokens;
    return text;
  }

  const { text: next, changed } = compressText(text);
  if (changed) {
    acc.compressedBlocks += 1;
    acc.newTokens += count(next);
    return next;
  }

  acc.newTokens += origTokens;
  return text;
}

/** Walk an OpenAI message array, optionally rewriting compressible content. */
function walkOpenAI(
  messages: readonly OpenAIMessage[],
  minBlockTokens: number,
  count: TokenCounter,
  acc: WalkAccumulator,
  mutate: boolean,
): OpenAIMessage[] {
  return messages.map((msg) => {
    if (typeof msg.content !== "string") return { ...msg };
    const next = processBlock(msg.content, minBlockTokens, count, acc, mutate);
    return next === msg.content ? { ...msg } : { ...msg, content: next };
  });
}

/** Walk an Anthropic message array, optionally rewriting compressible content. */
function walkAnthropic(
  messages: readonly AnthropicMessage[],
  minBlockTokens: number,
  count: TokenCounter,
  acc: WalkAccumulator,
  mutate: boolean,
): AnthropicMessage[] {
  return messages.map((msg) => {
    if (typeof msg.content === "string") {
      const next = processBlock(msg.content, minBlockTokens, count, acc, mutate);
      return next === msg.content ? { ...msg } : { ...msg, content: next };
    }

    const blocks: AnthropicContentBlock[] = msg.content.map((block) => {
      switch (block.type) {
        case "text": {
          const next = processBlock(block.text, minBlockTokens, count, acc, mutate);
          return next === block.text ? { ...block } : { ...block, text: next };
        }
        case "tool_result": {
          if (typeof block.content === "string") {
            const next = processBlock(block.content, minBlockTokens, count, acc, mutate);
            return next === block.content ? { ...block } : { ...block, content: next };
          }
          const inner = block.content.map((t) => {
            const next = processBlock(t.text, minBlockTokens, count, acc, mutate);
            return next === t.text ? { ...t } : { ...t, text: next };
          });
          return { ...block, content: inner };
        }
        default:
          // tool_use inputs are left untouched in M0.
          return { ...block };
      }
    });

    return { ...msg, content: blocks };
  });
}

function resolveOptions(options: CompressOptions, messages: readonly Message[]) {
  const count = options.tokenCounter ?? estimateTokens;
  const minBlockTokens = options.minBlockTokens ?? DEFAULT_MIN_BLOCK_TOKENS;
  const format: MessageFormat = options.format ?? detectFormat(messages);
  return { count, minBlockTokens, format };
}

/**
 * Compress the large text/JSON blocks inside an OpenAI or Anthropic message
 * array, returning a new array plus before/after token statistics.
 *
 * The input is never mutated. Messages and blocks below
 * {@link CompressOptions.minBlockTokens} are passed through untouched.
 *
 * @throws {TokenslimCompressError} on an empty array or undetectable format.
 */
export async function compress<M extends Message = Message>(
  messages: readonly M[],
  options: CompressOptions = {},
): Promise<CompressResult<M>> {
  if (!Array.isArray(messages)) {
    throw new TokenslimCompressError("`messages` must be an array.");
  }
  if (messages.length === 0) {
    const stats: CompressStats = {
      origTokens: 0,
      newTokens: 0,
      ratio: 1,
      compressedBlocks: 0,
      inspectedBlocks: 0,
    };
    return { messages: [], stats };
  }

  const { count, minBlockTokens, format } = resolveOptions(options, messages);
  const acc: WalkAccumulator = {
    origTokens: 0,
    newTokens: 0,
    compressedBlocks: 0,
    inspectedBlocks: 0,
  };

  const result =
    format === "openai"
      ? walkOpenAI(messages as readonly OpenAIMessage[], minBlockTokens, count, acc, true)
      : walkAnthropic(messages as readonly AnthropicMessage[], minBlockTokens, count, acc, true);

  const stats: CompressStats = {
    origTokens: acc.origTokens,
    newTokens: acc.newTokens,
    ratio: acc.origTokens === 0 ? 1 : acc.newTokens / acc.origTokens,
    compressedBlocks: acc.compressedBlocks,
    inspectedBlocks: acc.inspectedBlocks,
  };

  return { messages: result as M[], stats };
}

/**
 * Count tokens across a message array without compressing anything.
 *
 * Useful for measuring a baseline, or estimating the savings `compress()`
 * would yield without paying for the rewrite.
 *
 * @throws {TokenslimCompressError} on an empty array or undetectable format.
 */
export async function simulate(
  messages: readonly Message[],
  options: CompressOptions = {},
): Promise<SimulateResult> {
  if (!Array.isArray(messages)) {
    throw new TokenslimCompressError("`messages` must be an array.");
  }
  if (messages.length === 0) {
    return { origTokens: 0, inspectedBlocks: 0, format: options.format ?? "openai" };
  }

  const { count, minBlockTokens, format } = resolveOptions(options, messages);
  const acc: WalkAccumulator = {
    origTokens: 0,
    newTokens: 0,
    compressedBlocks: 0,
    inspectedBlocks: 0,
  };

  if (format === "openai") {
    walkOpenAI(messages as readonly OpenAIMessage[], minBlockTokens, count, acc, false);
  } else {
    walkAnthropic(messages as readonly AnthropicMessage[], minBlockTokens, count, acc, false);
  }

  return { origTokens: acc.origTokens, inspectedBlocks: acc.inspectedBlocks, format };
}
