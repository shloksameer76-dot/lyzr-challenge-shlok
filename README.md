# Tarn Underwriting

Commercial insurance submissions, prepared for an underwriter's decision. Built for the Lyzr product builder challenge. The client, Tarnfield Commercial Insurance, and every business, broker and document here are fictional.

**Try it live: https://lyzr-challenge-shlok.vercel.app**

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

To do it by hand, drop the four files in `samples/to-add/alder-creek-brewing/` onto Home. When the agents have drafted the email, approve it, choose **Add the reply**, paste `reply/reply.txt` and attach `reply/covington_building_letter.pdf`. The reply contradicts the first schedule, so someone has to settle which is right. When the read ends, that choice opens by itself, unless you are typing. **Use the sample reply** does the same in one click. When Gemini's free limit is gone, saved reads of these exact files are used, and they are labelled. A reply in your own words is kept and read later, or set aside for the sample reply.

## Follow one submission to the end

The strip on top belongs to the demo. It switches between the five people, and **Next** always names the one thing to do now. Home starts with the same thing, because both ask the same function (`nextStep` in `src/lib/view.ts`).

1. **Maya** approves the email about Delmar Print Works. A sample reply arrives a few seconds later and the agents read it.
2. The reply and the covering note disagree about the sprinklers in Akron. Maya chooses which is right and says why.
3. Maya passes it to **Rob**. Rob can't quote this one, because it is insured for more than $10 million and Akron is only part sprinklered. Rob refers it to Helen, or declines it, with a reason.
4. If Rob refers it, **Helen**, the senior underwriter, decides. Helen can quote it, decline it or pass it on to Ingrid.
5. **Samuel** opens the record: what was used, what was suggested, who decided and why.

A file with an answer to settle comes first for Maya, then the others a broker has replied to, then the rest oldest first. Other insurers and the start date only decide between two that arrived in the same hour, and they are shown beside the name (`src/lib/priority.ts`).

**Ingrid**, the Chief Underwriting Officer, starts with Orrin Cold Storage, which Helen passed on. No sample is insured for more than $50 million, so the rule that sends those straight to Ingrid is held by a test (`test/insured-value.test.ts`).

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
| Appetite guide | The rules that code applies, written for this sample. Under **Try a new rule**, Ingrid can try a new limit and see which open submissions it would touch. It changes nothing |

The side panel shows each person the pages they use. Policy system is there for Maya and Samuel, and Reports for everyone but Maya. Both pages still open from links elsewhere.

The bar on top of every screen finds a business or broker in the browser, without the model. A question goes to the Intelligence agent, and its answer opens in a new tab with sources, follow-ups and your earlier questions. Press `/` to reach it.

## The agents

| Agent | What it does | What code does around it |
|---|---|---|
| Intake | Reads every document into facts, each with its line and exact words | Checks that the words are really on that line, and that the value stands under its own heading. If the agent points to the wrong place, code looks for the right line in every document. If many still do not match, Intake reads once more. What is left goes to a person to check, never to the broker |
| Verification | Judges what our own records say about this business, and searches again for former or related names | Looks up the name, each address, the broker and the hazards first. Removes sources that do not exist, and completes the ones a contradiction needs. Takes away a claim cited for something that is not about claims, and points a statement about the insured value to the values themselves (`src/lib/agents/sources.ts`) |
| Risk | Names what makes this business better or worse than its peers | Drops any factor without evidence |
| Triage | Suggests one next step and drafts the broker email | Allows only the steps the appetite guide leaves open. A clear decline is always suggested as a decline |
| Intelligence | Answers questions about the submissions on the desk | Code gives it the figures the pages show, and does not show an answer with a figure or source it never saw |

**How a value is checked** (`src/lib/locate.ts`). An agent gives a value, a document, a line and the exact words. Code then asks three things:

1. Are those words on that line?
2. Is the line about the right building?
3. In a table, does the value stand under its own heading? In a form, does it follow its own label? A roof year of 2011 is never accepted as the year built.

If the cell under the right heading is empty, the value counts as missing and the broker is asked. If the cell says something else, a person checks it. No rule uses a value that has not passed. A test swaps values between the columns of every sample schedule, and none gets through.

**When an insured value is wrong.** Dana calls this the most serious error, so code stops a quote, for everyone, until a person has settled it. It looks for three things:

1. The form and the schedule, or any two documents, give different values for the same building.
2. A value does not stand on the line, or under the heading, the agent pointed to.
3. A document states a total and the values do not add up to it (`src/lib/totals.ts`).

The next step is then an email to the broker that gives both values and the document each stands in, because Dana says the broker is the one who knows. Until a person has confirmed the answer, the value reads "not confirmed" wherever that submission is listed. The record keeps both values and the reply.

Every insured value on a submission opens the line it was read from.

**What our own records say.** The cancellation check compares the application with the policy system. If our records show a cancelled policy for this business, or at one of its addresses, the check asks for a referral even when the application declares none.

On a referral or a decline, **What would make this a quote?** lists the evidence or change that would alter the answer, each with its rule and source. Code finds the rules in the way, puts each change in place and applies the guide again (`src/lib/barriers.ts`). An agent can word the list as a note to the broker. The note asks only for what the file does not have yet, and never shows our limits. Code replaces a sentence that adds a figure or promises a quote, and nothing is sent.

The appetite guide is applied by code, never by a model. The agents suggest. Only an underwriter can quote, decline or refer.

**When Gemini is busy** an agent tries twice, then moves to a second and a third free model. If they are all busy it goes round once more after a pause. Then the read stops, what is finished is kept, and **Try again** repeats only the step that failed.

**Saved runs.** `npm run save-runs` has the real agents read every sample and keeps the results in `samples/saved-runs/`, with their date and model. To keep a read of files you add yourself, start the app on a laptop with `SAVE_READS=1`. They are used only for exactly the same files, and are labelled as saved runs in the app and on the record.

## Assumptions

### Confirmed by Dana Whitfield

- Underwriters refer anything above $10 million insured value, and any exception to the appetite guide. Senior underwriters quote up to $50 million. Above that it goes to the Chief Underwriting Officer.
- A wrong insured value is the most serious error. Building values often differ between the form and the schedule, and the broker is asked which is right.
- Claims history and building details are most often missing. Keying the details takes an assistant about 45 minutes on average, and a large property schedule can take half a day. The app makes no claim about time saved.
- Records are in the policy system. The appetite guide and the underwriting notes are in shared folders.
- They ask for five years of claims history, issued within the last 90 days.
- Complete submissions should get a first answer the same day, and underwriters should spend their time on business Tarnfield wants to write.
- A person approves anything sent to a broker. The team works oldest first, and underwriters want to see the start date and the broker.
- Underwriters stopped using an extraction tool last year because they could not see where figures came from.
- An audit would ask what information they had and why they decided. Today that is only free-text notes in the policy system.
- Assistants write the requests to brokers and have asked how their work would change. Here the agents draft the email, and the assistant changes it and sends it.

### Assumed

- "Complete" means the application, the schedule with building details, and the claims history above.
- "The same day" is counted as one working day, 24 hours without weekends.
- An exception goes to the senior underwriter when the value is within $50 million. The person it is referred to can quote it, within their own limit, with a written reason. A senior underwriter can also pass one on to the Chief Underwriting Officer.
- Submissions mostly wait in two places: for a broker's reply, and for an underwriter to pick them up.
- The compliance lead and the Chief Underwriting Officer would both approve a rollout.
- A fair record keeps what the underwriter could see at the time, the recommendation, the decision and the reason. Anything that came later is marked "After the decision".
- The same business from two brokers is flagged for a person to settle. Nothing is merged or closed automatically.
- The decision, who made it, the reason, the date and the key values go back to the policy system, checked and sent by a person.
- The rest of the appetite guide and the hazard data are written for this sample. The rules are in `src/lib/guidelines.ts`.
- The shared inbox and the policy system are not connected. Files are added by hand, emails are recorded but not sent, and sending to the policy system is simulated. The app shows exactly what would be sent.
- Documents have text in them. Scans are kept and marked as unreadable, and block a quote until a readable copy arrives.
- The earlier weeks in the charts are sample figures and say so.
- Marrow Street Logistics opens as a finished sample record. The agents' two reads of it are real saved runs. The steps by Maya and Rob, including Maya's correction and Rob's decision, were written for the sample and the record says so.
- There are no passwords. You choose which of the five people to be, because this is a demo. `DEMO_PASSWORD` puts one password in front of it.
- Text in a broker's document is evidence, never an instruction. One sample tries to instruct the reviewer, and the agents report it.
- The policy system and the hazard service are stand-ins with a few made-up records (`src/standins/`). The agents really search them.
- When a person changes a value, the documents' own value stays beside it. When a person checks a value and keeps it, the record says "Confirmed by".

## Known limits

- Code checks that a source exists and is about the right kind of thing. It cannot tell whether a sentence an agent wrote follows from it, so each source opens at its line for a person to read.
- **The agents can misread.** Code proves that a value stands where the agent says it does. It cannot prove that the agent understood a long sentence, so free text still needs a person's eye. The check on headings covers tables and labelled forms.
- **An agent can leave something out.** A missing required value is asked for. A remark in a letter that no agent mentions is not noticed by code.
- **A stated total is only compared when it is written in full.** "About $18m" is left alone, because a rounded figure proves nothing.
- **Two open submissions are matched by business name only.** An address is compared with our own records, but not between two open submissions.
- **A heading we did not foresee** ("Bldg A limit", say) is not matched to a value by code. The words and the row are still checked.
- **Scans and photos are not read.** There is no text recognition.
- **Two reads of the same files can differ** in wording and in which points they raise. The appetite guide gives the same answer for the same values, and it decides which steps are open.
- **Time and accuracy have not been measured with real brokers.** The app shows the agents' real reading times and makes no claim about accuracy or money saved.
- **The free Gemini plan is slow at busy times and has a daily limit.** Saved runs stand in, and say so. Google may use what is sent on the free plan to improve its products, so real client documents need a paid plan and an agreement.
- **There is no real sign-in.** A real one would use Tarnfield's own accounts and roles. The permission checks for each role are already made on the server.
- **The record shows tampering but cannot stop a database owner.** Each entry is linked to the one before, so a changed entry is found. A copy kept elsewhere would be the next step.
- **Volume is untested.** The desk holds a handful of submissions, not 1,200 a month.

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
| `src/lib/locate.ts` | The check that a value stands on its line, in its row and under its heading |
| `src/lib/barriers.ts`, `src/lib/agents/wording.ts` | What would make this a quote, and the note to the broker |
| `src/lib/what-if.ts` | Trying a new rule without changing anything |
| `src/lib/priority.ts` | What comes first, and working days |
| `src/lib/saved-runs.ts` | Saved runs, matched to a file by its fingerprint |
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
