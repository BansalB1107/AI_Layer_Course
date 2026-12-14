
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
  console.log("\nRAG Chat started. Type 'exit' to quit.");

  // 4. Start the question loop
  while (true) {
    const question = await rl.question("\nYou: ");

    if (question.trim().toLowerCase() === "exit") {
      break;
    }

    if (!question.trim()) {
      continue;
    }

    // 5. Generate question embedding
    const embeddingResult = await embed({
      model: google.textEmbeddingModel("gemini-embedding-001"),
      value: question,
    });

    const queryEmbedding =
      `[${embeddingResult.embedding.join(",")}]`;

    // 6. Retrieve relevant chunks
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

    // 7. Combine retrieved chunks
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

    // 8. Generate the answer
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

    // 9. Display answer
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