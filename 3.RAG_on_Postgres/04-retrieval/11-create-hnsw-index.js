
import dotenv from "dotenv";
import pg from "pg";

// 1. Load environment variables
dotenv.config({ path: "../../.env" });

const { Client } = pg;

// 2. Connect to Neon
if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is missing from ../../.env");
}

const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
});

try {
    await client.connect();
    console.log("Connected to Neon!");

    // 3. Create HNSW index using halfvec
    await client.query(`
    CREATE INDEX IF NOT EXISTS document_chunks_embedding_hnsw_idx
    ON document_chunks
    USING hnsw (
      (embedding::halfvec(3072)) halfvec_cosine_ops
    )
    WITH (
      m = 16,
      ef_construction = 64
    )
  `);

    console.log("\nHNSW index created successfully!");

    // 4. Verify the index
    const indexResult = await client.query(
        `SELECT indexname, indexdef
     FROM pg_indexes
     WHERE tablename = 'document_chunks'
       AND indexname = 'document_chunks_embedding_hnsw_idx'`
    );

    console.log("\n--- HNSW Index Details ---");

    for (const index of indexResult.rows) {
        console.log(index.indexname);
        console.log(index.indexdef);
    }

} catch (error) {
    console.error("\nHNSW index creation failed:", error.message);
} finally {
    await client.end();
    console.log("\nConnection closed.");
}
