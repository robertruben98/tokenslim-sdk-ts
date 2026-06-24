/**
 * Vercel AI SDK middleware that compresses the prompt before generation.
 *
 * Returns a value shaped like the AI SDK's `LanguageModelV*Middleware` — it
 * implements `transformParams`, which the SDK calls (for both `doGenerate` and
 * `doStream`) to rewrite the call options before they reach the model. We walk
 * the `prompt` message parts and run their text through {@link compress}.
 *
 * The `ai` / `@ai-sdk/provider` packages are **not** imported here, so this
 * module adds no hard dependency — the middleware is structurally typed and
 * plugs into `wrapLanguageModel({ model, middleware })` directly.
 */

import { compress } from "./compress.js";
import { estimateTokens } from "./tokens.js";
import type { CompressOptions, OpenAIMessage } from "./types.js";

/** A text part inside an AI SDK prompt message (`{ type: "text", text }`). */
interface TextPart {
  type: "text";
  text: string;
  [key: string]: unknown;
}

/** Any prompt content part; only `text` parts are compressed. */
type ContentPart = TextPart | { type: string; [key: string]: unknown };

/** One AI SDK prompt message. Content is a string or an array of parts. */
interface PromptMessage {
  role: string;
  content: string | ContentPart[];
  [key: string]: unknown;
}

/** The subset of AI SDK call options we touch. */
interface TransformableParams {
  prompt?: PromptMessage[];
  [key: string]: unknown;
}

/** Argument the AI SDK passes to `transformParams`. */
interface TransformParamsArgs {
  params: TransformableParams;
  type?: "generate" | "stream";
}

/** The structural middleware shape consumed by `wrapLanguageModel`. */
export interface TokenslimAiMiddleware {
  middlewareVersion?: "v1" | "v2";
  transformParams: (args: TransformParamsArgs) => Promise<TransformableParams>;
}

function isTextPart(part: ContentPart): part is TextPart {
  return part.type === "text" && typeof (part as TextPart).text === "string";
}

/**
 * Compress a prompt's text in place-free fashion (returns a new prompt array).
 *
 * Each message is mapped to an OpenAI-style `{ role, content }` so the core
 * compressor can run, then the compressed string is written back to the matching
 * text location:
 *   - string content -> compressed string,
 *   - array content  -> the concatenated text parts are compressed as one block
 *     and written back to the first text part (others emptied) to preserve the
 *     part structure the SDK expects.
 */
async function compressPrompt(
  prompt: PromptMessage[],
  options: CompressOptions,
): Promise<PromptMessage[]> {
  const out: PromptMessage[] = [];

  for (const msg of prompt) {
    if (typeof msg.content === "string") {
      const compressed = await compressText(msg.content, options);
      out.push(compressed === msg.content ? { ...msg } : { ...msg, content: compressed });
      continue;
    }

    if (!Array.isArray(msg.content)) {
      out.push({ ...msg });
      continue;
    }

    const parts = msg.content.map((p) => ({ ...p }));
    const textIndexes = parts.map((p, i) => (isTextPart(p) ? i : -1)).filter((i) => i >= 0);

    if (textIndexes.length === 0) {
      out.push({ ...msg, content: parts });
      continue;
    }

    // Compress each text part independently so structure/order is preserved.
    for (const idx of textIndexes) {
      const part = parts[idx] as TextPart;
      const compressed = await compressText(part.text, options);
      if (compressed !== part.text) {
        parts[idx] = { ...part, text: compressed };
      }
    }
    out.push({ ...msg, content: parts });
  }

  return out;
}

/** Compress a single text blob via the core compressor (one-message array). */
async function compressText(text: string, options: CompressOptions): Promise<string> {
  if (text.length === 0) return text;
  const message: OpenAIMessage = { role: "user", content: text };
  const { messages } = await compress<OpenAIMessage>([message], {
    tokenCounter: estimateTokens,
    ...options,
    format: "openai",
  });
  const next = messages[0]?.content;
  return typeof next === "string" ? next : text;
}

/**
 * Build a TokenSlim middleware for `wrapLanguageModel`.
 *
 * @example
 * ```ts
 * import { wrapLanguageModel } from "ai";
 * import { tokenslimMiddleware } from "tokenslim-ai";
 *
 * const model = wrapLanguageModel({
 *   model: baseModel,
 *   middleware: tokenslimMiddleware(),
 * });
 * ```
 */
export function tokenslimMiddleware(options: CompressOptions = {}): TokenslimAiMiddleware {
  return {
    middlewareVersion: "v2",
    async transformParams({ params }: TransformParamsArgs): Promise<TransformableParams> {
      const prompt = params?.prompt;
      if (!Array.isArray(prompt) || prompt.length === 0) return params;
      const compressed = await compressPrompt(prompt, options);
      return { ...params, prompt: compressed };
    },
  };
}
