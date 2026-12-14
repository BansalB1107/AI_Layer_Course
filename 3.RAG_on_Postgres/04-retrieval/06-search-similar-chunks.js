/*Till now basic must be clear so no need to remember code now, just focus on concepts and understanding
Create the HNSW index
On Neon:
CREATE INDEX IF NOT EXISTS document_chunks_embedding_hnsw
ON document_chunks
USING hnsw (embedding vector_cosine_ops);
*/


import dotenv from "dotenv";
import pg from "pg";
import { embed } from "ai";
import { google } from "@ai-sdk/google";

// 1. Load environment variables
dotenv.config({ path: "../../.env" });

const { Client } = pg;

// 2. Define the user's question
const question = "What does the company policy say about refunds?";

// 3. Generate an embedding for the question
const result = await embed({
    model: google.textEmbeddingModel("gemini-embedding-001"),
    value: question,
});

// 4. Convert the embedding into pgvector format
const queryEmbedding = `[${result.embedding.join(",")}]`;

// 5. Connect to Neon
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

    // 6. Find the 3 most similar chunks
    const searchResult = await client.query(
        `SELECT
       document_name,
       chunk_index,
       content,
       1 - (embedding <=> $1::vector) AS similarity
     FROM document_chunks
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
        [queryEmbedding, 3]
    );

    // 7. Display the search results
    console.log("\nUser question:", question);
    console.log("\nMost relevant chunks:");

    searchResult.rows.forEach((row, index) => {
        console.log(`\nResult ${index + 1}`);
        console.log("Document:", row.document_name);
        console.log("Chunk:", row.chunk_index);
        console.log("Similarity:", Number(row.similarity).toFixed(4));
        console.log("Content:", row.content);
    });

} catch (error) {
    console.error("Search failed:", error.message);
} finally {
    await client.end();
}
