-- Players can still create their own kit orders, but only as unpaid orders
-- with no Stripe session attached. Only the server (the kit-checkout and
-- stripe-webhook edge functions, using the service role) can attach a
-- session, set the charged total, or mark an order as paid.

drop policy if exists "Users can update their own kit orders" on public.bci_kit_orders;

drop policy if exists "Users can create their own kit orders" on public.bci_kit_orders;
create policy "Users can create their own kit orders"
  on public.bci_kit_orders
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and status = 'pending'
    and stripe_session_id is null
  );
