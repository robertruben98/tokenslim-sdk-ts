import { describe, expect, it } from "vitest";
import {
  detectFormat,
  fromOpenAI,
  toOpenAI,
  TokenslimCompressError,
  type AnthropicMessage,
  type OpenAIMessage,
} from "../src/index.js";

describe("detectFormat", () => {
  it("throws on an empty array", () => {
    expect(() => detectFormat([])).toThrow(TokenslimCompressError);
  });

  it("detects OpenAI via the system role", () => {
    expect(detectFormat([{ role: "system", content: "hi" }])).toBe("openai");
  });

  it("detects OpenAI via the tool role", () => {
    expect(detectFormat([{ role: "tool", content: "{}", tool_call_id: "x" }])).toBe("openai");
  });

  it("detects OpenAI via tool_calls on an assistant message", () => {
    const msgs: OpenAIMessage[] = [
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "1", type: "function", function: { name: "f", arguments: "{}" } }],
      },
    ];
    expect(detectFormat(msgs)).toBe("openai");
  });

  it("detects Anthropic via array content with tool_result", () => {
    const msgs: AnthropicMessage[] = [
      { role: "user", content: [{ type: "tool_result", tool_use_id: "1", content: "ok" }] },
    ];
    expect(detectFormat(msgs)).toBe("anthropic");
  });

  it("detects Anthropic via text blocks", () => {
    const msgs: AnthropicMessage[] = [{ role: "user", content: [{ type: "text", text: "hi" }] }];
    expect(detectFormat(msgs)).toBe("anthropic");
  });

  it("defaults ambiguous string-content turns to OpenAI", () => {
    expect(detectFormat([{ role: "user", content: "hi" }])).toBe("openai");
  });
});

describe("toOpenAI / fromOpenAI", () => {
  it("round-trips a simple assistant tool call", () => {
    const anthropic: AnthropicMessage[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "calling" },
          { type: "tool_use", id: "call_1", name: "search", input: { q: "x" } },
        ],
      },
    ];

    const openai = toOpenAI(anthropic);
    expect(openai).toHaveLength(1);
    expect(openai[0]?.role).toBe("assistant");
    expect(openai[0]?.content).toBe("calling");
    expect(openai[0]?.tool_calls?.[0]?.function.name).toBe("search");
    expect(openai[0]?.tool_calls?.[0]?.function.arguments).toBe(JSON.stringify({ q: "x" }));

    const back = fromOpenAI(openai);
    expect(back[0]?.role).toBe("assistant");
    const blocks = back[0]?.content;
    expect(Array.isArray(blocks)).toBe(true);
    if (Array.isArray(blocks)) {
      const toolUse = blocks.find((b) => b.type === "tool_use");
      expect(toolUse).toMatchObject({ type: "tool_use", name: "search", input: { q: "x" } });
    }
  });

  it("splits Anthropic tool_result into a standalone OpenAI tool message", () => {
    const anthropic: AnthropicMessage[] = [
      { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1", content: "result" }] },
    ];
    const openai = toOpenAI(anthropic);
    const toolMsg = openai.find((m) => m.role === "tool");
    expect(toolMsg).toMatchObject({ role: "tool", tool_call_id: "call_1", content: "result" });
  });

  it("drops system messages when converting to Anthropic", () => {
    const openai: OpenAIMessage[] = [
      { role: "system", content: "you are helpful" },
      { role: "user", content: "hi" },
    ];
    const anthropic = fromOpenAI(openai);
    expect(anthropic).toHaveLength(1);
    expect(anthropic[0]?.role).toBe("user");
    expect(anthropic[0]?.content).toBe("hi");
  });

  it("maps an OpenAI tool message to an Anthropic tool_result block", () => {
    const openai: OpenAIMessage[] = [
      { role: "tool", content: "42", tool_call_id: "call_9" },
    ];
    const anthropic = fromOpenAI(openai);
    expect(anthropic[0]?.role).toBe("user");
    const blocks = anthropic[0]?.content;
    if (Array.isArray(blocks)) {
      expect(blocks[0]).toMatchObject({ type: "tool_result", tool_use_id: "call_9", content: "42" });
    } else {
      throw new Error("expected array content");
    }
  });
});
