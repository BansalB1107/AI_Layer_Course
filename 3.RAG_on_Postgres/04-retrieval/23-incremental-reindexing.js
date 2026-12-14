
import dotenv from "dotenv";
import pg from "pg";
import { createHash } from "node:crypto";
import { embed } from "ai";
import { google } from "@ai-sdk/google";

dotenv.config({ path: "../../.env" });

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
});

const embeddingModel = google.textEmbeddingModel("gemini-embedding-001");

// In a real pipeline, this content comes from your document loader.
const documentName = "sample-policy.txt";

const documentContent = `
Returns Policy

Customers can return eligible products within 30 days of delivery.
Products must be unused and in their original packaging.

Refund Policy

Approved refunds are processed within 5 to 7 business days.
The refund is sent to the original payment method.
`;

function createContentHash(content) {
  return createHash("sha256").update(content).digest("hex");
}

function createChunks(content) {
  // Simple paragraph-based chunking for this demonstration.
  return content
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

async function main() {
  const client = await pool.connect();

  try {
    // STEP 1: Create a table to track ingested document versions.
    await client.query(`
      CREATE TABLE IF NOT EXISTS document_ingestion_state (
        document_name TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL,
        embedding_model TEXT NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    const newHash = createContentHash(documentContent);

    // STEP 2: Check the previously ingested version.
    const previous = await client.query(
      `
      SELECT content_hash, embedding_model
      FROM document_ingestion_state
      WHERE document_name = $1;
      `,
      [documentName]
    );

    const embeddingModelName = "gemini-embedding-001";

    if (
      previous.rows.length > 0 &&
      previous.rows[0].content_hash === newHash &&
      previous.rows[0].embedding_model === embeddingModelName
    ) {
      console.log("Document unchanged. Skipping re-embedding.");
      return;
    }

    console.log("New or changed document detected.");

    // STEP 3: Generate chunks.
    const chunks = createChunks(documentContent);

    console.log(`Prepared ${chunks.length} chunks.`);

    // STEP 4: Generate embeddings BEFORE replacing old data.
    const preparedChunks = [];

    for (let i = 0; i < chunks.length; i++) {
      const { embedding } = await embed({
        model: embeddingModel,
        value: chunks[i],
      });

      preparedChunks.push({
        chunkIndex: i,
        content: chunks[i],
        embedding: `[${embedding.join(",")}]`,
      });
    }

    console.log("All embeddings generated successfully.");

    // STEP 5: Replace old chunks and update tracking atomically.
    await client.query("BEGIN");

    try {
      await client.query(
        `
        DELETE FROM public.document_chunks
        WHERE document_name = $1;
        `,
        [documentName]
      );

      for (const chunk of preparedChunks) {
        await client.query(
          `
          INSERT INTO public.document_chunks
            (document_name, chunk_index, content, embedding)
          VALUES ($1, $2, $3, $4::vector);
          `,
          [
            documentName,
            chunk.chunkIndex,
            chunk.content,
            chunk.embedding,
          ]
        );
      }

      await client.query(
        `
        INSERT INTO document_ingestion_state
          (document_name, content_hash, embedding_model, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT (document_name)
        DO UPDATE SET
          content_hash = EXCLUDED.content_hash,
          embedding_model = EXCLUDED.embedding_model,
          updated_at = NOW();
        `,
        [documentName, newHash, embeddingModelName]
      );

      await client.query("COMMIT");

      console.log("Document successfully re-indexed.");
      console.log(`Inserted ${preparedChunks.length} chunks.`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } catch (error) {
    console.error("Incremental re-indexing failed:", error);
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
