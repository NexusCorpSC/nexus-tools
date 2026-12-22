import { describe, expect, it } from "vitest";
import { readableGameText, readableMission } from "@/lib/game-text";

describe("textes du jeu", () => {
  it.each([
    ["Bounty Issued For [TargetName|Last] (HRT)", "Bounty Issued For [target] (HRT)"],
    ["Head to [Location|Address].", "Head to [location]."],
    ["[Item1|SerialNumber] at [Dropoff2|Address]", "[item serial number] at [dropoff]"],
    ["Near [NearbyLocation], [ScripAmount] scrip", "Near [nearby location], [scrip amount] scrip"],
    ["[Contractor|SignOff]", "[sign off]"],
    ["[location|address] <None>", "[location]"],
    ["[Mk2] [Tier 2] [XenoThreat]", "[Mk2] [Tier 2] [XenoThreat]"],
    ["[MissionMaxSCUSize]", "[mission max scu size]"],
    ["[URGENT] Help [Bonus]", "[URGENT] Help [Bonus]"],
  ])("%s", (raw, expected) => {
    expect(readableGameText(raw)).toBe(expected);
  });

  it("vide une description qui n'est qu'un emplacement", () => {
    expect(
      readableMission({ title: "[Title]", description: "[Contractor|BountyDescription]", id: 1 }),
    ).toEqual({ title: "[title]", description: "", id: 1 });
  });
});
