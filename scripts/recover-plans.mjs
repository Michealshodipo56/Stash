import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const legacyId = /^[a-zA-Z0-9_-]{1,128}$/;
const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
const frequencies = new Set(["daily", "weekly", "monthly", "yearly"]);

function list(obj, name) {
  const v = obj?.[name];
  if (!Array.isArray(v) || v.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
    throw new Error("The inspected export is missing a required array: " + name);
  }
  return v;
}
function timestamp(input) {
  if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(input)) return null;
  const d = new Date(input);
  return Number.isFinite(+d) ? d.toISOString() : null;
}
function date(input) {
  const d = typeof input === "string" && dateFormat.test(input) && new Date(input + "T00:00:00Z");
  return d && Number.isFinite(+d) && d.toISOString().slice(0, 10) === input ? input : null;
}
function exactAmount(input, zero = false) {
  const str = typeof input === "string" || typeof input === "number" ? String(input) : "";
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(str)) return null;
  const [whole, decimals = ""] = str.split(".");
  const normalized = BigInt(whole).toString() + "." + decimals.padEnd(2, "0");
  return zero || normalized !== "0.00" ? normalized : null;
}
function text(value, max) {
  return typeof value === "string" && value.trim() && value.length <= max &&
    !/[\x00-\x1f\x7f]/.test(value) ? value.trim() : null;
}
function duplicateIds(rows) {
  const seen = new Set(), duplicates = new Set();
  for (const row of rows) {
    if (seen.has(row.id)) duplicates.add(row.id);
    seen.add(row.id);
  }
  return duplicates;
}
function stableGoalId(source, fromId) {
  const h = createHash("sha256").update("aidex-recovered-goal-v1\0" + source + "\0" + fromId).digest("hex");
  return h.slice(0,8) + "-" + h.slice(8,12) + "-8" + h.slice(13,16) + "-8" + h.slice(17,20) + "-" + h.slice(20,32);
}

export function prepareRecovery(old, approved = null) {
  if (!old || typeof old !== "object" || Array.isArray(old)) throw new Error("Expected an offline Aidex JSON store export.");
  const users = list(old, "users"), goals = list(old, "goals"), contributions = list(old, "contributions");
  const withdrawals = list(old, "withdrawalRequests"), payouts = list(old, "payouts"), members = list(old, "members");
  const linked = [...contributions, ...withdrawals, ...payouts, ...members];
  // Malformed ledger links make it impossible to know which plans are unfunded.
  if (linked.some(row => typeof row.goalId !== "string" || !legacyId.test(row.goalId))) {
    throw new Error("An entry is missing a valid goal reference. Reconcile the export offline before continuing.");
  }
  const blockedIds = new Set(linked.map(row => row.goalId));
  const duplicateOwners = duplicateIds(users), duplicates = duplicateIds(goals);
  const knownOwners = new Set(users.filter(u => typeof u.id === "string" && legacyId.test(u.id) &&
    !duplicateOwners.has(u.id) && u.id !== "u_default").map(u => u.id));
  const eligible = new Map();
  const report = {
    sourceCounts: { accounts:users.length, goals:goals.length, groupRows:members.length,
      contributionRows:contributions.length, withdrawalRows:withdrawals.length, payoutRows:payouts.length },
    blocked: { duplicateOrInvalidId:0, ownerUnresolved:0, notPersonalPlan:0, bankingOrFinancialHistory:0, malformedGoal:0 },
    eligiblePlans:0, confirmedOwnerPlans:0,
  };
  for (const row of goals) {
    if (typeof row.id !== "string" || !legacyId.test(row.id) || duplicates.has(row.id)) { report.blocked.duplicateOrInvalidId++; continue; }
    if (!knownOwners.has(row.ownerId)) { report.blocked.ownerUnresolved++; continue; }
    if (row.type !== "individual" || !["active","paused"].includes(row.status)) { report.blocked.notPersonalPlan++; continue; }
    if (blockedIds.has(row.id) || row.virtualAccountNumber || row.virtualAccountBank ||
        (row.currentAmount != null && exactAmount(row.currentAmount, true) !== "0.00")) {
      report.blocked.bankingOrFinancialHistory++; continue;
    }
    const title = text(row.title,120), target_amount = exactAmount(row.targetAmount), deadline = date(row.deadline);
    const installment_amount = exactAmount(row.installmentAmount,true), emoji = text(row.emoji ?? "🎯",32);
    const created_at = timestamp(row.createdAt);
    if (!title || !target_amount || !deadline || !installment_amount || !emoji || !created_at || !frequencies.has(row.frequency)) {
      report.blocked.malformedGoal++; continue;
    }
    eligible.set(row.id, { legacyOwner:row.ownerId, title, target_amount, deadline, frequency:row.frequency,
      installment_amount, emoji, status:row.status, created_at });
  }
  report.eligiblePlans = eligible.size;
  if (approved === null) return {report, rows:[]};
  if (typeof approved?.source !== "string" || !legacyId.test(approved.source) || approved.source.length < 8 ||
      !Array.isArray(approved.plans) || !approved.plans.length || approved.plans.length > 1000) {
    throw new Error("Provide an explicit, reviewed source label and 1–1000 owner-approved plans.");
  }
  const seen = new Set(), owners = new Map(), destinationOwners = new Map(), rows = [];
  for (const review of approved.plans) {
    const goal = eligible.get(review?.legacyGoalId);
    if (!goal || seen.has(review.legacyGoalId) || goal.legacyOwner !== review.legacyOwnerId ||
        review.ownerProof !== "independently-verified" || typeof review.destinationAccountId !== "string" ||
        !uuid.test(review.destinationAccountId)) throw new Error("A plan is duplicated, ineligible, or lacks a verified owner mapping. Nothing was written.");
    const destination = review.destinationAccountId;
    if ((owners.has(goal.legacyOwner) && owners.get(goal.legacyOwner) !== destination) ||
        (destinationOwners.has(destination) && destinationOwners.get(destination) !== goal.legacyOwner)) {
      throw new Error("Owner mappings are not one-to-one. Nothing was written.");
    }
    seen.add(review.legacyGoalId);
    owners.set(goal.legacyOwner,destination);
    destinationOwners.set(destination,goal.legacyOwner);
    const {title, target_amount, deadline, frequency, installment_amount, emoji, status, created_at} = goal;
    rows.push({ id:stableGoalId(approved.source,review.legacyGoalId), owner_id:destination,
      title, target_amount, deadline, frequency, installment_amount, emoji, status, created_at });
  }
  report.confirmedOwnerPlans = rows.length;
  return { report, rows };
}

export async function applyRecovery(query, rows) {
  if (!rows.length) throw new Error("No reviewed plans were provided.");
  // No UPDATE, so rerunning cannot overwrite an edited or closed plan. A collision with
  // a different destination account or any missing account cancels the entire batch.
  const [result] = await query(
    "WITH payload AS MATERIALIZED (SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(" +
    "id uuid, owner_id uuid, title text, target_amount numeric, deadline date, frequency text," +
    "installment_amount numeric, emoji text, status text, created_at timestamptz))," +
    "checked AS (SELECT p.*, a.id AS account, g.owner_id AS existing_owner FROM payload p " +
    "LEFT JOIN aidex_preview.accounts a ON a.id=p.owner_id LEFT JOIN aidex_preview.goals g ON g.id=p.id)," +
    "added AS (INSERT INTO aidex_preview.goals(id,owner_id,title,target_amount,deadline,frequency,installment_amount,emoji,status,created_at) " +
    "SELECT id,owner_id,title,target_amount,deadline,frequency,installment_amount,emoji,status,created_at FROM checked " +
    "WHERE NOT EXISTS(SELECT 1 FROM checked WHERE account IS NULL OR (existing_owner IS NOT NULL AND existing_owner<>owner_id)) " +
    "ON CONFLICT DO NOTHING RETURNING id) " +
    "SELECT (SELECT count(*)::int FROM added) AS added," +
    "(SELECT count(*)::int FROM checked WHERE account IS NULL OR (existing_owner IS NOT NULL AND existing_owner<>owner_id)) AS rejected",
    [JSON.stringify(rows)]
  );
  if (!result || result.rejected) throw new Error("A destination account or owner conflict needs review. No plans were imported.");
  return { inserted:result.added, existingOrConcurrentlyImported:rows.length-result.added };
}

async function load(path) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 25_000_000) throw new Error("Expected a local regular JSON file under 25 MB.");
  return JSON.parse(await readFile(path,"utf8"));
}

async function main([source, mode, mapping]) {
  if (!source || (mode !== undefined && mode !== "--review" && mode !== "--apply") || Boolean(mode) !== Boolean(mapping)) {
    throw new Error("Usage: node scripts/recover-plans.mjs SNAPSHOT.json [--review|--apply VERIFIED-MAPPING.json]");
  }
  // Dry runs read only explicit local copies; no credentials, network or destination needed.
  const { report, rows } = prepareRecovery(await load(source), mode ? await load(mapping) : null);
  if (mode !== "--apply") { console.log(JSON.stringify(report,null,2)); return; }
  const raw = process.env.AIDEX_FALLBACK_IMPORT_URL;
  if (process.env.VERCEL || process.env.AIDEX_FALLBACK_IMPORT_CONFIRM !== "reviewed-plans-only" || !raw) {
    throw new Error("Apply requires an explicit isolated import URL and the reviewed-plans-only confirmation.");
  }
  const address = new URL(raw);
  if (address.pathname !== "/aidex_fallback" || !["postgres:","postgresql:"].includes(address.protocol)) {
    throw new Error("Apply only supports a separate aidex_fallback database.");
  }
  const sql = neon(raw,{fetchOptions:{cache:"no-store"}});
  // Refuse any SQL other than the one bounded statement; no credentials or payload are printed.
  let outcome;
  try { outcome = await applyRecovery((statement,params)=>sql.query(statement,params), rows); }
  catch { throw new Error("Apply did not confirm completion. Review the isolated database before rerunning; no source details were printed."); }
  console.log(JSON.stringify({ ...report, apply:outcome },null,2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch(error => {
    // Never report parser snippets, credentials, filenames, or data.
    console.error(error instanceof SyntaxError ? "Invalid JSON format." :
      error instanceof TypeError ? "Invalid recovery input or destination." :
      error?.code ? "Could not read an explicitly provided recovery file." : error.message);
    process.exitCode=1;
  });
}
