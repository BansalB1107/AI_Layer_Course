
import dotenv from "dotenv";
import pg from "pg";
import { embed, generateText } from "ai";
import { google } from "@ai-sdk/google";

// 1. Load environment variables
dotenv.config({ path: "../../.env" });

const { Client } = pg;

// 2. Define the user's question
const question = "What does the company policy say about refunds?";

// 3. Generate an embedding for the question
const embeddingResult = await embed({
    model: google.textEmbeddingModel("gemini-embedding-001"),
    value: question,
});

const queryEmbedding = `[${embeddingResult.embedding.join(",")}]`;

// 4. Connect to Neon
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

    // 5. Retrieve the 3 most relevant chunks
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

    // 6. Combine retrieved chunks into context
    const context = searchResult.rows
        .map((row, index) => {
            return `Document: ${row.document_name}
Chunk: ${row.chunk_index}
Content: ${row.content}`;
        })
        .join("\n\n");

    console.log("\nRetrieved chunks:", searchResult.rows.length);

    // 7. Generate an answer using Gemini
    const result = await generateText({
        model: google("gemini-3.1-flash-lite"),
        system: `You are a helpful company policy assistant.

Answer the user's question using only the provided document context.

If the context does not contain the answer, clearly say that the information is not available in the provided documents.

Do not invent or assume policy details.`,
        prompt: `Document context:

${context}

User question: ${question}`,
    });

    // 8. Display the final answer
    console.log("\nUser question:", question);
    console.log("\nRAG Answer:\n");
    console.log(result.text);

} catch (error) {
    console.error("RAG failed:", error.message);
} finally {
    await client.end();
}
