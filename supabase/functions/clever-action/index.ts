// Supabase Edge Function: clever-action (BCI push notifications)
//
// Two kinds of caller, and nothing else is accepted:
//
// 1. The database itself. Triggers on bci_matches, bci_kitty_log,
//    bci_team_assignments, bci_draft_settings (the teams announced) and
//    bci_lineup_state (a day's lineup announced) call this with X-BCI-Push-Secret, a random secret
//    the database generated and keeps in Supabase Vault. It is never in the
//    website or this function; the function asks the database whether a
//    caller's secret matches (bci_push_secret_ok). The morning "your day"
//    schedule calls it the same way. From the raw row
//    changes this function works out what, if anything, is worth a
//    notification: an update every three holes, a
//    match result with the overall score, the moment a team wins or
//    retains, the end of a day, a birdie, a draft pick.
//
// 2. A signed-in organiser (listed in bci_push_admins), using their own
//    Supabase sign-in, for announcements and day lineups.
//
// Every automatic notification has a key in bci_push_log, so the same
// event is never sent twice (an undone and re-entered hole, two scorers
// saving at once, a retried trigger).
//
// Each phone chooses how much it gets (bci_push_subscriptions.level):
//   all      everything
//   results  results, birdies and announcements, no hole-by-hole updates
//   mine     announcements, team milestones, and anything about the
//            player this phone is linked to
// Updates for one match carry the same tag, so a newer one replaces the
// older one on the lock screen instead of stacking up.
//
// Deploy with JWT verification OFF (the database calls carry no user JWT;
// organisers are checked below).
// Secret: FIREBASE_SERVICE_ACCOUNT. SUPABASE_URL,
// SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const FIREBASE_SERVICE_ACCOUNT = JSON.parse(Deno.env.get('FIREBASE_SERVICE_ACCOUNT')!);
const FIREBASE_PROJECT_ID = FIREBASE_SERVICE_ACCOUNT.project_id;
const SITE = 'https://bcinvitational.com';
const ICON = `${SITE}/icon-192.png`;

// Same rules as the leaderboard: 18 points, Blue (holders) retain on 9.
const TOTAL_POINTS = 18;
const RETAIN_AT = 9;
const WIN_AT = 9.5;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

type Category = 'update' | 'result' | 'team' | 'kitty' | 'announce';
type Message = {
  title: string;
  body: string;
  category: Category;
  url: string;          // page to open when tapped
  tag?: string;         // notifications with the same tag replace each other
  players?: string[];   // who it's about, for phones set to "mine"
  recipients?: string[];// only these linked names (announcements to some)
  dedupeKey?: string;   // never send the same key twice
};

// ---------- small helpers ----------
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
}
function clamp(s: unknown, max: number): string {
  const t = typeof s === 'string' ? s : '';
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}
const TEAM: Record<string, string> = { baber: 'Blue', weff: 'Green' };
function names(s: unknown): string[] {
  return String(s || '').split('&').map((n) => n.trim()).filter(Boolean);
}
function pts(n: number): string {
  const w = Math.floor(n);
  return n % 1 === 0.5 ? (w === 0 ? '½' : `${w}½`) : String(n);
}
function pick(variants: string[], seed: number): string {
  return variants[((seed % variants.length) + variants.length) % variants.length];
}
function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function money(n: number): string {
  const fixed = Number(n).toFixed(2);
  return '£' + (fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed);
}
function streak(holes: string): { side: 'baber' | 'weff' | null; length: number } {
  const recent = (holes || '').slice(-6);
  let side: 'baber' | 'weff' | null = null;
  let length = 0;
  for (let i = recent.length - 1; i >= 0; i--) {
    const ch = recent[i];
    if (ch !== 'b' && ch !== 'w') break;
    const s = ch === 'b' ? 'baber' : 'weff';
    if (side === null) side = s;
    if (s !== side) break;
    length++;
  }
  return { side, length };
}

// Overall score from every finished match.
// deno-lint-ignore no-explicit-any
async function standings(): Promise<{ blue: number; green: number; rows: any[] }> {
  const { data } = await admin.from('bci_matches').select('id, day, status, leader');
  let blue = 0, green = 0;
  (data || []).forEach((m) => {
    if (m.status !== 'final') return;
    if (m.leader === 'baber') blue += 1;
    else if (m.leader === 'weff') green += 1;
    else { blue += 0.5; green += 0.5; }
  });
  return { blue, green, rows: data || [] };
}
function overallLine(blue: number, green: number): string {
  if (blue === green) return `All square at ${pts(blue)}–${pts(green)}.`;
  return blue > green ? `Blue lead ${pts(blue)}–${pts(green)}.` : `Green lead ${pts(green)}–${pts(blue)}.`;
}

// ---------- events from the database ----------
// deno-lint-ignore no-explicit-any
async function fromMatchChange(oldRow: any, row: any): Promise<Message[]> {
  if (!row) return [];
  const out: Message[] = [];
  const holes: string = row.holes || '';
  const oldHoles: string = (oldRow && oldRow.holes) || '';
  const players = [...names(row.baber_players), ...names(row.weff_players)];
  const vs = `${row.baber_players} v ${row.weff_players}`;
  const url = `${SITE}/leaderboard.html?match=${row.id}`;
  const tag = `match-${row.id}`;
  const becameFinal = row.status === 'final' && (!oldRow || oldRow.status !== 'final');

  // Scores wiped (the leaderboard's reset, or undoing back to the start):
  // forget what was sent for this match, and for the whole event if
  // every match is now back to the start, so a practice run can't silence
  // the real thing.
  if (!holes && oldHoles && row.status !== 'final') {
    await admin.from('bci_push_log').delete().like('key', `holes:${row.id}:%`);
    await admin.from('bci_push_log').delete().like('key', `final:${row.id}:%`);
    const { data: all } = await admin.from('bci_matches').select('holes, status');
    if ((all || []).every((m) => !m.holes && m.status !== 'final')) {
      await admin.from('bci_push_log').delete().like('key', 'decided:%');
      await admin.from('bci_push_log').delete().like('key', 'day-done:%');
    }
    return out;
  }

  if (becameFinal) {
    const { blue, green, rows } = await standings();
    const winTeam = TEAM[row.leader] || null;
    const winners = row.leader === 'baber' ? row.baber_players : row.leader === 'weff' ? row.weff_players : null;
    const losers = row.leader === 'baber' ? row.weff_players : row.leader === 'weff' ? row.baber_players : null;
    const first = winners && losers
      ? pick([`${winners} beat ${losers} ${row.score}.`, `${winners} win ${row.score} against ${losers}.`], Number(row.match_no) || 0)
      : `${row.baber_players} and ${row.weff_players} halve the match.`;
    out.push({
      title: winTeam ? `Match ${row.match_no} to ${winTeam}` : `Match ${row.match_no} halved`,
      body: clamp(`${first} ${overallLine(blue, green)}`, 200),
      category: 'result', url, tag, players,
      dedupeKey: `final:${row.id}:${row.leader}:${row.score}`,
    });

    // The moment the BCI is decided.
    if (blue >= WIN_AT) {
      out.push({ title: 'Blue win the 2027 BCI', body: `Blue reach ${pts(blue)} points and keep the trophy.`, category: 'team', url: `${SITE}/leaderboard.html`, dedupeKey: 'decided:blue-win' });
    } else if (green >= WIN_AT) {
      out.push({ title: 'Green win the 2027 BCI', body: `Green reach ${pts(green)} points and take the trophy.`, category: 'team', url: `${SITE}/leaderboard.html`, dedupeKey: 'decided:green-win' });
    } else if (blue >= RETAIN_AT) {
      out.push({ title: 'Blue retain the trophy', body: `Blue reach ${pts(blue)} points, enough to keep the BCI. Green can only draw level.`, category: 'team', url: `${SITE}/leaderboard.html`, dedupeKey: 'decided:blue-retain' });
    }

    // Last match of the day finished.
    const dayRows = rows.filter((m) => m.day === row.day);
    if (dayRows.length && dayRows.every((m) => m.status === 'final')) {
      out.push({
        title: `Day ${row.day} complete`,
        body: `${overallLine(blue, green)} Tap for the day's recap to share.`,
        category: 'team', url: `${SITE}/leaderboard.html?day=${row.day}&recap=1`, dedupeKey: `day-done:${row.day}`,
      });
    }
    void TOTAL_POINTS;
    return out;
  }

  // Every three holes while a match is live.
  if (row.status !== 'final' && holes.length > oldHoles.length && holes.length % 3 === 0 && holes.length < 18) {
    const thru = holes.length;
    const seed = (Number(row.match_no) || 0) + thru;
    const leadTeam = TEAM[row.leader] || null;
    const st = streak(holes);
    let body: string;
    if (st.side && st.length >= 3) {
      const t = TEAM[st.side];
      const count = st.length >= 4 ? 'four' : 'three';
      body = pick([`${t} have won ${count} in a row to go ${row.score}.`, `${count[0].toUpperCase() + count.slice(1)} straight for ${t}, now ${row.score}.`], seed);
    } else if (leadTeam) {
      body = pick([`${leadTeam} ${row.score} through ${thru}.`, `${leadTeam} lead ${row.score} after ${thru}.`], seed);
    } else {
      body = pick([`All square through ${thru}.`, `Level after ${thru} holes.`], seed);
    }
    out.push({
      title: `Match ${row.match_no} · thru ${thru}`,
      body: clamp(`${body} ${vs}`, 200),
      category: 'update', url, tag, players,
      dedupeKey: `holes:${row.id}:${holes}`,
    });
  }
  return out;
}

// deno-lint-ignore no-explicit-any
function fromKitty(row: any): Message[] {
  if (!row) return [];
  const type = row.achievement_type;
  const label = type === 'hole_in_one' ? 'Hole in one' : type === 'eagle' ? 'Eagle' : 'Birdie';
  const verb = type === 'hole_in_one' ? 'holes in one' : type === 'eagle' ? 'makes an eagle' : 'makes a birdie';
  return [{
    title: `${label} for ${row.player_name}`,
    body: `${row.player_name} ${verb} on the ${ordinal(Number(row.hole) || 0)}. ${money(Number(row.amount) || 0)} from the kitty.`,
    category: 'kitty', url: `${SITE}/leaderboard.html?day=${row.day}`, players: [row.player_name],
    dedupeKey: `kitty:${row.id}`,
  }];
}

// deno-lint-ignore no-explicit-any
function fromDraft(row: any): Message[] {
  if (!row || row.locked) return []; // returning players are placed automatically, not picked
  const team = row.team === 'blue' || row.team === 'baber' ? 'Blue' : 'Green';
  return [{
    title: `${row.player_name} joins ${team}`,
    body: `Draft pick${row.pick_order ? ` ${row.pick_order}` : ''}.`,
    category: 'announce', url: `${SITE}/draft.html`, players: [row.player_name],
    // Includes the save time, so a pick that is undone and made again still notifies.
    dedupeKey: `draft:${row.player_name}:${row.team}:${row.updated_at || row.pick_order || ''}`,
  }];
}

// The captains' picks, revealed all at once by an organiser.
// deno-lint-ignore no-explicit-any
function fromTeamsAnnounced(row: any): Message[] {
  if (!row?.announced_at) return [];
  return [{
    title: 'The 2027 teams have been announced',
    body: "See the captains' picks revealed, one by one.",
    category: 'announce', url: `${SITE}/teams.html`, tag: 'teams-2027',
    dedupeKey: `teams-announced:${row.announced_at}`,
  }];
}

// A day's lineup, announced by an organiser once both captains are in.
// deno-lint-ignore no-explicit-any
function fromLineupAnnounced(row: any): Message[] {
  if (!row?.announced_at) return [];
  const day = Number(row.day) || 1;
  return [{
    title: `Day ${day} lineup is out`,
    body: "See who's playing who, match by match.",
    category: 'announce', url: `${SITE}/lineup.html?day=${day}`, tag: `lineup-${day}`,
    dedupeKey: `lineup-announced:${day}:${row.announced_at}`,
  }];
}

// ---------- your day ----------
// One message per player on a match morning: their tee time, match,
// partner, opponents, the transfer and dinner. Sent at 07:30 by the
// schedule, or straight away if the lineup comes out after that.
function lisbonNow(): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false })
    .formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}
function shortName(n: string): string {
  const p = n.trim().split(/\s+/);
  return p.length > 1 ? `${p[0][0]}. ${p.slice(1).join(' ')}` : n;
}
function joinNames(list: string[]): string {
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : (list[0] || '');
}
async function teeWeather(lat: number, lon: number, date: string, tee: string): Promise<string> {
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=Europe%2FLisbon` +
      `&hourly=temperature_2m,wind_speed_10m,precipitation_probability&start_date=${date}&end_date=${date}`);
    const w = await res.json();
    const h = (w?.hourly?.time || []).indexOf(`${date}T${String(tee).slice(0, 2)}:00`);
    if (h < 0) return '';
    const t = Math.round(w.hourly.temperature_2m[h]), wind = Math.round(w.hourly.wind_speed_10m[h]);
    const rain = w.hourly.precipitation_probability?.[h];
    return `${t}°C at your tee, wind ${wind} km/h${rain != null ? `, ${rain}% rain` : ''}.`;
  } catch { return ''; }
}
async function yourDay(dayNo: number, force = false): Promise<Message[]> {
  const { data: d } = await admin.from('bci_trip_days').select('*').eq('day', dayNo).maybeSingle();
  if (!d) return [];
  const now = lisbonNow();
  // Only on the day itself, and not before 07:30 unless the schedule sent it.
  if (now.date !== d.trip_date) return [];
  if (!force && now.hour < 7) return [];
  const { data: state } = await admin.from('bci_lineup_state').select('announced_at').eq('day', dayNo).maybeSingle();
  if (!state?.announced_at) return [];
  const { data: matches } = await admin.from('bci_matches').select('match_no, baber_players, weff_players, tee_time').eq('day', dayNo).order('match_no');
  const all = matches || [];
  const weatherCache: Record<string, string> = {};
  const out: Message[] = [];
  for (const m of all) {
    for (const side of ['baber', 'weff'] as const) {
      const mine = names(side === 'baber' ? m.baber_players : m.weff_players);
      const them = names(side === 'baber' ? m.weff_players : m.baber_players);
      const tee = String(m.tee_time || '').trim();
      if (tee && d.lat != null && weatherCache[tee] === undefined) weatherCache[tee] = await teeWeather(Number(d.lat), Number(d.lon), d.trip_date, tee);
      for (const me of mine) {
        const partners = mine.filter((n) => n !== me).map(shortName);
        const lines = [
          `You're out at ${tee || 'a time to be confirmed'} at ${d.course}, match ${m.match_no} of ${all.length}` +
            (partners.length ? `, with ${joinNames(partners)}` : '') + ` against ${joinNames(them.map(shortName))}.`,
        ];
        if (d.transfer_time) lines.push(`Transfer at ${d.transfer_time}.`);
        if (d.dinner_venue) lines.push(`Dinner at ${d.dinner_venue}.`);
        if (tee && weatherCache[tee]) lines.push(weatherCache[tee]);
        out.push({
          title: `Morning ${me.split(' ')[0]}. Here's your day`,
          body: clamp(lines.join(' '), 300),
          category: 'announce', url: `${SITE}/index.html`, tag: `your-day-${dayNo}`,
          recipients: [me], dedupeKey: `your-day:${dayNo}:${me.toLowerCase()}`,
        });
      }
    }
  }
  return out;
}

// ---------- events from a signed-in organiser ----------
// deno-lint-ignore no-explicit-any
function fromOrganiser(type: string, payload: any): Message[] {
  if (type === 'manual-announcement') {
    const recipients = Array.isArray(payload?.recipients)
      ? payload.recipients.filter((n: unknown) => typeof n === 'string' && n.trim()).map((n: string) => n.trim())
      : [];
    return [{
      title: clamp(payload?.title || 'Book Club Invitational', 80),
      body: clamp(payload?.body || '', 220),
      category: 'announce', url: `${SITE}/index.html`, recipients: recipients.length ? recipients : undefined,
    }];
  }
  if (type === 'matches-announced') {
    const list = Array.isArray(payload?.matches) ? payload.matches : [];
    const day = Number(payload?.day) || 1;
    // deno-lint-ignore no-explicit-any
    const players = list.flatMap((m: any) => [...names(m.baber), ...names(m.weff)]);
    return [{
      title: `Day ${day} lineup is set`,
      body: list.length === 1 ? '1 match now has players and a tee time.' : `${list.length} matches now have players and tee times.`,
      category: 'announce', url: `${SITE}/leaderboard.html?day=${day}`, tag: `lineup-${day}`, players,
    }];
  }
  return [];
}

// ---------- who gets it ----------
function wants(level: string, playerName: string | null, m: Message): boolean {
  if (m.recipients) return !!playerName && m.recipients.includes(playerName);
  const lvl = level === 'results' || level === 'mine' ? level : 'all';
  if (lvl === 'all') return true;
  if (lvl === 'results') return m.category !== 'update';
  // mine
  if (m.category === 'announce' || m.category === 'team') return true;
  return !!playerName && (m.players || []).includes(playerName);
}

async function claim(key: string): Promise<boolean> {
  const { error } = await admin.from('bci_push_log').insert({ key });
  return !error; // a duplicate key means this was already sent
}

// ---------- Firebase ----------
let cachedToken: { value: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.value;
  const b64url = (obj: unknown) => btoa(JSON.stringify(obj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({
    iss: FIREBASE_SERVICE_ACCOUNT.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const pem = FIREBASE_SERVICE_ACCOUNT.private_key.replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)).buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const jwt = `${unsigned}.${btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  const data = await res.json();
  if (!data.access_token) throw new Error('Could not get a Google access token');
  cachedToken = { value: data.access_token, exp: now + 3600 };
  return data.access_token;
}

async function deliver(messages: Message[]): Promise<{ sent: number; total: number; skipped: number }> {
  let sent = 0, total = 0, skipped = 0;
  if (!messages.length) return { sent, total, skipped };
  const { data: subs, error } = await admin.from('bci_push_subscriptions').select('token, player_name, level');
  if (error) throw error;
  const token = await accessToken();
  const fcm = `https://fcm.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/messages:send`;
  const dead = new Set<string>();

  for (const m of messages) {
    if (m.dedupeKey && !(await claim(m.dedupeKey))) { skipped++; continue; }
    const targets = (subs || []).filter((s) => wants(s.level || 'all', s.player_name, m));
    total += targets.length;
    await Promise.all(targets.map(async (s) => {
      const res = await fetch(fcm, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: s.token,
            notification: { title: m.title, body: m.body },
            // Our own service worker reads these to open the right page and
            // replace older updates for the same match.
            data: { url: m.url, tag: m.tag || '', category: m.category },
            webpush: {
              notification: { icon: ICON, ...(m.tag ? { tag: m.tag, renotify: true } : {}) },
              fcm_options: { link: m.url },
            },
          },
        }),
      });
      if (res.ok) { sent++; return; }
      const err = await res.json().catch(() => ({}));
      const status = err?.error?.status;
      if (status === 'NOT_FOUND' || status === 'UNREGISTERED' || status === 'INVALID_ARGUMENT') dead.add(s.token);
    }));
  }
  if (dead.size) await admin.from('bci_push_subscriptions').delete().in('token', [...dead]);
  return { sent, total, skipped };
}

async function fromDatabase(candidate: string): Promise<boolean> {
  if (!candidate) return false;
  const { data, error } = await admin.rpc('bci_push_secret_ok', { candidate });
  return !error && data === true;
}

async function isOrganiser(authHeader: string): Promise<boolean> {
  if (!authHeader.startsWith('Bearer ')) return false;
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data } = await userClient.auth.getUser();
  if (!data?.user) return false;
  const { data: row } = await admin.from('bci_push_admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return !!row;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const type = String(body?.type || '');

  try {
    // 1. The database.
    if (await fromDatabase(req.headers.get('X-BCI-Push-Secret') || '')) {
      let messages: Message[] = [];
      if (type === 'match-change') messages = await fromMatchChange(body.old_record, body.record);
      else if (type === 'kitty-insert') messages = fromKitty(body.record);
      else if (type === 'draft-insert') messages = fromDraft(body.record);
      else if (type === 'teams-announced') messages = fromTeamsAnnounced(body.record);
      else if (type === 'lineup-announced') {
        messages = fromLineupAnnounced(body.record);
        // On a match morning after 07:30 the personal messages go now.
        if (body.record?.announced_at) messages = messages.concat(await yourDay(Number(body.record.day) || 1));
      }
      else if (type === 'your-day') messages = await yourDay(Number(body.record?.day) || 1, true);
      else return json({ error: 'Unknown event' }, 400);
      return json(await deliver(messages));
    }

    // 2. A signed-in organiser.
    if (type === 'manual-announcement' || type === 'matches-announced') {
      if (!(await isOrganiser(req.headers.get('Authorization') || ''))) {
        return json({ error: 'Sign in as an organiser to send notifications.' }, 403);
      }
      const messages = fromOrganiser(type, body.payload || {});
      // Announcements are also saved so the app can show them as a card
      // when someone opens it. Only this function can write them now.
      if (type === 'manual-announcement' && messages.length) {
        const m = messages[0];
        await admin.from('bci_announcements').insert({ title: m.title, body: m.body, recipients: m.recipients || null });
      }
      return json(await deliver(messages));
    }

    return json({ error: 'Unauthorized' }, 401);
  } catch (e) {
    console.error(e);
    return json({ error: 'Could not send' }, 500);
  }
});
