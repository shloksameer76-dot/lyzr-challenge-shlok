# CaseReady

Commercial insurance submissions, prepared for an underwriter's decision. Built for the Lyzr product builder challenge. The client, Tarnfield Commercial Insurance, and every business, broker and document here are fictional.

**Status:** the interface is being settled first. Until `GEMINI_API_KEY` is set, the app shows written sample results and says so on every page. The five agents are built and tested against a stand-in, and have not yet run on Gemini.

## Run it

```
npm install
npm run dev
```

With no settings it uses a local database in `.data/` and the sample results.

## Put it on Vercel

1. Import this repository.
2. Add a Postgres database to the project from the Storage tab, for example Neon. It sets `DATABASE_URL`.
3. Redeploy.

`.env.example` lists the optional settings. Set `DEMO_PASSWORD` to keep the demo to people you have told.

## Check it

```
npm test
npm run typecheck
```

## Where things are

| Path | What it holds |
|---|---|
| `src/lib/copy.ts` | The words people read |
| `src/app/globals.css` | The look, dark and light |
| `src/lib/guidelines.ts` | Tarnfield's appetite rules, applied by code |
| `src/lib/agents/` | The five agents |
| `src/lib/record.ts` | The record, which can be added to but not changed |
| `src/standins/` | Stand-ins for the policy system and hazard service |
| `src/lib/sample-agents/` | Temporary sample results, to be removed |
| `samples/` | Eight sample submissions |
