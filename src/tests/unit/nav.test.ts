import { describe, expect, it } from "vitest";
import { visibleNavItems } from "@/components/layout/nav-config";

describe("top navigation", () => {
  it("shows Explore, Challenges, and Creators once each slice is built", () => {
    expect(visibleNavItems().map((i) => i.label)).toEqual(["Explore", "Challenges", "Creators"]);
  });
});
