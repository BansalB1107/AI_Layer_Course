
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
  console.log("\nBinary Quantization + Reranking Demo\n");

  // 5. Check available embeddings
  const countResult = await pool.query(`
    SELECT COUNT(*)::int AS total
    FROM document_chunks
    WHERE embedding IS NOT NULL
  `);

  console.log(`Available embeddings: ${countResult.rows[0].total}`);

  // 6. Inspect existing indexes
  const indexResult = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'document_chunks'
  `);

  console.log("\nExisting indexes:");

  for (const index of indexResult.rows) {
    console.log(`- ${index.indexname}`);
  }

  console.log("\nBinary quantization uses Hamming distance.");
  console.log("We will retrieve 10 candidates and rerank them to get 3 results.");

  // 7. Ask questions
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

    // 9. Stage 1: Binary candidate retrieval
    const candidateResult = await pool.query(
      `
      SELECT
        document_name,
        chunk_index,
        content,
        embedding,
        binary_quantize(embedding)::bit(3072)
          <~>
        binary_quantize($1::vector)::bit(3072) AS hamming_distance
      FROM document_chunks
      WHERE embedding IS NOT NULL
      ORDER BY
        binary_quantize(embedding)::bit(3072)
          <~>
        binary_quantize($1::vector)::bit(3072)
      LIMIT 10
      `,
      [vectorString]
    );

    console.log("\nStage 1: Binary candidates");

    for (const [index, row] of candidateResult.rows.entries()) {
      console.log(
        `Candidate ${index + 1}: Hamming distance = ${row.hamming_distance}`
      );
    }

    // 10. Stage 2: Full-precision reranking
    const rerankedResult = await pool.query(
      `
      WITH candidates AS (
        SELECT
          document_name,
          chunk_index,
          content,
          embedding
        FROM document_chunks
        WHERE embedding IS NOT NULL
        ORDER BY
          binary_quantize(embedding)::bit(3072)
            <~>
          binary_quantize($1::vector)::bit(3072)
        LIMIT 10
      )
      SELECT
        document_name,
        chunk_index,
        content,
        embedding <=> $1::vector AS cosine_distance
      FROM candidates
      ORDER BY embedding <=> $1::vector
      LIMIT 3
      `,
      [vectorString]
    );

    console.log("\nStage 2: Final reranked results");

    for (const [index, row] of rerankedResult.rows.entries()) {
      console.log(`\nResult ${index + 1}`);
      console.log(`Document: ${row.document_name}`);
      console.log(`Chunk: ${row.chunk_index}`);
      console.log(
        `Cosine distance: ${Number(row.cosine_distance).toFixed(6)}`
      );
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
1. What is the return period?
2. What condition must products satisfy?
3. How long do refunds take?
*/