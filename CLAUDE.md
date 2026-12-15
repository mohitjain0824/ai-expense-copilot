# Expense Copilot

A pilot app for tracking expenses. Keep it simple.

## Stack

- npm workspaces monorepo.
- `web/`: Angular 20, standalone components, signals, zoneless, Angular Material.
- `api/`: Node 22, Express 5, TypeScript (strict, ESM), Mongoose, Zod.
- AI: Azure OpenAI through the `openai` package's `AzureOpenAI` class.
- Tests: Vitest in both (Supertest for the API, Angular's `unit-test` builder for the web).

## Commands (run from the root)

- `npm install`
- `npm run dev`: API on http://localhost:3000, web on http://localhost:4200
- `npm test` (with `api/.env` filled in, this also reads the sample PDFs with the real MINI deployment, and runs the summary tests; both use their own `expense-copilot-test*` databases)
- `npm run build`
- `npm run evals`: asks the real CHAT deployment the four suggested chat questions and checks the numbers (needs the three sample statements uploaded)

## Rules

- **Money is stored as integer paise.** No floating-point rupee amounts in the database or in calculations. Convert to rupees only for display.
- **Categories are a fixed list:** Income, Transfer, Food, Groceries, Shopping, Travel, Fuel, Bills, Rent, EMI, Investments, Subscriptions, Entertainment, Health & Fitness, Cash, Other.
- **Income and Transfer never count as spend.**
- **Every feature gets a test.**
- **Keep it simple, this is a pilot.** No abstractions or dependencies until something needs them.

## Conventions

- Config comes from `api/.env`, validated in `api/src/config.ts`. Add new keys there and in `api/.env.example`.
- Never commit secrets or real bank statements. `api/.env` is git-ignored. `samples/` holds fictional test statements only.
- Every `/api` route except `/api/health` needs the `x-pilot-passcode` header. Register new routes in `api/src/app.ts` below the passcode guard.
- Get the Azure client from `getAzureClient()` in `api/src/ai/client.ts`; do not construct another.
- The web app's API address is in `web/src/app/api-url.ts`. The HTTP interceptor adds the passcode only to requests for that address.
- API imports use `.js` extensions (NodeNext).
