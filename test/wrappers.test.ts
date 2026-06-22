import { describe, expect, it } from "vitest";
import {
  isAnthropicLike,
  isOpenAILike,
  TokenslimCompressError,
  withTokenslim,
  withTokenslimAnthropic,
  withTokenslimOpenAI,
} from "../src/index.js";

/** A large pretty-printed JSON tool payload the core will compress. */
const bigJson = JSON.stringify(
  { rows: Array.from({ length: 50 }, (_, i) => ({ id: i, name: `r${i}`, ok: true })) },
  null,
  2,
);

/** A fake OpenAI client recording the body it was called with. */
function fakeOpenAI() {
  const calls: { body: unknown; rest: unknown[] }[] = [];
  const client = {
    apiKey: "sk-test",
    chat: {
      completions: {
        create(body: unknown, ...rest: unknown[]) {
          calls.push({ body, rest });
          return Promise.resolve({ id: "chatcmpl-1" });
        },
      },
    },
    other: { helper: () => "untouched" },
  };
  return { client, calls };
}

/** A fake Anthropic client recording the body it was called with. */
function fakeAnthropic() {
  const calls: { body: unknown; rest: unknown[] }[] = [];
  const client = {
    apiKey: "sk-ant",
    messages: {
      create(body: unknown, ...rest: unknown[]) {
        calls.push({ body, rest });
        return Promise.resolve({ id: "msg_1" });
      },
    },
  };
  return { client, calls };
}

describe("client detection", () => {
  it("detects OpenAI vs Anthropic shapes", () => {
    const { client: oai } = fakeOpenAI();
    const { client: ant } = fakeAnthropic();
    expect(isOpenAILike(oai)).toBe(true);
    expect(isOpenAILike(ant)).toBe(false);
    expect(isAnthropicLike(ant)).toBe(true);
    expect(isAnthropicLike(oai)).toBe(false);
  });
});

describe("withTokenslimOpenAI", () => {
  it("compresses messages and forwards to the real create", async () => {
    const { client, calls } = fakeOpenAI();
    const wrapped = withTokenslimOpenAI(client);

    const result = await wrapped.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { role: "user", content: "summarize" },
        { role: "tool", tool_call_id: "c1", content: bigJson },
      ],
      temperature: 0.2,
    });

    expect(result).toEqual({ id: "chatcmpl-1" });
    expect(calls).toHaveLength(1);

    const body = calls[0]!.body as {
      model: string;
      temperature: number;
      messages: { role: string; content: string }[];
    };
    // Other args preserved.
    expect(body.model).toBe("gpt-4o");
    expect(body.temperature).toBe(0.2);
    // The large tool message is smaller but still valid JSON.
    const toolContent = body.messages[1]!.content;
    expect(toolContent.length).toBeLessThan(bigJson.length);
    expect(() => JSON.parse(toolContent)).not.toThrow();
  });

  it("passes through request options (second argument)", async () => {
    const { client, calls } = fakeOpenAI();
    const wrapped = withTokenslimOpenAI(client);
    const reqOpts = { headers: { "x-trace": "abc" }, signal: undefined };

    await wrapped.chat.completions.create(
      { model: "gpt-4o", messages: [{ role: "user", content: "hi" }] },
      reqOpts,
    );

    expect(calls[0]!.rest[0]).toBe(reqOpts);
  });

  it("forwards untouched properties through the proxy", () => {
    const { client } = fakeOpenAI();
    const wrapped = withTokenslimOpenAI(client);
    expect((wrapped as typeof client).apiKey).toBe("sk-test");
    expect((wrapped as typeof client).other.helper()).toBe("untouched");
  });

  it("does not mutate the caller's messages array", async () => {
    const { client } = fakeOpenAI();
    const wrapped = withTokenslimOpenAI(client);
    const messages = [{ role: "tool", tool_call_id: "c1", content: bigJson }];
    const snapshot = JSON.stringify(messages);
    await wrapped.chat.completions.create({ model: "gpt-4o", messages });
    expect(JSON.stringify(messages)).toBe(snapshot);
  });
});

describe("withTokenslimAnthropic", () => {
  it("compresses messages and forwards", async () => {
    const { client, calls } = fakeAnthropic();
    const wrapped = withTokenslimAnthropic(client);

    const result = await wrapped.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      messages: [{ role: "user", content: bigJson }],
    });

    expect(result).toEqual({ id: "msg_1" });
    const body = calls[0]!.body as {
      max_tokens: number;
      messages: { role: string; content: string }[];
    };
    expect(body.max_tokens).toBe(1024);
    expect(body.messages[0]!.content.length).toBeLessThan(bigJson.length);
  });
});

describe("withTokenslim (auto-detect)", () => {
  it("routes an OpenAI client", async () => {
    const { client, calls } = fakeOpenAI();
    const wrapped = withTokenslim(client);
    await wrapped.chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "tool", content: bigJson }],
    });
    expect(calls).toHaveLength(1);
  });

  it("routes an Anthropic client", async () => {
    const { client, calls } = fakeAnthropic();
    const wrapped = withTokenslim(client);
    await wrapped.messages.create({
      model: "claude-sonnet-4-6",
      messages: [{ role: "user", content: bigJson }],
    });
    expect(calls).toHaveLength(1);
  });

  it("throws TokenslimCompressError for an unrecognized client", () => {
    expect(() => withTokenslim({ foo: 1 })).toThrow(TokenslimCompressError);
  });

  it("leaves a body without messages untouched", async () => {
    const { client, calls } = fakeOpenAI();
    const wrapped = withTokenslim(client);
    await wrapped.chat.completions.create({ model: "gpt-4o" });
    expect(calls[0]!.body).toEqual({ model: "gpt-4o" });
  });
});
