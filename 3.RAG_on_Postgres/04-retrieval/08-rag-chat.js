
import dotenv from "dotenv";
import pg from "pg";
import { embed, generateText } from "ai";
import { google } from "@ai-sdk/google";
import { createInterface } from "readline/promises";
import { stdin, stdout } from "process";

// 1. Load environment variables
dotenv.config({ path: "../../.env" });

const { Client } = pg;

// 2. Create terminal interface
const rl = createInterface({
    input: stdin,
    output: stdout,
});

// 3. Connect to Neon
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

    // 4. Configure HNSW search
    await client.query("SET hnsw.ef_search = 40");

    console.log("HNSW ef_search set to 40");
    console.log("\nRAG Chat started. Type 'exit' to quit.");

    // 5. Start the question loop
    while (true) {
        const question = await rl.question("\nYou: ");

        if (question.trim().toLowerCase() === "exit") {
            break;
        }

        if (!question.trim()) {
            continue;
        }

        // 6. Generate question embedding
        const embeddingResult = await embed({
            model: google.textEmbeddingModel("gemini-embedding-001"),
            value: question,
        });

        const queryEmbedding =
            `[${embeddingResult.embedding.join(",")}]`;

        // 7. Inspect PostgreSQL query plan
        const explainResult = await client.query(
            `EXPLAIN (ANALYZE, BUFFERS)
       SELECT
         document_name,
         chunk_index,
         content
       FROM document_chunks
       ORDER BY
         embedding::halfvec(3072)
         <=> $1::halfvec(3072)
       LIMIT $2`,
            [queryEmbedding, 3]
        );

        console.log("\n--- Query Execution Plan ---");

        const queryPlan = explainResult.rows
            .map((row) => row["QUERY PLAN"])
            .join("\n");

        if (queryPlan.includes("document_chunks_embedding_hnsw_idx")) {
            console.log("HNSW index is being used.");
        } else if (queryPlan.includes("Seq Scan")) {
            console.log("Sequential Scan is being used.");
        } else {
            console.log(queryPlan);
        }

        // 8. Retrieve relevant chunks using halfvec
        const searchResult = await client.query(
            `SELECT
         document_name,
         chunk_index,
         content
       FROM document_chunks
       ORDER BY
         embedding::halfvec(3072)
         <=> $1::halfvec(3072)
       LIMIT $2`,
            [queryEmbedding, 3]
        );

        // 9. Combine retrieved chunks
        const context = searchResult.rows
            .map((row) => {
                return `Document: ${row.document_name}
Chunk: ${row.chunk_index}
Content: ${row.content}`;
            })
            .join("\n\n");

        if (!context) {
            console.log("\nAssistant: No relevant documents found.");
            continue;
        }

        // 10. Generate answer
        const result = await generateText({
            model: google("gemini-3.1-flash-lite"),
            system: `You are a helpful company policy assistant.

Answer using only the provided document context.

If the answer is not available in the context,
clearly say that the information is not available.

Do not invent policy details.`,
            prompt: `Document context:

${context}

User question: ${question}`,
        });

        // 11. Display answer
        console.log("\nAssistant:", result.text);
    }

} catch (error) {
    console.error("\nRAG Chat failed:", error.message);
} finally {
    await client.end();
    rl.close();
    console.log("\nRAG Chat closed.");
}

/*Ask:
1.What is the return period?
2.What condition must products satisfy?
3.How long do refunds take?
*/