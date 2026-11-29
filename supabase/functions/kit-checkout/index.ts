// Supabase Edge Function: kit-checkout
//
// Called by kit.html once a signed-in player has saved a pending order.
// It looks the order up on the server, works the price out again from the
// price list below (never trusting a total sent by the browser), creates a
// Stripe Checkout Session for that amount and returns its URL.
//
// Deploy with JWT verification ON, so only signed-in players can call it.
//
// Secrets this function needs (Supabase Dashboard > Edge Functions > Secrets):
//   STRIPE_SECRET_KEY   sk_live_... (or sk_test_... while testing)
//   SITE_URL            https://www.bcinvitational.com
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided
// automatically.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STRIPE_SECRET_KEY = Deno.env.get('STRIPE_SECRET_KEY')!;
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://www.bcinvitational.com').replace(/\/$/, '');

// The one source of truth for prices, in pence. Keep in step with kit.html,
// which only uses its own copy for display.
const PRICES: Record<string, number> = {
  'Prize Fund': 3500,
  'Baber polo': 5500,
  'Weff polo': 5500,
  'Cap': 2500,
  'Gilet': 6000,
};
const SIZED_ITEMS = new Set(['Baber polo', 'Weff polo', 'Cap', 'Gilet']);
const MAX_QTY = 10;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

type Line = { item: string; size: string; qty: number; unit: number };

// deno-lint-ignore no-explicit-any
function priceOrder(items: any): Line[] | null {
  if (!Array.isArray(items) || items.length === 0 || items.length > 10) return null;
  const lines: Line[] = [];
  let prizeFunds = 0;
  for (const raw of items) {
    const item = typeof raw?.item === 'string' ? raw.item : '';
    const unit = PRICES[item];
    if (unit === undefined) return null;
    const qty = Number(raw.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return null;
    const size = typeof raw.size === 'string' ? raw.size.slice(0, 20) : '';
    if (SIZED_ITEMS.has(item) && !size) return null;
    if (item === 'Prize Fund') {
      prizeFunds++;
      if (qty !== 1) return null;
    }
    lines.push({ item, size, qty, unit });
  }
  // Every order carries exactly one prize fund contribution.
  if (prizeFunds !== 1) return null;
  return lines;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // Who is calling? Use their own token to find out.
  const authHeader = req.headers.get('Authorization') || '';
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return json({ error: 'Not signed in' }, 401);
  const user = userData.user;

  let orderId = '';
  try {
    const body = await req.json();
    orderId = typeof body?.order_id === 'string' ? body.order_id : '';
  } catch { /* falls through to the check below */ }
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: 'Missing order' }, 400);

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: order, error: orderErr } = await admin
    .from('bci_kit_orders')
    .select('id, user_id, items, status')
    .eq('id', orderId)
    .maybeSingle();
  if (orderErr || !order || order.user_id !== user.id) return json({ error: 'Order not found' }, 404);
  if (order.status !== 'pending') return json({ error: 'This order has already been dealt with' }, 409);

  const lines = priceOrder(order.items);
  if (!lines) return json({ error: 'This order has items the shop does not recognise' }, 400);
  const totalPence = lines.reduce((sum, l) => sum + l.unit * l.qty, 0);

  // Build the Stripe Checkout Session (form-encoded, as Stripe's API expects).
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('success_url', `${SITE_URL}/kit.html?paid=1`);
  form.set('cancel_url', `${SITE_URL}/kit.html`);
  form.set('client_reference_id', order.id);
  form.set('metadata[order_id]', order.id);
  form.set('payment_intent_data[metadata][order_id]', order.id);
  if (user.email) form.set('customer_email', user.email);
  lines.forEach((l, i) => {
    form.set(`line_items[${i}][quantity]`, String(l.qty));
    form.set(`line_items[${i}][price_data][currency]`, 'gbp');
    form.set(`line_items[${i}][price_data][unit_amount]`, String(l.unit));
    form.set(`line_items[${i}][price_data][product_data][name]`, l.size ? `${l.item} (${l.size})` : l.item);
  });

  const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      // Stops a double tap creating two sessions for the same order.
      'Idempotency-Key': `kit-order-${order.id}-${totalPence}`,
    },
    body: form,
  });
  const session = await stripeRes.json();
  if (!stripeRes.ok || !session?.url) {
    console.error('Stripe error', stripeRes.status, session?.error?.message);
    return json({ error: 'Could not start payment' }, 502);
  }

  // Record the server-calculated total and the session we expect the webhook to report.
  const { error: updErr } = await admin
    .from('bci_kit_orders')
    .update({ total: totalPence / 100, stripe_session_id: session.id })
    .eq('id', order.id)
    .eq('status', 'pending');
  if (updErr) {
    console.error('Could not save session id', updErr.message);
    return json({ error: 'Could not start payment' }, 500);
  }

  return json({ url: session.url });
});
