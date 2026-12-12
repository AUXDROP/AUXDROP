"use client";

import { buyPackAction } from "@/app/commerce-actions";
import { formatUsd } from "@/lib/commerce/fees";
import { ActionButton } from "./ActionButton";

export function BuyPackButton({ slug, priceCents, disabled = false }: { slug: string; priceCents: number; disabled?: boolean }) {
  return (
    <ActionButton action={() => buyPackAction(slug)} testId="buy-pack" disabled={disabled} className="w-full">
      {priceCents === 0 ? "Get it free" : `Buy for ${formatUsd(priceCents)}`}
    </ActionButton>
  );
}
