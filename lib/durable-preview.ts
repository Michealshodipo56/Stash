import { neon } from "@neondatabase/serverless";
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { installmentFor } from "./calculator";
import type { Frequency } from "./types";

const derive = promisify(scrypt);
const TTL = 7 * 86400;
const INVALID_LOGIN = "Invalid email/phone or password.";
const dummyHash = "00000000000000000000000000000000:" + "0".repeat(128);

type Row = Record<string, unknown>;
type Body = Record<string, unknown>;
type Query = (query: string, params?: unknown[]) => Promise<Row[]>;
type Preview = { query: Query; origin: string; secure: boolean; cookie: string; planning: boolean };

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function setup(): Preview | null {
  const planning = process.env.NEXT_PUBLIC_AIDEX_PLANNING_ONLY === "enabled";
  const mode = process.env.AIDEX_PLANNING_MODE;
  const environment = process.env.VERCEL_ENV;
  if (planning) {
    if ((mode !== "production" || environment !== "production") &&
        (mode !== "staging" || environment !== "preview")) return null;
  } else if (process.env.NEXT_PUBLIC_AIDEX_DURABLE_PREVIEW !== "enabled" ||
      process.env.AIDEX_FALLBACK_MODE !== "isolated-preview" ||
      environment === "production" || (process.env.VERCEL && environment !== "preview")) return null;
  const connection = planning ? process.env.AIDEX_PLANNING_DATABASE_URL : process.env.AIDEX_FALLBACK_DATABASE_URL;
  const configuredOrigin = planning ? process.env.AIDEX_PLANNING_ORIGIN : process.env.AIDEX_FALLBACK_ORIGIN;
  const database = planning ? (mode === "production" ? "/aidex_planning" : "/aidex_planning_staging") : "/aidex_fallback";
  if (!connection || !configuredOrigin) return null;
  try {
    const url = new URL(connection);
    const origin = new URL(configuredOrigin);
    const secure = origin.protocol === "https:";
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
    if (url.pathname !== database || !["postgres:", "postgresql:"].includes(url.protocol) ||
        origin.origin !== configuredOrigin || (planning && (!secure || local || !!origin.port)) ||
        (!secure && (!local || process.env.VERCEL))) return null;
    const sql = neon(connection, { fetchOptions: { cache: "no-store" } });
    return {
      query: async (statement, params) => (await sql.query(statement, params)) as Row[],
      origin: origin.origin, secure,
      planning,
      cookie: planning ? "__Host-aidex-planning" : secure ? "__Host-aidex-preview" : "aidex_preview",
    };
  } catch { return null; }
}

export async function previewReady(): Promise<boolean> {
  const config = setup();
  if (!config) return false;
  try {
    const [row] = await config.query(
      "SELECT to_regclass('aidex_preview.accounts') IS NOT NULL AND " +
      "to_regclass('aidex_preview.sessions') IS NOT NULL AND " +
      "to_regclass('aidex_preview.goals') IS NOT NULL AND " +
      "to_regclass('aidex_preview.auth_budget') IS NOT NULL" +
      (config.planning ? " AND to_regclass('aidex_preview.invites') IS NOT NULL" : "") + " AS ready",
    );
    return row?.ready === true;
  } catch { return false; }
}

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function value(input: unknown, max: number) {
  return typeof input === "string" && input.length <= max ? input.trim() : "";
}
function email(input: unknown) {
  const result = value(input, 254).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result) ? result : null;
}
function phone(input: unknown) {
  const result = value(input, 32).replace(/[ ()-]/g, "");
  return /^\+?[0-9]{7,15}$/.test(result) ? result : null;
}
function password(input: unknown, min: number) {
  if (typeof input !== "string" || input.length < min || Buffer.byteLength(input, "utf8") > 256) {
    throw new ApiError(400, min > 1 ? "Use a password of at least 12 characters (256 bytes max)." : "Invalid credentials.");
  }
  return input;
}
async function hash(pass: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + ((await derive(pass, salt, 64)) as Buffer).toString("hex");
}
async function verify(pass: string, stored: unknown) {
  const valid = typeof stored === "string" && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(stored);
  const [salt, key] = (valid ? stored : dummyHash).split(":");
  const actual = (await derive(pass, salt, 64)) as Buffer;
  return timingSafeEqual(Buffer.from(key, "hex"), actual) && valid;
}
function tokenHash(token: string) { return createHash("sha256").update(token).digest("hex"); }
function readToken(req: Request, config: Preview) {
  const value = req.headers.get("cookie")?.split(";").map((c) => c.trim())
    .filter((c) => c.startsWith(config.cookie + "="));
  if (value?.length !== 1) return null;
  const raw = value[0].slice(config.cookie.length + 1);
  return /^[a-f0-9]{64}$/.test(raw) ? raw : null;
}
function setToken(result: NextResponse, config: Preview, raw: string, maxAge = TTL) {
  result.cookies.set(config.cookie, raw, {
    secure: config.secure, httpOnly: true, sameSite: "lax", path: "/", maxAge,
  });
  return result;
}

function safeUser(row: Row) {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone,
    createdAt: row.created_at, kycStatus: "none", isKycVerified: false,
    paymentsReady: false, previewOnly: true };
}
const publicColumns = "id, name, email, phone, created_at";
async function session(req: Request, config: Preview) {
  const raw = readToken(req, config);
  if (!raw) return null;
  const [row] = await config.query(
    "SELECT a.id,a.name,a.email,a.phone,a.created_at FROM aidex_preview.sessions s " +
    "JOIN aidex_preview.accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now()",
    [tokenHash(raw)],
  );
  return row ? safeUser(row) : null;
}
async function body(req: Request): Promise<Body> {
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    throw new ApiError(415, "Expected application/json.");
  }
  const reader = req.body?.getReader();
  if (!reader) throw new ApiError(400, "Missing request body.");
  let data = "", size = 0;
  const decoder = new TextDecoder();
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 8192) {
      void reader.cancel().catch(() => {});
      throw new ApiError(413, "Request too large.");
    }
    data += decoder.decode(chunk.value, { stream: true });
  }
  data += decoder.decode();
  let parsed;
  try { parsed = JSON.parse(data); } catch { throw new ApiError(400, "Invalid JSON."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new ApiError(400, "Invalid request data.");
  return parsed;
}

async function spend(config: Preview, scope: string, limit: number, seconds: number) {
  const [row] = await config.query(
    "INSERT INTO aidex_preview.auth_budget AS b(scope,hits,resets_at) VALUES($1,1,now()+$2*interval '1 second') " +
    "ON CONFLICT (scope) DO UPDATE SET hits=CASE WHEN b.resets_at<=now() THEN 1 ELSE b.hits+1 END," +
    "resets_at=CASE WHEN b.resets_at<=now() THEN EXCLUDED.resets_at ELSE b.resets_at END " +
    "WHERE b.resets_at<=now() OR b.hits<$3 RETURNING hits", [scope, seconds, limit],
  );
  if (!row) throw new ApiError(429, "Too many attempts. Try again later.");
}
async function saveSession(config: Preview, raw: string, owner: unknown) {
  await config.query(
    "INSERT INTO aidex_preview.sessions(token_hash,account_id,expires_at) VALUES($1,$2,now()+$3*interval '1 second')",
    [tokenHash(raw), owner, TTL],
  );
}

async function signup(req: Request, config: Preview) {
  if (!config.planning && process.env.AIDEX_FALLBACK_SIGNUP !== "enabled") throw new ApiError(403, "Preview sign-up is disabled.");
  const data = await body(req);
  const name = value(data.name, 100), address = email(data.email), number = phone(data.phone);
  if (!name || (!address && !number) || (data.email && !address) || (data.phone && !number)) {
    throw new ApiError(400, "Enter a name and a valid email or phone number.");
  }
  // The hosted preview is invite-only at the deployment layer; this caps password work and writes.
  const invite = typeof data.inviteCode === "string" ? data.inviteCode.trim().toLowerCase() : "";
  if (config.planning && (!address || data.phone || !/^[0-9a-f]{64}$/.test(invite))) {
    throw new ApiError(400, "Enter the email and code from your invitation.");
  }
  await spend(config, "signup", 12, 60);
  if (config.planning && address) await spend(config, "invite:" + tokenHash(address), 6, 900);
  const pass = password(data.password, 12);
  const raw = randomBytes(32).toString("hex");
  const params = [randomUUID(), name, address, number, await hash(pass), tokenHash(raw), TTL];
  const [row] = await config.query(
    (config.planning ?
      "WITH claimed AS (UPDATE aidex_preview.invites SET consumed_at=now() " +
      "WHERE email=$3 AND token_hash=$8 AND consumed_at IS NULL AND expires_at>now() RETURNING email), " +
      "created AS (INSERT INTO aidex_preview.accounts (id,name,email,phone,password_hash) " +
      "SELECT $1::uuid,$2,email,$4,$5 FROM claimed ON CONFLICT DO NOTHING RETURNING " + publicColumns + ")," :
      "WITH created AS (INSERT INTO aidex_preview.accounts (id,name,email,phone,password_hash)" +
      " VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING " + publicColumns + "),") +
    " authenticated AS (INSERT INTO aidex_preview.sessions (token_hash,account_id,expires_at)" +
    " SELECT $6,id,now()+$7*interval '1 second' FROM created) SELECT * FROM created",
    config.planning ? [...params,tokenHash(invite)] : params,
  );
  if (!row) throw new ApiError(config.planning ? 403 : 409, config.planning ?
    "This invitation is invalid or expired." : "Could not create an account with these details.");
  return setToken(json({ success: true, user: safeUser(row) }, 201), config, raw);
}

async function login(req: Request, config: Preview) {
  const data = await body(req);
  const address = email(data.phoneOrEmail), number = address || config.planning ? null : phone(data.phoneOrEmail);
  const identity = address || number;
  if (!identity) throw new ApiError(400, INVALID_LOGIN);
  const pass = password(data.password, 1);
  await spend(config, "login", 60, 60);
  await spend(config, "id:" + tokenHash(identity), 8, 900);
  const [row] = await config.query(
    "SELECT " + publicColumns + ", password_hash FROM aidex_preview.accounts WHERE email=$1 OR phone=$2",
    [address, number],
  );
  if (!(await verify(pass, row?.password_hash)) || !row) throw new ApiError(401, INVALID_LOGIN);
  const raw = randomBytes(32).toString("hex");
  await saveSession(config, raw, row.id);
  return setToken(json({ success: true, user: safeUser(row) }), config, raw);
}

function validId(id?: string) {
  return !!id && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
}
function goal(row: Row) {
  return { id: row.id, title: row.title, type: "individual", ownerId: row.owner_id,
    targetAmount: Number(row.target_amount), deadline: row.deadline, frequency: row.frequency,
    installmentAmount: Number(row.installment_amount), emoji: row.emoji,
    createdAt: row.created_at, status: row.status, currentAmount: 0, paymentsReady: false };
}
const goalCols = "id, owner_id, title, target_amount, deadline::text, frequency, installment_amount, emoji, status, created_at";
const summary = { totalSaved: 0, goalCount: 0, thisMonth: 0, thisMonthDeltaPct: 0,
  groupContributions: 0, groupContributors: 0, payoutsReceived: 0 };

function draft(data: Body, previous: Row = {}) {
  const title = value(data.title ?? previous.title, 120);
  const amount = data.targetAmount ?? previous.target_amount;
  const normalized = typeof amount === "number" || typeof amount === "string" ? String(amount) : "";
  const deadline = value(data.deadline ?? previous.deadline, 10);
  const frequency = value(data.frequency ?? previous.frequency, 10) as Frequency;
  const emoji = value(data.emoji ?? previous.emoji ?? "🎯", 32);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? new Date(deadline + "T00:00:00Z") : null;
  if (!title || !/^\d{1,12}(?:\.\d{1,2})?$/.test(normalized) || Number(normalized) <= 0 ||
      !date || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== deadline ||
      !["daily","weekly","monthly","yearly"].includes(frequency) || !emoji) {
    throw new ApiError(400, "Invalid goal title, amount, date, frequency or icon.");
  }
  const installment = installmentFor({ target: Number(normalized), deadline, frequency });
  return [title, normalized, deadline, frequency, installment, emoji];
}

export async function durablePreview(
  operation: "signup" | "login" | "session" | "logout" | "goals" | "goal" | "profile",
  req: Request,
  id?: string,
): Promise<Response | null> {
  const config = setup();
  if (!config) return null; // The caller's existing hosted safety gate must run next.
  try {
    if (config.planning && req.headers.get("host")?.toLowerCase() !== new URL(config.origin).host) {
      throw new ApiError(421, "Open Aidex using its configured site address.");
    }
    if (!["GET", "HEAD"].includes(req.method) && req.headers.get("origin") !== config.origin) {
      throw new ApiError(403, "Request origin is not allowed.");
    }
    if (operation === "signup") return await signup(req, config);
    if (operation === "login") return await login(req, config);
    if (operation === "logout") {
      const token = readToken(req, config);
      if (token) await config.query("DELETE FROM aidex_preview.sessions WHERE token_hash=$1", [tokenHash(token)]);
      return setToken(json({ success: true }), config, "", 0);
    }
    const owner = await session(req, config);
    if (operation === "session") return json({ user: owner });
    if (!owner) throw new ApiError(401, "Please sign in.");
    const url = new URL(req.url);
    for (const param of ["userId", "ownerId", ...(operation === "profile" ? ["id"] : [])]) {
      if (url.searchParams.has(param) && url.searchParams.get(param) !== owner.id) {
        throw new ApiError(404, "Not found.");
      }
    }
    if (operation === "profile") {
      if (req.method !== "GET") throw new ApiError(405, "Profile changes are not enabled in this preview.");
      return json({ success: true, user: owner });
    }
    if (operation === "goals" && req.method === "GET") {
      const rows = await config.query(
        "SELECT " + goalCols + " FROM aidex_preview.goals " +
        "WHERE owner_id=$1 AND status IN ('active','paused') ORDER BY created_at DESC,id LIMIT 100",
        [owner.id],
      );
      return json({ success: true, goals: rows.map(goal), summary: { ...summary, goalCount: rows.length },
        activity: [], streak: { days: 0, week: Array(7).fill(false) }, paymentsReady: false });
    }
    if (operation === "goals" && req.method === "POST") {
      const data = await body(req);
      if (data.type !== undefined && data.type !== "individual") {
        throw new ApiError(400, "Only individual planning goals are enabled in this preview.");
      }
      if (data.ownerId !== undefined || data.userId !== undefined) throw new ApiError(400, "Do not supply an owner.");
      await spend(config, "goals:" + owner.id, 20, 3600);
      const [row] = await config.query(
        "INSERT INTO aidex_preview.goals(id,owner_id,title,target_amount,deadline,frequency,installment_amount,emoji) " +
        "VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING " + goalCols, [randomUUID(), owner.id, ...draft(data)],
      );
      return json({ success: true, goal: goal(row) }, 201);
    }
    if (operation !== "goal" || !validId(id)) throw new ApiError(404, "Goal not found.");
    const [existing] = await config.query(
      "SELECT " + goalCols + " FROM aidex_preview.goals WHERE id=$1 AND owner_id=$2 AND status<>'cancelled'",
      [id, owner.id],
    );
    if (!existing) throw new ApiError(404, "Goal not found.");
    if (req.method === "GET") {
      return json({ success: true, goal: goal(existing), owner: { id: owner.id, name: owner.name },
        contributions: [], members: [], withdrawalReq: null, votes: [], quorum: null, refunds: [] });
    }
    if (req.method === "PATCH") {
      const data = await body(req);
      if (Object.keys(data).some((key) => !["title","targetAmount","deadline","frequency","emoji","status"].includes(key))) {
        throw new ApiError(400, "Only planning details can be changed.");
      }
      const status = data.status ?? existing.status;
      if (status !== "active" && status !== "paused") throw new ApiError(400, "Invalid goal status.");
      const [updated] = await config.query(
        "UPDATE aidex_preview.goals SET title=$3,target_amount=$4,deadline=$5,frequency=$6," +
        "installment_amount=$7,emoji=$8,status=$9 WHERE id=$1 AND owner_id=$2 AND status<>'cancelled' RETURNING " +
        goalCols, [id, owner.id, ...draft(data, existing), status],
      );
      if (!updated) throw new ApiError(404, "Goal not found.");
      return json({ success: true, goal: goal(updated) });
    }
    if (req.method === "DELETE") {
      const [closed] = await config.query("UPDATE aidex_preview.goals SET status='cancelled' " +
        "WHERE id=$1 AND owner_id=$2 AND status<>'cancelled' RETURNING id", [id, owner.id]);
      if (!closed) throw new ApiError(404, "Goal not found.");
      return json({ success: true, message: "Goal closed successfully." });
    }
    throw new ApiError(405, "Not available.");
  } catch (error) {
    if (error instanceof ApiError) return json({ success: false, error: error.message }, error.status);
    return json({ success: false, error: "The preview data service is unavailable." }, 503);
  }
}
