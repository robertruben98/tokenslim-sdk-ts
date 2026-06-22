import type { TokenCounter } from "./types.js";

/**
 * Default token estimator: roughly one token per four characters.
 *
 * This is intentionally a cheap heuristic — it avoids pulling in a tokenizer
 * dependency and is accurate enough for compression-ratio reporting. Callers
 * that need exact counts can pass their own {@link TokenCounter}.
 */
export const estimateTokens: TokenCounter = (text: string): number => {
  if (text.length === 0) return 0;
  return Math.ceil(text.length / 4);
};
