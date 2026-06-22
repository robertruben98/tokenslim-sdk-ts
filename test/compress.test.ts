import { describe, expect, it } from "vitest";
import {
  compress,
  simulate,
  TokenslimCompressError,
  type AnthropicMessage,
  type OpenAIMessage,
} from "../src/index.js";

/** A large pretty-printed JSON payload, well above the min-block threshold. */
const bigJson = JSON.stringify(
  { items: Array.from({ length: 40 }, (_, i) => ({ id: i, name: `item-${i}`, active: true })) },
  null,
  2,
);

describe("compress", () => {
  it("returns empty stats for an empty array", async () => {
    const { messages, stats } = await compress([]);
    expect(messages).toEqual([]);
    expect(stats).toEqual({
      origTokens: 0,
      newTokens: 0,
      ratio: 1,
      compressedBlocks: 0,
      inspectedBlocks: 0,
    });
  });

  it("minifies a large JSON tool output and reports a ratio < 1", async () => {
    const messages: OpenAIMessage[] = [
      { role: "user", content: "fetch the data" },
      { role: "tool", content: bigJson, tool_call_id: "c1" },
    ];

    const { messages: out, stats } = await compress(messages);

    expect(stats.compressedBlocks).toBe(1);
    expect(stats.newTokens).toBeLessThan(stats.origTokens);
    expect(stats.ratio).toBeLessThan(1);

    // The compressed content must still parse to the same object.
    const toolOut = out.find((m) => m.role === "tool");
    expect(JSON.parse(toolOut?.content as string)).toEqual(JSON.parse(bigJson));
    // ...and contain no insignificant whitespace.
    expect((toolOut?.content as string).includes("\n")).toBe(false);
  });

  it("does not mutate the input array", async () => {
    const messages: OpenAIMessage[] = [{ role: "tool", content: bigJson, tool_call_id: "c1" }];
    const snapshot = JSON.stringify(messages);
    await compress(messages);
    expect(JSON.stringify(messages)).toBe(snapshot);
  });

  it("passes through blocks below the min-block threshold", async () => {
    const small = JSON.stringify({ a: 1 });
    const messages: OpenAIMessage[] = [{ role: "tool", content: small, tool_call_id: "c1" }];
    const { messages: out, stats } = await compress(messages, { minBlockTokens: 1000 });
    expect(stats.compressedBlocks).toBe(0);
    expect((out[0] as OpenAIMessage).content).toBe(small);
  });

  it("leaves non-JSON text unchanged", async () => {
    const prose = "the quick brown fox ".repeat(50);
    const messages: OpenAIMessage[] = [{ role: "user", content: prose }];
    const { messages: out, stats } = await compress(messages);
    expect(stats.compressedBlocks).toBe(0);
    expect((out[0] as OpenAIMessage).content).toBe(prose);
  });

  it("compresses Anthropic tool_result blocks", async () => {
    const messages: AnthropicMessage[] = [
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: bigJson }] },
    ];
    const { messages: out, stats } = await compress(messages, { format: "anthropic" });
    expect(stats.compressedBlocks).toBe(1);
    const block = (out[0] as AnthropicMessage).content;
    if (Array.isArray(block) && block[0]?.type === "tool_result") {
      expect((block[0].content as string).includes("\n")).toBe(false);
    } else {
      throw new Error("expected a tool_result block");
    }
  });

  it("honours a custom token counter", async () => {
    const messages: OpenAIMessage[] = [{ role: "user", content: "abcd" }];
    let calls = 0;
    const counter = (t: string) => {
      calls += 1;
      return t.length;
    };
    const { stats } = await compress(messages, { tokenCounter: counter, minBlockTokens: 0 });
    expect(calls).toBeGreaterThan(0);
    expect(stats.origTokens).toBe(4);
  });

  it("throws TokenslimCompressError for a non-array input", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(compress(null as any)).rejects.toBeInstanceOf(TokenslimCompressError);
  });
});

describe("simulate", () => {
  it("counts tokens without mutating or compressing", async () => {
    const messages: OpenAIMessage[] = [{ role: "tool", content: bigJson, tool_call_id: "c1" }];
    const snapshot = JSON.stringify(messages);

    const sim = await simulate(messages);
    expect(sim.format).toBe("openai");
    expect(sim.inspectedBlocks).toBe(1);
    expect(sim.origTokens).toBeGreaterThan(0);

    // simulate's origTokens equals compress's origTokens for the same input.
    const { stats } = await compress(messages);
    expect(sim.origTokens).toBe(stats.origTokens);
    expect(JSON.stringify(messages)).toBe(snapshot);
  });

  it("returns zeroed result for an empty array", async () => {
    const sim = await simulate([]);
    expect(sim).toEqual({ origTokens: 0, inspectedBlocks: 0, format: "openai" });
  });
});
