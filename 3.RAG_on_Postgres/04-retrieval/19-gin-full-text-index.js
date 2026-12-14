
import dotenv from "dotenv";
import pg from "pg";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

// 1. Load environment variables
dotenv.config({ path: "../../.env" });

// 2. Database connection
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
});

const rl = readline.createInterface({ input, output });

try {
  console.log("\nGIN Index + PostgreSQL Full-Text Search\n");

  // 3. Create GIN expression index
  console.log("Checking / creating GIN index...");

  await pool.query(`
    CREATE INDEX IF NOT EXISTS document_chunks_content_gin_idx
    ON document_chunks
    USING GIN (to_tsvector('english', content))
  `);

  console.log("GIN index is ready.");

  // 4. Ask for a keyword search
  while (true) {
    const searchText = await rl.question(
      "\nEnter keywords (or type exit): "
    );

    if (searchText.trim().toLowerCase() === "exit") {
      break;
    }

    if (!searchText.trim()) {
      continue;
    }

    // 5. Inspect query execution plan
    const planResult = await pool.query(
      `
      EXPLAIN (ANALYZE, BUFFERS)
      SELECT document_name, chunk_index, content
      FROM document_chunks
      WHERE to_tsvector('english', content)
        @@ plainto_tsquery('english', $1)
      `,
      [searchText]
    );

    console.log("\nQuery execution plan:");

    for (const row of planResult.rows) {
      console.log(row["QUERY PLAN"]);
    }

    // 6. Execute keyword search
    const searchResult = await pool.query(
      `
      SELECT
        document_name,
        chunk_index,
        content,
        ts_rank_cd(
          to_tsvector('english', content),
          plainto_tsquery('english', $1)
        ) AS relevance
      FROM document_chunks
      WHERE to_tsvector('english', content)
        @@ plainto_tsquery('english', $1)
      ORDER BY relevance DESC
      LIMIT 5
      `,
      [searchText]
    );

    // 7. Display results
    console.log("\nKeyword search results:");

    if (searchResult.rows.length === 0) {
      console.log("No matching chunks found.");
      continue;
    }

    for (const [index, row] of searchResult.rows.entries()) {
      console.log(`\nResult ${index + 1}`);
      console.log(`Document: ${row.document_name}`);
      console.log(`Chunk: ${row.chunk_index}`);
      console.log(`Relevance: ${Number(row.relevance).toFixed(6)}`);
      console.log(`Content: ${row.content}`);
    }
  }

} catch (error) {
  console.error("\nFull error details:");
  console.error(error);
} finally {
  rl.close();
  await pool.end();
}
/*
Try:
- refund
- unused products
- delivery
*/