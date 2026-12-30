import { NewSubmissionForm } from "@/components/new-submission-form";
import { requireUser } from "@/lib/auth";
import { policySystemData } from "@/standins/policy-system";
export const metadata = { title: "Add a submission" };
export default async function New() {
  await requireUser();
  return (
    <div className="page narrow">
      <h1>Add a submission</h1>
      <p className="muted lead">In daily use, submissions arrive from the shared inbox. Use this page for one that came another way.</p>
      <NewSubmissionForm brokers={policySystemData.brokers.map((b) => b.name)} />
    </div>
  );
}
