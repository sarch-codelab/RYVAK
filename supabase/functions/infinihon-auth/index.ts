/**
 * Acceso con cuenta de InfiniHon (Edge Function).
 *
 * RYVAK no puede compartir la sesion de InfiniHon tal cual: son dos proyectos
 * de Supabase distintos. Esta funcion hace de puente:
 *
 *  1. Comprueba el correo y la contraseña contra la cuenta de InfiniHon.
 *  2. Lee el perfil de esa cuenta (nombre y correo).
 *  3. Busca o crea el usuario equivalente en RYVAK.
 *  4. Genera una sesion de RYVAK y la devuelve al navegador.
 *
 * La contraseña de InfiniHon nunca se guarda. La llave de servicio de RYVAK
 * solo vive aqui, en el servidor. La URL y la llave publica de InfiniHon se
 * pueden cambiar con los secretos INFINIHON_SUPABASE_URL e
 * INFINIHON_SUPABASE_KEY sin tocar el frontend.
 */

const INFINIHON_URL = (
  Deno.env.get('INFINIHON_SUPABASE_URL') ?? 'https://jcizfmpagprxyhvzuymx.supabase.co'
).replace(/\/+$/, '');
const INFINIHON_KEY =
  Deno.env.get('INFINIHON_SUPABASE_KEY') ??
  'sb_publishable_f8X-zd5BTDecZwdGSKLZsw_9P6Dm8Uf';

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? SERVICE_KEY;

const ALLOWED_ORIGINS = new Set([
  'https://ryvak-app.vercel.app',
  'https://ryvak-gg.vercel.app',
  'https://ryvakapp.vercel.app',
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed =
    origin &&
    (ALLOWED_ORIGINS.has(origin) ||
      /^http:\/\/localhost(:\d+)?$/.test(origin) ||
      // Vistas previas del sandbox de desarrollo (no son produccion).
      /^https:\/\/pv-[a-z0-9-]+\.freebuff\.site$/.test(origin))
      ? origin
      : 'https://ryvak-app.vercel.app';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function reply(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  });
}

function adminHeaders(): Record<string, string> {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    'Content-Type': 'application/json',
  };
}

function toHandle(input: string): string {
  const base = input.includes('@') ? input.split('@')[0] : input;
  return (
    base
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 24) || 'jugador'
  );
}

interface InfiniHonProfile {
  email: string;
  displayName: string;
  id: string;
}

/** Valida la cuenta de InfiniHon y devuelve su perfil. */
async function verifyInfiniHon(
  email: string,
  password: string,
): Promise<{ ok: true; profile: InfiniHonProfile } | { ok: false; body: object; status: number }> {
  let tokenRes: Response;
  try {
    tokenRes = await fetch(`${INFINIHON_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: INFINIHON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    // Sin red o dominio de InfiniHon caido.
    return { ok: false, status: 503, body: { error: 'infinihon_unavailable' } };
  }

  if (!tokenRes.ok) {
    const err = await tokenRes.json().catch(() => ({}));
    const code = String(err?.error_code ?? err?.error ?? '').toLowerCase();
    if (code.includes('not_confirmed')) {
      return { ok: false, status: 403, body: { error: 'infinihon_unconfirmed' } };
    }
    if (tokenRes.status === 429 || code.includes('rate_limit') || code.includes('over_')) {
      return { ok: false, status: 429, body: { error: 'infinihon_rate_limit' } };
    }
    if (tokenRes.status === 400 || tokenRes.status === 401 || tokenRes.status === 422) {
      return { ok: false, status: 401, body: { error: 'infinihon_credentials' } };
    }
    return { ok: false, status: 503, body: { error: 'infinihon_unavailable' } };
  }

  const token = await tokenRes.json().catch(() => null);
  if (!token?.access_token) {
    return { ok: false, status: 503, body: { error: 'infinihon_unavailable' } };
  }

  let userRes: Response;
  try {
    userRes = await fetch(`${INFINIHON_URL}/auth/v1/user`, {
      headers: { apikey: INFINIHON_KEY, Authorization: `Bearer ${token.access_token}` },
    });
  } catch {
    return { ok: false, status: 503, body: { error: 'infinihon_unavailable' } };
  }
  if (!userRes.ok) {
    return { ok: false, status: 503, body: { error: 'infinihon_unavailable' } };
  }

  const iu = await userRes.json().catch(() => null);
  const verifiedEmail = typeof iu?.email === 'string' ? iu.email.trim().toLowerCase() : '';
  if (!verifiedEmail) {
    return { ok: false, status: 400, body: { error: 'infinihon_no_email' } };
  }
  const meta = iu?.user_metadata ?? {};
  const fullName = [meta.firstName, meta.lastName]
    .filter((part: unknown): part is string => typeof part === 'string' && part.trim() !== '')
    .map((part: string) => part.trim())
    .join(' ');
  return {
    ok: true,
    profile: {
      email: verifiedEmail,
      displayName: fullName || verifiedEmail.split('@')[0],
      id: String(iu?.id ?? ''),
    },
  };
}

/** Busca un usuario de RYVAK por correo, recorriendo las paginas del admin. */
async function findUserByEmail(email: string): Promise<{ id: string } | null> {
  const target = email.toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const res = await fetch(
      `${SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=200`,
      { headers: adminHeaders() },
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const users: Array<{ id: string; email?: string | null }> = Array.isArray(data?.users)
      ? data.users
      : Array.isArray(data)
        ? data
        : [];
    const hit = users.find((u) => (u.email ?? '').toLowerCase() === target);
    if (hit) return hit;
    if (users.length < 200) return null;
  }
  return null;
}

/** Abre una sesion de RYVAK para ese correo, creando el usuario si no existe. */
async function openRyvakSession(
  profile: InfiniHonProfile,
): Promise<{ access_token: string; refresh_token: string } | null> {
  const existing = await findUserByEmail(profile.email);
  if (!existing) {
    const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        email: profile.email,
        email_confirm: true,
        user_metadata: {
          display_name: profile.displayName,
          full_name: profile.displayName,
          handle: toHandle(profile.displayName || profile.email),
          provider: 'infinihon',
          infinihon_id: profile.id,
        },
        app_metadata: { infinihon_id: profile.id },
      }),
    });
    if (!created.ok) return null;
  }

  const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ type: 'magiclink', email: profile.email }),
  });
  const link = await linkRes.json().catch(() => null);
  const tokenHash = link?.hashed_token ?? link?.properties?.hashed_token;
  if (!linkRes.ok || !tokenHash) return null;

  const verifyRes = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
  });
  const session = await verifyRes.json().catch(() => null);
  if (!verifyRes.ok || !session?.access_token || !session?.refresh_token) return null;
  return { access_token: session.access_token, refresh_token: session.refresh_token };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (req.method !== 'POST') {
    return reply({ error: 'method_not_allowed' }, 405, origin);
  }
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return reply({ error: 'server_misconfigured' }, 500, origin);
  }

  let body: { email?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return reply({ error: 'bad_request' }, 400, origin);
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length === 0) {
    return reply({ error: 'bad_request' }, 400, origin);
  }

  const check = await verifyInfiniHon(email, password);
  if (!check.ok) return reply(check.body, check.status, origin);

  let session: { access_token: string; refresh_token: string } | null = null;
  try {
    session = await openRyvakSession(check.profile);
  } catch {
    session = null;
  }
  if (!session) {
    return reply({ error: 'ryvak_session_failed' }, 502, origin);
  }

  return reply(
    {
      ok: true,
      session,
      user: { email: check.profile.email, display_name: check.profile.displayName },
    },
    200,
    origin,
  );
});
