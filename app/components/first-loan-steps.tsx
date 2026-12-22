import type { getFirstLoanSteps } from "~/models/first-loan.server";

type Steps = Awaited<ReturnType<typeof getFirstLoanSteps>>;

const muted = "text-stone-500 dark:text-stone-400";

const share = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "–";

// Where people stop on the way to lending: a bar for each step, everyone
// and lately side by side, and what the two nudge emails came to
export default function FirstLoanSteps({ recentDays, steps, emails }: Steps) {
  const [joined] = steps;
  return (
    <section aria-labelledby="steps-heading">
      <h2
        id="steps-heading"
        className="text-lg font-semibold text-stone-900 dark:text-stone-100"
      >
        From sign-up to lending
      </h2>
      <p className={`mt-1 text-sm ${muted}`}>
        How many people have done each, in any order. A shared shelf counts for
        everyone on it.
      </p>
      <table className="mt-4 w-full max-w-3xl text-sm text-stone-700 dark:text-stone-300">
        <thead>
          <tr className={`text-xs ${muted}`}>
            <th scope="col" className="pb-2 text-left font-normal">
              <span className="sr-only">Step</span>
            </th>
            <th scope="col" className="hidden pb-2 sm:table-cell">
              <span className="sr-only">Share of everyone</span>
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Everyone
            </th>
            <th scope="col" className="pb-2 pl-4 text-right font-normal">
              Last {recentDays} days
            </th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step) => (
            <tr key={step.label}>
              <th scope="row" className="py-1.5 pr-4 text-left font-normal sm:whitespace-nowrap">
                {step.label}
              </th>
              <td className="hidden w-full py-1.5 sm:table-cell" aria-hidden="true">
                <div className="h-2.5 rounded-sm bg-stone-100 dark:bg-stone-900">
                  <div
                    className="h-full rounded-sm bg-stone-500 dark:bg-stone-400"
                    style={{ width: joined.all ? `${(step.all / joined.all) * 100}%` : 0 }}
                  />
                </div>
              </td>
              <Count value={step.all} of={joined.all} />
              <Count value={step.recent} of={joined.recent} />
            </tr>
          ))}
        </tbody>
      </table>
      <p className={`mt-2 text-xs ${muted}`}>
        Last {recentDays} days is people who signed up then, so the newest have
        had less time.
      </p>

      <h3 className="mt-6 text-sm font-semibold text-stone-900 dark:text-stone-100">
        Emails to people who stopped
      </h3>
      <ul className="mt-1.5 space-y-1 text-sm text-stone-700 dark:text-stone-300">
        {emails.map((email) => (
          <li key={email.label}>
            {email.label}:{" "}
            {email.sent
              ? `${email.sent.toLocaleString("en-US")} sent, ${email.since.toLocaleString("en-US")} (${share(email.since, email.sent)}) ${email.did}`
              : "none sent yet"}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Count({ value, of }: { value: number; of: number }) {
  return (
    <td className="whitespace-nowrap py-1.5 pl-4 text-right tabular-nums">
      {value.toLocaleString("en-US")}
      <span className={`ml-2 inline-block w-9 ${muted}`}>{share(value, of)}</span>
    </td>
  );
}
