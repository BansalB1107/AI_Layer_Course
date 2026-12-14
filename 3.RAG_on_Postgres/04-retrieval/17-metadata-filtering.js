
import dotenv from "dotenv";
import pg from "pg";
import { embed } from "ai";
import { google } from "@ai-sdk/google";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

// 1. Load environment variables
dotenv.config({ path: "../../.env" });

// 2. Database connection
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
});

// 3. Terminal interface
const rl = readline.createInterface({ input, output });

// 4. Embedding model
const embeddingModel = google.textEmbeddingModel("gemini-embedding-001");

try {
  console.log("\nMetadata Filtering + Vector Search\n");

  // 5. Check available columns
  const columnResult = await pool.query(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'document_chunks'
  `);

  const columns = columnResult.rows.map(row => row.column_name);

  console.log("Available columns:", columns.join(", "));

  const hasMetadata = columns.includes("metadata");

  if (hasMetadata) {
    console.log("JSONB metadata column detected.");
  } else {
    console.log("No metadata column detected.");
    console.log("Document-name filtering is available.");
    console.log("Section filtering will be skipped.");
  }

  // 6. Display available documents
  const documentResult = await pool.query(`
    SELECT DISTINCT document_name
    FROM document_chunks
    ORDER BY document_name
  `);

  console.log("\nAvailable documents:");

  for (const row of documentResult.rows) {
    console.log(`- ${row.document_name}`);
  }

  // 7. Ask a question and choose filters
  while (true) {
    const question = await rl.question(
      "\nEnter your question (or exit): "
    );

    if (question.trim().toLowerCase() === "exit") {
      break;
    }

    if (!question.trim()) {
      continue;
    }

    const documentFilter = await rl.question(
      "Filter by document name (press Enter for all): "
    );

    let sectionFilter = null;

    if (hasMetadata) {
      sectionFilter = await rl.question(
        "Filter by section (press Enter for all): "
      );
    }

    // 8. Generate question embedding
    const { embedding } = await embed({
      model: embeddingModel,
      value: question,
    });

    const vectorString = `[${embedding.join(",")}]`;

    // 9. Build a safe, parameterized filter query
    let sql;
    let values;

    if (hasMetadata) {
      sql = `
        SELECT
          document_name,
          chunk_index,
          content,
          metadata,
          embedding::halfvec(3072)
            <=> $1::halfvec(3072) AS distance
        FROM document_chunks
        WHERE ($2::text IS NULL OR document_name = $2)
          AND ($3::text IS NULL OR metadata->>'section' = $3)
        ORDER BY embedding::halfvec(3072)
          <=> $1::halfvec(3072)
        LIMIT 3
      `;

      values = [
        vectorString,
        documentFilter.trim() || null,
        sectionFilter?.trim() || null,
      ];
    } else {
      sql = `
        SELECT
          document_name,
          chunk_index,
          content,
          embedding::halfvec(3072)
            <=> $1::halfvec(3072) AS distance
        FROM document_chunks
        WHERE ($2::text IS NULL OR document_name = $2)
        ORDER BY embedding::halfvec(3072)
          <=> $1::halfvec(3072)
        LIMIT 3
      `;

      values = [
        vectorString,
        documentFilter.trim() || null,
      ];
    }

    // 10. Execute filtered vector search
    const result = await pool.query(sql, values);

    // 11. Display results
    console.log("\nFiltered retrieval results:");

    if (result.rows.length === 0) {
      console.log("No matching chunks found.");
      continue;
    }

    for (const [index, row] of result.rows.entries()) {
      console.log(`\nResult ${index + 1}`);
      console.log(`Document: ${row.document_name}`);
      console.log(`Chunk: ${row.chunk_index}`);
      console.log(`Distance: ${Number(row.distance).toFixed(6)}`);

      if (row.metadata) {
        console.log("Metadata:", row.metadata);
      }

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
