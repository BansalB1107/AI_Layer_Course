
import dotenv from "dotenv";
import pg from "pg";
import { embed } from "ai";
import { google } from "@ai-sdk/google";

dotenv.config({ path: "../../.env" });

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
});

const embeddingModel = google.textEmbeddingModel("gemini-embedding-001");

const TOP_K = 3;

// IMPORTANT:
// Fill relevantChunks after inspecting your actual document chunks.
// Each entry must identify a relevant chunk by document name and chunk index.
const evaluationCases = [
  {
    question: "What is the return period?",
    relevantChunks: [
      // Example:
      // { documentName: "returns.pdf", chunkIndex: 2 },
    ],
  },
  {
    question: "What condition must products satisfy?",
    relevantChunks: [],
  },
  {
    question: "How long do refunds take?",
    relevantChunks: [],
  },
];

async function retrieve(question) {
  const { embedding } = await embed({
    model: embeddingModel,
    value: question,
  });

  const vectorString = `[${embedding.join(",")}]`;

  const result = await pool.query(
    `
    SELECT
      document_name,
      chunk_index,
      content,
      embedding::halfvec(3072) <=> $1::halfvec(3072)
        AS distance
    FROM public.document_chunks
    ORDER BY embedding::halfvec(3072) <=> $1::halfvec(3072)
    LIMIT $2;
    `,
    [vectorString, TOP_K]
  );

  return result.rows;
}

function chunkKey(documentName, chunkIndex) {
  return JSON.stringify([documentName, chunkIndex]);
}

function calculateMetrics(retrieved, relevantChunks) {
  const relevantSet = new Set(
    relevantChunks.map((chunk) =>
      chunkKey(chunk.documentName, chunk.chunkIndex)
    )
  );

  const retrievedKeys = retrieved.map((chunk) =>
    chunkKey(chunk.document_name, chunk.chunk_index)
  );

  const relevantRetrieved = retrievedKeys.filter((key) =>
    relevantSet.has(key)
  ).length;

  const precision = relevantRetrieved / TOP_K;
  const recall = relevantRetrieved / relevantSet.size;

  const firstRelevantRank = retrievedKeys.findIndex((key) =>
    relevantSet.has(key)
  );

  const reciprocalRank =
    firstRelevantRank === -1 ? 0 : 1 / (firstRelevantRank + 1);

  return { precision, recall, reciprocalRank };
}

async function main() {
  try {
    const results = [];

    for (const testCase of evaluationCases) {
      if (testCase.relevantChunks.length === 0) {
        console.log(`\nSkipping unlabeled question: ${testCase.question}`);
        continue;
      }

      const retrieved = await retrieve(testCase.question);

      const metrics = calculateMetrics(
        retrieved,
        testCase.relevantChunks
      );

      results.push(metrics);

      console.log(`\nQuestion: ${testCase.question}`);
      console.log("Retrieved chunks:");

      retrieved.forEach((chunk, index) => {
        console.log(
          `Rank ${index + 1}: ${chunk.document_name}, ` +
          `chunk ${chunk.chunk_index}`
        );
      });

      console.log(
        `Precision@${TOP_K}: ${metrics.precision.toFixed(2)}`
      );
      console.log(
        `Recall@${TOP_K}: ${metrics.recall.toFixed(2)}`
      );
      console.log(
        `Reciprocal Rank: ${metrics.reciprocalRank.toFixed(2)}`
      );
    }

    if (results.length === 0) {
      console.log(
        "\nNo evaluation metrics calculated. Add ground-truth labels first."
      );
      return;
    }

    const average = (key) =>
      results.reduce((sum, item) => sum + item[key], 0) /
      results.length;

    console.log("\n===== OVERALL EVALUATION =====");
    console.log(`Evaluated questions: ${results.length}`);
    console.log(
      `Average Precision@${TOP_K}: ${average("precision").toFixed(2)}`
    );
    console.log(
      `Average Recall@${TOP_K}: ${average("recall").toFixed(2)}`
    );
    console.log(`MRR: ${average("reciprocalRank").toFixed(2)}`);
  } catch (error) {
    console.error("Evaluation failed:", error);
  } finally {
    await pool.end();
  }
}

await main();
