import { GoogleGenerativeAI } from "@google/generative-ai";
import { RagChunk, RagDocument, RagSourceCitation } from "@/types";
import { CREATOR_INFO } from "@/data/creator";
import { getGeminiApiKey } from "@/lib/gemini";

const LOCAL_EMBEDDING_DIM = 256;
const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "shall",
  "should", "can", "could", "may", "might", "must", "to", "of", "in",
  "for", "on", "with", "at", "by", "from", "as", "into", "through",
  "during", "before", "after", "above", "below", "between", "and",
  "but", "or", "nor", "so", "yet", "both", "either", "neither", "not",
  "only", "this", "that", "these", "those", "it", "its", "my", "your",
  "his", "her", "our", "their", "what", "which", "who", "whom", "how",
  "why", "when", "where", "tell", "me", "about", "explain", "please",
  "give", "show", "using", "used", "use", "also", "very", "just",
]);

/**
 * Normalize and tokenize text for lexical + hashed semantic matching.
 */
export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length > 1 && !STOP_WORDS.has(tok));
}

/**
 * Simple deterministic 32-bit FNV-1a hash for feature hashing.
 */
function hashToken(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Zero-dependency 256-dim signed feature-hashed embedding vector (L2 normalized).
 * Captures unigrams, word bigrams, and character trigrams for resilient local RAG
 * when no external embedding API key is configured.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Array<number>(LOCAL_EMBEDDING_DIM).fill(0);
  const tokens = tokenizeText(text);

  if (tokens.length === 0) return vec;

  const addFeature = (feat: string, weight: number) => {
    const idx = hashToken(feat, 2166136261) % LOCAL_EMBEDDING_DIM;
    const sign = (hashToken(feat, 16777619) & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    // Unigram (strongest semantic anchor)
    addFeature(`u:${tok}`, 2.0);
    // Light stem prefix for morphological matching (e.g., transform/transformations)
    if (tok.length >= 5) {
      addFeature(`s:${tok.slice(0, 5)}`, 1.0);
    }
    // Word bigram
    if (i < tokens.length - 1) {
      addFeature(`b:${tok}_${tokens[i + 1]}`, 1.25);
    }
    // Character trigrams for typo/abbreviation resilience
    if (tok.length >= 4) {
      for (let j = 0; j <= Math.min(tok.length - 3, 6); j++) {
        addFeature(`c:${tok.slice(j, j + 3)}`, 0.25);
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] = Number((vec[i] / norm).toFixed(5));
  }
  return vec;
}

/**
 * Compute cosine similarity between two equal-length vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a?.length || !b?.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Recursive paragraph -> sentence -> sliding-window text chunker.
 */
export function chunkText(
  rawText: string,
  options?: { chunkSize?: number; overlap?: number }
): string[] {
  const chunkSize = Math.max(120, Math.min(2000, options?.chunkSize ?? 520));
  const overlap = Math.max(0, Math.min(Math.floor(chunkSize / 2), options?.overlap ?? 90));
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = "";

  const flushBuffer = () => {
    const trimmed = buffer.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const para of paragraphs) {
    if (para.length > chunkSize) {
      // Split oversized paragraph into sentences first
      const sentences = para.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [para];
      for (const sent of sentences) {
        const s = sent.trim();
        if (!s) continue;
        if (buffer.length + s.length + 1 <= chunkSize) {
          buffer = buffer ? `${buffer} ${s}` : s;
        } else {
          flushBuffer();
          if (s.length > chunkSize) {
            // Hard sliding window for unusually long unbroken text
            let start = 0;
            while (start < s.length) {
              const slice = s.slice(start, start + chunkSize).trim();
              if (slice) chunks.push(slice);
              if (start + chunkSize >= s.length) break;
              start += chunkSize - overlap;
            }
            buffer = "";
          } else {
            const tail = overlap > 0 && buffer.length > overlap ? buffer.slice(-overlap).trim() : "";
            buffer = tail ? `${tail} ${s}` : s;
          }
        }
      }
    } else if (buffer.length + para.length + 2 <= chunkSize) {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    } else {
      flushBuffer();
      const tail = overlap > 0 && buffer.length > overlap ? buffer.slice(-overlap).trim() : "";
      buffer = tail ? `${tail}\n\n${para}` : para;
    }
  }

  flushBuffer();
  return chunks;
}

/**
 * Generate a semantic embedding via Gemini (`gemini-embedding-001`) if an API key
 * is configured, otherwise fall back gracefully to local 256-dim hashed embeddings.
 */
export async function generateEmbedding(
  text: string,
  customApiKey?: string
): Promise<{ embedding: number[]; mode: "gemini" | "hybrid-local" }> {
  const apiKey = getGeminiApiKey(customApiKey);
  if (apiKey) {
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({ model: "gemini-embedding-001" });
      const result = await model.embedContent(text);
      const values = result.embedding?.values;
      if (Array.isArray(values) && values.length > 0) {
        return { embedding: values, mode: "gemini" };
      }
    } catch (err: any) {
      console.warn("Gemini embedding failed, falling back to local hybrid vector:", err?.message);
    }
  }
  return { embedding: computeLocalEmbedding(text), mode: "hybrid-local" };
}

/**
 * Compute lexical overlap ratio (query terms present in chunk) for hybrid reranking.
 */
function lexicalBoost(queryTokens: string[], chunkTextStr: string): number {
  if (queryTokens.length === 0) return 0;
  const lower = chunkTextStr.toLowerCase();
  const chunkTokenSet = new Set(tokenizeText(chunkTextStr));
  let hits = 0;
  for (const qt of queryTokens) {
    if (chunkTokenSet.has(qt) || lower.includes(qt)) {
      hits += 1;
    }
  }
  return hits / queryTokens.length;
}

/**
 * Retrieve top-K relevant chunks using hybrid dense/local cosine similarity + lexical boost.
 */
export async function retrieveRelevantChunks(params: {
  query: string;
  chunks: RagChunk[];
  topK?: number;
  customApiKey?: string;
}): Promise<{ citations: RagSourceCitation[]; retrievalMode: "gemini" | "hybrid-local" }> {
  const { query, chunks, topK = 4, customApiKey } = params;
  if (!query.trim() || !chunks.length) {
    return { citations: [], retrievalMode: "hybrid-local" };
  }

  const hasGeminiChunks = chunks.some((c) => c.embeddingMode === "gemini");
  const queryTokens = tokenizeText(query);
  let queryGeminiVec: number[] | null = null;
  let retrievalMode: "gemini" | "hybrid-local" = "hybrid-local";

  if (hasGeminiChunks && getGeminiApiKey(customApiKey)) {
    const emb = await generateEmbedding(query, customApiKey);
    if (emb.mode === "gemini") {
      queryGeminiVec = emb.embedding;
      retrievalMode = "gemini";
    }
  }

  const queryLocalVec = computeLocalEmbedding(query);

  const scored = chunks.map((chunk) => {
    let vectorScore = 0;
    let chunkMode: "gemini" | "hybrid-local" = "hybrid-local";

    if (
      queryGeminiVec &&
      chunk.embeddingMode === "gemini" &&
      chunk.embedding.length === queryGeminiVec.length
    ) {
      vectorScore = cosineSimilarity(queryGeminiVec, chunk.embedding);
      chunkMode = "gemini";
    } else {
      const targetVec =
        chunk.embeddingMode === "hybrid-local" && chunk.embedding.length === LOCAL_EMBEDDING_DIM
          ? chunk.embedding
          : computeLocalEmbedding(chunk.text);
      vectorScore = cosineSimilarity(queryLocalVec, targetVec);
    }

    const lexScore = lexicalBoost(queryTokens, `${chunk.documentTitle} ${chunk.text}`);
    const titleMatch = lexicalBoost(queryTokens, chunk.documentTitle);

    // Hybrid score weighting
    const combined =
      chunkMode === "gemini"
        ? 0.72 * Math.max(0, vectorScore) + 0.2 * lexScore + 0.08 * titleMatch
        : 0.5 * Math.max(0, vectorScore) + 0.4 * lexScore + 0.1 * titleMatch;

    return {
      chunk,
      score: Number(Math.min(0.99, Math.max(0, combined)).toFixed(3)),
      mode: chunkMode,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const top = scored
    .filter((item) => item.score > 0.04)
    .slice(0, topK)
    .map((item) => ({
      chunkId: item.chunk.id,
      documentId: item.chunk.documentId,
      documentTitle: item.chunk.documentTitle,
      excerpt: item.chunk.text.length > 260 ? item.chunk.text.slice(0, 260) + "..." : item.chunk.text,
      score: item.score,
      mode: item.mode,
    }));

  return { citations: top, retrievalMode };
}

/**
 * Construct a strictly grounded RAG prompt instructing the LLM to cite [Source N].
 */
export function buildRagSystemContext(citations: RagSourceCitation[]): string {
  if (!citations.length) {
    return "No matching documents were retrieved from the Knowledge Base. Answer clearly and note that no indexed source matched.";
  }

  const formatted = citations
    .map(
      (c, i) =>
        `[Source ${i + 1}: ${c.documentTitle} (relevance: ${Math.round(c.score * 100)}%)]\n${c.excerpt}`
    )
    .join("\n\n");

  return `You are answering using Retrieval-Augmented Generation (RAG). Ground your answer in the retrieved context below and cite sources inline using [Source 1], [Source 2], etc. If the answer is not supported by the context, explicitly say so instead of fabricating facts.\n\nRetrieved Knowledge Base Context:\n${formatted}`;
}

/**
 * Produce a grounded extractive + structured answer when Gemini API key is unconfigured
 * (so RAG retrieval demos are genuinely grounded in the user's uploaded documents!).
 */
export function synthesizeGroundedFallback(query: string, citations: RagSourceCitation[]): string {
  if (!citations.length) {
    return `No strongly matching passages were found in your Knowledge Base for **"${query}"**.\n\nTry adding a relevant document in the **Knowledge Base (RAG)** tab or phrasing your question with keywords from your indexed notes.`;
  }

  const queryTokens = tokenizeText(query);
  const bulletLines = citations.map((c, idx) => {
    const sentences = c.excerpt.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [c.excerpt];
    // Pick the single sentence with highest lexical overlap with the query
    let bestSentence = sentences[0].trim();
    let bestHits = -1;
    for (const s of sentences) {
      const hits = lexicalBoost(queryTokens, s);
      if (hits > bestHits) {
        bestHits = hits;
        bestSentence = s.trim();
      }
    }
    return `- ${bestSentence} **[Source ${idx + 1}]** *(${c.documentTitle} · ${Math.round(c.score * 100)}% match)*`;
  });

  return `Based on your indexed Knowledge Base documents, here is what I found for **"${query}"**:\n\n${bulletLines.join(
    "\n"
  )}\n\n*Tip: Configure a live \`GEMINI_API_KEY\` in Settings or \`.env.local\` to upgrade this grounded synthesis from local extractive RAG to full Gemini 1.5 Flash generation + \`gemini-embedding-001\` dense vectors.*`;
}

/**
 * Build a complete RagDocument + embedded RagChunks synchronously using local hybrid vectors.
 */
export function buildLocalRagDocument(params: {
  id: string;
  title: string;
  content: string;
  sourceType: "paste" | "file" | "preset";
  chunkSize?: number;
  overlap?: number;
}): { document: RagDocument; chunks: RagChunk[] } {
  const pieces = chunkText(params.content, {
    chunkSize: params.chunkSize,
    overlap: params.overlap,
  });

  const chunks: RagChunk[] = pieces.map((text, index) => ({
    id: `${params.id}-chunk-${index}`,
    documentId: params.id,
    documentTitle: params.title,
    index,
    text,
    charCount: text.length,
    embedding: computeLocalEmbedding(text),
    embeddingMode: "hybrid-local",
  }));

  const document: RagDocument = {
    id: params.id,
    title: params.title,
    sourceType: params.sourceType,
    content: params.content,
    chunkCount: chunks.length,
    embeddingMode: "hybrid-local",
    createdAt: new Date().toISOString(),
  };

  return { document, chunks };
}

/**
 * Pre-seeded Knowledge Base documents so RAG works out-of-the-box on first load.
 */
const PRESET_RAW_DOCS: { id: string; title: string; content: string }[] = [
  {
    id: "preset-aetheris-hld",
    title: "Aetheris Architecture & HLD Overview",
    content: `Aetheris is a full-stack AI-powered SaaS platform built with Next.js 14 App Router, React 18, TypeScript, Node.js serverless route handlers, Google Gemini 1.5 Flash, and Cloudinary Edge Media CDN.

Its serverless BFF (Backend-for-Frontend) layer exposes route handlers for /api/generate, /api/chat, /api/vision, /api/cloudinary/upload, /api/cloudinary/transform, /api/rag/ingest, and /api/rag/query. Keeping server SDKs inside Node.js route handlers prevents GEMINI_API_KEY and CLOUDINARY_API_SECRET from ever leaking to browser bundles.

In the v1.0 MVP, user history, subscriptions, and RAG documents persist client-side in localStorage for instant zero-config deployment. For production scale (v2.0), the target architecture upgrades to Clerk/Auth.js authentication, a PostgreSQL database with an append-only atomic credit_ledger table, Upstash Redis sliding-window rate limiting and prompt caching, pgvector dense embeddings, and Server-Sent Events (SSE) token streaming.`,
  },
  {
    id: "preset-cloudinary-edge",
    title: "Cloudinary Edge Media Optimization Guide",
    content: `Aetheris offloads all heavy image processing from serverless Node.js CPUs directly to Cloudinary's global edge CDN using pure URL transformations in src/lib/cloudinary-url.ts.

Key transformation parameters include f_auto (automatic format selection delivering AVIF or WebP to modern browsers, reducing payloads by 40 to 70 percent), q_auto (perceptual quality compression), g_auto (AI saliency-based cropping), g_face (face-aware centering for portraits), and e_background_removal for instant AI subject cutouts.

Because the Cloudinary Node.js SDK depends on Node internals like fs and http, Aetheris enforces strict module isolation: cloudinary-server.ts handles authenticated upload streams inside server API routes only, while cloudinary-url.ts is a zero-dependency pure URL builder safe in both React client components and server handlers.`,
  },
  {
    id: "preset-creator-profile",
    title: `${CREATOR_INFO.name} — Engineering Profile & Projects`,
    content: `${CREATOR_INFO.name} is a ${CREATOR_INFO.role} pursuing ${CREATOR_INFO.education[0].degree} at ${CREATOR_INFO.education[0].institution} (${CREATOR_INFO.education[0].period}). ${CREATOR_INFO.bio}

Featured projects by ${CREATOR_INFO.name}:
${CREATOR_INFO.projects
  .map((p) => `${p.title} (${p.category}): ${p.objective} Key results: ${p.results.join(" ")} Technologies: ${p.tags.join(", ")}.`)
  .join("\n\n")}

Core technical skills include AI/ML (${CREATOR_INFO.skills.ai_ml.join(", ")}), Full-Stack & Cloud (${CREATOR_INFO.skills.fullstack_cloud.join(", ")}), and programming languages (${CREATOR_INFO.skills.languages.join(", ")}).`,
  },
];

export function getDefaultRagSeed(): { documents: RagDocument[]; chunks: RagChunk[] } {
  const documents: RagDocument[] = [];
  const chunks: RagChunk[] = [];
  for (const raw of PRESET_RAW_DOCS) {
    const built = buildLocalRagDocument({
      id: raw.id,
      title: raw.title,
      content: raw.content,
      sourceType: "preset",
      chunkSize: 520,
      overlap: 80,
    });
    documents.push(built.document);
    chunks.push(...built.chunks);
  }
  return { documents, chunks };
}
