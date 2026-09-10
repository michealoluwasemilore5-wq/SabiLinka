require("dotenv").config();
const fs = require("fs");
const { Client } = require("pg");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

(async () => {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
  });
  try {
    await client.connect();
    const sql = fs.readFileSync(require("path").join(__dirname, "..", "postgresql.sql"), "utf8");
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");
    console.log("SabiLinka PostgreSQL schema is ready.");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Database setup failed:", err);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
})();
