
 // 1. Sample document
const document = `
Return Policy

Customers can return products within 30 days of delivery.
Products must be unused and in their original packaging.
Customers must provide proof of purchase.

Refund Policy

Refunds are processed within 5 to 7 business days after approval.
Refunds are issued to the original payment method.
Shipping charges are generally non-refundable.

Shipping Policy

Standard shipping usually takes 3 to 5 business days.
Customers receive a tracking number after dispatch.
`;

// 2. Configuration
const CHUNK_SIZE = 35;
const CHUNK_OVERLAP = 5;

// 3. Recursive splitting
function recursiveSplit(text, chunkSize) {
  const separators = ["\n\n", "\n", ". ", " "];

  function splitText(value, separatorIndex) {
    if (value.length <= chunkSize) {
      return [value.trim()].filter(Boolean);
    }

    if (separatorIndex >= separators.length) {
      const pieces = [];

      for (let i = 0; i < value.length; i += chunkSize) {
        pieces.push(value.slice(i, i + chunkSize).trim());
      }

      return pieces.filter(Boolean);
    }

    const separator = separators[separatorIndex];
    const parts = value.split(separator);

    // If this separator cannot divide the text,
    // try the next smaller separator.
    if (parts.length === 1) {
      return splitText(value, separatorIndex + 1);
    }

    const chunks = [];
    let currentChunk = "";

    for (const part of parts) {
      const candidate = currentChunk
        ? currentChunk + separator + part
        : part;

      if (candidate.length <= chunkSize) {
        currentChunk = candidate;
      } else {
        if (currentChunk.trim()) {
          chunks.push(currentChunk.trim());
        }

        // Recursively split an oversized part.
        if (part.length > chunkSize) {
          chunks.push(...splitText(part, separatorIndex + 1));
          currentChunk = "";
        } else {
          currentChunk = part;
        }
      }
    }

    if (currentChunk.trim()) {
      chunks.push(currentChunk.trim());
    }

    return chunks;
  }

  return splitText(text.trim(), 0);
}

// 4. Approximate token counter
function countTokens(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// 5. Token-based chunking with overlap
function tokenBasedChunking(text, chunkSize, overlap) {
  const tokens = text.trim().split(/\s+/).filter(Boolean);

  const chunks = [];

  for (let i = 0; i < tokens.length; i += chunkSize - overlap) {
    const chunkTokens = tokens.slice(i, i + chunkSize);

    if (chunkTokens.length === 0) {
      break;
    }

    chunks.push(chunkTokens.join(" "));
  }

  return chunks;
}

// 6. Run recursive splitting
const recursiveChunks = recursiveSplit(document, CHUNK_SIZE);

// 7. Run token-based splitting
const tokenChunks = tokenBasedChunking(
  document,
  CHUNK_SIZE,
  CHUNK_OVERLAP
);

// 8. Display results
function displayChunks(title, chunks) {
  console.log(`\n========== ${title} ==========`);

  chunks.forEach((chunk, index) => {
    console.log(`\nChunk ${index + 1}`);
    console.log(`Characters: ${chunk.length}`);
    console.log(`Approx. tokens: ${countTokens(chunk)}`);
    console.log(chunk);
  });

  console.log(`\nTotal chunks: ${chunks.length}`);
}

// 9. Compare approaches
displayChunks("RECURSIVE SPLITTING", recursiveChunks);

displayChunks("TOKEN-BASED CHUNKING", tokenChunks);
