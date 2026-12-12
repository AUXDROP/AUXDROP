-- =============================================================================
-- Order disputes (chargebacks), Dec 12 2026.
--   * orders.status gains 'disputed': the buyer's downloads are frozen
--     (loadPackDownload and owns_pack_purchase() only accept 'paid').
--   * stripe_dispute_id, dispute_status (Stripe's latest), dispute_outcome
--     (set once, when the dispute closes), disputed_at, dispute_closed_at,
--     transfer_reversed_at (creator's transfer taken back after a lost dispute).
--   * orders_one_paid_pack also covers disputed orders, so a buyer can't buy a
--     second copy while a dispute is open and the won dispute can restore 'paid'.
-- Written only by the Stripe webhook with the secret key (no client policies).
-- =============================================================================

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('pending','paid','refunded','failed','expired','disputed'));

alter table public.orders
  add column stripe_dispute_id    text unique,
  add column dispute_status       text check (char_length(dispute_status) <= 40),
  add column dispute_outcome      text check (dispute_outcome in ('won','lost','warning_closed','prevented')),
  add column disputed_at          timestamptz,
  add column dispute_closed_at    timestamptz,
  add column transfer_reversed_at timestamptz;

alter table public.orders add constraint orders_dispute_outcome_needs_id
  check (dispute_outcome is null or stripe_dispute_id is not null);

drop index if exists public.orders_one_paid_pack;
create unique index orders_one_paid_pack on public.orders (buyer_id, pack_id)
  where kind = 'pack' and status in ('paid','disputed');
