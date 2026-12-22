import { createHash, randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { neon } from "@neondatabase/serverless";

async function main() {
  const mode = process.env.AIDEX_PLANNING_INVITE_MODE;
  const raw = process.env.AIDEX_PLANNING_INVITE_DATABASE_URL;
  if (process.env.VERCEL || !process.stdin.isTTY || !process.stdout.isTTY ||
      (mode !== "staging" && mode !== "production") || !raw) {
    throw new Error("Use a private interactive terminal with the separate invitation-writer credentials.");
  }
  const url = new URL(raw);
  if (!["postgresql:","postgres:"].includes(url.protocol) || url.pathname !==
      (mode === "production" ? "/aidex_planning" : "/aidex_planning_staging")) {
    throw new Error("The invitation writer is connected to the wrong database.");
  }
  const terminal = createInterface({ input:process.stdin, output:process.stdout });
  try {
    const destination = (await terminal.question("Independently verified email: ")).trim().toLowerCase();
    if (destination.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) throw new Error("Invalid email.");
    if ((await terminal.question("Confirm only this email’s controller will receive the code (type verified): ")) !== "verified") {
      throw new Error("No invitation created.");
    }
    const invite = randomBytes(32).toString("hex");
    const hash = createHash("sha256").update(invite).digest("hex");
    const sql = neon(raw,{fetchOptions:{cache:"no-store"}});
    let result;
    try {
      result = await sql.query(
        "INSERT INTO aidex_preview.invites(email,token_hash,expires_at) " +
        "SELECT $1,$2,now()+interval '24 hours' WHERE NOT EXISTS(SELECT 1 FROM aidex_preview.accounts WHERE email=$1) " +
        "ON CONFLICT(email) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at " +
        "WHERE aidex_preview.invites.consumed_at IS NULL RETURNING 1 AS created",
        [destination,hash],
      );
    } catch { throw new Error("No invitation was confirmed. Check the restricted destination and database permissions."); }
    if (!result.length) throw new Error("An account or consumed invitation already exists. No invitation generated.");
    // This private TTY is the single deliberate presentation of the new one-time secret.
    console.log("One-time invitation code (expires in 24 hours; send only to the verified email):");
    console.log(invite);
  } finally { terminal.close(); }
}
main().catch(error => {
  console.error(error instanceof TypeError ? "Invalid invitation database URL." : error.message);
  process.exitCode=1;
});
