# Lock AI — the AI tutor

Lock AI is Unlocked SAT's tutor, powered by **Claude** (Anthropic). It appears in three places:

| Where | What it does |
| --- | --- |
| **"Ask Lock AI" button** on the homepage, tool pages and in the app | General SAT tutor: scoring, strategies, study plans, topics |
| **Practice** | **Hint** before answering (never reveals the answer) and **Explain** after checking, with follow-up questions |
| **Results review** and **Mistake journal** | Explains each question and why the student's answer was wrong |
| **Timed tests** | 🔒 **Locked** during modules, like the real SAT, and unlocks in the results |

Lock AI replies in the student's site language (Uzbek, Russian or English). SAT passages and answer choices stay in English.

---

## How it works (and why it keeps working)

```
Student's browser  ──►  Supabase Edge Function "lock-ai"  ──►  Claude API
 (static site,           holds the API key, checks the          claude-opus-5-5
  no secrets)            daily limit, loads the question        (backup: claude-sonnet-5-5)
                         from PostgreSQL
```

1. **The API key is never in the website.** It is stored as a Supabase secret, and only the function uses it. A key placed in a static site would be stolen within days.
2. **Automatic retries.** Timeouts, rate limits and overloaded/5xx errors are retried by the Anthropic SDK (3 times by default, with backoff).
3. **Backup model.** If the main model still fails before any text was shown, the same request goes to `claude-sonnet-5-5`.
4. **Refusal fallback.** If Claude declines a request, the API re-runs it on a fallback model inside the same call (`fallbacks: "default"`).
5. **Daily limit per visitor** (40 messages by default, keyed by a hashed IP address), so nobody can drain your budget. Set a monthly **spend limit** in the Anthropic Console as a second safety net.
6. **Questions come from the database, not the browser.** For hints and explanations, the function loads the published question (with its answer key and author explanation) itself, so it cannot be fed fake content, and drafts are never sent.
7. **The site never depends on it.** If Lock AI is busy, offline or out of messages, students see a clear message and a **Try again** button, and the written explanation still works.
8. **Streaming.** Answers appear word by word, so nobody stares at a spinner. If the connection drops mid-answer, the partial text is kept.

---

## Setup (about 15 minutes)

### 1. Update the database
Supabase → **SQL Editor** → paste the latest [`supabase/schema.sql`](../supabase/schema.sql) → **Run**. It is safe to re-run: it only adds the `ai_usage` table and the `ai_take_quota` function used for the daily limit.

### 2. Get a Claude API key
1. Go to **https://console.anthropic.com**, sign up and add billing.
2. **API Keys → Create Key.** Copy it once; you will paste it into Supabase in the next step, not into GitHub or the website.
3. Recommended: **Settings → Limits**, and set a monthly spend limit you are comfortable with.

### 3. Store the key in Supabase
Supabase → **Edge Functions → Secrets** (or **Project Settings → Edge Functions**) → **Add new secret**:

| Name | Value |
| --- | --- |
| `ANTHROPIC_API_KEY` | your key from step 2 |
| `LOCK_AI_ALLOWED_ORIGINS` | `https://sunnat111.github.io` (add your own domain later, comma-separated) |

Optional settings:

| Name | Default | Meaning |
| --- | --- | --- |
| `LOCK_AI_MODEL` | `claude-opus-5-5` | Main model |
| `LOCK_AI_BACKUP_MODEL` | `claude-sonnet-5-5` | Used if the main model is down; empty = off |
| `LOCK_AI_EFFORT` | `medium` | `low` = faster and cheaper, `high` = more thorough |
| `LOCK_AI_DAILY_LIMIT` | `40` | Messages per visitor per day |
| `LOCK_AI_MAX_RETRIES` | `3` | Automatic retries per model |

### 4. Deploy the function
**Option A: from the Supabase dashboard (no tools needed)**
1. **Edge Functions → Deploy a new function → Via Editor.**
2. Name it exactly **`lock-ai`**.
3. Replace the example code with the full contents of [`supabase/functions/lock-ai/index.ts`](../supabase/functions/lock-ai/index.ts) and click **Deploy**.
4. Open the function's **Details / Settings** and turn **off** "Verify JWT" / "Enforce JWT verification". The site calls it with the public key, which is not a JWT; the function protects itself with its daily limit and allowed origins.

**Option B: automatically from GitHub (recommended for updates)**
1. supabase.com → **Account → Access Tokens → Generate new token.**
2. GitHub → repo **Settings → Secrets and variables → Actions**:
   - **Secrets** tab: `SUPABASE_ACCESS_TOKEN` = the token
   - **Variables** tab: `SUPABASE_PROJECT_REF` = the id in your project URL (`https://<this-part>.supabase.co`)
3. **Actions → Deploy Lock AI function → Run workflow.** From then on, every change to the function deploys itself, with JWT verification turned off automatically.

### 5. Switch Lock AI on in the website
GitHub → **Settings → Secrets and variables → Actions → Variables** → add `LOCK_AI` = `on`.
Then **Actions → Deploy to GitHub Pages → Run workflow**.

### 6. Try it
Open the site, click **Ask Lock AI**, and ask "How is the Digital SAT scored?". Then start a practice set and press **Hint from Lock AI**.

To switch Lock AI off at any time, set `LOCK_AI` to `off` and redeploy, or delete the `ANTHROPIC_API_KEY` secret. The site keeps working either way.

---

## Costs
You pay Anthropic per token. With `claude-opus-5-5` ($4 per million input tokens, $20 per million output tokens) at `medium` effort, a typical tutor reply costs **roughly 1–5 US cents**. That works out to about $10–$50 per 1,000 messages; the exact figure depends on question length and how much the model reasons.

Ways to control it:
- Lower `LOCK_AI_DAILY_LIMIT` (messages per student per day).
- Set `LOCK_AI_EFFORT` to `low` for shorter, faster answers.
- Use a cheaper model, e.g. `LOCK_AI_MODEL=claude-haiku-5-5` (about 40× cheaper, with less depth on hard questions). Try it on your own questions before switching.
- Watch usage in the Anthropic Console, and keep a spend limit set.

## Monitoring
- **Supabase → Edge Functions → lock-ai → Logs:** errors such as `claude-opus-5-5 failed` (the backup model then took over).
- **Anthropic Console → Usage:** tokens and cost per day.
- **SQL Editor:** `select day, count(*) as visitors, sum(count) as messages from public.ai_usage group by day order by day desc;`

## Testing (developers)
The function was tested locally against a stand-in for the Claude API and a real PostgreSQL 16. The tests covered streaming, the hint/explain/tutor modes, question loading, input validation, CORS, the daily limit, an overloaded main model falling back to the backup model, declined requests, dropped connections and a missing key. The website was tested end to end in a browser, including the case where Lock AI is completely down. Calls to the real Claude API are not part of the automated tests, so after setup ask Lock AI one question to confirm.
