import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AudioPlayerProvider } from "@/components/audio/AudioPlayerProvider";
import { useAudioStore } from "@/components/audio/audio-store";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { getSeedExploreProjects } from "@/lib/seed/to-explore";

const projects = getSeedExploreProjects();
const single = projects.find((p) => p.slug === "after-hours-tape")!;
const ab = projects.find((p) => p.slug === "glass-district-before-after")!;

function renderGrid() {
  return render(
    <AudioPlayerProvider>
      <ProjectCard project={single} />
      <ProjectCard project={ab} />
    </AudioPlayerProvider>,
  );
}

beforeEach(() => {
  useAudioStore.setState({ track: null, sourceId: null, isPlaying: false, currentTime: 0, duration: 0, resumeAt: null, error: null });
});

describe("single-stream audio", () => {
  it("renders exactly one audio element for the whole grid", () => {
    const { container } = renderGrid();
    expect(container.querySelectorAll("audio")).toHaveLength(1);
  });

  it("starting a second track replaces the first", async () => {
    const { container } = renderGrid();
    const audio = container.querySelector("audio")!;
    const [first, second] = screen.getAllByTestId("play-button");

    await act(async () => fireEvent.click(first!));
    expect(audio.getAttribute("src")).toBe("/seed/audio/after-hours-tape-primary.mp3");
    expect(first).toHaveAttribute("data-state", "playing");

    await act(async () => fireEvent.click(second!));
    expect(audio.getAttribute("src")).toBe("/seed/audio/glass-district-before-after-comparison_a.mp3");
    expect(first).toHaveAttribute("data-state", "idle");
    expect(second).toHaveAttribute("data-state", "playing");
    expect(screen.getAllByRole("button", { pressed: true }).filter((b) => b.dataset.testid === "play-button")).toHaveLength(1);
  });

  it("clicking the active track toggles pause/resume", async () => {
    const { container } = renderGrid();
    const audio = container.querySelector("audio")!;
    const [first] = screen.getAllByTestId("play-button");
    await act(async () => fireEvent.click(first!));
    await act(async () => fireEvent.click(first!));
    expect(audio.paused).toBe(true);
    expect(first).toHaveAttribute("data-state", "paused");
    await act(async () => fireEvent.click(first!));
    expect(audio.paused).toBe(false);
  });

  it("A/B switch keeps the playback position and the stream", async () => {
    const { container } = renderGrid();
    const audio = container.querySelector("audio")!;
    await act(async () => fireEvent.click(screen.getAllByTestId("play-button")[1]!));
    act(() => useAudioStore.getState()._sync({ currentTime: 4.2 }));

    await act(async () => fireEvent.click(screen.getByTestId("ab-B")));
    expect(audio.getAttribute("src")).toBe("/seed/audio/glass-district-before-after-comparison_b.mp3");
    expect(useAudioStore.getState().resumeAt).toBe(4.2);
    expect(screen.getByTestId("ab-B")).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelectorAll("audio")).toHaveLength(1);
  });

  it("shows no A/B switch for single-version projects", async () => {
    renderGrid();
    await act(async () => fireEvent.click(screen.getAllByTestId("play-button")[0]!));
    expect(screen.queryByTestId("ab-A")).toBeNull();
    expect(screen.getByTestId("now-playing-title")).toHaveTextContent("After Hours Tape");
  });
});
