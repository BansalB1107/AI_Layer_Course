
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

// 5. Retrieval configuration
const CANDIDATE_LIMIT = 10;
const FINAL_LIMIT = 3;
const RRF_CONSTANT = 60;

try {
  console.log("\nOptimized Hybrid Search\n");

  // 6. Create a generated full-text search column
  await pool.query(`
    ALTER TABLE document_chunks
    ADD COLUMN IF NOT EXISTS content_tsv tsvector
    GENERATED ALWAYS AS (
      to_tsvector('english', COALESCE(content, ''))
    ) STORED
  `);

  // 7. Create GIN index
  await pool.query(`
    CREATE INDEX IF NOT EXISTS document_chunks_content_tsv_gin_idx
    ON document_chunks
    USING GIN (content_tsv)
  `);

  // 8. Update PostgreSQL statistics
  await pool.query(`
    ANALYZE document_chunks
  `);

  console.log("Full-text search column and GIN index are ready.");

  // 9. Display available chunks
  const countResult = await pool.query(`
    SELECT COUNT(*)::int AS total
    FROM document_chunks
    WHERE embedding IS NOT NULL
  `);

  console.log(`Available embedded chunks: ${countResult.rows[0].total}`);

  // 10. Ask questions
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

    // 11. Generate query embedding
    const { embedding } = await embed({
      model: embeddingModel,
      value: question,
    });

    const vectorString = `[${embedding.join(",")}]`;

    // 12. Execute optimized hybrid retrieval
    const result = await pool.query(
      `
      WITH search_query AS (
        SELECT plainto_tsquery('english', $2) AS query
      ),

      dense_results AS (
        SELECT
          document_name,
          chunk_index,
          content,
          ROW_NUMBER() OVER (
            ORDER BY embedding::halfvec(3072)
              <=> $1::halfvec(3072)
          ) AS search_rank
        FROM document_chunks
        WHERE embedding IS NOT NULL
        ORDER BY embedding::halfvec(3072)
          <=> $1::halfvec(3072)
        LIMIT $3
      ),

      keyword_results AS (
        SELECT
          document_name,
          chunk_index,
          content,
          ROW_NUMBER() OVER (
            ORDER BY ts_rank_cd(
              content_tsv,
              search_query.query
            ) DESC
          ) AS search_rank
        FROM document_chunks
        CROSS JOIN search_query
        WHERE content_tsv @@ search_query.query
        ORDER BY ts_rank_cd(
          content_tsv,
          search_query.query
        ) DESC
        LIMIT $3
      ),

      combined_results AS (
        SELECT
          document_name,
          chunk_index,
          content,
          search_rank AS dense_rank,
          NULL::bigint AS keyword_rank
        FROM dense_results

        UNION ALL

        SELECT
          document_name,
          chunk_index,
          content,
          NULL::bigint AS dense_rank,
          search_rank AS keyword_rank
        FROM keyword_results
      ),

      fused_results AS (
        SELECT
          document_name,
          chunk_index,
          content,
          MIN(dense_rank) AS dense_rank,
          MIN(keyword_rank) AS keyword_rank,
          SUM(
            1.0 / (
              $4 + COALESCE(dense_rank, keyword_rank)
            )
          ) AS rrf_score
        FROM combined_results
        GROUP BY document_name, chunk_index, content
      )

      SELECT
        document_name,
        chunk_index,
        content,
        dense_rank,
        keyword_rank,
        rrf_score
      FROM fused_results
      ORDER BY rrf_score DESC
      LIMIT $5
      `,
      [
        vectorString,
        question,
        CANDIDATE_LIMIT,
        RRF_CONSTANT,
        FINAL_LIMIT,
      ]
    );

    // 13. Display final results
    console.log("\nOptimized hybrid search results:");

    if (result.rows.length === 0) {
      console.log("No matching chunks found.");
      continue;
    }

    for (const [index, row] of result.rows.entries()) {
      console.log(`\nResult ${index + 1}`);
      console.log(`Document: ${row.document_name}`);
      console.log(`Chunk: ${row.chunk_index}`);
      console.log(`Dense rank: ${row.dense_rank ?? "Not found"}`);
      console.log(`Keyword rank: ${row.keyword_rank ?? "Not found"}`);
      console.log(`RRF score: ${Number(row.rrf_score).toFixed(6)}`);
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
