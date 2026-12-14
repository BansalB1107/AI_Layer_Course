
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

// 3. Store conversation history
const conversationHistory = [];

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
    console.log("\nRAG Chat with Memory started. Type 'exit' to quit.");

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

        // 7. Retrieve relevant chunks
        const searchResult = await client.query(
            `SELECT
         document_name,
         chunk_index,
         content
       FROM document_chunks
       ORDER BY embedding <=> $1::vector
       LIMIT $2`,
            [queryEmbedding, 3]
        );

        // 8. Combine retrieved chunks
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

        // 9. Generate answer using conversation history
        const result = await generateText({
            model: google("gemini-3.1-flash-lite"),

            system: `You are a helpful company policy assistant.

Answer using only the provided document context.

Use previous conversation messages to understand
the user's current question.

If the answer is not available in the context,
clearly say that the information is not available.

Do not invent policy details.`,

            messages: [
                ...conversationHistory,
                {
                    role: "user",
                    content: `Document context:

${context}

User question: ${question}`,
                },
            ],
        });

        // 10. Display answer
        console.log("\nAssistant:", result.text);

        // 11. Save conversation history
        conversationHistory.push(
            {
                role: "user",
                content: question,
            },
            {
                role: "assistant",
                content: result.text,
            }
        );
    }

} catch (error) {
    console.error("\nRAG Chat failed:", error.message);
} finally {
    await client.end();
    rl.close();
    console.log("\nRAG Chat closed.");
}
/*
What is the return period?

What if it is damaged?

What condition must products satisfy?

What was the return period I asked about earlier?

exit
*/