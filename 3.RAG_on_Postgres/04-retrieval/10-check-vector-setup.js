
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

    // 3. Check pgvector version
    const extensionResult = await client.query(
        `SELECT extversion
     FROM pg_extension
     WHERE extname = 'vector'`
    );

    console.log("\n--- pgvector version ---");
    console.log(
        extensionResult.rows[0]?.extversion ?? "Extension not found"
    );

    // 4. Check document count
    const countResult = await client.query(
        `SELECT COUNT(*) AS total_documents
     FROM document_chunks`
    );

    console.log("\n--- Stored chunks ---");
    console.log(countResult.rows[0].total_documents);

    // 5. Check embedding dimensions
    const dimensionResult = await client.query(
        `SELECT vector_dims(embedding) AS dimensions
     FROM document_chunks
     WHERE embedding IS NOT NULL
     LIMIT 1`
    );

    console.log("\n--- Embedding dimensions ---");

    if (dimensionResult.rows.length === 0) {
        console.log("No embeddings found.");
    } else {
        const dimensions = dimensionResult.rows[0].dimensions;

        console.log(dimensions);

        if (dimensions <= 2000) {
            console.log(
                "\nStandard vector HNSW indexing is supported."
            );
        } else if (dimensions <= 4000) {
            console.log(
                "\nWe need halfvec indexing or another dimensionality strategy."
            );
        } else {
            console.log(
                "\nWe need a different indexing strategy for this dimension."
            );
        }
    }

    // 6. Check existing indexes
    const indexResult = await client.query(
        `SELECT indexname, indexdef
     FROM pg_indexes
     WHERE tablename = 'document_chunks'`
    );

    console.log("\n--- Existing indexes ---");

    for (const index of indexResult.rows) {
        console.log(index.indexname);
        console.log(index.indexdef);
        console.log();
    }

} catch (error) {
    console.error("\nVector setup check failed:", error.message);
} finally {
    await client.end();
    console.log("\nConnection closed.");
}
