import { describe, expect, it } from "vitest";
import {
  TokenslimAuthError,
  TokenslimClient,
  TokenslimCompressError,
  TokenslimConnectionError,
  TokenslimError,
  type OpenAIMessage,
} from "../src/index.js";

describe("TokenslimClient", () => {
  it("constructs with defaults", () => {
    const client = new TokenslimClient();
    expect(client.baseUrl).toBe("https://api.tokenslim.ai");
    expect(client.hasApiKey).toBe(false);
  });

  it("stores a supplied api key", () => {
    const client = new TokenslimClient({ apiKey: "sk-test" });
    expect(client.hasApiKey).toBe(true);
  });

  it("throws TokenslimAuthError for an empty api key", () => {
    expect(() => new TokenslimClient({ apiKey: "  " })).toThrow(TokenslimAuthError);
  });

  it("throws TokenslimConnectionError for an invalid baseUrl", () => {
    expect(() => new TokenslimClient({ baseUrl: "not a url" })).toThrow(TokenslimConnectionError);
  });

  it("compresses through the wrapper", async () => {
    const client = new TokenslimClient();
    const messages: OpenAIMessage[] = [{ role: "user", content: "hello world" }];
    const { stats } = await client.compress(messages);
    expect(stats.inspectedBlocks).toBe(1);
  });

  it("merges client defaults under per-call options", async () => {
    const client = new TokenslimClient({ defaults: { minBlockTokens: 0 } });
    const messages: OpenAIMessage[] = [{ role: "user", content: JSON.stringify({ x: 1 }) }];
    const { stats } = await client.compress(messages);
    expect(stats.inspectedBlocks).toBe(1);
  });

  it("simulates through the wrapper", async () => {
    const client = new TokenslimClient();
    const sim = await client.simulate([{ role: "user", content: "hi" }]);
    expect(sim.format).toBe("openai");
  });

  it("wraps thrown errors in the SDK hierarchy", async () => {
    const client = new TokenslimClient();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const err = await client.compress(null as any).catch((e) => e);
    expect(err).toBeInstanceOf(TokenslimError);
    expect(err).toBeInstanceOf(TokenslimCompressError);
  });
});

describe("error hierarchy", () => {
  it("all SDK errors extend TokenslimError", () => {
    expect(new TokenslimConnectionError()).toBeInstanceOf(TokenslimError);
    expect(new TokenslimAuthError()).toBeInstanceOf(TokenslimError);
    expect(new TokenslimCompressError()).toBeInstanceOf(TokenslimError);
  });

  it("carries a cause when provided", () => {
    const cause = new Error("root");
    const err = new TokenslimCompressError("wrapped", { cause });
    expect(err.cause).toBe(cause);
    expect(err.name).toBe("TokenslimCompressError");
  });

  it("instanceof works across the prototype boundary", () => {
    try {
      throw new TokenslimAuthError();
    } catch (e) {
      expect(e instanceof TokenslimError).toBe(true);
      expect(e instanceof TokenslimAuthError).toBe(true);
    }
  });
});
