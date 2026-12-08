import Image from "next/image";
import clsx from "clsx";
import { skipOptimizer } from "@/lib/image";
import { showcaseCreator } from "@/lib/seed/showcase";

/** Profile picture, or the initial on a brand gradient when none is set. */
export function Avatar({ url: own, name, size, className, username }: { url: string | null; name: string; size: number; className?: string; username?: string }) {
  const url = own ?? showcaseCreator(username)?.avatarUrl ?? null;
  return (
    <div
      className={clsx(
        "font-display relative grid shrink-0 place-items-center overflow-hidden rounded-full border border-ax-border bg-[radial-gradient(circle_at_30%_25%,#c084fc,#7c3aed_45%,#1e1b4b_80%)] font-bold uppercase text-ax-white shadow-[0_0_0_2px_rgb(124_58_237/0.35),0_0_24px_rgb(124_58_237/0.35)]",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      data-testid="avatar"
    >
      {url ? (
        <Image src={url} alt="" fill sizes={`${size}px`} className="object-cover" unoptimized={skipOptimizer(url)} />
      ) : (
        name.slice(0, 1)
      )}
    </div>
  );
}
