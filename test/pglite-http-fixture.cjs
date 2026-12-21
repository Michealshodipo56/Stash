// Test transport only; run against a disposable PGlite PostgreSQL database.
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
