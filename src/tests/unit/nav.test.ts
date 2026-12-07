import { describe, expect, it } from "vitest";
import { visibleNavItems } from "@/components/layout/nav-config";

describe("top navigation", () => {
  it("only shows built sections (CLAUDE.md: keep unbuilt sections out of active nav)", () => {
    expect(visibleNavItems().map((i) => i.label)).toEqual(["Explore"]);
  });
});
