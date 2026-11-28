// Cloudflare Access が付ける JWT(Cf-Access-Jwt-Assertion)を Worker 側でも検証する。
// Access の設定ミスで /admin が素通しになっても、書き込みは通さないための二重の鍵。
// 設定が足りないときは「開く」のではなく「閉じる」(503)。
//
// 認証は2通り(Access の設定があれば Access だけが使われる):
//   1. Cloudflare Access … TEAM_DOMAIN と POLICY_AUD(独自ドメインが必要)
//   2. パスワード       … ADMIN_PASSWORD(Secret)。/admin/login から入る。独自ドメイン不要

const enc = new TextEncoder();
let jwksCache = { at: 0, domain: "", keys: null };

function b64urlToBytes(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
const b64urlToJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

async function getKeys(domain, force = false) {
  const fresh = jwksCache.keys && jwksCache.domain === domain && Date.now() - jwksCache.at < 3600_000;
  if (fresh && !force) return jwksCache.keys;
  const res = await fetch(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const { keys } = await res.json();
  jwksCache = { at: Date.now(), domain, keys };
  return keys;
}

async function verifyJwt(token, env) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("malformed");
  const header = b64urlToJson(parts[0]);
  const payload = b64urlToJson(parts[1]);
  if (header.alg !== "RS256") throw new Error("alg");

  let jwk = (await getKeys(env.TEAM_DOMAIN)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await getKeys(env.TEAM_DOMAIN, true)).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("kid");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(parts[2]),
    enc.encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new Error("signature");

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp < now) throw new Error("expired");
  if (payload.nbf && payload.nbf > now + 60) throw new Error("not yet valid");
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.POLICY_AUD)) throw new Error("aud");
  if (payload.iss !== `https://${env.TEAM_DOMAIN}`) throw new Error("iss");
  return payload;
}

function cookie(request, name) {
  const m = (request.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const SESSION_DAYS = 7;

export const accessMode = (env) => Boolean(env.TEAM_DOMAIN && env.POLICY_AUD);
export const passwordMode = (env) => !accessMode(env) && Boolean(env.ADMIN_PASSWORD);

export async function checkPassword(env, input) {
  // 長さの差から中身が漏れないよう、HMAC にしてから比べる
  const [a, b] = await Promise.all([hmac("pw-check", String(input ?? "")), hmac("pw-check", env.ADMIN_PASSWORD)]);
  return timingSafeEqual(a, b);
}

export async function makeSession(env) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  return `${exp}.${await hmac(env.ADMIN_PASSWORD, `session.${exp}`)}`;
}

async function checkSession(env, value) {
  const [exp, sig] = String(value).split(".");
  if (!exp || !sig || !(Number(exp) > Date.now() / 1000)) return false;
  return timingSafeEqual(sig, await hmac(env.ADMIN_PASSWORD, `session.${exp}`));
}

// パスワードを変えると、これまでのセッションは全て無効になる(署名に使っているため)
export const sessionCookie = (value, maxAge = SESSION_DAYS * 86400) =>
  `admin_session=${value}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

// ログイン失敗の記録に使う、IP のハッシュ(生のIPは保存しない)
export async function ipKey(env, request) {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  return (await hmac(env.ADMIN_PASSWORD ?? "x", `ip.${ip}`)).slice(0, 32);
}

// 通ったら { email }、通らなければ Response を返す
export async function requireAdmin(request, env) {
  const { hostname } = new URL(request.url);

  // `wrangler dev` の localhost だけで効くバイパス(.dev.vars に DEV_BYPASS_AUTH=1)
  if (env.DEV_BYPASS_AUTH === "1" && (hostname === "localhost" || hostname === "127.0.0.1")) {
    return { email: "dev@localhost" };
  }

  if (accessMode(env)) {
    const token = request.headers.get("cf-access-jwt-assertion") || cookie(request, "CF_Authorization");
    if (!token) return new Response("Forbidden", { status: 403 });
    try {
      const payload = await verifyJwt(token, env);
      return { email: payload.email ?? payload.sub ?? "unknown" };
    } catch (err) {
      console.warn("access jwt rejected:", err.message);
      return new Response("Forbidden", { status: 403 });
    }
  }

  if (env.ADMIN_PASSWORD) {
    const session = cookie(request, "admin_session");
    if (session && (await checkSession(env, session))) return { email: "admin" };
    if (request.method === "GET" || request.method === "HEAD") {
      return new Response(null, { status: 303, headers: { location: "/admin/login" } });
    }
    return new Response("Forbidden", { status: 403 });
  }

  return new Response(
    "管理画面の認証が未設定のため閉じています。ADMIN_PASSWORD(Secret)か、TEAM_DOMAIN と POLICY_AUD(Access)のどちらかを設定してください。",
    { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
  );
}

// 管理画面の書き込み(POST)は同じオリジンからだけ受ける(CSRF対策)
export function sameOrigin(request, url) {
  const origin = request.headers.get("origin");
  if (origin) return origin === url.origin;
  const site = request.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "none";
}
