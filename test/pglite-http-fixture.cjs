// Test transport only; run against a disposable PGlite PostgreSQL database.
const { createHash } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const transport = globalThis.fetch;
let database;

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url ?? input.href;
  if (url !== "https://api.aidex-fallback-fixture.invalid/sql") return transport(input, init);
  const { query, params } = JSON.parse(init.body);
  database ??= (async () => {
    const { PGlite } = await import(process.env.AIDEX_PGLITE_MODULE || "@electric-sql/pglite");
    const db = new PGlite();
    await db.exec(await readFile(path.join(__dirname, "../drizzle/0001_isolated_fallback.sql"), "utf8"));
    if (process.env.NEXT_PUBLIC_AIDEX_PLANNING_ONLY === "enabled") {
      await db.exec(await readFile(path.join(__dirname, "../drizzle/0002_planning_invites.sql"), "utf8"));
      for (const [address, char, remaining] of [
        ["alice@example.test", "a", "1 hour"], ["bob@example.test", "b", "1 hour"],
        ["expired@example.test", "c", "-1 hour"],
      ]) {
        const hash = createHash("sha256").update(char.repeat(64)).digest("hex");
        await db.query("INSERT INTO aidex_preview.invites(email,token_hash,expires_at) VALUES($1,$2,now()+$3::interval)",[address,hash,remaining]);
      }
    }
    return db;
  })();
  try {
    const db = await database;
    const result = await db.query(query, params, { rowMode: "array" });
    return Response.json({
      fields: result.fields.map(({name, dataTypeID}) => ({name,dataTypeID})),
      rows: result.rows.map(row => row.map(value => value == null ? null :
        value instanceof Date ? value.toISOString() :
        typeof value === "boolean" ? (value ? "t" : "f") : String(value))),
    });
  } catch (error) {
    console.error("Fixture SQL error:", String(error.message));
    return Response.json({ message: "Fixture SQL error" }, { status: 400 });
  }
};
