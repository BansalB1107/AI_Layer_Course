
import dotenv from "dotenv";

dotenv.config({ path: "../../.env" });
import pg from "pg";
import { embed } from "ai";
import { google } from "@ai-sdk/google";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

// 1. Database connection
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
});

const rl = readline.createInterface({ input, output });

// 2. Embedding model
const embeddingModel = google.textEmbeddingModel("gemini-embedding-001");

try {
  console.log("\nIVFFlat Retrieval Demo\n");

  // 3. Inspect available embedding data
  const countResult = await pool.query(`
    SELECT COUNT(*)::int AS total
    FROM document_chunks
    WHERE embedding IS NOT NULL
  `);

  const totalRows = countResult.rows[0].total;

  console.log(`Available embeddings: ${totalRows}`);

  // 4. Calculate recommended IVFFlat configuration
  let recommendedLists = 1;

  if (totalRows > 0 && totalRows <= 1000000) {
    recommendedLists = Math.max(1, Math.floor(totalRows / 1000));
  } else if (totalRows > 1000000) {
    recommendedLists = Math.floor(Math.sqrt(totalRows));
  }

  const recommendedProbes = Math.max(
    1,
    Math.floor(Math.sqrt(recommendedLists))
  );

  console.log(`Suggested lists: ${recommendedLists}`);
  console.log(`Suggested probes: ${recommendedProbes}`);

  // 5. Inspect current vector indexes
  const indexResult = await pool.query(`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'document_chunks'
  `);

  console.log("\nExisting indexes:");

  for (const index of indexResult.rows) {
    console.log(`- ${index.indexname}`);
  }

  // 6. Explain why we are not creating IVFFlat yet
  if (totalRows < 1000) {
    console.log("\nIVFFlat index creation skipped.");
    console.log("Your dataset is too small for a meaningful IVFFlat benchmark.");
    console.log("Load more representative documents before creating this index.");
  }

  // 7. Ask a question
  while (true) {
    const question = await rl.question(
      "\nAsk a question (or type exit): "
    );

    if (question.trim().toLowerCase() === "exit") {
      break;
    }

    if (!question.trim()) {
      continue;
    }

    // 8. Generate query embedding
    const { embedding } = await embed({
      model: embeddingModel,
      value: question,
    });

    const vectorString = `[${embedding.join(",")}]`;

    // 9. Run retrieval with IVFFlat probe setting
    // This does not create an IVFFlat index.
    await pool.query(
      `SET ivfflat.probes = ${recommendedProbes}`
    );

    // 10. Inspect query execution plan
    const planResult = await pool.query(
      `
      EXPLAIN (ANALYZE, BUFFERS)
      SELECT document_name, chunk_index, content
      FROM document_chunks
      ORDER BY embedding::halfvec(3072)
        <=> $1::halfvec(3072)
      LIMIT 3
      `,
      [vectorString]
    );

    console.log("\nQuery plan:");

    for (const line of planResult.rows) {
      console.log(line["QUERY PLAN"]);
    }

    // 11. Retrieve matching chunks
    const searchResult = await pool.query(
      `
      SELECT
        document_name,
        chunk_index,
        content,
        embedding::halfvec(3072)
          <=> $1::halfvec(3072) AS distance
      FROM document_chunks
      ORDER BY embedding::halfvec(3072)
        <=> $1::halfvec(3072)
      LIMIT 3
      `,
      [vectorString]
    );

    console.log("\nRetrieved results:");

    for (const [index, row] of searchResult.rows.entries()) {
      console.log(`\nResult ${index + 1}`);
      console.log(`Document: ${row.document_name}`);
      console.log(`Chunk: ${row.chunk_index}`);
      console.log(`Distance: ${Number(row.distance).toFixed(6)}`);
      console.log(`Content: ${row.content}`);
    }
  }

} catch (error) {
  console.error("\nError:", error.message);
} finally {
  rl.close();
  await pool.end();
}
/*
1. What is the return period?
2. What condition must products satisfy?
3. How long do refunds take?
*/