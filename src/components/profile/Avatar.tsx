import Image from "next/image";
import clsx from "clsx";
import { skipOptimizer } from "@/components/projects/ProjectCard";

/** Profile picture, or the initial on a brand gradient when none is set. */
export function Avatar({ url, name, size, className }: { url: string | null; name: string; size: number; className?: string }) {
  return (
    <div
      className={clsx(
        "font-display relative grid shrink-0 place-items-center overflow-hidden rounded-full border border-ax-border bg-gradient-to-br from-ax-electric to-ax-signal font-bold uppercase text-ax-white",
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
