import { absoluteUrl } from "../seo/metadata";
import { PACKAGER_PATH } from "./packager";

/** Questions shown on the page and as FAQPage JSON-LD (same text in both). */
export const PACKAGER_FAQ: { q: string; a: string }[] = [
  {
    q: "Are my WAV files uploaded?",
    a: "No. The packager runs in your browser: it reads the files on your device, builds the zip there, and saves it to your downloads. Nothing is sent to AUXDROP or stored.",
  },
  {
    q: "What does each layout contain?",
    a: "Your WAVs renamed with UCS-style names in the folders you chose, plus generated import helpers: Unity .meta files, an Unreal editor import script and Data Table CSV, Godot .import files with loop points, an FMOD Studio import script, or a Wwise tab-delimited import sheet. Every layout also has a UCS metadata CSV, a manifest.json, a README, a LICENSE, and SHA256SUMS.txt.",
  },
  {
    q: "Does it keep my loop points?",
    a: "Yes. Loop points are read from each WAV's smpl chunk (written by Reaper, Wavelab, RX, and others) and carried into the Godot import settings, the Unreal and FMOD scripts, and the metadata. Files marked Loop without a smpl chunk loop end to end.",
  },
  {
    q: "Is the output tested in every engine version?",
    a: "No. The import settings are generated starting points. Check them in your own engine version before you ship. On AUXDROP, a pack only shows a Creator-tested label when its creator tested it and says which version.",
  },
  {
    q: "How do I sell the pack afterwards?",
    a: "List it on AUXDROP: upload the WAVs from the zip on the pack's Files & pricing page and import the included metadata/auxdrop-pack-import.csv to keep every name, folder, and loop setting. You keep 90% of each sale (95% with Creator Pro), or you can offer it free.",
  },
];

export function packagerJsonLd(): Record<string, unknown>[] {
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "AUXDROP Engine Packager",
      url: absoluteUrl(PACKAGER_PATH),
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any (runs in the browser)",
      browserRequirements: "Requires JavaScript",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description:
        "Free browser tool that turns a folder of WAV sound effects into Unity, Unreal, Godot, FMOD, and Wwise folder layouts with UCS names, loop points, and import helpers. Files never leave your device.",
      publisher: { "@id": absoluteUrl("/#organization") },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: PACKAGER_FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ];
}
