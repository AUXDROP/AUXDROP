import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { absoluteUrl } from "./metadata";

export const OG_SIZE = { width: 1200, height: 630 };

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254"><g fill="#F7F7F5"><path fill-rule="evenodd" d="M285 841 L389 840 L465 676 L510 655 L626 453 L742 655 L786 675 L863 841 L968 841 L674 346 L654 345 L579 346 Z"/><rect x="489" y="707" width="38" height="103" rx="19"/><rect x="547" y="645" width="40" height="214" rx="20"/><rect x="605" y="576" width="43" height="335" rx="21.5"/><rect x="666" y="645" width="40" height="214" rx="20"/><rect x="726" y="707" width="38" height="103" rx="19"/></g></svg>`;
export const LOGO_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(LOGO_SVG).toString("base64")}`;

const MIME_BY_EXT: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

/**
 * Cover art as a data URI the image renderer can draw. Seed art is read from
 * public/ (falling back to the site URL on hosts that don't ship public/ with
 * functions); storage URLs are fetched with a short timeout. Only JPEG/PNG are
 * used (the renderer can't draw WebP); anything else returns null and the card
 * renders without art.
 */
export async function loadCoverDataUri(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    if (url.startsWith("/")) {
      const ext = path.extname(url.split("?")[0]!).toLowerCase();
      const mime = MIME_BY_EXT[ext];
      if (!mime) return null;
      const file = path.join(process.cwd(), "public", path.normalize(url).replace(/^([/\\])+/, ""));
      if (!file.startsWith(path.join(process.cwd(), "public"))) return null;
      try {
        return `data:${mime};base64,${(await readFile(file)).toString("base64")}`;
      } catch {
        return await fetchAsDataUri(absoluteUrl(url));
      }
    }
    if (/^https?:\/\//.test(url)) return await fetchAsDataUri(url);
  } catch (err) {
    console.warn("[og] cover not loaded:", (err as Error).message);
  }
  return null;
}

async function fetchAsDataUri(url: string): Promise<string | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return null;
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (type !== "image/jpeg" && type !== "image/png") return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > 5 * 1024 * 1024) return null;
  return `data:${type};base64,${buf.toString("base64")}`;
}

export interface OgCard {
  eyebrow: string;
  title: string;
  subtitle?: string;
  meta?: string[];
  image?: string | null;
  /** Round artwork (avatars) instead of square cover art. */
  roundImage?: boolean;
}

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** 1200×630 share card in the brand style: dark, signal-red eyebrow, art on the right. */
export function renderOgCard({ eyebrow, title, subtitle, meta = [], image, roundImage }: OgCard): ImageResponse {
  const titleSize = title.length > 48 ? 56 : title.length > 28 ? 68 : 80;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "linear-gradient(120deg, #09090B 0%, #121216 55%, #1c1226 100%)",
          color: "#F7F7F5",
          padding: 64,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between", paddingRight: image ? 48 : 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={LOGO_DATA_URI} width={64} height={64} alt="" />
            <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: 2 }}>AUXDROP</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ fontSize: 26, fontWeight: 700, color: "#FF3B30", textTransform: "uppercase", letterSpacing: 3 }}>
              {clip(eyebrow, 40)}
            </div>
            <div style={{ fontSize: titleSize, fontWeight: 700, lineHeight: 1.05, letterSpacing: -1 }}>{clip(title, 80)}</div>
            {subtitle ? <div style={{ fontSize: 32, color: "#A1A1AA" }}>{clip(subtitle, 70)}</div> : null}
          </div>
          <div style={{ display: "flex", gap: 14, fontSize: 24, color: "#A1A1AA" }}>
            {meta.slice(0, 3).map((m) => (
              <div key={m} style={{ display: "flex", border: "2px solid #27272A", borderRadius: 999, padding: "6px 18px" }}>
                {clip(m, 28)}
              </div>
            ))}
          </div>
        </div>
        {image ? (
          <div style={{ display: "flex", alignItems: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image}
              width={460}
              height={460}
              alt=""
              style={{ objectFit: "cover", borderRadius: roundImage ? 230 : 28, border: "2px solid #27272A" }}
            />
          </div>
        ) : null}
      </div>
    ),
    OG_SIZE,
  );
}
