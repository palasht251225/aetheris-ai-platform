-- ============================================================================
-- Aetheris AI SaaS Platform — Production PostgreSQL + pgvector Schema (v2.0)
-- Run in Supabase SQL Editor or any PostgreSQL 15+ instance with pgvector.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 1. Users & Tenants
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL, -- scrypt format: salt:hash
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  encrypted_gemini_key TEXT,   -- AES-256-GCM encrypted BYOK key
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Subscriptions & Live Balance
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'Free' CHECK (plan IN ('Free', 'Pro', 'Enterprise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'past_due', 'canceled')),
  credits_balance INT NOT NULL DEFAULT 100 CHECK (credits_balance >= 0),
  credits_total INT NOT NULL DEFAULT 100,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  renews_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Append-Only Atomic Credit Ledger (Idempotent)
CREATE TABLE IF NOT EXISTS credit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta INT NOT NULL, -- negative = spend, positive = refill/refund
  reason TEXT NOT NULL CHECK (reason IN ('generation', 'chat', 'vision', 'rag_query', 'refill', 'upgrade', 'refund')),
  idempotency_key TEXT UNIQUE NOT NULL,
  reference_id TEXT,
  balance_after INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created ON credit_ledger(user_id, created_at DESC);

-- 4. Webhook Deduplication Table (Prevents double-crediting replays)
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'stripe',
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Generations History
CREATE TABLE IF NOT EXISTS generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  output TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  credits_cost INT NOT NULL DEFAULT 0,
  simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_generations_user_created ON generations(user_id, created_at DESC);

-- 6. Cloudinary Media Assets Metadata (Zero Blob Storage in DB)
CREATE TABLE IF NOT EXISTS media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_id TEXT UNIQUE NOT NULL,
  secure_url TEXT NOT NULL,
  format TEXT,
  width INT,
  height INT,
  bytes INT,
  ai_metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. RAG Documents & Vector Chunks (pgvector 768-dim / HNSW Cosine Index)
CREATE TABLE IF NOT EXISTS rag_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('paste', 'file', 'preset')),
  content TEXT NOT NULL,
  chunk_count INT NOT NULL DEFAULT 0,
  embedding_mode TEXT NOT NULL DEFAULT 'gemini',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rag_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES rag_documents(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  text TEXT NOT NULL,
  embedding vector(768),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_hnsw ON rag_chunks USING hnsw (embedding vector_cosine_ops);

-- 8. Chat Sessions & Messages
CREATE TABLE IF NOT EXISTS chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  persona_role TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'model', 'system')),
  content TEXT NOT NULL,
  sources JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Async Background Jobs Queue
CREATE TABLE IF NOT EXISTS background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  attempts INT NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Atomic Credit Debit Function (Row-Level Locking + Idempotency)
-- ============================================================================
CREATE OR REPLACE FUNCTION debit_credits(
  p_user_id UUID,
  p_amount INT,
  p_reason TEXT,
  p_idempotency_key TEXT,
  p_reference_id TEXT DEFAULT NULL
) RETURNS TABLE(ok BOOLEAN, new_balance INT, message TEXT) AS $$
DECLARE
  v_existing INT;
  v_balance INT;
BEGIN
  -- Return cached balance if idempotency_key was already processed
  SELECT balance_after INTO v_existing
  FROM credit_ledger WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN QUERY SELECT TRUE, v_existing, 'Idempotent replay'::TEXT;
    RETURN;
  END IF;

  -- Lock subscription row for atomic balance update
  SELECT credits_balance INTO v_balance
  FROM subscriptions WHERE user_id = p_user_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0, 'Subscription not found'::TEXT;
    RETURN;
  END IF;

  IF v_balance < p_amount THEN
    RETURN QUERY SELECT FALSE, v_balance, 'Insufficient credits'::TEXT;
    RETURN;
  END IF;

  UPDATE subscriptions
  SET credits_balance = credits_balance - p_amount,
      updated_at = NOW()
  WHERE user_id = p_user_id
  RETURNING credits_balance INTO v_balance;

  INSERT INTO credit_ledger(user_id, delta, reason, idempotency_key, reference_id, balance_after)
  VALUES (p_user_id, -p_amount, p_reason, p_idempotency_key, p_reference_id, v_balance);

  RETURN QUERY SELECT TRUE, v_balance, 'Debited'::TEXT;
END;
$$ LANGUAGE plpgsql;
