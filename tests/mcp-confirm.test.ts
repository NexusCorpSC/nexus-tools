import { describe, expect, it } from "vitest";
import {
  CLIENT_CAPABILITIES_META_KEY,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { confirmWrite } from "@/lib/mcp/confirm";

const legacy = { mcpReq: {} } as unknown as ServerContext;
const elicit = (state?: string) =>
  ({
    mcpReq: {
      envelope: { [CLIENT_CAPABILITIES_META_KEY]: { elicitation: {} } },
      inputResponses: state && {
        confirm: { action: "accept", content: { confirm: true } },
      },
      requestState: () => state,
    },
  }) as unknown as ServerContext;

describe("confirmer un achat par un assistant", () => {
  it("n'accepte que le total approuvé", () => {
    const at = (approved?: number) =>
      confirmWrite(legacy, "Acheter", true, { total: 100, approved });
    expect(at(100).confirmed).toBe(true);
    for (const answer of [at(), at(90)]) {
      expect(answer).toMatchObject({
        confirmed: false,
        result: {
          structuredContent: { status: "confirmation_required", approvedTotal: 100 },
        },
      });
    }
  });

  it("redemande quand le total montré au joueur a changé", () => {
    const ask = (state?: string) =>
      confirmWrite(elicit(state), "Acheter", undefined, { total: 100, approved: undefined });
    expect(ask()).toMatchObject({ confirmed: false, result: { requestState: "100" } });
    expect(ask("100").confirmed).toBe(true);
    expect(ask("90")).toMatchObject({ confirmed: false, result: { requestState: "100" } });
  });

  it("laisse les autres écritures comme avant", () => {
    expect(confirmWrite(legacy, "Ranger", true).confirmed).toBe(true);
  });
});
