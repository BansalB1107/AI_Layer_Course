
import dotenv from "dotenv";
import pg from "pg";
import { embed } from "ai";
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
  const efSearch = 40;

  await client.query(
    `SET hnsw.ef_search = ${efSearch}`
  );

  console.log(`HNSW ef_search: ${efSearch}`);
  console.log("\nHNSW Retrieval started. Type 'exit' to quit.");

  // 5. Start the question loop
  while (true) {
    const question = await rl.question("\nSearch: ");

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

    // 7. Inspect query execution plan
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

    const importantPlanLines = explainResult.rows
      .map((row) => row["QUERY PLAN"])
      .filter((line) =>
        /Scan|Index|Execution Time|Planning Time|Buffers/i.test(line)
      );

    console.log(
      importantPlanLines.join("\n") || "No plan details found."
    );

    // 8. Retrieve chunks using HNSW-compatible search
    const searchResult = await client.query(
      `SELECT
         document_name,
         chunk_index,
         content,
         embedding::halfvec(3072)
           <=> $1::halfvec(3072) AS distance
       FROM document_chunks
       ORDER BY
         embedding::halfvec(3072)
         <=> $1::halfvec(3072)
       LIMIT $2`,
      [queryEmbedding, 3]
    );

    // 9. Display retrieved chunks
    console.log("\n--- Retrieved Chunks ---");

    if (searchResult.rows.length === 0) {
      console.log("No documents found.");
      continue;
    }

    for (const row of searchResult.rows) {
      console.log("\nDocument:", row.document_name);
      console.log("Chunk:", row.chunk_index);
      console.log("Distance:", Number(row.distance).toFixed(6));
      console.log("Content:", row.content);
    }
  }

} catch (error) {
  console.error("\nHNSW retrieval failed:", error.message);
} finally {
  await client.end();
  rl.close();
  console.log("\nConnection closed.");
}
/*
What is the return period?
What condition must products satisfy?
How long do refunds take?
exit
*/