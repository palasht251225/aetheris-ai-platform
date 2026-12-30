import { NextRequest, NextResponse } from "next/server";
import { chunkText, generateEmbedding } from "@/lib/rag";
import { RagChunk, RagDocument } from "@/types";

const MAX_CONTENT_LENGTH = 100_000; // 100k chars safety guard for serverless
const MAX_CHUNKS_PER_DOC = 60;

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let title = "";
    let content = "";
    let sourceType: "paste" | "file" | "preset" = "paste";
    let customApiKey: string | undefined;
    let chunkSize = 520;
    let overlap = 90;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
      }
      const allowedExt = /\.(txt|md|markdown|json|csv|log)$/i;
      if (!allowedExt.test(file.name) && !file.type.startsWith("text/")) {
        return NextResponse.json(
          { error: "Only plain text files (.txt, .md, .json, .csv) are supported." },
          { status: 400 }
        );
      }
      title = (formData.get("title") as string)?.trim() || file.name;
      content = await file.text();
      sourceType = "file";
      customApiKey = (formData.get("customApiKey") as string) || undefined;
      if (formData.get("chunkSize")) chunkSize = Number(formData.get("chunkSize")) || 520;
      if (formData.get("overlap")) overlap = Number(formData.get("overlap")) || 90;
    } else {
      const body = await req.json();
      title = (body.title || "").trim();
      content = typeof body.content === "string" ? body.content : "";
      sourceType = body.sourceType === "file" ? "file" : "paste";
      customApiKey = body.customApiKey || undefined;
      if (body.chunkSize) chunkSize = Number(body.chunkSize) || 520;
      if (body.overlap !== undefined) overlap = Number(body.overlap);
    }

    if (!title) {
      return NextResponse.json({ error: "Document title is required" }, { status: 400 });
    }
    if (!content.trim() || content.trim().length < 20) {
      return NextResponse.json(
        { error: "Document content must be at least 20 characters" },
        { status: 400 }
      );
    }

    const boundedContent = content.slice(0, MAX_CONTENT_LENGTH);
    const pieces = chunkText(boundedContent, { chunkSize, overlap }).slice(0, MAX_CHUNKS_PER_DOC);

    if (pieces.length === 0) {
      return NextResponse.json(
        { error: "Could not extract any valid text chunks from the document" },
        { status: 400 }
      );
    }

    const docId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    // Embed chunks in parallel batches of 5 to respect rate limits
    const chunks: RagChunk[] = [];
    let activeMode: "gemini" | "hybrid-local" = "hybrid-local";

    for (let i = 0; i < pieces.length; i += 5) {
      const batch = pieces.slice(i, i + 5);
      const results = await Promise.all(
        batch.map(async (text, batchIdx) => {
          const emb = await generateEmbedding(text, customApiKey);
          return {
            id: `${docId}-chunk-${i + batchIdx}`,
            documentId: docId,
            documentTitle: title,
            index: i + batchIdx,
            text,
            charCount: text.length,
            embedding: emb.embedding,
            embeddingMode: emb.mode,
          } satisfies RagChunk;
        })
      );
      if (results.some((r) => r.embeddingMode === "gemini")) {
        activeMode = "gemini";
      }
      chunks.push(...results);
    }

    const document: RagDocument = {
      id: docId,
      title,
      sourceType,
      content: boundedContent,
      chunkCount: chunks.length,
      embeddingMode: activeMode,
      createdAt: new Date().toISOString(),
    };

    return NextResponse.json({
      success: true,
      document,
      chunks,
      embeddingMode: activeMode,
      message: `Indexed "${title}" into ${chunks.length} searchable chunks (${activeMode}).`,
    });
  } catch (error: any) {
    console.error("API /api/rag/ingest error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to ingest RAG document" },
      { status: 500 }
    );
  }
}
