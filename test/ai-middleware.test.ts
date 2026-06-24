import { describe, expect, it } from "vitest";
import { tokenslimMiddleware } from "../src/index.js";

const bigJson = JSON.stringify(
  { rows: Array.from({ length: 50 }, (_, i) => ({ id: i, name: `r${i}`, ok: true })) },
  null,
  2,
);

describe("tokenslimMiddleware", () => {
  it("exposes a v2 transformParams", () => {
    const mw = tokenslimMiddleware();
    expect(mw.middlewareVersion).toBe("v2");
    expect(typeof mw.transformParams).toBe("function");
  });

  it("compresses text parts in an array-content prompt", async () => {
    const mw = tokenslimMiddleware();
    const params = {
      prompt: [
        { role: "system", content: "be brief" },
        {
          role: "user",
          content: [
            { type: "text", text: "look at this:" },
            { type: "text", text: bigJson },
          ],
        },
      ],
      temperature: 0.5,
    };

    const out = await mw.transformParams({ type: "generate", params });

    // Non-prompt params preserved.
    expect((out as { temperature: number }).temperature).toBe(0.5);

    const userMsg = (out.prompt as { role: string; content: { type: string; text: string }[] }[])[1]!;
    const bigPart = userMsg.content[1]!;
    expect(bigPart.type).toBe("text");
    expect(bigPart.text.length).toBeLessThan(bigJson.length);
    expect(() => JSON.parse(bigPart.text)).not.toThrow();
    // Part structure preserved (still two parts, first untouched).
    expect(userMsg.content).toHaveLength(2);
    expect(userMsg.content[0]!.text).toBe("look at this:");
  });

  it("compresses string-content messages", async () => {
    const mw = tokenslimMiddleware();
    const params = { prompt: [{ role: "user", content: bigJson }] };
    const out = await mw.transformParams({ params });
    const content = (out.prompt as { content: string }[])[0]!.content;
    expect(typeof content).toBe("string");
    expect(content.length).toBeLessThan(bigJson.length);
  });

  it("does not mutate the input params", async () => {
    const mw = tokenslimMiddleware();
    const params = { prompt: [{ role: "user", content: bigJson }] };
    const snapshot = JSON.stringify(params);
    await mw.transformParams({ params });
    expect(JSON.stringify(params)).toBe(snapshot);
  });

  it("returns params unchanged when there is no prompt", async () => {
    const mw = tokenslimMiddleware();
    const params = { temperature: 1 };
    const out = await mw.transformParams({ params });
    expect(out).toBe(params);
  });

  it("leaves non-text parts (e.g. tool-result) in place", async () => {
    const mw = tokenslimMiddleware();
    const params = {
      prompt: [
        {
          role: "tool",
          content: [{ type: "tool-result", toolCallId: "c1", output: { type: "json", value: 1 } }],
        },
      ],
    };
    const out = await mw.transformParams({ params });
    const part = (out.prompt as { content: { type: string }[] }[])[0]!.content[0]!;
    expect(part.type).toBe("tool-result");
  });

  it("plugs into a wrapLanguageModel-style flow", async () => {
    // Simulate how the AI SDK applies the middleware: call transformParams,
    // then hand the result to the model's doGenerate.
    const mw = tokenslimMiddleware();
    let seen: unknown;
    const fakeModel = {
      async doGenerate(params: unknown) {
        seen = params;
        return { text: "ok" };
      },
    };

    const params = { prompt: [{ role: "user", content: bigJson }] };
    const transformed = await mw.transformParams({ type: "generate", params });
    const result = await fakeModel.doGenerate(transformed);

    expect(result).toEqual({ text: "ok" });
    const content = (seen as { prompt: { content: string }[] }).prompt[0]!.content;
    expect(content.length).toBeLessThan(bigJson.length);
  });
});
