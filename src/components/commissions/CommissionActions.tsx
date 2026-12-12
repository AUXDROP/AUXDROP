"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { commissionMessageAction, commissionStepAction } from "@/app/commission-actions";
import { payCommissionAction } from "@/app/commerce-actions";
import { ActionButton } from "@/components/commerce/ActionButton";
import { inputClass } from "@/components/forms/Field";
import type { CommissionAction, CommissionMessage } from "@/lib/types";

const LABELS: Partial<Record<CommissionAction, string>> = {
  accept: "Accept quote",
  decline: "Decline",
  cancel: "Cancel request",
  request_changes: "Ask for changes",
  complete: "Mark complete",
};

export function CommissionActions({
  id,
  actions,
  payOnAuxdrop,
  paymentsOn,
  canTakeCardPayments,
  messages,
  userId,
  canMessage,
}: {
  id: string;
  actions: CommissionAction[];
  payOnAuxdrop: boolean;
  paymentsOn: boolean;
  canTakeCardPayments: boolean;
  messages: CommissionMessage[];
  userId: string;
  canMessage: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState({ quote: "", paymentMode: canTakeCardPayments ? "auxdrop" : "direct", note: "", due: "" });
  const [delivery, setDelivery] = useState({ note: "", url: "" });
  const [msg, setMsg] = useState("");

  async function step(action: CommissionAction, input: unknown = {}) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await commissionStepAction(id, action, input);
      if (!res.ok) setError(res.error);
      else router.refresh();
    } catch {
      setError("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!msg.trim()) return;
    const res = await commissionMessageAction(id, { body: msg });
    if (res.ok) {
      setMsg("");
      router.refresh();
    } else setError(res.error);
  }

  const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";
  const simple = actions.filter((a) => LABELS[a]);

  return (
    <>
      {(actions.length > 0 || payOnAuxdrop) && (
        <section className={card} aria-label="Next step" data-testid="commission-actions">
          <h2 className="font-display text-base font-semibold">Next step</h2>
          {payOnAuxdrop && (
            paymentsOn ? (
              <ActionButton action={() => payCommissionAction(id)} testId="pay-commission">Pay and start the work</ActionButton>
            ) : (
              <p className="text-sm text-status-warning">Card payments aren&apos;t switched on yet. Ask the creator to re-quote as a direct payment.</p>
            )
          )}

          {actions.includes("quote") && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                step("quote", quote);
              }}
              data-testid="quote-form"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span>Your price (USD)</span>
                  <input value={quote.quote} onChange={(e) => setQuote({ ...quote, quote: e.target.value })} inputMode="decimal" placeholder="450" className={clsx(inputClass, "tabular")} data-testid="quote-amount" />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span>Delivery by <span className="text-ax-muted">(optional)</span></span>
                  <input type="date" value={quote.due} onChange={(e) => setQuote({ ...quote, due: e.target.value })} className={inputClass} />
                </label>
              </div>
              <fieldset className="flex flex-col gap-1.5 text-sm">
                <legend className="mb-1 font-medium">How you get paid</legend>
                <label className={clsx("flex items-start gap-2", !canTakeCardPayments && "opacity-50")}>
                  <input type="radio" name="pm" checked={quote.paymentMode === "auxdrop"} disabled={!canTakeCardPayments} onChange={() => setQuote({ ...quote, paymentMode: "auxdrop" })} data-testid="pm-auxdrop" />
                  <span>Studio pays on AUXDROP by card before you start {canTakeCardPayments ? "" : "(connect payouts under Account → Selling first)"}</span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="radio" name="pm" checked={quote.paymentMode === "direct"} onChange={() => setQuote({ ...quote, paymentMode: "direct" })} data-testid="pm-direct" />
                  <span>I&apos;ll invoice them directly (AUXDROP takes no fee)</span>
                </label>
              </fieldset>
              <label className="flex flex-col gap-1 text-sm">
                <span>Note <span className="text-ax-muted">(scope, revisions, files you&apos;ll deliver)</span></span>
                <textarea value={quote.note} onChange={(e) => setQuote({ ...quote, note: e.target.value })} rows={3} maxLength={2000} className={inputClass} />
              </label>
              <button type="submit" disabled={busy} className="self-start rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-50" data-testid="send-quote">
                Send quote
              </button>
            </form>
          )}

          {actions.includes("deliver") && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                step("deliver", delivery);
              }}
              data-testid="deliver-form"
            >
              <label className="flex flex-col gap-1 text-sm">
                <span>Delivery link <span className="text-ax-muted">(https: Drive, Dropbox, WeTransfer, your store)</span></span>
                <input value={delivery.url} onChange={(e) => setDelivery({ ...delivery, url: e.target.value })} inputMode="url" className={inputClass} data-testid="delivery-url" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span>Note</span>
                <textarea value={delivery.note} onChange={(e) => setDelivery({ ...delivery, note: e.target.value })} rows={3} maxLength={4000} className={inputClass} data-testid="delivery-note" />
              </label>
              <button type="submit" disabled={busy} className="self-start rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-50" data-testid="send-delivery">
                Deliver
              </button>
            </form>
          )}

          {simple.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {simple.map((a) => (
                <button
                  key={a}
                  type="button"
                  disabled={busy}
                  onClick={() => step(a)}
                  data-testid={`step-${a}`}
                  className={clsx(
                    "rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-50",
                    a === "accept" || a === "complete" ? "bg-ax-signal hover:bg-ax-signal/90" : "border border-ax-border hover:border-ax-silver",
                  )}
                >
                  {LABELS[a]}
                </button>
              ))}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-status-error" data-testid="step-error">{error}</p>}
        </section>
      )}

      <section className={card} aria-label="Messages">
        <h2 className="font-display text-base font-semibold">Messages</h2>
        {messages.length === 0 ? (
          <p className="text-sm text-ax-muted">No messages yet.</p>
        ) : (
          <ol className="flex flex-col gap-2" data-testid="messages">
            {messages.map((m) => (
              <li key={m.id} className={clsx("max-w-[85%] rounded-lg px-3 py-2 text-sm", m.authorId === userId ? "self-end bg-ax-signal/15" : "self-start bg-ax-black")}>
                <p className="text-[11px] text-ax-muted">{m.authorName} · {m.createdAt.slice(0, 16).replace("T", " ")}</p>
                <p className="whitespace-pre-line">{m.body}</p>
              </li>
            ))}
          </ol>
        )}
        {canMessage && (
          <form onSubmit={send} className="flex gap-2">
            <input value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={4000} placeholder="Write a message" aria-label="Message" className={inputClass} data-testid="message-input" />
            <button type="submit" className="rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver" data-testid="message-send">
              Send
            </button>
          </form>
        )}
        {!actions.length && !payOnAuxdrop && error && <p role="alert" className="text-sm text-status-error">{error}</p>}
      </section>
    </>
  );
}
