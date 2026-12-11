import { describe, expect, it } from "vitest";
import { isActiveSection, visibleNavItems } from "@/components/layout/nav-config";

describe("top navigation", () => {
  it("shows Explore, Projects, Packs, Creators, then Challenges", () => {
    expect(visibleNavItems().map((i) => i.label)).toEqual(["Explore", "Projects", "Packs", "Creators", "Challenges"]);
  });

  it("marks the current section (Explore owns / and /explore)", () => {
    expect(isActiveSection("/", "/")).toBe(true);
    expect(isActiveSection("/", "/explore")).toBe(true);
    expect(isActiveSection("/", "/projects")).toBe(false);
    expect(isActiveSection("/projects", "/projects/some-slug")).toBe(true);
    expect(isActiveSection("/challenges", "/challenges-archive")).toBe(false);
  });
});
