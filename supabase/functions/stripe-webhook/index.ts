// Supabase Edge Function: stripe-webhook
//
// Stripe calls this when a Checkout payment completes. It is the only thing
// that can mark a kit order as paid: the browser can no longer do it.
//
// Deploy with JWT verification OFF (Stripe does not send a Supabase token).
// Every request is instead checked against Stripe's signature, so a forged
// call is rejected.
//
// Secrets this function needs (Supabase Dashboard > Edge Functions > Secrets):
//   STRIPE_WEBHOOK_SECRET   whsec_... shown when you add the endpoint in Stripe
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// In Stripe (Developers > Webhooks > Add endpoint):
//   URL:    https://<project-ref>.supabase.co/functions/v1/stripe-webhook
//   Events: checkout.session.completed
//           checkout.session.async_payment_succeeded

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STRIPE_WEBHOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET')!;
const TOLERANCE_SECONDS = 300;

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Stripe signs "<timestamp>.<raw body>" with HMAC-SHA256 using the endpoint secret.
async function verifyStripeSignature(rawBody: string, header: string | null): Promise<boolean> {
  if (!header) return false;
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2);
    if (k === 't') timestamp = v;
    else if (k === 'v1' && v) signatures.push(v);
  }
  if (!timestamp || signatures.length === 0) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > TOLERANCE_SECONDS) return false;

  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(STRIPE_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const expected = toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${rawBody}`)));
  return signatures.some((s) => timingSafeEqual(s, expected));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const rawBody = await req.text();
  if (!(await verifyStripeSignature(rawBody, req.headers.get('Stripe-Signature')))) {
    return new Response('Bad signature', { status: 400 });
  }

  // deno-lint-ignore no-explicit-any
  let event: any;
  try { event = JSON.parse(rawBody); } catch { return new Response('Bad payload', { status: 400 }); }

  const handled = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];
  if (!handled.includes(event.type)) return new Response('Ignored', { status: 200 });

  const session = event.data?.object;
  // Card payments arrive as "paid" straight away; slower methods report later
  // through async_payment_succeeded, so an unpaid completion is left pending.
  if (!session || session.payment_status !== 'paid') return new Response('Not paid yet', { status: 200 });

  const orderId = session.metadata?.order_id || session.client_reference_id;
  if (!orderId) return new Response('No order on session', { status: 200 });

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: order, error } = await admin
    .from('bci_kit_orders')
    .select('id, total, status, stripe_session_id')
    .eq('id', orderId)
    .maybeSingle();
  if (error) {
    console.error('Lookup failed', error.message);
    return new Response('Lookup failed', { status: 500 }); // Stripe will retry
  }
  if (!order) return new Response('Unknown order', { status: 200 });
  if (order.status === 'paid') return new Response('Already paid', { status: 200 });

  // Only accept the session this order was created with, for the amount we charged.
  const expectedPence = Math.round(Number(order.total) * 100);
  if (order.stripe_session_id !== session.id || session.amount_total !== expectedPence || session.currency !== 'gbp') {
    console.error('Mismatch for order', order.id, session.id, session.amount_total, expectedPence);
    return new Response('Mismatch', { status: 200 });
  }

  const { error: updErr } = await admin
    .from('bci_kit_orders')
    .update({ status: 'paid' })
    .eq('id', order.id)
    .eq('stripe_session_id', session.id);
  if (updErr) {
    console.error('Update failed', updErr.message);
    return new Response('Update failed', { status: 500 }); // Stripe will retry
  }

  return new Response('ok', { status: 200 });
});
