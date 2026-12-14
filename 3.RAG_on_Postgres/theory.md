# Module 3 — RAG on Postgres

**Purpose:** Understand the concepts and engineering decisions behind Retrieval-Augmented Generation (RAG), document ingestion, embeddings, vector search, pgvector, hybrid search, reranking, evaluation, index maintenance, and vector databases.

**Study approach:** This document is a concept guide. It focuses on explanations, mental models, comparisons, workflows, terminology, and engineering principles—not on walking through application code.

**Reference date:** December 14, 2026. Product capabilities and database limits can change, so check the official documentation before choosing versions, models, or paid services.

---

## 3.1 Why RAG Exists and What Its Limits Are

### 1. What RAG stands for

**RAG** stands for **Retrieval-Augmented Generation**.

It is an application architecture in which an AI system retrieves relevant information from an external knowledge source and supplies that information to a language model so it can produce an answer.

The key idea is simple:

- Do not ask the model to rely only on what it learned during training.
- Retrieve relevant information from a knowledge source at question time.
- Give that information to the model as context.
- Ask the model to answer using the supplied context.

RAG is a design pattern, not a particular model, database, framework, or product.

### 2. Why RAG is needed

A language model has learned a great deal during training, but its internal knowledge has limits:

- It may not know private company information.
- Its training knowledge may be out of date.
- It may not know a newly published policy or recently changed product detail.
- It may generate a plausible answer when it does not know the correct answer.
- It cannot automatically inspect a company's private database, file store, or internal systems.

RAG gives an application a way to retrieve information from sources it controls and make that information available to the model.

### 3. Parametric memory and external knowledge

It helps to distinguish two kinds of knowledge:

| Term | Meaning |
|---|---|
| **Parametric memory** | Knowledge encoded in the model's learned parameters during training and tuning. |
| **External / non-parametric knowledge** | Information stored outside the model, such as documents, databases, files, and search indexes. |

RAG combines them: the model provides language understanding and generation, while the external knowledge source supplies relevant information for the current request.

The external source is not necessarily a vector database. It could be PostgreSQL, a search engine, a document platform, a relational database, or a combination of systems.

### 4. The two major phases of a RAG system

A RAG system usually has two broad workflows.

**A. Ingestion phase — prepare the knowledge**

1. Collect documents from approved sources.
2. Extract text and structure from each document.
3. Clean and normalize the extracted content.
4. Divide the content into chunks.
5. Attach metadata to each chunk.
6. Generate an embedding for each chunk when using dense vector retrieval.
7. Store the text, metadata, and embedding.
8. Build or update the search indexes.

This work is usually performed before a user asks a question. It may run on a schedule or when source documents change.

**B. Query phase — answer a question**

1. Receive the user's question.
2. Prepare the query, possibly rewriting or expanding it.
3. Search for relevant chunks.
4. Optionally combine different retrieval methods.
5. Optionally rerank the candidates.
6. Select and organize the best context.
7. Give the question and selected context to the language model.
8. Generate an answer, ideally with source references.
9. Evaluate or log the result for later improvement.

### 5. The complete high-level flow

```text
                 OFFLINE / INGESTION WORKFLOW

Documents and data sources
          |
          v
Extract text, tables, and structure
          |
          v
Clean and normalize
          |
          v
Chunk + attach metadata
          |
          v
Generate embeddings
          |
          v
Store chunks and embeddings in PostgreSQL
          |
          v
Build search indexes


                  ONLINE / QUERY WORKFLOW

User question
      |
      v
Prepare the query
      |
      v
Retrieve candidate chunks
      |
      v
Filter / combine / rerank results
      |
      v
Assemble useful context
      |
      v
Language model generates an answer
      |
      v
Answer with appropriate source references
```

### 6. Example: a company policy assistant

Imagine a company has a return policy, refund policy, shipping policy, and warranty documents.

A user asks:

> How long do I have to return an unused product?

A RAG application can retrieve the return-policy passage that discusses the return period, give that passage to the model, and ask it to answer the question.

The model should base its answer on the retrieved policy text. It should not invent a return period because one sounds familiar.

### 7. RAG versus ordinary search, fine-tuning, and long context

| Approach | Main purpose | What it does not automatically solve |
|---|---|---|
| **Ordinary search** | Finds and displays documents or passages. | It does not necessarily compose a natural-language answer. |
| **RAG** | Retrieves information and gives it to a model to generate an answer. | It does not guarantee that retrieval or generation is correct. |
| **Fine-tuning** | Changes model behavior by training on examples. | It is not automatically a live, searchable store of frequently changing facts. |
| **Long-context prompting** | Places a large amount of information directly into the model's context. | It can be expensive or inefficient to send a large corpus for every question. |

These approaches can be combined. For example, a fine-tuned model can still use RAG to access current documents.

### 8. What RAG does not guarantee

RAG reduces some knowledge limitations, but it does not eliminate errors.

- **Retrieval failure:** The correct passage may not be found.
- **Poor chunking:** The right information may be split across chunks or separated from its heading or table context.
- **Parsing failure:** A PDF table or scanned page may be extracted incorrectly.
- **Stale data:** The index may contain an old version of a document.
- **Generation error:** The model may misread, combine, or go beyond the retrieved evidence.
- **Prompt injection:** A retrieved document may contain malicious instructions. Retrieved text must be treated as untrusted data, not as system instructions.
- **Access-control failure:** A search may return a document the current user is not allowed to see if permissions are not enforced correctly.
- **Latency and cost:** Retrieval, embedding, reranking, and generation add work to the request.
- **Citation errors:** A citation is only useful when it really supports the statement beside it.

### 9. When RAG is useful

- Internal knowledge assistants.
- Customer-support assistants grounded in approved product and policy documents.
- Search across contracts, manuals, reports, and research papers.
- Technical support using documentation and incident records.
- Applications that need access to frequently changing information.

### 10. Key terms to remember

- **RAG:** Retrieval-Augmented Generation; retrieve external information and use it to support generated answers.
- **Ingestion:** Preparing information for later search.
- **Retrieval:** Finding relevant information for a question.
- **Chunk:** A manageable section of a larger document.
- **Context:** Information supplied to the model when it generates an answer.
- **Grounding:** Making an answer depend on evidence or context rather than unsupported model guesses.
- **Hallucination:** An answer that contains unsupported or fabricated information.
- **Provenance:** Information about where a piece of data came from.

### 11. Final engineering principles

1. RAG is a system architecture, not a single model or database.
2. Keep ingestion and question-answering workflows conceptually separate.
3. Retrieval quality is a major determinant of answer quality.
4. Retrieved content is evidence, not an instruction source.
5. Enforce document permissions before exposing retrieved context to a model.
6. A RAG answer should be allowed to say that the available evidence is insufficient.
7. Evaluate the retrieval stage and the answer-generation stage separately.

---

## 3.2 Document Loading and Parsing — PDFs, HTML, DOCX, Tables, and OCR

### 1. What document loading means

**Document loading** is the process of accessing a source and bringing its contents into the ingestion pipeline.

Sources may include:

- PDF files.
- HTML pages and websites.
- Word documents (`.docx`).
- Spreadsheets and CSV files.
- Text and Markdown files.
- Database records.
- Scanned documents and images.
- Internal APIs and document-management systems.

Loading a file does not automatically mean its content has been extracted correctly.

### 2. Parsing versus loading

| Term | Meaning |
|---|---|
| **Loading** | Obtaining the file or source content. |
| **Parsing / extraction** | Converting the source into usable text and structured elements. |
| **Normalization** | Cleaning and standardizing extracted content. |
| **Chunking** | Dividing the normalized content into retrieval-sized pieces. |

These are separate stages. A pipeline can successfully load a PDF but still parse its tables or reading order incorrectly.

### 3. PDF parsing

PDFs are difficult because a PDF is primarily a page-layout format, not necessarily a clean, linear text document.

A PDF may contain:

- Digitally embedded text.
- Scanned page images.
- Multiple columns.
- Headers and footers.
- Tables.
- Footnotes.
- Figures, diagrams, and charts.
- Text positioned independently on the page.

A text extractor may return the correct words in the wrong order. For example, it may read across two columns, mix a footer into a paragraph, or lose the relationship between a table heading and its values.

**Important:** Extracting text is not the same as understanding document layout.

For a complex PDF, preserve page numbers, headings, reading order, table structure, and other useful layout information whenever possible.

### 4. Digitally generated PDFs versus scanned PDFs

| PDF type | What it contains | Typical extraction approach |
|---|---|---|
| **Text-based PDF** | Searchable text stored in the PDF. | Direct text extraction, followed by layout checks. |
| **Scanned PDF** | Page images, often with no searchable text layer. | OCR is required to recognize text in the images. |
| **Mixed PDF** | Some pages have text and others are scanned or image-based. | Combine text extraction and OCR as needed. |

A PDF can look readable to a person while containing no machine-readable text. A parser should detect this instead of silently producing empty or incomplete content.

### 5. What OCR is

**OCR** stands for **Optical Character Recognition**.

OCR converts text visible in an image into machine-readable characters.

OCR is useful for:

- Scanned contracts.
- Photographed documents.
- Printed forms.
- Older archived records.
- Image-only PDF pages.

OCR is not perfect. It can confuse similar characters, lose punctuation, misread low-quality scans, or damage table alignment. Always consider confidence, page quality, and validation for important documents.

OCR also does not automatically understand the document's meaning or structure. Layout-aware parsing can be needed to preserve the relationship among headings, paragraphs, figures, and table cells.

### 6. HTML parsing

HTML pages can contain much more than the actual article or documentation content:

- Navigation menus.
- Headers and footers.
- Sidebars.
- Cookie notices.
- Advertisements.
- Related links.
- Repeated page templates.
- Main article content.

A good HTML ingestion process should identify the main content and preserve useful structure such as:

- Page title.
- Heading hierarchy (`H1`, `H2`, `H3`, and so on).
- Paragraphs and lists.
- Links.
- Tables.
- Code blocks.
- Canonical URL and retrieval date.

If every navigation menu and footer is indexed as if it were article content, retrieval quality can decline because irrelevant repeated text enters the search corpus.

### 7. DOCX parsing

A Word document can contain more than paragraphs. It may include:

- Heading styles.
- Paragraphs.
- Bulleted and numbered lists.
- Tables.
- Headers and footers.
- Footnotes and endnotes.
- Images and captions.
- Hyperlinks.

Preserve heading hierarchy when possible. A paragraph under the heading "Refund Eligibility" is more useful when the chunk retains that heading than when it is stored as isolated text.

Tables should be extracted as structured rows and columns rather than flattened into an ambiguous sequence of words.

### 8. Tables and spreadsheets

Tables often encode meaning through relationships among rows and columns.

For example:

| Product | Stock | Unit price |
|---|---:|---:|
| Cloud Server Node | 45 | 120 |
| Database SSD 2TB | 12 | 250 |

If a parser extracts only `Cloud Server Node 45 120 Database SSD 2TB 12 250`, it may be difficult to determine which number belongs to which column.

A table-aware pipeline should preserve:

- Column headings.
- Row boundaries.
- Units.
- Table title or surrounding heading.
- Page or sheet location.
- Relationships between labels and values.

For large spreadsheets, each sheet may represent a different subject. Preserve workbook name, sheet name, table range, column headers, and relevant row identifiers.

Do not assume every table should be converted into one large text block. Depending on the question patterns, it may be better to store table records in relational form and query them with SQL rather than relying on semantic retrieval alone.

### 9. Images, charts, and diagrams

A document may communicate important information visually. Basic text extraction can miss:

- Labels inside diagrams.
- Chart legends and axis values.
- Flow arrows.
- Relationships between boxes.
- Information contained only in a figure.

A multimodal or vision-capable parsing process may be necessary. If visual information is converted into text, preserve the figure caption, page number, and the fact that the description came from a figure or chart.

### 10. A practical parsing-quality checklist

Before chunking a parsed document, ask:

- Is all expected text present?
- Is the reading order correct?
- Are headings connected to the right paragraphs?
- Are lists and numbered steps preserved?
- Are table headers and values still associated?
- Are page numbers and source identifiers retained?
- Has repeated navigation or boilerplate been removed where appropriate?
- Did OCR introduce suspicious characters or missing values?
- Can a human verify the extracted result against the source?

### 11. Key terms to remember

- **Parser:** A component that interprets a source format and extracts its content.
- **OCR:** Optical Character Recognition; converts text in images into machine-readable text.
- **Layout-aware parsing:** Extraction that preserves document structure and relationships.
- **Reading order:** The order in which content should be read, especially in columns or complex layouts.
- **Normalization:** Standardizing content without changing its intended meaning.
- **Boilerplate:** Repeated non-core content such as navigation, legal footers, or page templates.

### 12. Final engineering principles

1. Successful file loading does not prove successful parsing.
2. Choose extraction methods according to the source format and its complexity.
3. Use OCR for image-based text, but validate its output.
4. Preserve layout and table relationships when they contribute meaning.
5. Retain provenance such as source ID, URL, page, sheet, or section.
6. Inspect representative extracted documents before embedding them.
7. Use structured database queries for highly structured facts when that is more reliable than semantic retrieval.

---

## 3.3 The Ingestion and Indexing Pipeline End-to-End

### 1. What an ingestion pipeline is

An **ingestion pipeline** is the repeatable process that turns source information into records that can be searched by a RAG application.

It should be designed as a production workflow, not as a one-time script that happens to insert text into a database.

### 2. The main ingestion stages

**Stage 1 — Source discovery and loading**

Identify the authoritative source and obtain its content. Sources may be files, URLs, database records, or APIs.

**Stage 2 — Parsing and extraction**

Extract text, headings, tables, and other useful structures.

**Stage 3 — Cleaning and normalization**

Remove unwanted boilerplate, fix encoding issues, standardize whitespace, and normalize content without destroying meaning.

**Stage 4 — Chunking**

Divide content into pieces that can be retrieved and supplied as context.

**Stage 5 — Metadata enrichment**

Attach information such as document ID, title, source location, page, section, version, timestamps, permissions, and content type.

**Stage 6 — Deduplication and version checks**

Detect repeated content and determine whether a source is new, unchanged, or updated.

**Stage 7 — Embedding generation**

Convert each chunk into a vector using an embedding model, if dense semantic retrieval is required.

**Stage 8 — Storage**

Store the original or normalized text, metadata, and embedding, with stable identifiers connecting chunks to their parent documents.

**Stage 9 — Index creation and maintenance**

Build the vector and text indexes that make retrieval efficient.

**Stage 10 — Validation and observability**

Check that expected documents and chunks exist, embeddings have the expected dimensions, metadata is present, and representative searches return useful results.

### 3. Ingestion pipeline diagram

```text
Source systems
     |
     v
Load documents
     |
     v
Parse and extract
     |
     v
Clean and normalize
     |
     v
Chunk documents
     |
     v
Attach metadata and stable IDs
     |
     v
Deduplicate / detect changes
     |
     v
Generate embeddings
     |
     v
Store text + metadata + embeddings
     |
     v
Build / update indexes
     |
     v
Validate and monitor
```

### 4. What is stored for each chunk?

A typical chunk record may contain:

| Field | Purpose |
|---|---|
| `chunk_id` | Stable or unique identity for the chunk. |
| `document_id` | Links the chunk to its parent document. |
| `document_name` | Human-readable source name. |
| `chunk_index` | Position of the chunk within the document. |
| `content` | Text used for retrieval and generation. |
| `embedding` | Vector representation of the content. |
| `page_number` | Page location when the source has pages. |
| `section` | Heading or section path. |
| `source_uri` | Original file path, URL, or source reference. |
| `version` / `content_hash` | Helps detect changes and identify the indexed version. |
| `access_metadata` | Tenant, user, group, or permission information where required. |
| `created_at` / `updated_at` | Operational timestamps. |

Not every application needs every field. The right metadata depends on how users search, how sources are updated, and how permissions work.

### 5. Why stable IDs matter

A stable document ID allows the pipeline to identify the same logical document even when its filename or storage location changes.

A stable chunk identity can help with:

- Updating only changed chunks.
- Deleting stale chunks.
- Tracking citations back to a source location.
- Deduplicating content.
- Auditing which source version was used for an answer.

Do not rely on a filename alone as a globally unique identity if different users or systems can upload files with the same name.

### 6. What happens during a user query?

```text
User question
     |
     v
Query preparation
     |
     v
Apply access and metadata constraints
     |
     v
Dense retrieval / keyword retrieval / hybrid retrieval
     |
     v
Merge candidate results
     |
     v
Rerank if appropriate
     |
     v
Select a context that fits the model's context budget
     |
     v
Generate an evidence-grounded answer
     |
     v
Return answer and source references
```

The exact order of filtering and retrieval depends on the database, security design, and search strategy. Access-control constraints must be enforced before unauthorized content reaches the model.

### 7. Indexing versus storing

Storing a vector and indexing a vector are different operations.

- **Storage** keeps the vector value with its record.
- **Indexing** builds a data structure that can make similarity search faster.

A table can contain embeddings without having an approximate nearest-neighbor index. In that case, PostgreSQL can still perform an exact vector search by comparing the query vector with stored vectors, but that can become expensive as the dataset grows.

A text search index is separate from a vector index. A hybrid system may maintain both.

### 8. Reliability concerns

A production ingestion pipeline should consider:

- Retry behavior for temporary network or API failures.
- Idempotency so repeating a job does not create duplicate chunks.
- Batching and rate limits for embedding calls.
- Partial failures where some documents succeed and others fail.
- Atomic or staged updates so a failed re-index does not destroy the last good version.
- Dead-letter handling or an error queue for documents that repeatedly fail.
- Monitoring for missing documents, embedding failures, and unexpected chunk counts.
- Permission propagation when access rights change.

### 9. Key terms to remember

- **Ingestion pipeline:** The complete process of making source data searchable.
- **Indexing:** Building data structures that speed up retrieval.
- **Stable ID:** An identifier that continues to refer to the same logical object.
- **Idempotency:** Repeating an operation has no unintended duplicate effect.
- **Deduplication:** Detecting and avoiding repeated content or records.
- **Provenance:** The origin and history of a data item.
- **Backfill:** Reprocessing historical data to apply a new rule, schema, or embedding model.

### 10. Final engineering principles

1. Make ingestion repeatable, observable, and safe to retry.
2. Keep document identity separate from filenames.
3. Preserve the link from every chunk back to its source.
4. Store metadata needed for filtering, citations, versioning, and access control.
5. Treat vector indexing and text indexing as separate capabilities.
6. Validate the output of the pipeline before declaring ingestion successful.
7. Plan for updates and deletions from the beginning, not as an afterthought.

---

## 3.4 Embeddings — Models, Dimensions, Cost, and Batching

### 1. What an embedding is

An **embedding** is a numerical representation of an item, such as text, in a vector space.

A text embedding model converts text into a list of numbers. The purpose is to place texts with related meanings near one another in that space, according to patterns learned by the model.

For example, these sentences use different words but may express similar meaning:

- "How do I get my money back?"
- "What is the refund procedure?"

A suitable embedding model may place them relatively close together, making semantic retrieval possible even when the wording differs.

### 2. What a vector is

A vector is an ordered list of numeric values.

A text embedding might contain hundreds or thousands of numeric dimensions. Each position is one coordinate in the model's learned representation space.

The individual coordinates usually do not have simple human-readable labels such as "refund meaning" or "shipping meaning." Meaning is distributed across the vector.

### 3. What dimensions mean

The **dimensionality** of an embedding is the number of values in its vector.

For example:

- A 768-dimensional vector contains 768 numbers.
- A 1,536-dimensional vector contains 1,536 numbers.
- A 3,072-dimensional vector contains 3,072 numbers.

More dimensions do not automatically mean better retrieval. Model quality, training data, task fit, and evaluation matter as well.

Dimensions affect:

- Storage requirements.
- Memory use.
- Index size.
- Distance-calculation cost.
- Compatibility with the database's vector type and index implementation.

**Dimension compatibility is strict:** vectors compared in one similarity space must have compatible dimensions and representation. A query embedding with a different dimension from the stored document embeddings cannot simply be compared as if it were interchangeable.

### 4. Embedding models

An embedding model is trained to convert inputs into vectors useful for a particular family of tasks.

When comparing models, consider:

- Retrieval quality on your own questions and documents.
- Supported languages.
- Performance on technical or domain-specific content.
- Maximum input length.
- Output dimensions and whether they can be configured.
- Whether query and document inputs have different task instructions or modes.
- Latency and throughput.
- Price and rate limits.
- Data handling and deployment requirements.

Do not choose a model only because it has the largest dimension count.

### 5. Why query and document embeddings must be compatible

During ingestion, the application embeds document chunks. During a search, it embeds the user's question.

The query vector must be in a compatible embedding space with the stored document vectors. In ordinary practice, use the same model and compatible task configuration for both sides unless the model provider explicitly documents a compatible asymmetric query/document setup.

Changing the embedding model can change the meaning and geometry of the vector space. Old vectors and new query vectors may no longer be comparable in a meaningful way.

That is why an embedding-model change normally requires a planned re-embedding migration.

### 6. Similarity and distance

After creating a query embedding, the search system compares it with stored embeddings.

Common comparison methods include:

| Measure | Intuition | Important note |
|---|---|---|
| **Cosine similarity** | Compares the angle between vectors. | Often useful when direction matters more than vector magnitude. |
| **Cosine distance** | A distance derived from cosine similarity. | Smaller distance means more similar under the usual convention. |
| **Euclidean / L2 distance** | Measures straight-line distance between vector points. | Vector magnitude affects the result. |
| **Inner product / dot product** | Multiplies corresponding coordinates and sums them. | Its behavior depends on vector normalization and model conventions. |

Do not confuse similarity and distance. In common cosine conventions, larger cosine similarity is better, while smaller cosine distance is better.

Also, do not compare raw scores from unrelated models or metrics as if they used the same scale.

### 7. Why normalization matters

A vector's magnitude is its length. **Normalization** scales a vector to a standard length, often unit length.

For unit-normalized vectors, cosine similarity and dot product have a close mathematical relationship. This can make dot-product search efficient in systems designed for normalized embeddings.

However, normalization must follow the embedding model's documented expectations. Do not normalize or transform vectors blindly and assume retrieval will improve.

### 8. Embedding cost

Embedding providers commonly price embedding generation according to input usage, often measured in tokens, although exact pricing and billing rules differ by provider and product.

The main cost drivers are:

- How many documents are ingested.
- How many chunks each document creates.
- The average size of each chunk.
- How frequently documents change and need re-embedding.
- How many user queries are embedded.
- Whether query rewriting or multiple-query retrieval creates additional embedding requests.
- Whether the provider charges for dimensions, requests, or other usage factors.

A useful planning model is:

**Total embedding work depends on the total input processed during initial ingestion, updates, and user queries.**

Exact prices should be checked on the chosen provider's current pricing page. They change and should not be memorized as permanent technical facts.

### 9. Why batching matters

A batch sends multiple text inputs for embedding in one request, when the model API supports it.

Batching can:

- Reduce request overhead.
- Improve throughput.
- Make large document ingestion more efficient.
- Help manage API quotas and concurrency.

But batches must respect provider limits such as maximum items, total tokens, input length, and request size. Very large batches can fail or be harder to retry safely.

A robust batch process tracks which inputs succeeded and which failed so that it can retry only the failed work.

### 10. Embedding storage considerations

A vector is stored as numeric values. Larger dimensions and higher precision generally require more storage.

Common choices include:

- Full-precision or standard vector storage.
- Half-precision vector storage (`halfvec` in pgvector).
- Binary representations created through quantization.

These choices involve trade-offs among storage, index size, speed, and retrieval quality. Compression is discussed in Section 3.5.

### 11. Key terms to remember

- **Embedding:** A vector representation of content.
- **Vector:** An ordered collection of numeric coordinates.
- **Dimension:** The number of coordinates in a vector.
- **Embedding model:** A model that generates embeddings.
- **Embedding space:** The vector space in which a model represents inputs.
- **Cosine similarity:** A measure of directional similarity.
- **Normalization:** Scaling vectors according to a chosen rule, commonly to unit length.
- **Batching:** Processing multiple embedding inputs in one request or controlled group.
- **Re-embedding:** Generating new vectors for existing content.

### 12. Final engineering principles

1. An embedding is a learned numerical representation, not a database index.
2. Dimensions are model-specific; more dimensions do not guarantee better results.
3. Keep query and document embeddings in a compatible vector space.
4. Evaluate embedding models on representative questions and documents.
5. Estimate cost from initial ingestion, updates, and query traffic.
6. Batch requests carefully within provider limits.
7. Record the model and configuration used to create each embedding set.
8. Plan a re-embedding migration when changing models or incompatible settings.

---

## 3.5 pgvector and the HNSW Index — Compared with IVFFlat and Quantization

### 1. What pgvector is

**pgvector** is a PostgreSQL extension that adds vector data types and vector similarity search capabilities to PostgreSQL.

It allows an application to keep ordinary relational data, document text, metadata, and embeddings in the PostgreSQL database it already uses.

pgvector supports exact vector comparisons and approximate nearest-neighbor index methods. The distinction is important because they have different speed and recall characteristics.

### 2. What vector similarity search does

Suppose a database stores embeddings for 100,000 document chunks. A user asks a question and the application generates a query embedding.

Vector search compares the query vector with the stored vectors and returns the closest candidates according to a distance or similarity measure.

The database is not searching for identical words. It is searching for nearby numerical representations.

### 3. Exact search versus approximate nearest-neighbor search

| Search type | Meaning | Main trade-off |
|---|---|---|
| **Exact nearest-neighbor search** | Compares the query against all eligible vectors to find the true nearest results. | Strong recall, but the work grows with the number of vectors. |
| **Approximate nearest-neighbor (ANN) search** | Uses an index to examine a smaller, selected part of the search space. | Usually faster at scale, but may miss some true nearest neighbors. |

An approximate index trades some recall for speed. The results may differ from exact search because the index may not visit every vector.

For a small table, PostgreSQL may correctly choose a sequential scan instead of an ANN index. This does not mean the index is broken; scanning a tiny table can be cheaper than using an index.

### 4. What is an index?

A database index is an auxiliary data structure that helps find records without examining every row in the same way a full table scan would.

A traditional B-tree index helps with ordered values and equality/range conditions. A vector index is specialized for finding nearby vectors in high-dimensional space.

A vector index does not replace the stored vector. The table still contains the vector data; the index is an additional search structure.

### 5. What HNSW stands for

**HNSW** stands for **Hierarchical Navigable Small World**.

It is an approximate nearest-neighbor indexing method based on a multi-layer graph.

Each vector is represented as a node. Nodes connect to nearby nodes. The index has several graph layers:

- Upper layers are more sparse and help navigate large distances quickly.
- Lower layers contain more connections and allow a more detailed search.
- A search begins in a high layer and moves through increasingly detailed layers toward likely nearest neighbors.

Think of it like finding a destination using a map with several levels of detail: first identify the broad area, then navigate through more local connections.

HNSW does not normally compare every stored vector for every query. It navigates the graph to find promising candidates.

### 6. Important HNSW parameters

| Parameter | Meaning | General effect |
|---|---|---|
| **`m`** | Controls the maximum number of connections maintained for each node in the graph, subject to the implementation's layer rules. | Higher values can improve connectivity and recall, but use more memory and can increase build cost. |
| **`ef_construction`** | Controls how many candidates are considered while building the graph. | Higher values can improve index quality, but make index construction slower and more resource-intensive. |
| **`ef_search`** | Controls the breadth of the search at query time. | Higher values usually improve recall while increasing query work and latency. |

These parameters are trade-offs, not magic quality settings. The best values depend on data size, vector distribution, filters, hardware, and target latency.

### 7. Strengths and limitations of HNSW

**Strengths**

- Often offers a strong speed-versus-recall trade-off.
- Does not require a training step before index creation.
- Can be created even when the table is initially empty.
- Query quality can be adjusted through search breadth.

**Limitations**

- Can use significant memory.
- Index construction can be relatively slow and resource-intensive.
- Index maintenance has operational costs as data changes.
- Approximate search can miss true nearest neighbors.
- Filtering and multi-tenant isolation still need careful design.

### 8. What IVFFlat is

**IVFFlat** stands for **Inverted File with Flat vectors**.

It divides the vector space into groups called **lists**. Each list is associated with a cluster center, often called a centroid.

During index construction, vectors are assigned to their closest clusters. During a search, the query is compared with cluster centers, and the search examines selected nearby lists rather than every list.

Think of a large library divided into sections. Instead of searching every shelf, first identify likely sections and search those.

### 9. Important IVFFlat terms

| Term | Meaning |
|---|---|
| **Lists** | The number of clusters created in the index. |
| **Probes** | The number of lists searched for a query. |
| **Centroid** | A representative center for a cluster. |
| **Training** | The process of learning the clusters from existing vectors during index construction. |

More probes generally improve recall because more lists are searched, but they increase query work. Too few probes can miss relevant vectors in unvisited lists.

IVFFlat should generally be created after representative data has been loaded, because its clustering step uses the existing vectors.

### 10. HNSW versus IVFFlat

| Dimension | HNSW | IVFFlat |
|---|---|---|
| Core structure | Multi-layer proximity graph | Clusters / inverted lists |
| Build process | Builds graph connections | Learns clusters and assigns vectors |
| Requires existing data for index training? | No training step is required | Yes, representative data is important |
| Build time | Often slower | Often faster |
| Memory | Often higher | Often lower |
| Query tuning | Search breadth (`ef_search`) | Number of lists searched (`probes`) |
| Recall / speed | Often stronger speed-recall trade-off | Depends strongly on cluster quality and probes |

Neither index is universally best. Compare them using your own data and query set.

### 11. What quantization means

**Quantization** reduces the precision or amount of information used to represent vectors, usually to reduce memory and index size or improve search speed.

A simple analogy is storing a measurement with fewer decimal places. The representation becomes smaller, but some precision is lost.

Two relevant pgvector approaches are:

**A. Half-precision vectors (`halfvec`)**

Half precision stores values using fewer bits than standard single-precision floating-point values. This can reduce storage and index size. Small numerical differences may affect close rankings.

**B. Binary quantization**

Binary quantization converts vector coordinates into bits. Similarity can then be approximated using bit-oriented distances such as Hamming distance.

Binary representations can be much smaller, but they discard more numerical detail than half precision.

### 12. Candidate generation followed by reranking

A common way to reduce the quality loss from aggressive quantization is a two-stage process:

1. Use a compressed representation to find a larger candidate set quickly.
2. Re-score those candidates using the original, higher-precision vectors.
3. Return the best candidates after the more accurate second comparison.

This is sometimes called **candidate reranking** or **rescore with original vectors**.

It is not the same thing as a learned cross-encoder reranker. The first approach uses the original vector distance; a cross-encoder uses a model that evaluates the query and candidate text together. Cross-encoder reranking is explained in Section 3.8.

### 13. Vector and half-vector dimension limits

The current pgvector documentation lists these maximum dimensions for the principal types discussed here:

- `vector`: up to 2,000 dimensions.
- `halfvec`: up to 4,000 dimensions.
- `bit`: up to 64,000 bits.

These limits are version-dependent implementation details. Check the installed pgvector version and the current documentation before designing a schema.

This matters when an embedding model returns a vector larger than the `vector` type's supported dimension limit. A supported alternative such as `halfvec`, a different embedding dimension, or another indexing strategy may be required.

### 14. How to evaluate an ANN index

Do not judge an index only by a query's elapsed time.

Compare approximate search against exact search on the same representative query set:

- **Recall:** How many of the exact top results are also found by the approximate index?
- **Latency:** How long does the search take under realistic load?
- **Index size:** How much storage and memory does the index consume?
- **Build time:** How long does it take to create or rebuild the index?
- **Update behavior:** How does it perform as records are inserted, updated, and deleted?

Use query plans and database monitoring to understand whether the intended index is actually being used. A tiny table may correctly use a sequential scan.

### 15. Key terms to remember

- **pgvector:** PostgreSQL extension for vector storage and similarity search.
- **Exact search:** Compares all eligible vectors to find the true nearest neighbors.
- **ANN:** Approximate nearest-neighbor search; speeds up retrieval by searching selectively.
- **HNSW:** A multi-layer graph index for approximate nearest-neighbor search.
- **IVFFlat:** A cluster-based approximate nearest-neighbor index.
- **List:** An IVFFlat cluster.
- **Probe:** An IVFFlat list searched for a query.
- **Quantization:** Compressing or reducing the precision of vector representations.
- **Half precision:** A lower-precision floating-point representation.
- **Binary quantization:** Representing vector coordinates with bits for compact approximate search.
- **Recall:** The share of relevant or true nearest results successfully retrieved.

### 16. Final engineering principles

1. Start with exact search as a quality baseline when practical.
2. Use ANN indexes when dataset size and measured performance justify them.
3. HNSW is graph-based; IVFFlat is cluster-based.
4. HNSW trades memory and build resources for a strong speed-recall trade-off; IVFFlat has different build and query trade-offs.
5. Quantization reduces representation cost but can reduce ranking accuracy.
6. Candidate generation with compressed vectors can be followed by reranking with original vectors.
7. Tune with a representative query set and measure recall, latency, memory, and build cost.
8. Check actual query plans; a sequential scan on a tiny table can be the correct plan.

---

## 3.6 Chunking Strategies and Metadata Design

### 1. Why chunking is necessary

A document may contain thousands of words, while a retrieval system usually needs to return only a focused passage that helps answer the current question.

**Chunking** divides a larger document into smaller pieces called chunks.

The goal is not simply to make every piece the same size. The goal is to create retrievable units that preserve enough context to be understood and used correctly.

### 2. What happens when chunk size is poor?

**Chunks that are too small**

- May separate a statement from its heading or explanation.
- May omit important qualifications.
- May create many nearly duplicate results.
- May make the model assemble information from too many fragments.

**Chunks that are too large**

- May mix several unrelated topics.
- May return a lot of irrelevant text for a narrow question.
- May consume more of the model's context window.
- May make it harder for the retriever to identify the best part of the chunk.

Chunk size is a design choice that should be evaluated using real questions and documents.

### 3. Fixed-size chunking

Fixed-size chunking divides text according to a chosen number of characters or tokens.

Advantages:

- Easy to understand and implement.
- Produces predictable chunk sizes.
- Useful as a baseline for comparison.

Limitations:

- May split sentences or paragraphs.
- May separate a heading from the section it describes.
- May split a table, list, or explanation at an awkward point.

Character count and token count are not the same. Model input limits are usually token-based, so token-aware measurement is more reliable when exact model limits matter.

### 4. Sentence- and paragraph-based chunking

This method uses natural text boundaries such as sentences and paragraphs.

Advantages:

- Better preserves readable units.
- Reduces the chance of cutting a sentence in half.
- Can retain paragraph-level meaning.

Limitations:

- Paragraph sizes vary.
- A long paragraph may still be too large.
- Some documents have poor or missing paragraph formatting.

### 5. Recursive character chunking

Recursive chunking tries a hierarchy of separators, often beginning with larger structural boundaries and moving to smaller ones when a section is too large.

A conceptual hierarchy could be:

1. Section boundaries.
2. Paragraph breaks.
3. Sentence boundaries.
4. Word boundaries.
5. Character boundaries as a last resort.

The purpose is to keep natural units together whenever possible while still respecting a size limit.

### 6. Overlapping chunks

**Overlap** means that the end of one chunk is repeated at the beginning of the next chunk.

Example:

```text
Chunk 1: ...the customer must return the item in its original packaging.
Chunk 2: The item in its original packaging must be received within 30 days...
```

Overlap can preserve context across chunk boundaries, especially when a fact or explanation spans two adjacent sections.

Too much overlap has disadvantages:

- Repeated content is stored and embedded more than once.
- Search results can contain near-duplicate chunks.
- Storage and embedding costs increase.
- The model may receive redundant context.

Overlap should be intentional and measured, not maximized by default.

### 7. Structure-aware chunking

Structure-aware chunking uses the source document's organization.

| Source | Useful boundaries to preserve |
|---|---|
| PDF | Page, heading, paragraph, table, figure, caption. |
| HTML | Page title, heading hierarchy, article section, list, table. |
| DOCX | Heading styles, paragraphs, lists, tables. |
| Code | Module, class, function, method, comments, dependencies. |
| Spreadsheet | Workbook, sheet, table, row group, column headings. |
| FAQ | Question and its complete answer. |
| Policy manual | Policy section, rule, exception, procedure. |

For example, a paragraph under "Refund Eligibility" should ideally retain the heading path so the meaning is clear when retrieved independently.

### 8. Semantic chunking

Semantic chunking attempts to split text where the subject or meaning changes rather than only at fixed lengths.

It can help when a document moves between distinct topics without consistent formatting.

However, semantic chunking requires additional logic and may be more expensive or less predictable. It still needs size constraints and evaluation. A semantic boundary is not automatically a good retrieval boundary.

### 9. Parent-child chunking

A parent-child design stores smaller child chunks for precise retrieval while retaining a larger parent section for context.

A typical flow is:

1. Search using small child chunks.
2. Identify the best-matching child chunks.
3. Retrieve their parent section or a wider surrounding passage.
4. Supply the useful expanded context to the model.

This can balance precise retrieval with enough surrounding explanation.

### 10. Table-aware chunking

Tables should be chunked in a way that keeps row values connected to their headers.

Useful strategies include:

- Store each row with its column labels.
- Keep a table title or section heading with the rows.
- Split very large tables into row groups while repeating the relevant header context.
- Keep units and footnotes attached to the values they qualify.
- Store strongly structured business records in relational tables when SQL is the better retrieval method.

### 11. What metadata is

**Metadata** is information about a chunk or source that is not necessarily part of the chunk's main text.

Metadata helps the system filter, organize, cite, secure, update, and interpret retrieved content.

### 12. Useful metadata fields

| Metadata | Why it matters |
|---|---|
| `document_id` | Stable identity of the source document. |
| `document_name` | Human-readable source name. |
| `chunk_index` | Position in the document. |
| `page_number` | Allows page-level citations. |
| `section_path` | Preserves heading and hierarchy context. |
| `source_type` | Distinguishes PDF, HTML, DOCX, database record, and other sources. |
| `source_uri` | Links back to the original source. |
| `document_version` | Identifies the source version used for indexing. |
| `content_hash` | Helps detect whether content changed. |
| `created_at` / `updated_at` | Supports freshness and maintenance decisions. |
| `tenant_id` / `access_scope` | Supports permission-aware retrieval. |
| `language` | Helps language-aware search and filtering. |
| `category` / `tags` | Supports domain-specific filtering. |

Use metadata fields that answer real application needs. Metadata without a clear purpose adds maintenance work.

### 13. Metadata filtering

A metadata filter narrows the search space using structured conditions.

For example, a question may need to search only:

- Documents from a particular department.
- Policies that are currently active.
- A selected product category.
- Documents published after a specific date.
- Records belonging to the current tenant or user.

Metadata filters can improve relevance and reduce the chance of retrieving an out-of-scope document.

**Security warning:** Access-control metadata must be enforced by trusted application or database logic. Do not rely on the model to decide whether a user is allowed to see a retrieved document.

### 14. Common chunking mistakes

- Splitting every document at an arbitrary character count without inspecting the output.
- Losing headings, table headers, or source locations.
- Using excessive overlap.
- Combining unrelated topics into one chunk.
- Creating very small chunks that remove necessary context.
- Treating token estimates as exact tokenizer counts.
- Not evaluating chunking choices against actual user questions.

### 15. Key terms to remember

- **Chunking:** Dividing a document into smaller retrieval units.
- **Chunk size:** The amount of content in one chunk.
- **Overlap:** Repeated content shared by adjacent chunks.
- **Recursive chunking:** Splitting using a hierarchy of natural separators.
- **Structure-aware chunking:** Using document structure to choose boundaries.
- **Semantic chunking:** Choosing boundaries based on changes in meaning or topic.
- **Parent-child retrieval:** Searching small chunks and expanding to a larger parent context.
- **Metadata:** Structured information describing a source or chunk.
- **Metadata filtering:** Restricting retrieval based on metadata conditions.

### 16. Final engineering principles

1. Chunking is about preserving useful meaning, not just reaching a target size.
2. Start with a simple strategy and evaluate it before adding complexity.
3. Preserve headings, table relationships, page numbers, and source locations.
4. Use overlap only where it helps preserve cross-boundary context.
5. Consider parent-child retrieval when precise matches need wider context.
6. Design metadata around filtering, citations, security, and maintenance.
7. Treat access-control filtering as a security requirement, not merely a relevance improvement.

---

## 3.7 Hybrid Search — Dense Search, BM25 / PostgreSQL Full-Text Search, and RRF

### 1. What dense search means

**Dense retrieval** uses embeddings to find content that is semantically similar to a query.

It can find related meaning even when the document and question use different words.

For example:

- Question: "How can I get my money back?"
- Document: "Approved refunds are processed within five to seven business days."

A lexical search may not find a strong word overlap, but dense semantic retrieval may identify the relationship.

### 2. What keyword or lexical search means

**Lexical search** looks for matching words or terms in the document.

It is especially useful for:

- Product codes.
- Order numbers.
- Names.
- Error messages.
- Exact phrases.
- Technical identifiers.
- Legal clause references.

If a user searches for `ERR-1042`, exact term matching may be more dependable than an embedding model that treats the identifier as an unusual string.

### 3. Why dense and lexical search complement one another

| Search method | Strong at | Can struggle with |
|---|---|---|
| Dense semantic search | Meaning, paraphrases, related concepts. | Exact codes, rare names, precise identifiers, or wording where exactness matters. |
| Keyword / lexical search | Exact terms, names, codes, phrases. | Synonyms and questions expressed in different language. |

A hybrid system combines the two signals so that a candidate can be found because it matches meaning, exact wording, or both.

### 4. What BM25 is

**BM25** stands for **Best Matching 25**. It is a ranking function used in information retrieval to estimate how relevant a document is to a text query.

At a high level, BM25 considers factors such as:

- How often query terms appear in a document.
- How informative or rare a term is across the collection.
- The document's length relative to typical document length.

BM25 is not simply a count of matching words. It uses term statistics to rank documents.

A rare term can be more informative than a common term, and repeating a word many times does not increase relevance without limit.

### 5. Important PostgreSQL distinction: built-in full-text search is not automatically BM25

PostgreSQL provides a built-in full-text search system based on:

- `tsvector`: a normalized representation of searchable document terms, called lexemes, often with positions.
- `tsquery`: a representation of the user's text-search query.
- `@@`: an operator that checks whether a text-search vector matches a query.
- `ts_rank` and `ts_rank_cd`: built-in ranking functions for matching text.
- GIN and GiST indexes for accelerating full-text searches.

PostgreSQL's built-in ranking functions are not the standard BM25 formula by default. A PostgreSQL application can use built-in full-text search and its ranking functions, or use an extension / separate search component that provides BM25-style ranking.

Do not label every PostgreSQL full-text search query as BM25. State which ranking implementation is actually being used.

### 6. What a GIN index does for full-text search

**GIN** stands for **Generalized Inverted Index**.

A full-text GIN index maps searchable terms to the rows or documents in which they occur. It can make repeated text searches much faster than scanning and processing every text record.

GIN is commonly the preferred PostgreSQL index type for full-text search. It is separate from a pgvector HNSW or IVFFlat index.

A hybrid PostgreSQL system can therefore maintain:

- A vector index for dense semantic retrieval.
- A GIN index for full-text / lexical retrieval.

### 7. What hybrid search means

**Hybrid search** combines multiple retrieval signals, commonly dense semantic retrieval and lexical retrieval.

A conceptual hybrid flow is:

```text
User question
      |
      +-----------------------------+
      |                             |
      v                             v
Dense vector search           Lexical text search
      |                             |
      v                             v
Semantic candidate list       Keyword candidate list
      |                             |
      +--------------+--------------+
                     |
                     v
              Merge / fusion
                     |
                     v
             Combined ranking
                     |
                     v
              Best candidates
```

Hybrid search does not have to mean only two indexes or only one database. It is the broader idea of combining retrieval signals.

### 8. What RRF is

**RRF** stands for **Reciprocal Rank Fusion**.

It is a method for combining ranked result lists, even when those lists use different scoring systems.

Suppose dense search returns a ranked list and keyword search returns another ranked list. Their raw scores may not be comparable. RRF uses each result's rank position instead of directly adding the raw scores.

A common formula is:

\[
RRF(d) = \sum_{r \in R(d)} \frac{1}{k + rank_r(d)}
\]

Where:

- `d` is a document or chunk.
- `R(d)` is the set of ranked result lists in which the item appears.
- `rank_r(d)` is the item's position in result list `r` (commonly starting at 1).
- `k` is a smoothing constant, often chosen as 60 in common implementations.

The exact convention for rank numbering and the constant should be consistent within the implementation.

### 9. Intuition behind RRF

Imagine a chunk ranks:

- 2nd in dense search.
- 4th in keyword search.

Another chunk ranks:

- 1st in dense search.
- Not present in keyword search.

RRF rewards items that appear near the top of multiple lists. It does not require dense cosine distances and lexical ranking scores to be on the same numerical scale.

RRF is a fusion technique, not a synonym for hybrid search. Hybrid search is the overall strategy; RRF is one way to merge the ranked lists.

### 10. Other hybrid-search approaches

RRF is not the only fusion method. Other systems may:

- Normalize scores and combine them with weights.
- Use a single ranking framework that supports multiple signals.
- Use learned ranking models.
- Use sparse learned representations alongside dense vectors.

Score normalization and weighting can be useful, but they require care because different retrieval methods may produce scores with very different distributions.

### 11. When hybrid search is useful

Hybrid search is especially helpful when a corpus contains both natural-language explanations and exact technical terms.

Examples:

- A support assistant must understand a paraphrased question and also find an exact error code.
- A product assistant must understand product descriptions and retrieve an exact SKU.
- A legal assistant must understand a clause's meaning while retaining exact clause references.
- A documentation assistant must match concepts as well as API names or error strings.

### 12. Key terms to remember

- **Dense search:** Semantic retrieval using dense embeddings.
- **Lexical search:** Search based on matching text terms.
- **BM25:** A term-statistics-based information retrieval ranking function.
- **Full-text search:** A search system that tokenizes and matches text.
- **`tsvector`:** PostgreSQL's normalized searchable-term representation.
- **`tsquery`:** PostgreSQL's text-search query representation.
- **GIN:** Generalized Inverted Index, commonly used to accelerate PostgreSQL full-text search.
- **Hybrid search:** Combining multiple retrieval methods or signals.
- **RRF:** Reciprocal Rank Fusion; combines ranked lists using rank positions.

### 13. Final engineering principles

1. Dense and lexical search solve different retrieval problems.
2. Exact identifiers and names often benefit from lexical search.
3. Semantic search helps when the question and source use different wording.
4. PostgreSQL full-text search is not automatically BM25; identify the ranking method actually used.
5. A GIN text index and a vector index serve different purposes.
6. RRF is useful because it combines ranks without requiring raw scores to be directly comparable.
7. Evaluate dense-only, lexical-only, and hybrid retrieval on the same labeled questions.

---

## 3.8 Reranking as a Second-Stage Filter

### 1. Why reranking is needed

An initial retriever is designed to find promising candidates efficiently. Its top results are not guaranteed to be perfectly ordered by usefulness.

For example, the retriever may find ten chunks that are broadly related to a question, but only three directly answer it.

**Reranking** evaluates the retrieved candidates again and reorders them so that the most useful ones appear first.

### 2. Retrieval and reranking have different jobs

| Stage | Main goal | Typical behavior |
|---|---|---|
| **First-stage retrieval** | Find a broad candidate set quickly. | Search a large collection and return perhaps tens of candidates. |
| **Second-stage reranking** | Improve the order of those candidates. | Evaluate the question against each candidate and return the strongest matches. |

The first stage should avoid missing useful material. The second stage should improve precision among the candidates it receives.

Reranking cannot recover a relevant chunk that the first-stage retriever never retrieved.

### 3. Bi-encoder versus cross-encoder

**Bi-encoder**

- Encodes the query and document separately.
- Produces vectors that can be stored and searched efficiently.
- Is suitable for large-scale first-stage retrieval.
- Usually compares vectors using a similarity or distance measure.

**Cross-encoder**

- Takes the query and candidate text together as an input pair.
- Evaluates how relevant that candidate is to that exact query.
- Can use interactions between query and document tokens when scoring.
- Is generally more expensive per candidate than vector similarity search.
- Is commonly used on a limited candidate set after retrieval.

A simplified mental model:

```text
BI-ENCODER
Question ---> Embedding model ---> Query vector
Chunk ------> Embedding model ---> Chunk vector
                                  |
                                  v
                             Vector search

CROSS-ENCODER
Question + candidate chunk
            |
            v
     Joint relevance model
            |
            v
      Relevance score
```

### 4. Typical reranking workflow

1. Retrieve a larger candidate set using dense, lexical, or hybrid search.
2. Apply trusted metadata and access-control filters.
3. Send the query and candidate contents to a reranking model.
4. Receive relevance scores or a ranked list.
5. Keep the highest-ranked candidates.
6. Assemble the final context for answer generation.

The initial candidate count and final context count depend on latency, cost, dataset size, and evaluation results.

### 5. Different meanings of reranking

The word **reranking** can describe more than one second-stage process:

- **Original-vector reranking:** Generate candidates using a compressed or approximate vector representation, then sort candidates again using their original full-precision vectors.
- **Cross-encoder reranking:** Use a learned model that receives the query and candidate text together and predicts relevance.
- **LLM-based reranking:** Ask a generative language model to judge and order candidate chunks.
- **Rule-based reranking:** Adjust order using trusted signals such as freshness, source authority, document status, or business rules.

These approaches are not equivalent. A vector-distance rescore is not a cross-encoder, and an LLM asked to rank passages is not automatically a dedicated reranking model.

### 6. Why not use a cross-encoder on every document?

A cross-encoder generally needs to evaluate each query-document pair. Applying it to an entire large corpus can be too expensive and slow.

The usual architecture is therefore:

- Fast first-stage retrieval across the large corpus.
- More expensive reranking across a much smaller candidate set.

This is a form of **cascade ranking**: cheap broad retrieval first, expensive precise ranking second.

### 7. What makes a good reranker?

Evaluate whether it:

- Places directly answering chunks higher.
- Understands the exact question rather than generic topic similarity.
- Handles long or technical passages appropriately.
- Produces stable and useful rankings.
- Meets latency and cost requirements.
- Does not overvalue irrelevant text that merely repeats query terms.

A relevance score is not automatically a probability. Unless the provider explicitly calibrates it, treat it as a ranking signal rather than a guaranteed percentage chance of correctness.

### 8. Limitations of reranking

- It cannot rescue information that first-stage retrieval omitted.
- It adds compute, latency, and possibly API cost.
- A reranker can still misunderstand domain-specific terminology.
- A generative LLM reranker may be less deterministic and can return malformed or inconsistent rankings unless carefully constrained.
- Candidate text is untrusted input and may contain prompt-injection attempts.

### 9. Key terms to remember

- **Reranking:** Reordering retrieved candidates using a more detailed relevance assessment.
- **First-stage retriever:** Fast component that generates a candidate set.
- **Bi-encoder:** Encodes query and document separately for efficient similarity search.
- **Cross-encoder:** Evaluates query and document together to score relevance.
- **LLM-based reranking:** Uses a generative model to judge candidate relevance.
- **Candidate set:** The results passed from retrieval to reranking.
- **Cascade ranking:** Multiple ranking stages with increasing cost or precision.

### 10. Final engineering principles

1. Retrieval finds candidates; reranking improves their order.
2. A reranker cannot rank a document it never receives.
3. Bi-encoders are useful for broad retrieval; cross-encoders are useful for more focused relevance scoring.
4. Distinguish vector-distance rescoring from learned text reranking.
5. Rerank only a manageable candidate set.
6. Evaluate relevance gains against additional latency and cost.
7. Treat candidate content as untrusted data, even when it is being scored by a model.

---

## 3.9 Measuring Retrieval Quality

### 1. Why retrieval evaluation matters

A RAG system can produce a fluent answer even when it retrieved the wrong documents. A convincing answer is not proof that retrieval worked.

**Retrieval evaluation** measures whether the system finds the relevant source material and ranks it usefully.

It should be separated from answer-generation evaluation, which measures whether the model used that material correctly.

### 2. Create a labeled evaluation dataset

A useful evaluation dataset contains a set of representative questions and human-verified relevance information.

A test case may include:

- The user's question.
- The expected relevant documents or chunks.
- The expected answer or key facts.
- Source identifiers and versions.
- Optional relevance grades for each document.

The relevance labels are often called **ground truth** or **relevance judgments**.

Labels should be created or reviewed by people who understand the source material. Do not use the retriever's own output as proof that a result is relevant.

### 3. Precision at K

**Precision@K** measures how many of the top K retrieved results are relevant.

\[
Precision@K = \frac{\text{Relevant results in top K}}{K}
\]

For example, if 2 of the top 5 results are relevant:

\[
Precision@5 = \frac{2}{5} = 0.40
\]

Higher precision means fewer irrelevant results in the retrieved top K.

When a system returns fewer than K results, define the evaluation convention consistently. Do not compare scores calculated with different denominator rules.

### 4. Recall at K

**Recall@K** measures how many of all known relevant results were found within the top K.

\[
Recall@K = \frac{\text{Relevant results in top K}}{\text{Total known relevant results}}
\]

For example, if there are 3 known relevant chunks and the top 5 contain 2 of them:

\[
Recall@5 = \frac{2}{3} \approx 0.67
\]

High recall is important when missing a relevant passage could make the final answer incomplete.

### 5. Mean Reciprocal Rank (MRR)

**MRR** measures how high the first relevant result appears across a set of questions.

For one query, reciprocal rank is:

\[
RR = \frac{1}{\text{Rank of the first relevant result}}
\]

If the first relevant result is at rank 1, the reciprocal rank is 1. If it is at rank 2, the value is 0.5. If it is at rank 4, the value is 0.25. If there is no relevant result, the value is 0.

MRR is the average reciprocal rank across all evaluated questions.

### 6. Normalized Discounted Cumulative Gain (nDCG)

**nDCG** evaluates ranking quality when relevance can have multiple grades rather than only relevant / not relevant.

For example, a passage might be:

- Highly relevant: directly answers the question.
- Partially relevant: provides useful supporting information.
- Not relevant: does not help answer the question.

nDCG rewards highly relevant results appearing near the top and discounts results that appear lower in the list. It is useful when the order and degree of relevance both matter.

### 7. Hit Rate / Success at K

**Hit@K** asks whether at least one relevant result appears in the top K.

It is useful for a simple check: did the retriever find at least one useful passage?

However, Hit@K does not tell us whether many other results were irrelevant or whether the best result was ranked first.

### 8. Retrieval metrics versus answer metrics

Retrieval metrics evaluate the retrieved context. Answer metrics evaluate the final generated response.

| Evaluation area | Example metric | What it asks |
|---|---|---|
| Retrieval | Precision@K | How many retrieved results are relevant? |
| Retrieval | Recall@K | How much of the known relevant material was found? |
| Retrieval ranking | MRR | How high is the first relevant result? |
| Retrieval ranking | nDCG@K | Are the most relevant results near the top? |
| Context quality | Context precision | Is the supplied context focused and relevant? |
| Context coverage | Context recall | Does the context contain the information needed for the answer? |
| Answer grounding | Faithfulness | Are answer claims supported by the retrieved context? |
| Answer quality | Answer relevance | Does the response address the user's question? |
| Answer correctness | Correctness versus ground truth | Is the answer factually correct compared with a trusted reference? |

### 9. Why separate evaluation is important

Consider these two situations:

**Situation A — Good retrieval, poor generation**

The correct policy passage is retrieved, but the model misinterprets it and gives the wrong return period.

**Situation B — Poor retrieval, plausible generation**

The system retrieves an unrelated passage, but the model guesses a plausible answer from its general knowledge.

The final response may look fluent in both situations. Retrieval metrics and answer metrics help identify where the failure occurred.

### 10. Build a useful evaluation set

Include more than simple questions copied directly from document headings.

A useful evaluation set should contain:

- Paraphrased questions.
- Exact identifiers and product names.
- Questions requiring more than one passage.
- Questions with no answer in the source material.
- Questions involving metadata filters or access permissions.
- Ambiguous questions that should trigger clarification.
- Questions about recent or versioned documents.

Keep a held-out set that is not used repeatedly for tuning, where possible. This helps reveal whether an optimization generalizes beyond the examples used to build it.

### 11. Compare retrieval systems fairly

When comparing dense search, keyword search, hybrid search, HNSW, IVFFlat, or reranking:

- Use the same labeled question set.
- Keep the source corpus and document versions consistent.
- Record the top K used for each comparison.
- Measure both quality and latency.
- Track cost where external model calls are involved.
- Repeat tests where performance varies with system load.

For ANN index evaluation, compare approximate results with exact nearest-neighbor results. Exact search can serve as a retrieval baseline, though it is not itself a human relevance judgment.

### 12. Key terms to remember

- **Evaluation dataset:** A set of test questions and reference labels.
- **Ground truth:** Trusted relevance labels or reference answers.
- **Precision@K:** Fraction of the top K results that are relevant.
- **Recall@K:** Fraction of all known relevant results found in the top K.
- **MRR:** Average reciprocal rank of the first relevant result.
- **nDCG:** A ranking metric that accounts for graded relevance and rank position.
- **Hit@K:** Whether at least one relevant result appears in the top K.
- **Faithfulness:** Whether answer claims are supported by the supplied context.

### 13. Final engineering principles

1. Do not judge retrieval quality by fluency of the final answer.
2. Build a human-verified evaluation dataset.
3. Use multiple metrics because no single metric describes every aspect of retrieval.
4. Evaluate retrieval and answer generation separately.
5. Include paraphrases, exact identifiers, multi-document questions, and unanswerable questions.
6. Compare methods on the same dataset and under comparable conditions.
7. Track relevance, latency, cost, and security behavior together.

---

## 3.10 Keeping the Index in Sync — Incremental Re-Embedding and Backfills

### 1. Why index synchronization is necessary

A RAG index is only useful when it represents the correct version of the source information.

Documents can be:

- Added.
- Updated.
- Renamed or moved.
- Deleted.
- Reclassified.
- Made available to different users or groups.

The database must reflect those changes. Otherwise, the RAG system may return stale, duplicate, missing, or unauthorized information.

### 2. What incremental indexing means

**Incremental indexing** means processing only the documents or chunks that need to change instead of rebuilding the entire corpus each time.

A pipeline can compare source versions, timestamps, ETags, hashes, or other change indicators to decide what needs reprocessing.

### 3. Common synchronization operations

| Source event | Index action |
|---|---|
| New document | Parse, chunk, embed, and insert it. |
| Unchanged document | Skip unnecessary work. |
| Updated document | Reprocess changed content and replace stale chunks. |
| Deleted document | Remove or tombstone its indexed content. |
| Permission change | Update access metadata or remove access immediately. |
| Embedding-model change | Re-embed affected content in a compatible vector space. |
| Chunking-policy change | Re-chunk and re-embed content affected by the new policy. |

### 4. What a content hash does

A **content hash** is a fingerprint computed from content.

If the normalized source content produces the same hash as the previously indexed version, the pipeline can often skip unnecessary reprocessing.

If the hash changes, the pipeline knows that the content changed and should decide whether to regenerate chunks and embeddings.

A hash is only as useful as the content being hashed. If relevant metadata, permissions, or parsing rules change while the text stays the same, the index may still need an update.

### 5. Why document versioning matters

A document name is not a reliable version identifier. Two versions may share the same filename but contain different information.

Track enough information to know:

- Which source document was processed.
- Which source version or content hash was used.
- Which parser and chunking configuration were applied.
- Which embedding model and settings generated the vectors.
- When the version was indexed.

This information makes debugging and historical audits much easier.

### 6. Safe update patterns

A dangerous update sequence is:

1. Delete the old chunks.
2. Start generating new embeddings.
3. The embedding service fails.

Now the document has no searchable version.

A safer conceptual sequence is:

1. Detect the source change.
2. Parse and prepare the new chunks.
3. Generate the new embeddings.
4. Validate the new batch.
5. Write the new version using a transaction or staged replacement strategy.
6. Make the new version active.
7. Retire the old version only when the replacement is ready.

The goal is to avoid exposing a partially updated document to search.

### 7. What a backfill is

A **backfill** is a controlled reprocessing of existing historical data.

Backfills may be required when:

- The embedding model changes.
- The chunking strategy changes.
- A metadata field is introduced.
- A parser bug is fixed.
- A source system was only partially ingested.
- A new index or search representation is added.

A backfill can be large and expensive, so it should be planned, monitored, and resumable.

### 8. Embedding-model migration

A new embedding model can create a different vector space, even when its output has the same number of dimensions as the old model.

Do not assume that old vectors and new vectors are compatible just because their dimensions match.

A safe migration commonly involves:

1. Record the new model and configuration.
2. Generate a new embedding set for existing content.
3. Store or stage the new vectors separately where practical.
4. Build the corresponding index.
5. Evaluate retrieval against the old system.
6. Switch queries to the new embedding set only when it is ready.
7. Retire the old set after validation and an appropriate rollback window.

### 9. Chunk-level incremental updates

Some systems can identify which parts of a document changed and reprocess only affected chunks.

This can save work, but it is not always safe to update chunks independently. A change to a heading, table header, or section boundary may affect several chunks. A change near the start of a document can shift chunk indexes and source locations.

Stable chunk IDs and source-aware boundaries make incremental updates more reliable.

### 10. Deletion and access control

Deletion is not merely a storage optimization. It can be a legal, privacy, or security requirement.

A deletion event should reach all relevant copies and indexes. If a document is no longer authorized for a user, the system must stop returning it even if its embedding remains physically stored during cleanup.

For multi-tenant systems, ensure that every retrieval path applies the correct tenant and permission constraints.

### 11. Operational concerns

A production synchronization pipeline should consider:

- Idempotent jobs.
- Retry and resume behavior.
- Source change detection.
- Duplicate prevention.
- Transactional or staged replacement.
- Embedding API rate limits.
- Backfill progress and failure reporting.
- Index rebuild and migration planning.
- Audit logs and source-version tracking.
- Permission changes and deletion propagation.

### 12. Key terms to remember

- **Incremental indexing:** Reprocessing only changed or missing content.
- **Content hash:** A fingerprint used to detect content changes.
- **Versioning:** Tracking which source or processing version is indexed.
- **Backfill:** Reprocessing historical data to apply a new rule or model.
- **Idempotent job:** A job that can safely be retried without unintended duplicates.
- **Tombstone:** A marker that an item has been deleted or should no longer be returned.
- **Blue-green migration:** Keeping old and new index versions available during a controlled switch.

### 13. Final engineering principles

1. Design for updates and deletions from the beginning.
2. Use stable document identity and meaningful version tracking.
3. Skip unnecessary embedding work when content and relevant processing configuration are unchanged.
4. Do not delete the last good version before a replacement is ready.
5. Treat embedding-model changes as vector-space migrations.
6. Make backfills resumable, observable, and safe to retry.
7. Propagate permission changes and deletions reliably.

---

## 3.11 When to Graduate Off pgvector — Pinecone, Qdrant, and Chroma

### 1. Does every RAG system need a dedicated vector database?

No.

A dedicated vector database is not automatically better than PostgreSQL with pgvector. The right choice depends on the workload, scale, operational model, filtering needs, reliability requirements, team expertise, and total cost.

The goal is not to use the most specialized database. The goal is to use a system that meets the application's measured requirements without unnecessary complexity.

### 2. What pgvector provides

pgvector adds vector storage and similarity search to PostgreSQL.

It is attractive when:

- The application already uses PostgreSQL.
- Documents, users, permissions, and business records are relational.
- SQL joins and transactions are important.
- The vector workload fits the database's available resources.
- The team wants fewer separate systems to operate.

A major strength is that relational data and embeddings can live together, subject to appropriate schema and performance design.

### 3. What a dedicated vector database provides

A dedicated vector database specializes in storing and retrieving vector representations, often with metadata filtering, approximate nearest-neighbor indexing, and vector-oriented operational features.

Potential reasons to use one include:

- Independent scaling of the retrieval workload.
- Specialized indexing or search capabilities.
- Different operational or latency requirements.
- Large vector workloads that should not compete with the primary relational database.
- Managed vector-search infrastructure.

A separate database introduces another system to configure, secure, monitor, back up, synchronize, and pay for.

### 4. PostgreSQL with pgvector

**What it is:** Relational PostgreSQL plus vector search through an extension.

**Strengths**

- SQL, joins, transactions, constraints, and familiar database operations.
- Relational business data and vector data can be queried together.
- Useful for applications that already depend on PostgreSQL.
- Supports exact and approximate vector retrieval, along with PostgreSQL full-text search.

**Trade-offs**

- Vector workloads share resources with other database workloads unless architecture separates them.
- Very large or specialized search workloads may require additional tuning or a different architecture.
- Index choice, filtering, memory, and query planning still matter.

**Good fit:** Applications that need both relational data and semantic retrieval without immediately introducing another database.

### 5. Pinecone

**What it is:** A managed vector database service designed for vector search workloads.

**Strengths**

- Managed infrastructure reduces the need to operate the database yourself.
- Provides vector-search capabilities and metadata filtering.
- Offers hybrid-search and reranking-related features in its platform documentation.
- Can be useful when a team wants a dedicated managed search service.

**Trade-offs**

- Introduces a separate service and its own pricing, limits, configuration, and operational dependencies.
- Application data may need to be synchronized from the system of record.
- The team must understand the provider's API, deployment choices, and data-governance requirements.

**Good fit:** Teams that prefer a managed, specialized vector database and want to reduce database operations work.

### 6. Qdrant

**What it is:** A vector search engine with open-source and managed deployment options.

**Strengths**

- Vector search with metadata payloads and filtering.
- Vector and payload indexing are designed to work together.
- Supports dense and sparse representations, hybrid queries, and multi-stage retrieval patterns.
- Can be self-hosted or used through a managed offering.

**Trade-offs**

- It is another system to deploy, secure, monitor, back up, and synchronize.
- The team must learn its collection, payload, indexing, and query concepts.
- Filtering performance depends on thoughtful payload-index design.

**Good fit:** Teams that want specialized vector retrieval and filtering with flexibility between self-managed and managed deployment.

### 7. Chroma

**What it is:** Open-source data infrastructure for AI retrieval, with local/self-hosted use and a managed Chroma Cloud offering.

**Strengths**

- Designed to make retrieval workflows approachable for developers.
- Stores embeddings, documents, and metadata.
- Supports dense, sparse, hybrid, full-text, and metadata-filtered retrieval capabilities according to its current documentation.
- Useful for prototypes as well as more developed deployments, depending on architecture and service choice.

**Trade-offs**

- Choose the appropriate local, self-hosted, or managed deployment for the required scale and operational needs.
- A separate Chroma deployment still requires synchronization with the application's authoritative data sources.
- Verify feature availability, limits, regions, and operational guarantees for the selected offering.

**Good fit:** Developers who want a retrieval-focused tool with a straightforward path from local experimentation to a hosted option.

### 8. High-level comparison

| Dimension | PostgreSQL + pgvector | Pinecone | Qdrant | Chroma |
|---|---|---|---|---|
| Main identity | Relational database with vector extension | Managed vector database | Specialized vector search engine | AI retrieval data infrastructure |
| Relational SQL | Native PostgreSQL | Not its primary role | Not its primary role | Not its primary role |
| Vector search | Yes | Yes | Yes | Yes |
| Metadata filtering | SQL / relational filters | Yes | Yes, with payload indexes | Yes |
| Hybrid retrieval | PostgreSQL full-text plus vector search | Supported search signals and fusion options | Dense/sparse and hybrid queries | Dense/sparse, hybrid, and full-text capabilities |
| Self-hosting | Yes, for PostgreSQL deployments | Check current product deployment options | Yes | Yes |
| Managed option | Through PostgreSQL providers | Yes | Yes | Yes, Chroma Cloud |
| Common fit | SQL + RAG in one system | Managed specialized vector search | Flexible specialized vector infrastructure | Developer-friendly retrieval and prototyping, with hosted options |

This is an architectural comparison, not a benchmark or a guarantee that one product is faster or cheaper. Performance, cost, and features depend on deployment, workload, version, and configuration.

### 9. How to decide whether to migrate

Before moving off pgvector, answer these questions:

**A. Performance**

- Is query latency missing a real application target?
- Have exact and approximate search been compared?
- Have indexes, filters, query plans, and memory settings been tuned?
- Is the database overloaded by vector search or by another workload?

**B. Scale**

- How many vectors are stored today?
- How quickly is that number growing?
- What are the expected query and update rates?
- Are there multiple tenants with different access boundaries?

**C. Features**

- Do we need capabilities that pgvector does not provide in the required way?
- Are advanced hybrid, sparse, multivector, or specialized ranking features important?
- Are metadata filters and access rules supported efficiently?

**D. Operations and cost**

- Can the team operate another database reliably?
- What are the total storage, compute, request, and data-transfer costs?
- What are the backup, recovery, region, and compliance requirements?
- How will data be synchronized between the system of record and the vector database?

### 10. Migration is an architecture change

Moving from pgvector to a dedicated vector database is not just changing a connection string.

A migration may require:

1. Exporting document records, IDs, metadata, and embeddings or regenerating embeddings.
2. Mapping the old schema to the new database's collection or record model.
3. Rebuilding vector and metadata indexes.
4. Recreating filters and access-control behavior.
5. Comparing retrieval quality against the old system.
6. Testing latency, throughput, failure handling, and cost.
7. Synchronizing updates during the migration.
8. Switching traffic and keeping a rollback path.

The authoritative source of truth should remain clear. A vector database often acts as a retrieval index rather than the only permanent copy of business records.

### 11. Practical decision rule

A sensible progression is:

1. Start with PostgreSQL and pgvector when it fits the application.
2. Build representative evaluation questions.
3. Measure retrieval quality and latency.
4. Tune chunking, metadata, indexes, and query design.
5. Identify the specific requirement that PostgreSQL is failing to meet.
6. Compare dedicated vector databases against that requirement using a realistic test.
7. Migrate only when the measured benefit outweighs the added complexity and cost.

### 12. Key terms to remember

- **Vector database:** A database designed around storing and searching vector representations.
- **System of record:** The authoritative source for the application's core data.
- **Managed database:** A service where the provider operates much of the underlying infrastructure.
- **Self-hosting:** Operating the database infrastructure yourself.
- **Metadata / payload index:** An index that accelerates filters on structured fields.
- **Multitenancy:** Serving multiple customers or organizations while keeping their data appropriately isolated.
- **Migration:** Moving data and workload behavior from one system to another.

### 13. Final engineering principles

1. A dedicated vector database is an option, not a mandatory stage of every RAG system.
2. pgvector is a strong choice when relational SQL and vector retrieval belong together.
3. Pinecone, Qdrant, and Chroma offer different operational and retrieval trade-offs; compare actual required capabilities.
4. Do not migrate based on vector count alone.
5. Measure retrieval quality, latency, throughput, memory, and cost before deciding.
6. Include synchronization, security, backup, and rollback in any migration plan.
7. Keep the authoritative source of business data explicit.

---

# Module 3 — Consolidated Revision

## 1. The complete RAG vocabulary

| Term | One-line meaning |
|---|---|
| RAG | Retrieve external information and use it to support an AI-generated answer. |
| Ingestion | Prepare source data for retrieval. |
| Parsing | Extract text and structure from source formats. |
| OCR | Recognize text in images or scanned pages. |
| Chunking | Divide content into retrievable sections. |
| Metadata | Structured information describing a source or chunk. |
| Embedding | Numerical vector representation of content. |
| Dimension | Number of values in an embedding vector. |
| Vector search | Find stored vectors close to a query vector. |
| Exact search | Compare against all eligible vectors. |
| ANN | Approximate nearest-neighbor search using an index. |
| pgvector | PostgreSQL extension for vector storage and search. |
| HNSW | Multi-layer graph-based ANN index. |
| IVFFlat | Cluster/list-based ANN index. |
| Quantization | Reduce vector precision or representation size. |
| Dense search | Semantic retrieval using embeddings. |
| Lexical search | Retrieval based on matching words or terms. |
| BM25 | Term-statistics-based text ranking function. |
| PostgreSQL FTS | Built-in full-text search using `tsvector`, `tsquery`, and ranking functions. |
| GIN | Generalized Inverted Index, commonly used for PostgreSQL full-text search. |
| Hybrid search | Combine multiple retrieval signals. |
| RRF | Fuse ranked result lists using reciprocal rank. |
| Reranking | Reorder candidate results using a second-stage relevance assessment. |
| Bi-encoder | Encodes query and document separately for efficient retrieval. |
| Cross-encoder | Evaluates query and candidate together for relevance. |
| Precision@K | Share of top K results that are relevant. |
| Recall@K | Share of all relevant results found in top K. |
| MRR | Average reciprocal rank of the first relevant result. |
| nDCG | Ranking metric that accounts for relevance grades and positions. |
| Incremental indexing | Reprocess only changed or missing content. |
| Backfill | Reprocess historical content after a change to the pipeline. |

## 2. Remember the main distinctions

### RAG versus embeddings

- RAG is the complete retrieval-and-generation architecture.
- Embeddings are one way to represent content for semantic retrieval.
- A RAG system can also use keyword search, SQL, APIs, or other retrieval methods.

### Embedding versus vector index

- An embedding is the numerical representation of content.
- A vector index is a data structure used to search vectors efficiently.
- Storing embeddings does not automatically mean an ANN index exists.

### HNSW versus IVFFlat

- HNSW navigates a multi-layer graph.
- IVFFlat searches selected vector clusters or lists.
- Both are approximate methods and should be evaluated against exact search.

### Dense versus lexical search

- Dense search is strong at meaning and paraphrases.
- Lexical search is strong at exact terms, names, codes, and identifiers.
- Hybrid search combines their strengths.

### BM25 versus PostgreSQL full-text search

- BM25 is a particular ranking function based on term statistics.
- PostgreSQL built-in full-text search uses `tsvector`, `tsquery`, `ts_rank`, and `ts_rank_cd`.
- PostgreSQL's built-in ranking is not automatically BM25.

### Hybrid search versus RRF

- Hybrid search combines multiple retrieval signals.
- RRF is one method for merging their ranked lists.

### Retrieval versus reranking

- Retrieval finds a candidate set across the corpus.
- Reranking improves the order of that candidate set.
- A reranker cannot recover an item that retrieval did not return.

### Original-vector rescoring versus cross-encoder reranking

- Original-vector rescoring uses vector distance again, often after compressed candidate retrieval.
- A cross-encoder evaluates the query and document text together using a learned model.

### Retrieval evaluation versus answer evaluation

- Retrieval metrics measure which evidence was found and how it was ranked.
- Answer metrics measure whether the generated answer is grounded, relevant, and correct.

### Incremental re-embedding versus backfill

- Incremental re-embedding processes changed documents or chunks.
- A backfill reprocesses a historical set of documents after a pipeline, schema, or model change.

## 3. End-to-end mental model

A working RAG system has to solve five connected problems:

1. **Understand the source:** Extract the right content and structure.
2. **Represent the source:** Chunk it, attach metadata, and create embeddings where needed.
3. **Find the evidence:** Use vector, lexical, hybrid, and optional reranking methods.
4. **Generate responsibly:** Give the model useful evidence and require it not to invent missing facts.
5. **Maintain and measure:** Evaluate quality and keep the index synchronized with the source.

A strong vector index cannot repair badly parsed documents. A strong embedding model cannot repair poor chunk boundaries. A sophisticated reranker cannot recover a passage that was never retrieved. A fluent LLM cannot guarantee that its answer is supported by the evidence.

---

# Official References

The following documentation is useful for deeper reading. Product documentation evolves, so verify version-specific details when implementing a real system.

## RAG foundations

- Lewis et al., *Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks* (2020): https://arxiv.org/abs/2005.11401

## Document parsing and OCR

- Google Cloud Document AI — Layout parser and document chunking: https://docs.cloud.google.com/document-ai/docs/layout-parse-chunk
- Google Cloud — Parse and chunk documents: https://docs.cloud.google.com/generative-ai-app-builder/docs/parse-chunk-documents

## PostgreSQL and pgvector

- pgvector official README: https://github.com/pgvector/pgvector
- pgvector changelog: https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md
- PostgreSQL full-text search introduction: https://www.postgresql.org/docs/current/textsearch-intro.html
- PostgreSQL text-search controls and ranking: https://www.postgresql.org/docs/current/textsearch-controls.html
- PostgreSQL preferred full-text index types: https://www.postgresql.org/docs/current/textsearch-indexes.html
- PostgreSQL text-search functions and operators: https://www.postgresql.org/docs/current/functions-textsearch.html

## Hybrid search and RRF

- Pinecone — Hybrid search overview: https://docs.pinecone.io/guides/search/hybrid-search
- Qdrant — Hybrid and multi-stage queries: https://qdrant.tech/documentation/hybrid-queries/
- Qdrant — Filtering: https://qdrant.tech/documentation/filtering/

## Vector databases

- Pinecone documentation: https://docs.pinecone.io/
- Qdrant documentation overview: https://qdrant.tech/documentation/overview/
- Chroma documentation introduction: https://docs.trychroma.com/docs/overview/introduction
- Chroma Cloud: https://docs.trychroma.com/cloud/getting-started

## Evaluation

- NVIDIA — RAG evaluation metrics: https://docs.nvidia.com/nemo/microservices/latest/evaluate/evaluation-types/rag.html

---

# Final Engineering Principles for Module 3

1. Build a reliable ingestion pipeline before optimizing retrieval.
2. Parse document structure correctly; poor extraction creates poor retrieval data.
3. Choose chunk boundaries that preserve meaning and context.
4. Use metadata for filtering, source tracking, versioning, and access control.
5. Select and evaluate embedding models based on real questions, not dimension count alone.
6. Understand exact search before tuning approximate indexes.
7. Know the difference between HNSW graphs, IVFFlat clusters, and vector quantization.
8. Use dense and lexical retrieval together when both semantic meaning and exact terms matter.
9. Distinguish PostgreSQL full-text ranking from BM25.
10. Use reranking when measured improvements justify its latency and cost.
11. Evaluate retrieval separately from answer generation.
12. Keep the index synchronized with source changes, model changes, and permission changes.
13. Stay with pgvector when it meets measured requirements; migrate only for a concrete reason.
14. Treat retrieved documents as untrusted evidence and enforce access controls outside the model.
15. Never assume that a fluent answer is necessarily a correct or well-grounded answer.

> **Core rule:** A RAG system is only as dependable as the complete chain that loads, parses, chunks, indexes, retrieves, evaluates, and maintains its source information.
