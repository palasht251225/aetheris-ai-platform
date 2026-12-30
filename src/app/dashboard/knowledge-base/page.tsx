"use client";

import React, { useState, useRef } from "react";
import Link from "next/link";
import {
  Database,
  Upload,
  FileText,
  Trash2,
  Search,
  Sparkles,
  RotateCcw,
  CheckCircle2,
  Layers,
  Cpu,
  MessageSquare,
  AlertCircle,
  BookOpen,
} from "lucide-react";
import Header from "@/components/Header";
import { useApp } from "@/context/AppContext";
import { RagDocument, RagSourceCitation } from "@/types";
import { formatDate } from "@/lib/utils";

const SAMPLE_QUESTIONS = [
  "How does Aetheris isolate server and client Cloudinary SDKs?",
  "What upgrades are planned in the v2.0 HLD architecture?",
  "What is Palash Tripathi's Plant Disease Recognition accuracy?",
  "How does f_auto and q_auto optimize media bandwidth?",
];

export default function KnowledgeBasePage() {
  const {
    ragDocuments,
    ragChunks,
    addRagDocument,
    deleteRagDocument,
    resetRagKnowledgeBase,
    subscription,
    spendCredits,
    customApiKey,
  } = useApp();

  // Ingestion form state
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [chunkSize, setChunkSize] = useState(520);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestNotice, setIngestNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [previewDoc, setPreviewDoc] = useState<RagDocument | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Query state
  const [query, setQuery] = useState("");
  const [topK, setTopK] = useState(3);
  const [isQuerying, setIsQuerying] = useState(false);
  const [ragAnswer, setRagAnswer] = useState<string | null>(null);
  const [ragSources, setRagSources] = useState<RagSourceCitation[]>([]);
  const [retrievalMeta, setRetrievalMeta] = useState<{
    mode: string;
    model: string;
    searched: number;
    simulated: boolean;
  } | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  const geminiDocCount = ragDocuments.filter((d) => d.embeddingMode === "gemini").length;
  const activeModeLabel = geminiDocCount > 0 ? "Gemini Dense + Hybrid" : "Hybrid Local Vectors";

  const handleIngestPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || isIngesting) return;

    setIsIngesting(true);
    setIngestNotice(null);
    try {
      const res = await fetch("/api/rag/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          sourceType: "paste",
          chunkSize,
          overlap: Math.round(chunkSize * 0.16),
          customApiKey: customApiKey || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ingestion failed");

      addRagDocument(data.document, data.chunks);
      setTitle("");
      setContent("");
      setIngestNotice({ type: "ok", text: data.message });
    } catch (err: any) {
      setIngestNotice({ type: "err", text: err.message || "Could not ingest document" });
    } finally {
      setIsIngesting(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!file) return;
    setIsIngesting(true);
    setIngestNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("title", file.name.replace(/\.(txt|md|markdown|json|csv|log)$/i, ""));
      formData.append("chunkSize", String(chunkSize));
      formData.append("overlap", String(Math.round(chunkSize * 0.16)));
      if (customApiKey) formData.append("customApiKey", customApiKey);

      const res = await fetch("/api/rag/ingest", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "File ingestion failed");

      addRagDocument(data.document, data.chunks);
      setIngestNotice({ type: "ok", text: data.message });
    } catch (err: any) {
      setIngestNotice({ type: "err", text: err.message || "File upload failed" });
    } finally {
      setIsIngesting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRunQuery = async (customQuery?: string) => {
    const q = (customQuery ?? query).trim();
    if (!q || isQuerying) return;

    if (subscription.creditsRemaining < 2) {
      setQueryError("You need at least 2 credits to run a grounded RAG query.");
      return;
    }

    setQuery(q);
    setIsQuerying(true);
    setQueryError(null);
    try {
      const res = await fetch("/api/rag/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          chunks: ragChunks,
          topK,
          customApiKey: customApiKey || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "RAG query failed");

      spendCredits(2);
      setRagAnswer(data.answer);
      setRagSources(data.sources || []);
      setRetrievalMeta({
        mode: data.retrievalMode,
        model: data.model,
        searched: data.searchedChunks,
        simulated: data.simulated,
      });
    } catch (err: any) {
      setQueryError(err.message || "Failed to execute retrieval query");
    } finally {
      setIsQuerying(false);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <Header
        title="RAG Knowledge Base"
        description="Index custom notes or Markdown files into searchable vector chunks for grounded, citation-backed answers."
        actionText="Open RAG Copilot"
        actionHref="/dashboard/chat"
        actionIcon={<MessageSquare className="h-4 w-4" />}
      />

      {/* Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] text-zinc-400 font-medium">Indexed Documents</p>
            <p className="text-2xl font-extrabold text-white mt-0.5">{ragDocuments.length}</p>
          </div>
          <div className="h-9 w-9 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center">
            <BookOpen className="h-4 w-4" />
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] text-zinc-400 font-medium">Vector Chunks</p>
            <p className="text-2xl font-extrabold text-white mt-0.5">{ragChunks.length}</p>
          </div>
          <div className="h-9 w-9 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <Layers className="h-4 w-4" />
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] text-zinc-400 font-medium">Retrieval Engine</p>
            <p className="text-sm font-bold text-white mt-1">{activeModeLabel}</p>
            <p className="text-[10px] text-zinc-500">Cosine similarity + lexical rerank</p>
          </div>
          <div className="h-9 w-9 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
            <Cpu className="h-4 w-4" />
          </div>
        </div>
      </div>

      {/* Main Two-Column Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Ingest & Document List */}
        <div className="lg:col-span-5 space-y-5">
          {/* Upload / Paste Form */}
          <form
            onSubmit={handleIngestPaste}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Database className="h-4 w-4 text-blue-400" />
                Ingest Document
              </h3>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isIngesting}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-blue-500 hover:text-white flex items-center gap-1.5 transition-colors"
              >
                <Upload className="h-3 w-3 text-blue-400" />
                Upload .md / .txt
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.markdown,.json,.csv,.log,text/plain,text/markdown"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileUpload(f);
                }}
              />
            </div>

            <div className="space-y-3">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Document title (e.g., Product FAQ or API Spec)"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
              />
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={5}
                placeholder="Paste markdown notes, documentation, or research text here (min 20 chars)..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none resize-none leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                <span>Chunk size:</span>
                <select
                  value={chunkSize}
                  onChange={(e) => setChunkSize(Number(e.target.value))}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
                >
                  <option value={320}>320 chars (precise)</option>
                  <option value={520}>520 chars (balanced)</option>
                  <option value={800}>800 chars (broad)</option>
                </select>
              </label>

              <button
                type="submit"
                disabled={isIngesting || !title.trim() || content.trim().length < 20}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors flex items-center gap-1.5"
              >
                {isIngesting ? (
                  <>
                    <Sparkles className="h-3.5 w-3.5 animate-spin" />
                    Indexing...
                  </>
                ) : (
                  <>
                    <Layers className="h-3.5 w-3.5" />
                    Chunk &amp; Index
                  </>
                )}
              </button>
            </div>

            {ingestNotice && (
              <div
                className={`rounded-xl px-3 py-2 text-[11px] flex items-center gap-2 border ${
                  ingestNotice.type === "ok"
                    ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-300"
                    : "bg-rose-500/10 border-rose-500/20 text-rose-300"
                }`}
              >
                {ingestNotice.type === "ok" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{ingestNotice.text}</span>
              </div>
            )}
          </form>

          {/* Indexed Documents List */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Indexed Sources ({ragDocuments.length})
              </h3>
              <button
                type="button"
                onClick={resetRagKnowledgeBase}
                className="text-[11px] text-zinc-400 hover:text-white flex items-center gap-1"
                title="Restore default seed documents"
              >
                <RotateCcw className="h-3 w-3" /> Reset seed
              </button>
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {ragDocuments.map((doc) => (
                <div
                  key={doc.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 flex items-start justify-between gap-3 hover:border-zinc-700 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(doc)}
                    className="text-left space-y-1 flex-1 min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      <FileText className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                      <p className="text-xs font-semibold text-white truncate">{doc.title}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-zinc-500">
                      <span className="rounded bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 uppercase font-mono">
                        {doc.sourceType}
                      </span>
                      <span>{doc.chunkCount} chunks</span>
                      <span>· {doc.embeddingMode}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => deleteRagDocument(doc.id)}
                    className="text-zinc-500 hover:text-rose-400 p-1 transition-colors"
                    title="Delete document and its chunks"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {ragDocuments.length === 0 && (
                <p className="text-xs text-zinc-500 text-center py-6">
                  No documents indexed yet. Paste text above or click Reset seed.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Right: Retrieval Playground & Citations Inspector */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Search className="h-4 w-4 text-emerald-400" />
                Grounded RAG Query &amp; Retrieval Inspector
              </h3>
              <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                <span>Top-K:</span>
                <select
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
                >
                  <option value={2}>2 chunks</option>
                  <option value={3}>3 chunks</option>
                  <option value={5}>5 chunks</option>
                </select>
              </label>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunQuery();
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask a question grounded in your indexed documents..."
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isQuerying || !query.trim() || ragChunks.length === 0}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5"
              >
                {isQuerying ? (
                  <>
                    <Sparkles className="h-3.5 w-3.5 animate-spin" />
                    Retrieving...
                  </>
                ) : (
                  <>
                    <Search className="h-3.5 w-3.5" />
                    Query (2 cr)
                  </>
                )}
              </button>
            </form>

            {/* Sample prompts */}
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_QUESTIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => handleRunQuery(sample)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white hover:border-zinc-700 transition-colors"
                >
                  {sample}
                </button>
              ))}
            </div>

            {queryError && (
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{queryError}</span>
              </div>
            )}

            {/* Answer Panel */}
            {ragAnswer ? (
              <div className="space-y-4 pt-2">
                <div className="rounded-xl border border-emerald-500/20 bg-zinc-950 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span className="font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Synthesized Answer
                    </span>
                    {retrievalMeta && (
                      <span className="text-zinc-500 font-mono">
                        {retrievalMeta.mode} · {retrievalMeta.searched} chunks scanned ·{" "}
                        {retrievalMeta.model}
                      </span>
                    )}
                  </div>
                  <div className="whitespace-pre-wrap text-xs sm:text-sm text-zinc-200 leading-relaxed">
                    {ragAnswer}
                  </div>
                </div>

                {/* Retrieved Chunks Breakdown */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Retrieved Source Chunks ({ragSources.length})
                  </h4>
                  {ragSources.map((src, idx) => (
                    <div
                      key={src.chunkId}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="rounded-md bg-blue-500/20 text-blue-300 px-2 py-0.5 text-[10px] font-bold shrink-0">
                            Source {idx + 1}
                          </span>
                          <span className="text-xs font-semibold text-white truncate">
                            {src.documentTitle}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-emerald-400 shrink-0">
                          {Math.round(src.score * 100)}% match
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${Math.min(100, Math.round(src.score * 100))}%` }}
                        />
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed">{src.excerpt}</p>
                    </div>
                  ))}
                  {ragSources.length === 0 && (
                    <p className="text-xs text-zinc-500">
                      No chunks cleared the relevance threshold for this query.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 p-10 text-center space-y-2">
                <Database className="h-7 w-7 text-zinc-600 mx-auto" />
                <p className="text-xs text-zinc-400 font-medium">
                  Run a query to inspect vector retrieval scores and inline citations.
                </p>
                <p className="text-[11px] text-zinc-600">
                  Tip: Your indexed documents also power{" "}
                  <Link href="/dashboard/chat" className="text-blue-400 hover:underline">
                    Aetheris Copilot
                  </Link>{" "}
                  whenever RAG mode is toggled on.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 max-h-[85vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">{previewDoc.title}</h3>
                <p className="text-[11px] text-zinc-500">
                  {previewDoc.chunkCount} chunks · {previewDoc.embeddingMode} ·{" "}
                  {formatDate(previewDoc.createdAt)}
                </p>
              </div>
              <button
                onClick={() => setPreviewDoc(null)}
                className="text-zinc-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto whitespace-pre-wrap text-xs sm:text-sm text-zinc-200 bg-zinc-950 p-4 rounded-xl border border-zinc-800 leading-relaxed">
              {previewDoc.content}
            </div>
            <div className="flex justify-end border-t border-zinc-800 pt-3">
              <button
                onClick={() => setPreviewDoc(null)}
                className="rounded-xl border border-zinc-800 px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
