# tokenslim-sdk-ts

TypeScript/Node SDK for **TokenSlim** — an LLM context-compression layer that
shrinks tool outputs, logs and JSON before they reach the model. Compression is
reversible-by-design and the input message arrays are never mutated.

> Package name: **`tokenslim-ai`**. Ships dual ESM + CJS with bundled types.

## Install

```bash
npm install tokenslim-ai
```

## Quick start

```ts
import { compress, simulate, TokenslimClient } from "tokenslim-ai";

const messages = [
  { role: "user", content: "fetch the report" },
  { role: "tool", tool_call_id: "c1", content: hugePrettyPrintedJson },
];

// Functional API
const { messages: slimmed, stats } = await compress(messages);
console.log(stats); // { origTokens, newTokens, ratio, compressedBlocks, inspectedBlocks }

// Count tokens without compressing
const sim = await simulate(messages);
console.log(sim.origTokens);

// Configured client wrapper (shared defaults + typed errors)
const client = new TokenslimClient({ defaults: { minBlockTokens: 100 } });
const result = await client.compress(messages);
```

## API

| Export | Description |
| --- | --- |
| `compress(messages, options?)` | Async. Walks an OpenAI/Anthropic message array, compresses large JSON/text blocks, returns `{ messages, stats }`. |
| `simulate(messages, options?)` | Async. Counts tokens without compressing. |
| `detectFormat(messages)` | Detects `"openai"` or `"anthropic"`. |
| `toOpenAI(messages)` / `fromOpenAI(messages)` | Convert between the two wire formats. |
| `estimateTokens(text)` | Default `chars / 4` token estimator (pluggable via `options.tokenCounter`). |
| `TokenslimClient` | Wrapper applying shared options and normalizing errors. |
| `withTokenslim(client, options?)` | Wrap an OpenAI **or** Anthropic SDK client (auto-detected) so request `messages` are compressed transparently. |
| `withTokenslimOpenAI` / `withTokenslimAnthropic` | Explicit, detection-free variants. |
| `tokenslimMiddleware(options?)` | Vercel AI SDK middleware for `wrapLanguageModel` — compresses the prompt before generation. |
| `TokenslimError` + `TokenslimConnectionError` / `TokenslimAuthError` / `TokenslimCompressError` | Typed error hierarchy. |

### `CompressOptions`

- `format?: "openai" | "anthropic"` — auto-detected when omitted.
- `minBlockTokens?: number` — minimum block size to compress (default `50`).
- `tokenCounter?: (text: string) => number` — swap in a real tokenizer.

## Framework wrappers (M1)

### OpenAI / Anthropic SDK clients

`withTokenslim` returns a client of the **same shape** as the one you pass in,
but its chat/messages `create` first runs the outgoing `messages` through
`compress()`. Extra arguments, request options, headers and the return value are
untouched. The wrapper is structural — it never imports `openai` or
`@anthropic-ai/sdk`.

```ts
import OpenAI from "openai";
import { withTokenslim } from "tokenslim-ai";

const openai = withTokenslim(new OpenAI());
// use exactly as before — messages are compressed on the way out
await openai.chat.completions.create({ model: "gpt-4o", messages });
```

### Vercel AI SDK middleware

`ai` is an **optional peer dependency** — not imported at module load. The
middleware is structurally typed and plugs into `wrapLanguageModel`:

```ts
import { wrapLanguageModel } from "ai";
import { tokenslimMiddleware } from "tokenslim-ai";

const model = wrapLanguageModel({
  model: baseModel,
  middleware: tokenslimMiddleware(),
});
```

It implements `transformParams`, compressing the text parts of the `prompt`
before `doGenerate` / `doStream`.

## Compression strategy (M0)

This milestone ships the message-walking + stats plumbing with a **JSON-minify**
strategy: large blocks that are valid JSON are re-serialized without
insignificant whitespace; everything else passes through unchanged. Real
text-compression algorithms hook into the same block walk in a later milestone.

## Compression strategy (M0)

This milestone ships the message-walking + stats plumbing with a **JSON-minify**
strategy: large blocks that are valid JSON are re-serialized without
insignificant whitespace; everything else passes through unchanged. Real
text-compression algorithms hook into the same block walk in a later milestone.

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit
npm run build       # tsup → dist (ESM + CJS + d.ts)
npm test            # vitest
```

## License

Apache-2.0
