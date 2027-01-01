/** Checks that every page counts the same submissions. Both the read and the unread desk are held to it. */
import assert from "node:assert/strict";
import { USERS } from "../src/lib/domain";

const [maya] = USERS;
export async function agree() {
  const desk = await import("../src/lib/desk"), filters = await import("../src/lib/filters"), fig = await import("../src/lib/figures");
  const { rows, subs: all } = await desk.getDesk(), F = await desk.getFigures(), list = (key: string, me = maya) => filters.listed(rows, key, me), ids = (x: { id: string }[]) => x.map((r) => r.id).sort();
  assert.deepEqual(ids(F.open), ids(list(""))); assert.deepEqual(ids(F.late), ids(list("over"))); assert.deepEqual(ids(F.decided), ids(list("decided"))); assert.deepEqual(ids(F.week), ids(list("week"))); assert.deepEqual(ids(F.against), ids(list("againstweek")));
  for (const [key, who] of [["maya", "u1"], ["rob", "u2"], ["helen", "u5"], ["ingrid", "u3"], ["brokers", "broker"]]) assert.deepEqual(ids(F.held(who)), ids(list(key)));
  assert.equal(F.matched.length + F.against.length, F.week.length); assert.equal(F.deciders.reduce((n, d) => n + d.rows.length, 0), F.week.length);
  // Every submission is in one outcome, and the outcomes add up to everything insured.
  assert.deepEqual(ids(F.outcomes.flatMap((o) => o.rows)), ids(rows)); assert.equal(F.outcomes.reduce((n, o) => n + o.value, 0), fig.total(rows)); assert.equal(F.value, fig.total(list("")));
  // Every open submission stands in one group, and every referral, decline and quote against the agents is listed once.
  assert.deepEqual(ids(F.way.flatMap((w) => w.rows)), ids(F.open)); assert.equal(F.way.reduce((n, w) => n + w.value, 0), F.value); assert.ok(F.against.every((r) => F.notable.some((t) => t.r.id === r.id)));
  assert.equal(F.brokers.reduce((n, b) => n + b.rows.length, 0), rows.length); assert.equal(F.replied.length <= F.asked.length, true);
  // The reads on Intelligence are the ones Home counts, and their times give the same average.
  assert.equal(F.reads.length, F.work.done.length); assert.equal(F.work.documents, all.filter((s) => s.run_status === "done").reduce((n, s) => n + s.docs, 0));
  const secs = F.reads.flatMap((x) => (x.secs === null ? [] : [x.secs])); assert.ok(Math.abs((F.work.average ?? 0) - (fig.mean(secs) ?? 0)) < 1e-9);
  for (const x of F.points(rows)) assert.equal(x.n, F.reads.find((y) => y.r.id === x.r.id)!.points);
  // The policy system: every decided submission is sent, waiting, or a short sample record, and never two of these.
  assert.deepEqual(ids([...F.policy.waiting.map((w) => w.r), ...F.policy.sent.filter((x) => !x.reopened).map((x) => x.r), ...F.policy.short]), ids(list("decided"))); assert.deepEqual(ids(F.unread), ids(list("read")));
  return F;
}
