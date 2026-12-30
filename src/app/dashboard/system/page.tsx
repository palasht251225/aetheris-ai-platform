"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Activity,
  ShieldCheck,
  Database,
  Zap,
  Server,
  Lock,
  RefreshCw,
  Play,
  CheckCircle2,
  Clock,
  AlertCircle,
  UserCheck,
  LogOut,
  Layers,
} from "lucide-react";
import Header from "@/components/Header";

interface SubsystemStatus {
  mode: string;
  configured: boolean;
  detail: string;
}

interface HealthData {
  status: string;
  timestamp: string;
  subsystems: Record<string, SubsystemStatus>;
  cache: { hits: number; misses: number; hitRatePct: number; entries: number; backend: string };
  telemetry: {
    totalRecorded: number;
    errorCount: number;
    errorRatePct: number;
    latencyMs: { p50: number; p95: number; avg: number };
    recentLogs: any[];
  };
}

const SUBSYSTEM_LABELS: Record<string, string> = {
  database: "PostgreSQL + pgvector",
  redis: "Rate Limit & Prompt Cache",
  gemini: "Gemini LLM & Embeddings",
  cloudinary: "Cloudinary Signed Uploads",
  auth: "Auth & Session Cookies",
  billingWebhook: "Stripe Webhook & Ledger",
  encryption: "AES-256-GCM & SSRF Guard",
  observability: "Telemetry & Request Tracing",
};

export default function SystemConsolePage() {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [session, setSession] = useState<any>(null);
  const [ledger, setLedger] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Auth form state
  const [authMode, setAuthMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Job trigger state
  const [jobMsg, setJobMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [hRes, sRes, cRes, jRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/auth/session"),
        fetch("/api/user/credits"),
        fetch("/api/jobs"),
      ]);
      if (hRes.ok) setHealth(await hRes.json());
      if (sRes.ok) setSession(await sRes.json());
      if (cRes.ok) {
        const cData = await cRes.json();
        setLedger(cData.ledger || []);
      }
      if (jRes.ok) {
        const jData = await jRes.json();
        setJobs(jData.jobs || []);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg(null);
    const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(authMode === "register" ? { name, email, password } : { email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthMsg({ type: "err", text: data.error || "Authentication failed" });
      return;
    }
    setAuthMsg({ type: "ok", text: `Signed in as ${data.user.email} (HTTP-only cookie set)` });
    setPassword("");
    await loadAll();
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthMsg({ type: "ok", text: "Signed out back to Guest Explorer tenant." });
    await loadAll();
  };

  const handleEnqueueJob = async (jobType: string) => {
    setJobMsg(null);
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobType }),
    });
    const data = await res.json();
    if (res.ok) {
      setJobMsg(`Queued ${jobType} (${data.job.id}) — refreshing status...`);
      await loadAll();
      setTimeout(loadAll, 1400);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <Header
        title="Production Architecture & Telemetry Console"
        description="Live status of v2.0 subsystems: Postgres schema, rate limiting, prompt caching, auth cookies, idempotent ledger, async queues, and request tracing."
      />

      {/* Top Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          <span>
            Status: <strong className="text-white">{health?.status?.toUpperCase() || "LOADING"}</strong>
          </span>
          {health && (
            <span className="text-zinc-500">
              · p50: {health.telemetry.latencyMs.p50}ms · p95: {health.telemetry.latencyMs.p95}ms · Cache Hit:{" "}
              {health.cache.hitRatePct}%
            </span>
          )}
        </div>
        <button
          onClick={loadAll}
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh Telemetry
        </button>
      </div>

      {/* Subsystem Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {health &&
          Object.entries(health.subsystems).map(([key, sub]) => (
            <div
              key={key}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white truncate">
                  {SUBSYSTEM_LABELS[key] || key}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[9px] font-semibold shrink-0 ${
                    sub.configured
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {sub.configured ? "LIVE CLOUD" : "ACTIVE FALLBACK"}
                </span>
              </div>
              <p className="text-[11px] font-mono text-blue-400">{sub.mode}</p>
              <p className="text-[11px] text-zinc-400 leading-relaxed">{sub.detail}</p>
            </div>
          ))}
      </div>

      {/* Two-column: Auth + Credit Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Tenant Auth Card */}
        <div className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Lock className="h-4 w-4 text-blue-400" />
              Session Auth (scrypt + HTTP-Only)
            </h3>
            {session?.authenticated && (
              <button
                onClick={handleLogout}
                className="text-[11px] text-rose-400 hover:text-rose-300 flex items-center gap-1"
              >
                <LogOut className="h-3 w-3" /> Sign out
              </button>
            )}
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs space-y-1">
            <p className="text-zinc-400">
              Active Tenant:{" "}
              <strong className="text-white">{session?.user?.name || "Loading..."}</strong>{" "}
              <span className="text-zinc-500">({session?.user?.email})</span>
            </p>
            <p className="text-[11px] text-zinc-500">
              ID: <span className="font-mono text-zinc-300">{session?.user?.id}</span> · Balance:{" "}
              <span className="text-emerald-400 font-semibold">
                {session?.user?.creditsBalance ?? 0} credits
              </span>
            </p>
          </div>

          <div className="flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAuthMode("register")}
              className={`flex-1 rounded-lg py-1.5 font-semibold transition-colors ${
                authMode === "register" ? "bg-blue-600 text-white" : "bg-zinc-950 text-zinc-400"
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => setAuthMode("login")}
              className={`flex-1 rounded-lg py-1.5 font-semibold transition-colors ${
                authMode === "login" ? "bg-blue-600 text-white" : "bg-zinc-950 text-zinc-400"
              }`}
            >
              Sign In
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-2.5">
            {authMode === "register" && (
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
                required
              />
            )}
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
              required
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (min 6 chars)"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
              required
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-blue-600 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors flex items-center justify-center gap-1.5"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {authMode === "register" ? "Create Tenant Account" : "Sign In Securely"}
            </button>
          </form>

          {authMsg && (
            <div
              className={`rounded-xl border p-2.5 text-[11px] flex items-center gap-2 ${
                authMsg.type === "ok"
                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-300"
                  : "bg-rose-500/10 border-rose-500/20 text-rose-300"
              }`}
            >
              {authMsg.type === "ok" ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{authMsg.text}</span>
            </div>
          )}
        </div>

        {/* Append-Only Credit Ledger */}
        <div className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-400" />
              Append-Only Credit Ledger (Idempotent)
            </h3>
            <span className="text-[10px] font-mono text-zinc-500">
              SQL Schema: supabase/schema.sql
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[10px] uppercase text-zinc-500">
                <tr>
                  <th className="pb-2">Reason</th>
                  <th className="pb-2">Delta</th>
                  <th className="pb-2">Balance</th>
                  <th className="pb-2">Idempotency Key</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {ledger.map((row) => (
                  <tr key={row.id} className="text-zinc-300">
                    <td className="py-2 font-medium capitalize">{row.reason.replace("_", " ")}</td>
                    <td
                      className={`py-2 font-mono font-bold ${
                        row.delta >= 0 ? "text-emerald-400" : "text-amber-400"
                      }`}
                    >
                      {row.delta >= 0 ? `+${row.delta}` : row.delta}
                    </td>
                    <td className="py-2 font-mono">{row.balanceAfter}</td>
                    <td className="py-2 font-mono text-[10px] text-zinc-500 truncate max-w-[180px]">
                      {row.idempotencyKey}
                    </td>
                  </tr>
                ))}
                {ledger.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-zinc-500">
                      No ledger entries recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Async Job Queue & Recent Structured Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Layers className="h-4 w-4 text-amber-400" />
            Async Background Job Queue
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => handleEnqueueJob("rag_reindex")}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-blue-500 flex items-center gap-1.5"
            >
              <Play className="h-3 w-3 text-blue-400" /> RAG Reindex
            </button>
            <button
              onClick={() => handleEnqueueJob("batch_vision_audit")}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-emerald-500 flex items-center gap-1.5"
            >
              <Play className="h-3 w-3 text-emerald-400" /> Vision Audit
            </button>
            <button
              onClick={() => handleEnqueueJob("media_optimization_report")}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-amber-500 flex items-center gap-1.5"
            >
              <Play className="h-3 w-3 text-amber-400" /> Media Report
            </button>
          </div>
          {jobMsg && <p className="text-[11px] text-emerald-400">{jobMsg}</p>}
          <div className="space-y-2 max-h-[220px] overflow-y-auto">
            {jobs.map((j) => (
              <div
                key={j.id}
                className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 flex items-center justify-between text-xs"
              >
                <div>
                  <p className="font-mono text-white text-[11px]">{j.jobType}</p>
                  <p className="text-[10px] text-zinc-500">
                    {j.id} · attempts: {j.attempts}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    j.status === "completed"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : j.status === "failed"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-blue-500/20 text-blue-300"
                  }`}
                >
                  {j.status}
                </span>
              </div>
            ))}
            {jobs.length === 0 && (
              <p className="text-xs text-zinc-500 text-center py-6">
                Trigger a background job above to inspect queued → running → completed transitions.
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            Structured Request Telemetry ({health?.telemetry.totalRecorded || 0})
          </h3>
          <div className="space-y-1.5 max-h-[260px] overflow-y-auto font-mono text-[10px]">
            {(health?.telemetry.recentLogs || []).map((log) => (
              <div
                key={log.id}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-zinc-200">
                  <strong className={log.status >= 400 ? "text-rose-400" : "text-emerald-400"}>
                    {log.status}
                  </strong>{" "}
                  {log.method} {log.route}
                </span>
                <span className="text-zinc-500">
                  {log.durationMs}ms · {log.cacheStatus || "DIRECT"} · req:{log.requestId.slice(0, 8)}
                </span>
              </div>
            ))}
            {(!health?.telemetry.recentLogs || health.telemetry.recentLogs.length === 0) && (
              <p className="text-xs text-zinc-500 font-sans text-center py-6">
                Call /api/generate, /api/vision, or run a job to populate structured telemetry logs.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
