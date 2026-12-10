# Lock AI — the AI tutor

Lock AI is Unlocked SAT's tutor. It runs on **Google Gemini** (free tier) by default, with **Claude** (Anthropic, paid) as an optional backup.

| Where | What it does |
| --- | --- |
| **"Ask Lock AI" button** on the homepage, tool pages and in the app | General SAT tutor: scoring, strategies, study plans, topics |
| **Practice** | **Hint** before answering (never reveals the answer) and **Explain** after checking, with follow-up questions |
| **Results review** and **Mistake journal** | Explains each question and why the student's answer was wrong |
| **Timed tests** | 🔒 **Locked** during modules, like the real SAT, and unlocks in the results |

Lock AI replies in the student's site language (Uzbek, Russian or English).

---

## ⚠️ Read first: Google's terms for the Gemini API

From the official Gemini API terms (Gemini API Additional Terms):

- **18+ only.** "You must be 18 years of age or older to use the APIs." Apps "directed towards or likely to be accessed by individuals under the age of 18" may not use them.
- **The free tier trains on messages.** On unpaid quota, Google uses prompts and answers "to provide, improve, and develop Google products", and "human reviewers may read" them. "Do not submit sensitive, confidential, or personal information to the Unpaid Services."
- **EEA, Switzerland and the UK:** apps available to users there must use **paid** Gemini services only.

What the site does about it:
- Before the first use, Lock AI asks students to confirm **"I am 18 or older"** (stored in the browser), and explains that messages may be reviewed by Google.
- Every chat shows **"Don't share personal information."**
- The AI is told never to ask for personal data.

These steps reduce the risk but do not remove it: an SAT prep site is used mostly by under-18s. You can turn the confirmation off with `LOCK_AI_AGE_GATE=off`, but that is your responsibility under Google's terms. To serve under-18 students properly, use Claude (Anthropic permits apps for minors with safeguards; see "Using Claude" below) or Gemini's paid tier together with legal advice.

---

## How it works (and why it keeps working)

```
Student's browser ──► Supabase Edge Function "lock-ai" ──► 1. gemini-3.8-flash      (free)
 (static site,         holds the keys, checks the            2. gemini-3.5-flash-lite (free, separate quota)
  no secrets)          daily limit, loads the question        3. Claude (only if you add a key — paid backup)
                       from PostgreSQL
```

1. **Keys are never in the website.** They are Supabase secrets that only the function uses.
2. **Model chain.** If a model fails before any text is shown (free quota used up, overloaded, error), the next one answers. Each free Gemini model has its own quota, so two models give more free messages.
3. **Automatic retries** for timeouts and server errors, with backoff.
4. **Optional paid backup.** If you add an `ANTHROPIC_API_KEY`, Claude takes over when the free Gemini quota is gone, so Lock AI keeps answering.
5. **Daily limit per visitor** (40 by default, keyed by a hashed IP address), so one person cannot use up everyone's quota.
6. **Questions come from the database,** never from the browser. Drafts are never sent.
7. **The site never depends on it.** If every model is unavailable, students see "busy, try again", and the written explanation still works.

**Honest limit of the free tier:** Google sets free quotas per project and model, shows them only in AI Studio, and can change them at any time. Independent trackers report as little as a few dozen requests per day on some free models. With many students, expect "busy" messages unless you enable billing on Gemini or add the Claude backup.

---

## Setup (about 10 minutes)

### 1. Update the database
Supabase → **SQL Editor** → paste the latest [`supabase/schema.sql`](../supabase/schema.sql) → **Run**. It is safe to re-run; it adds the daily-limit table.

### 2. Get a free Gemini API key
1. Go to **https://aistudio.google.com/apikey** and sign in with a Google account (the account holder must be 18+).
2. **Create API key** and copy it.
3. In AI Studio, open the rate-limit view to see your real free limits per model.

### 3. Store the key in Supabase
Supabase → **Edge Functions → Secrets → Add new secret**:

| Name | Value |
| --- | --- |
| `GEMINI_API_KEY` | your key from step 2 |
| `LOCK_AI_ALLOWED_ORIGINS` | `https://sunnat111.github.io` (add your own domain later, comma-separated) |

Optional:

| Name | Default | Meaning |
| --- | --- | --- |
| `LOCK_AI_GEMINI_MODELS` | `gemini-3.8-flash,gemini-3.5-flash-lite` | Gemini models, tried in order |
| `ANTHROPIC_API_KEY` | — | Paid Claude backup (console.anthropic.com) |
| `LOCK_AI_CLAUDE_MODELS` | `claude-opus-5-5,claude-sonnet-5-5` | Claude models, tried in order |
| `LOCK_AI_PROVIDER_ORDER` | `gemini,claude` | Which provider is tried first |
| `LOCK_AI_DAILY_LIMIT` | `40` | Messages per visitor per day |
| `LOCK_AI_MAX_RETRIES` | `2` | Retries per model for temporary errors |
| `LOCK_AI_GEMINI_THINKING` | `low` | How long Gemini thinks before writing: `minimal`, `low`, `medium`, `high` or `default`. Higher is slower to start |
| `LOCK_AI_FIRST_TOKEN_SECONDS` | `12` | If a model hasn't started answering after this long, the next model answers |

### 4. Deploy the function
**Option A: Supabase dashboard**
1. **Edge Functions → Deploy a new function → Via Editor**, and name it exactly **`lock-ai`**.
2. Paste the full contents of [`supabase/functions/lock-ai/index.ts`](../supabase/functions/lock-ai/index.ts) and click **Deploy**.
3. In the function's settings, turn **off** "Verify JWT" / "Enforce JWT verification". The site calls it with the public key, which is not a JWT.

**Option B: automatically from GitHub**
1. supabase.com → **Account → Access Tokens → Generate new token.**
2. GitHub → **Settings → Secrets and variables → Actions**: under **Secrets**, add `SUPABASE_ACCESS_TOKEN`; under **Variables**, add `SUPABASE_PROJECT_REF` (the id in `https://<id>.supabase.co`).
3. **Actions → Deploy Lock AI function → Run workflow.** Later changes deploy by themselves.

### 5. Switch Lock AI on in the website
GitHub → **Settings → Secrets and variables → Actions → Variables** → add `LOCK_AI` = `on`. Then go to **Actions → Deploy to GitHub Pages → Run workflow**.
(Optional: `LOCK_AI_AGE_GATE` = `off` removes the 18+ confirmation. See the terms above.)

### 6. Try it
Open the site → **Ask Lock AI** → confirm 18+ → ask "How is the Digital SAT scored?". Then start a practice set and press **Hint from Lock AI**.

To switch it off, set `LOCK_AI` to `off` and redeploy, or delete the key secrets. The site keeps working either way.

---

## Using Claude (paid) instead of, or in addition to, Gemini
Add `ANTHROPIC_API_KEY` as a Supabase secret.
- **As a backup** (default order `gemini,claude`): Claude answers only when Gemini can't.
- **As the main tutor:** set `LOCK_AI_PROVIDER_ORDER=claude,gemini`. For low cost, also set `LOCK_AI_CLAUDE_MODELS=claude-haiku-5-5` (about $0.50–1 per 1,000 messages).

Claude does not train on API data, and Anthropic allows apps used by minors if you follow its [guidelines for organizations serving minors](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors). If you switch fully to Claude for under-18 students, review those guidelines and set `LOCK_AI_AGE_GATE=off`.

## Troubleshooting
- **Lock AI is slow, or seems not to answer.** Gemini 3.x models "think" before writing, and on default settings this took almost a minute on the free tier. The function now asks for `low` thinking and switches to the next model if the first one is silent for 12 seconds. Each answer reports how long the first word took (`firstTokenMs`); check it in the function logs.
- **"Lock AI is busy right now"** means every model failed. Open **Supabase → Edge Functions → lock-ai → Logs**: `HTTP 429` means the free quota is used up for today, `HTTP 403` means a wrong or restricted key, and `no answer in time` means the model was too slow.
- **No "Ask Lock AI" button:** the GitHub variable `LOCK_AI` must be `on`, and the site must be redeployed after setting it.

## Monitoring
- **Supabase → Edge Functions → lock-ai → Logs:** lines like `gemini/gemini-3.8-flash failed: HTTP 429` mean the free quota is used up and the next model took over.
- **Google AI Studio:** your free-tier usage and limits.
- **SQL Editor:** `select day, count(*) as visitors, sum(count) as messages from public.ai_usage group by day order by day desc;`

## Testing (developers)
The function was tested locally against stand-ins for the Gemini and Claude APIs and a real PostgreSQL 16 (15 checks with Gemini only, 16 with the Claude backup). The checks covered streaming, Gemini role mapping, question loading, free-quota fallback from one model to the next and then to Claude, safety blocks, dropped connections, validation, the daily limit and missing keys. The website was tested end to end in a browser (18 checks, including the 18+ confirmation and the AI being fully down). Calls to the real Gemini API are not part of the automated tests, so after setup, ask Lock AI one question to confirm.
