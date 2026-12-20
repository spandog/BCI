-- Signed-in visitors could not turn notifications on or save their name.
-- The notification list's rules only covered signed-out visitors (anon),
-- so the same save from a signed-in phone (authenticated) was refused
-- with a row-level security error. The same rules now cover both.
alter policy "Anyone can subscribe" on public.bci_push_subscriptions to anon, authenticated;
alter policy "Anyone can update their own token" on public.bci_push_subscriptions to anon, authenticated;
alter policy "Anyone can view subscriptions" on public.bci_push_subscriptions to anon, authenticated;
