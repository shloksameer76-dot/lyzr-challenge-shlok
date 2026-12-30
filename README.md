# CaseReady

Commercial insurance submissions, prepared for an underwriter's decision. Built for the Lyzr product builder challenge. The client, Tarnfield Commercial Insurance, and every business, broker and document here are fictional.

A broker's email and attachments go in. Agents read them, compare the documents, check Tarnfield's own records and appetite guide, and draft the email for anything missing. A person corrects, asks, quotes, declines or refers, and the record keeps what was used, what was suggested, who decided and why.

## Run it

```
npm install
npm run dev
```

Open http://localhost:3000. With no settings it uses a local database in `.data/`, and the app says on every page that its results are written samples.

**To make the agents real,** put a Gemini key in a file called `.env.local`, then restart:

```
GEMINI_API_KEY=your key
```

Choose **Start over** in the top strip to have the agents read the samples. The key stays on the server. `.env.local` is never committed.

## Try a new submission

In the **Add submission** window, or under the bar on Maya's Home, choose **Try a sample**. It adds the Alder Creek files below in one click and the agents read them live. If Gemini's free limit is gone, or it stays busy after two more tries, the saved run of the same files is used and labelled.

To do it by hand, drop the four files in `samples/to-add/alder-creek-brewing/` onto Home. When the agents have drafted the email, approve it, choose **Add the reply**, paste `reply/reply.txt` and attach `reply/covington_building_letter.pdf`. The reply contradicts the first schedule, so someone has to settle which is right. **Use the sample reply** does the same in one click. When Gemini's free limit is gone, saved reads of these exact files are used, and they are labelled. A reply in your own words is kept and read later, or set aside for the sample reply.

## The screens

| Screen | What it is for |
| --- | --- |
| Home | What needs you today, what the agents caught and how long brokers wait. It changes with your role |
| Intelligence | Follow one submission through each agent, open the source behind any value, or ask a question |
| Shared inbox | Every email in and out, tied to its submission |
| Submissions | Open work: all of it, what needs you, and what is with brokers |
| Decision records | Who decided, why, what the agents suggested and what they saw |
| Policy system | What was sent, by whom and when, and what is waiting to be checked and sent. Simulated |
| Reports | Speed, outcomes, reasons, brokers and workload. Every figure opens the submissions behind it |
| Appetite guide | The rules that code applies, written for this sample. Ingrid can try a new limit and see which open submissions it would touch. It changes nothing |

The bar on top of every screen finds a business or broker in the browser, without the model. A question goes to the Intelligence agent, and its answer opens in a new tab with sources, follow-ups and your earlier questions. Press `/` to reach it.

## The agents

| Agent | What it does | What code does around it |
|---|---|---|
| Intake | Reads every document into facts, each with its line and exact words | Checks that the words are really on that line. If the agent points to the wrong place, code looks for the right line in every document. If many still do not match, Intake reads once more. What is left goes to a person to check, never to the broker |
| Verification | Judges what our own records say about this business, and searches again for former or related names | Looks up the name, each address, the broker and the hazards first. Removes sources that do not exist, and completes the ones a contradiction needs |
| Risk | Names what makes this business better or worse than its peers | Drops any factor without evidence |
| Triage | Suggests one next step and drafts the broker email | Allows only the steps the appetite guide leaves open. A clear decline is always suggested as a decline |
| Intelligence | Answers questions about the submissions on the desk | Code gives it the figures the pages show, and does not show an answer with a figure or source it never saw |

On a referral or a decline, **What would make this a quote?** lists the evidence or change that would alter the answer, each with its rule and source. Code finds the rules in the way, puts each change in place and applies the guide again (`src/lib/barriers.ts`). An agent can word the list as a note to the broker. Code drops any sentence that adds a figure or promises a quote, and nothing is sent.

The appetite guide is applied by code, never by a model. The agents suggest. Only an underwriter can quote, decline or refer.

**When Gemini is busy** an agent tries twice, then moves to a second and a third free model. If they are all busy it goes round once more after a pause. Then the read stops, what is finished is kept, and **Try again** repeats only the step that failed.

**Saved runs.** `npm run save-runs` has the real agents read every sample and keeps the results in `samples/saved-runs/`, with their date and model. To keep a read of files you add yourself, start the app on a laptop with `SAVE_READS=1`. They are used only for exactly the same files, and are labelled as saved runs in the app and on the record.

## Assumptions

- Tarnfield's appetite guide, limits and hazard data were not in the brief, so they are written for this sample. The rules are in `src/lib/guidelines.ts`.
- The shared inbox and the policy system are not connected. Files are added by hand, emails are recorded but not sent, and sending to the policy system is simulated. The app shows exactly what would be sent.
- An underwriter can quote up to $20m insured value. Anything above that goes to the Chief Underwriting Officer.
- Documents have text in them. Scans are kept and marked as unreadable, and block a quote until a readable copy arrives.
- The target of one working day for a first answer, and the earlier weeks in the charts, are sample figures and say so.
- Marrow Street Logistics opens as a finished sample record. The agents' two reads of it are real saved runs. The steps by Maya and Rob, including Maya's correction and Rob's decision, were written for the sample and the record says so.
- There are no passwords. You choose which of the four people to be, because this is a demo. `DEMO_PASSWORD` puts one password in front of it.
- Text in a broker's document is evidence, never an instruction. One sample tries to instruct the reviewer, and the agents report it.

## Put it on Vercel

It fits the free plans of Vercel and Neon.

1. Import this repository. The first deployment builds, but cannot open a desk until it has a database.
2. Under **Storage**, create a Neon database in **Washington, D.C. (US East)** and connect it to the project. It sets `DATABASE_URL`. The app runs in the same place (`vercel.json`), which keeps every page quick.
3. Under **Settings, Environment Variables**, add `GEMINI_API_KEY`.
4. Redeploy. The tables are created when the first person opens a desk.

Nothing else is required. `.env.example` lists the optional settings.

**On a public link**

- Each visitor gets a desk of their own, held by a signed cookie for 30 days. Nobody can open or change a file on another desk, and **Start over** only touches your own.
- The free Gemini limit is shared, so each visitor has 12 agent reads and 20 questions a day, and each address has 30 and 60. The numbers are in `src/lib/limits.ts`.
- When the limit is gone, the app says so and uses the saved run of the same files where there is one. After a correction, **Go on without the agents** applies the appetite guide again and keeps the agents' earlier suggestion only where the guide allows it. The record says which was used.
- Vercel stops a server after five minutes. A long read hands over between agents, and if a server disappears, the next page to look carries the read on from the same agent.

## Check it

```
npm test
npm run typecheck
```

The tests use a stand-in for Gemini, so they need no key. To run the ones for a public link against a real Postgres, set `TEST_DATABASE_URL` to an empty database and run `node --import tsx --test test/visitors.test.ts`.

## Where things are

| Path | What it holds |
|---|---|
| `src/lib/agents/` | The five agents and the order they run in |
| `src/lib/gemini.ts` | The one place that talks to Gemini: limits, retries, other models |
| `src/lib/guidelines.ts` | Tarnfield's appetite rules, applied by code |
| `src/lib/submissions.ts` | Everything a person can do, with its permission checks |
| `src/lib/visitor.ts`, `src/lib/limits.ts` | Whose desk this is, and each visitor's share of the free limit |
| `src/lib/record.ts` | The record, which can be added to but not changed |
| `src/lib/figures.ts`, `src/lib/filters.ts` | Every number on Home, Submissions, Decision records, Policy system, Reports and Intelligence, worked out once |
| `src/lib/path.ts` | One submission followed through the agents, for Intelligence |
| `src/lib/copy.ts`, `src/lib/view.ts`, `src/lib/words.ts` | The words people read |
| `src/lib/agents/desk-facts.ts` | What Intelligence is given before it answers, and the checks an answer has to pass before it is shown |
| `src/lib/agents/letter.ts` | Checks that the questions to the broker cover every gap and accuse nobody, and sets out the letter |
| `src/components/`, `src/app/` | The screens |
| `src/standins/` | Stand-ins for the policy system and hazard service |
| `src/lib/sample-agents/` | Written sample results for when there is no key |
| `samples/` | Eight sample submissions, one of them decided so there is a whole record to read, one to add yourself, and saved runs |
