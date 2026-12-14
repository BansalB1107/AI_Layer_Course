
 // 1. Sample document
const document = `
Return Policy

Customers can return products within 30 days of delivery.
Products must be unused and in their original packaging.

Refund Policy

Refunds are processed within 5 to 7 business days after approval.
Refunds are issued to the original payment method.

Shipping Policy

Standard shipping usually takes 3 to 5 business days.
Customers receive a tracking number after dispatch.
`;

// 2. Configuration
const CHUNK_SIZE = 180;
const OVERLAP_SENTENCES = 1;

// 3. Fixed-size chunking
function fixedSizeChunking(text, chunkSize) {
  const chunks = [];

  for (let i = 0; i < text.length; i += chunkSize) {
    chunks.push(text.slice(i, i + chunkSize).trim());
  }

  return chunks.filter(Boolean);
}

// 4. Sentence-based chunking
function sentenceChunking(text, chunkSize) {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map(sentence => sentence.trim())
    .filter(Boolean);

  const chunks = [];
  let currentChunk = "";

  for (const sentence of sentences) {
    const candidate = currentChunk
      ? `${currentChunk} ${sentence}`
      : sentence;

    if (candidate.length > chunkSize && currentChunk) {
      chunks.push(currentChunk);
      currentChunk = sentence;
    } else {
      currentChunk = candidate;
    }
  }

  if (currentChunk) {
    chunks.push(currentChunk);
  }

  return chunks;
}

// 5. Sentence-based chunking with overlap
function overlappingChunking(text, chunkSize, overlapSentences) {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map(sentence => sentence.trim())
    .filter(Boolean);

  const chunks = [];
  let currentChunk = [];
  
  for (const sentence of sentences) {
    const candidate = [...currentChunk, sentence].join(" ");

    if (candidate.length > chunkSize && currentChunk.length > 0) {
      chunks.push(currentChunk.join(" "));

      const overlap = currentChunk.slice(-overlapSentences);
      currentChunk = [...overlap, sentence];
    } else {
      currentChunk.push(sentence);
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk.join(" "));
  }

  return chunks;
}

// 6. Generate chunks using all three strategies
const fixedChunks = fixedSizeChunking(document, CHUNK_SIZE);

const sentenceChunks = sentenceChunking(
  document,
  CHUNK_SIZE
);

const overlappingChunks = overlappingChunking(
  document,
  CHUNK_SIZE,
  OVERLAP_SENTENCES
);

// 7. Display results
function displayChunks(title, chunks) {
  console.log(`\n========== ${title} ==========`);

  chunks.forEach((chunk, index) => {
    console.log(`\nChunk ${index + 1}`);
    console.log(`Characters: ${chunk.length}`);
    console.log(chunk);
  });

  console.log(`\nTotal chunks: ${chunks.length}`);
}

// 8. Run comparison
displayChunks("FIXED-SIZE CHUNKING", fixedChunks);

displayChunks("SENTENCE CHUNKING", sentenceChunks);

displayChunks("SENTENCE CHUNKING WITH OVERLAP", overlappingChunks);

// 9. Example metadata structure
console.log("\n========== METADATA EXAMPLE ==========");

const exampleMetadata = {
  document_name: "company_policy.txt",
  chunk_index: 0,
  section: "Return Policy",
  source_type: "text",
  page_number: null,
};

console.log(exampleMetadata);
