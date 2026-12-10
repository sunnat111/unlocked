# Unlocked SAT

Adaptive Digital SAT preparation for students in Uzbekistan and Central Asia — **Uzbek, Russian and English**.

> *Your score, unlocked.*

This repository is the **MVP**: a marketing website, a working practice app, and an admin panel for managing questions. The site is exported as static files, so it can be hosted anywhere. Questions are stored in **PostgreSQL** (Supabase). See **[docs/DATABASE.md](docs/DATABASE.md)** for the 15-minute setup.

## What's inside

### Website (`/uz`, `/ru`, `/en`)
| Page | Path |
| --- | --- |
| Homepage (9 sections: hero, problem, three keys with live demos, method, score simulator, pricing, FAQ, CTA, footer) | `/{locale}/` |
| SAT score calculator (SEO tool) | `/{locale}/score-calculator/` |
| SAT dates 2026–27 with countdown (SEO tool) | `/{locale}/sat-dates/` |
| Terms / Privacy (draft text) | `/{locale}/terms/`, `/{locale}/privacy/` |
| Branded 404, `sitemap.xml`, `robots.txt`, Open Graph image, JSON-LD (Organization, FAQPage, Product) | — |

### Practice app (`/{locale}/app/`)
- **Onboarding**: name, target score, official SAT date.
- **Dashboard**: countdown, latest estimate vs target, *today's focus*, weekly plan, weakest skills, stats and streak.
- **Adaptive diagnostic** (Bluebook-style): 2 sections × 2 modules. Module 1 routes you to an easier or harder Module 2. It includes a timer, mark for review, an answer eliminator, a question navigator, a review page, a built-in calculator (Math), and resume after reload.
- **Results**: estimated total and section scores as ranges, accuracy by skill, full answer review with explanations.
- **Practice**: filter by section, skill and difficulty, with instant feedback and explanations.
- **Mistake journal**: every wrong answer is saved. Tag the error type, retry it until it's "unlocked", or drill the skill.
- **Progress**: score history chart, skill accuracy, data export and reset.

Student progress is stored in `localStorage` (`src/lib/store.ts`). The store is shaped so it can be replaced by API calls when student accounts arrive.

### Admin panel (`/{locale}/admin/`) + PostgreSQL
- Sign in with an admin account (Supabase Auth).
- Create, edit, preview, publish/unpublish and delete questions. Search and filter by section, skill and status.
- **Export / Import JSON** for backups and bulk upload. One click loads the starter questions into an empty database.
- Security lives in the database (row-level security, `supabase/schema.sql`): anyone can read *published* questions, and only admins can write. Drafts are never sent to students.
- The app caches questions in the browser and falls back to the built-in bank, so it keeps working offline or before the database is connected.

### Lock AI tutor (Gemini free tier, optional Claude backup)
- An **"Ask Lock AI"** chat on the homepage and in the app, **Hint** / **Explain** inside practice, results and the mistake journal, and **locked** during timed tests.
- Runs through a Supabase Edge Function (`supabase/functions/lock-ai`) so API keys never reach the browser. It tries a chain of models (two free Gemini models, then Claude if you add a key), with retries, a daily limit per visitor and graceful fallback to written explanations.
- Google's Gemini terms are 18+ only and the free tier may use messages for training, so the site asks for an 18+ confirmation and warns not to share personal data. See the guide.
- Off until configured. Setup, costs and monitoring are in **[docs/LOCK_AI.md](docs/LOCK_AI.md)**.

### Content
- 56 **original** starter questions (28 Reading & Writing, 28 Math) in `src/data/questions.ts` (also as `supabase/seed.sql`, regenerate with `npm run db:seed`), tagged by official domain and skill (`src/data/skills.ts`) and by difficulty 1–3. They are not College Board material.
- The diagnostic definition is in `src/data/tests.ts`.

## Design
The editorial system from the reference analysis (huge uppercase display type, numbered section eyebrows, square 1px-bordered cards, pill buttons, slow expo-out motion, dark/light alternating sections), recoloured from the logo:

| Token | Value |
| --- | --- |
| Brand navy | `#2C4271` |
| Brand gold | `#D5A13C` |
| Night (dark sections) | `#0C1529` |
| Paper (light sections) | `#F4F4F2` |
| Font | Inter (self-hosted via `@fontsource-variable/inter`) |

All tokens are in `src/styles/tokens.css`. The website and the app share one system.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # content + logic checks (question bank, calculator, diagnostic)
bash supabase/tests/run.sh   # database schema + security tests (needs a local PostgreSQL)
npm run typecheck
NEXT_PUBLIC_SITE_URL=https://your-domain npm run build   # static site in ./out
npm run preview      # serve ./out on http://localhost:4000
```

Requires Node 22+.

## Deploy
**GitHub Pages (automatic):** `.github/workflows/deploy.yml` tests, builds and publishes the site on every push to `main` or `feat/mvp`. The site URL and sub-path (e.g. `/unlocked`) come from the Pages settings via `NEXT_PUBLIC_SITE_URL` / `NEXT_PUBLIC_BASE_PATH`, so adding a custom domain in Settings → Pages needs no code change.

**Any other static host:** `npm run build` produces a static site in `out/`. Upload it to any static host: Vercel, Netlify, Cloudflare Pages, GitHub Pages or nginx. Set `NEXT_PUBLIC_SITE_URL` at build time so canonical URLs, hreflang, the sitemap and Open Graph tags point to the real domain. Configure the host to serve `404.html` for unknown paths.

## Before launch — replace placeholders
All business settings are in **`src/lib/config.ts`**:
- Telegram link and handle, email, phone (`site`)
- Premium prices in so'm (`pricing`)
- SAT dates (`satDates`): verify each year at satsuite.collegeboard.org

Also:
- Legal text in `src/data/legal.ts` is a **draft**. Have it reviewed by a lawyer.
- Have native speakers proofread `src/i18n/uz.ts` and `src/i18n/ru.ts`.

## Project structure
```
src/
  app/                    Next.js App Router (static export)
    [locale]/             uz | ru | en
      page.tsx            homepage
      score-calculator/ sat-dates/ terms/ privacy/
      app/                practice app: dashboard, test, results, practice, mistakes, progress
    sitemap.ts robots.ts not-found.tsx icon.svg
  components/site/        Header (with mobile drawer), Footer, HeroGlow, demos, simulator, pricing…
  components/app/         AppShell, TestRunner, QuestionView, Calculator, Dashboard…
  components/admin/       admin panel (sign-in, question list, editor, import/export)
  data/                   built-in questions, skills, diagnostic, legal text
  i18n/                   en.ts (source of truth for keys), uz.ts, ru.ts
  lib/                    config, i18n, store, bank (DB questions), supabase, adminData, scoring, calc, dates, seo
supabase/                 schema.sql, seed.sql, tests/ (PostgreSQL)
supabase/functions/lock-ai/  Lock AI Edge Function (Deno; Gemini + optional Claude)
docs/DATABASE.md          database setup guide
docs/LOCK_AI.md           AI tutor setup guide
  styles/                 tokens.css, globals.css, site.css, app.css
scripts/check.mts         npm test
```

## Roadmap (next phases)
1. **Student accounts and sync**: phone OTP and Telegram login, with progress saved in the same PostgreSQL database.
2. **Payments**: Payme and Click (UZS) for Premium.
3. **More content**: a larger question bank and full-length 98-question adaptive mock tests.
4. **Telegram bot**: daily reminders and parent progress reports.
5. **Teacher / school dashboard**: classes, assignments, group reports.
6. **Analytics**: loaded only after cookie consent.

---
SAT® is a registered trademark of the College Board, which is not affiliated with and does not endorse Unlocked SAT.
