/**
 * Drop-in wrappers for the official OpenAI and Anthropic SDK clients.
 *
 * {@link withTokenslim} returns a client of the *same shape* as the one passed
 * in, but whose chat/messages `create` method first runs the outgoing
 * `messages` array through {@link compress} before delegating to the real
 * method. Nothing else about the call — extra arguments, request options,
 * headers, the return value — is altered.
 *
 * These wrappers are structural: they never `import` `openai` or `@anthropic`,
 * so the SDK has no hard dependency on either. The client is detected by
 * duck-typing its shape (`client.chat.completions.create` vs
 * `client.messages.create`). Use the explicit
 * {@link withTokenslimOpenAI} / {@link withTokenslimAnthropic} when you want to
 * skip detection.
 */

import { compress } from "./compress.js";
import { TokenslimCompressError } from "./errors.js";
import type {
  AnthropicMessage,
  CompressOptions,
  Message,
  OpenAIMessage,
} from "./types.js";

/** A request body carrying a `messages` array (OpenAI/Anthropic `create` arg). */
interface MessagesParams {
  messages?: unknown;
  [key: string]: unknown;
}

/** Minimal structural shape of an OpenAI client's chat-completions surface. */
export interface OpenAILike {
  chat: {
    completions: {
      create: (body: MessagesParams, ...rest: unknown[]) => unknown;
    };
  };
}

/** Minimal structural shape of an Anthropic client's messages surface. */
export interface AnthropicLike {
  messages: {
    create: (body: MessagesParams, ...rest: unknown[]) => unknown;
  };
}

/** True when `client` looks like an OpenAI SDK client. */
export function isOpenAILike(client: unknown): client is OpenAILike {
  const c = client as OpenAILike | null;
  return (
    typeof c === "object" &&
    c !== null &&
    typeof c.chat?.completions?.create === "function"
  );
}

/** True when `client` looks like an Anthropic SDK client. */
export function isAnthropicLike(client: unknown): client is AnthropicLike {
  const c = client as AnthropicLike | null;
  return (
    typeof c === "object" &&
    c !== null &&
    typeof c.messages?.create === "function" &&
    // Disambiguate from OpenAI clients (which also have `messages` nowhere,
    // but guard anyway): an OpenAI client is matched first by the caller.
    !isOpenAILike(client)
  );
}

/**
 * Compress the `messages` array of a `create` body, returning a new body.
 *
 * The body is shallow-copied; when there is no array `messages` field the body
 * is returned untouched. Compression failures are wrapped in
 * {@link TokenslimCompressError}.
 */
async function compressBody<M extends Message>(
  body: MessagesParams,
  format: "openai" | "anthropic",
  options: CompressOptions,
): Promise<MessagesParams> {
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length === 0) return body;

  try {
    const { messages: compressed } = await compress<M>(messages as M[], {
      ...options,
      format,
    });
    return { ...body, messages: compressed };
  } catch (err) {
    if (err instanceof TokenslimCompressError) throw err;
    throw new TokenslimCompressError(
      err instanceof Error ? err.message : "Failed to compress request messages.",
      { cause: err },
    );
  }
}

/**
 * Replace `target[methodPath]`'s leaf `create` with a wrapper that compresses
 * the first argument's `messages` before delegating. Returns a Proxy over the
 * original client so every other property/method is forwarded unchanged.
 */
interface CreateHost {
  create: (body: MessagesParams, ...rest: unknown[]) => unknown;
}

function wrapCreate<T extends object>(
  client: T,
  getCreateHost: (c: T) => CreateHost,
  format: "openai" | "anthropic",
  options: CompressOptions,
): T {
  const host = getCreateHost(client);
  const originalCreate = host.create.bind(host) as CreateHost["create"];

  const patchedCreate = async (body: MessagesParams, ...rest: unknown[]): Promise<unknown> => {
    const newBody =
      format === "openai"
        ? await compressBody<OpenAIMessage>(body, "openai", options)
        : await compressBody<AnthropicMessage>(body, "anthropic", options);
    return originalCreate(newBody, ...rest);
  };

  // Proxy the leaf host object so only `create` is swapped.
  const hostProxy = new Proxy(host, {
    get(t, prop, receiver) {
      if (prop === "create") return patchedCreate;
      return Reflect.get(t, prop, receiver);
    },
  });

  // Proxy the path down to the host so the swap is visible through the client.
  return wrapPathToHost(client, format, hostProxy);
}

/**
 * Build a Proxy over `client` that returns the patched host object when the
 * relevant nested path is accessed, and forwards everything else.
 */
function wrapPathToHost<T extends object>(
  client: T,
  format: "openai" | "anthropic",
  hostProxy: object,
): T {
  if (format === "anthropic") {
    return new Proxy(client, {
      get(t, prop, receiver) {
        if (prop === "messages") return hostProxy;
        return Reflect.get(t, prop, receiver);
      },
    });
  }

  // OpenAI: client.chat.completions is the host.
  return new Proxy(client, {
    get(t, prop, receiver) {
      if (prop === "chat") {
        const chat = Reflect.get(t, prop, receiver) as { completions: object };
        return new Proxy(chat, {
          get(ct, cprop, creceiver) {
            if (cprop === "completions") return hostProxy;
            return Reflect.get(ct, cprop, creceiver);
          },
        });
      }
      return Reflect.get(t, prop, receiver);
    },
  });
}

/** Wrap an OpenAI SDK client so chat-completions `messages` are compressed. */
export function withTokenslimOpenAI<T extends OpenAILike>(
  client: T,
  options: CompressOptions = {},
): T {
  return wrapCreate(client, (c) => c.chat.completions, "openai", options);
}

/** Wrap an Anthropic SDK client so `messages.create` messages are compressed. */
export function withTokenslimAnthropic<T extends AnthropicLike>(
  client: T,
  options: CompressOptions = {},
): T {
  return wrapCreate(client, (c) => c.messages, "anthropic", options);
}

/**
 * Wrap an OpenAI **or** Anthropic SDK client, detecting which by shape.
 *
 * @throws {TokenslimCompressError} if `client` is neither recognizable shape.
 */
export function withTokenslim<T extends object>(client: T, options: CompressOptions = {}): T {
  if (isOpenAILike(client)) {
    return withTokenslimOpenAI(client as T & OpenAILike, options) as T;
  }
  if (isAnthropicLike(client)) {
    return withTokenslimAnthropic(client as T & AnthropicLike, options) as T;
  }
  throw new TokenslimCompressError(
    "withTokenslim: unrecognized client. Expected an OpenAI client " +
      "(client.chat.completions.create) or an Anthropic client (client.messages.create).",
  );
}
