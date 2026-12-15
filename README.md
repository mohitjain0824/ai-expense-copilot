# Expense Copilot

A pilot app for tracking expenses. Upload a bank or card statement, see where the money went, and ask questions about it.

## What it does

- **Upload** a text PDF statement (up to 5 MB). AI reads and categorises every row, and the app checks that the rows add up to the statement's closing balance. Uploading the same file again does not duplicate its rows.
- **Dashboard** shows spend, income, change from the previous month, spend by category and the top 5 merchants.
- **Transactions** lists every row, with filters, search and category editing.
- **Chat** answers questions about your transactions and shows which tools it ran.
- **Reset data** deletes every statement and transaction.
- **Wrong passcodes:** after 10 from one address within 15 minutes, the API refuses that address until the 15 minutes are up.
- **Daily limit:** 50 chat messages and 10 uploads across the whole pilot, resetting at midnight India time. Reset data does not clear the count.

This is a pilot with one shared workspace behind one passcode. There are no user accounts, so everyone with the passcode sees the same data and spends the same AI tokens. Use only the fictional statements in `samples/`, not real ones. Scanned and password-protected PDFs are not supported.

## Architecture

```
Browser ── Angular app (Cloudflare Pages)
              │  HTTPS, x-pilot-passcode header
              ▼
           Express API (Azure App Service)
              ├── MongoDB Atlas   statements, transactions
              └── Azure OpenAI    MINI: read statements, CHAT: answer questions
```

| Folder | Contents |
| --- | --- |
| `web/` | Angular 20: standalone components, signals, zoneless, Angular Material, ECharts |
| `api/` | Node 22, Express 5, TypeScript, Mongoose, Zod, `openai` (`AzureOpenAI`) |
| `samples/` | Three fictional statements |
| `docs/` | Pilot plan and progress |

**Upload.** The PDF is read in memory and thrown away. `unpdf` extracts the text, and the MINI deployment returns the rows as structured output, which Zod validates.

**Chat.** The model does no arithmetic. It picks a tool (`getSpendSummary`, `listTransactions`, `compareMonths` or `getTopMerchants`), the API runs a MongoDB query, and the model explains the result. The answer streams back as Server-Sent Events.

**Money** is stored as integer paise. Income and Transfer never count as spend.

## Run it locally

You need Node 22.12 or newer, a MongoDB connection string, and an Azure OpenAI resource with two deployments that support structured outputs and tool calling (they can be the same one).

```powershell
npm install
```

```powershell
Copy-Item api/.env.example api/.env
```

Fill in `api/.env`, keeping the API version, web origin and port from the example. Never commit this file. Then start both apps:

```powershell
npm run dev
```

Open http://localhost:4200 and enter your passcode. The API runs on http://localhost:3000.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the API and web tests. With `api/.env` filled in, it also calls the real MINI deployment and uses separate `expense-copilot-test*` databases. |
| `npm run build` | Builds both apps. |
| `npm run evals` | Asks the real CHAT deployment the four suggested questions and checks the numbers. Upload the three samples first. The questions count towards the daily limit. |

## Free-tier deployment

| Piece | Service | Limit that matters |
| --- | --- | --- |
| Web | Cloudflare Pages, free plan | Monthly build quota |
| API | Azure App Service, Linux, F1 Free | Daily CPU quota; sleeps when idle, so the first request can take about 20 seconds |
| Database | MongoDB Atlas M0 | 512 MB |
| AI | Azure OpenAI | **Not free:** billed per token once any credits run out |

Set a budget alert in Azure Cost Management.

### API

1. Create a resource group, a Linux App Service plan with SKU **F1**, and a web app with runtime `NODE:22-lts` and startup command `node dist/server.js`.
2. In the web app's settings, add the keys from `api/.env.example` except `PORT`. Set `WEB_ORIGIN` to the web app's address, with no slash at the end.
3. Allow the app to reach Atlas. F1 has no fixed outbound IP, so the pilot allows `0.0.0.0/0` and relies on the database password.
4. Build and package. The package needs its own production dependencies, because this is a workspaces repo:

```powershell
npm run build -w api
```

```powershell
New-Item -ItemType Directory -Force deploy/api
Copy-Item -Recurse -Force api/dist, api/package.json deploy/api
npm install --omit=dev --no-package-lock --workspaces=false --prefix deploy/api
tar -a -cf deploy/api.zip -C deploy/api dist node_modules package.json
```

Use `tar` here, not `Compress-Archive`, whose Windows path separators can break on Linux.

5. Deploy, with your own names:

```powershell
az webapp deploy --resource-group <group> --name <app> --src-path deploy/api.zip --type zip
```

6. Check that `https://<app>.azurewebsites.net/api/health` returns `"ok":true` and `"db":true`.

The API is redeployed by hand, by repeating steps 4 to 6.

### Web

1. Put your API address in `web/src/app/api-url.prod.ts`, then commit and push.
2. In Cloudflare, create a Pages project from the Git repository:

| Setting | Value |
| --- | --- |
| Build command | `npm run build -w web` |
| Output directory | `web/dist/web/browser` |
| Root directory | empty |
| Environment variable | `NODE_VERSION=22` |

Every push to `main` redeploys the web app.

**The live app and your laptop share a database** if they use the same `MONGODB_URI`. Reset data on either one clears both.
