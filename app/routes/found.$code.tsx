import { isbot } from "isbot";
import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from "react-router";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import invariant from "tiny-invariant";

import BookCover from "~/components/book-cover";
import { primaryButton, quietButton, textField } from "~/components/ui";
import { formatDate } from "~/dates";
import { PLACE_MAX } from "~/found-copy";
import {
  countScan,
  getFoundCopy,
  holderOf,
  passOn,
  pickUp,
  pickUpByEmail,
  readersOf,
  readPassToken,
  tidyPlace,
} from "~/models/found-copy.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { seo } from "~/seo";
import { getUser } from "~/session.server";
import { timeZoneFromRequest } from "~/time-zone";
import { HONEYPOT_FIELD, looksLikeBot } from "~/utils";

// Where the QR sticker inside a found book leads: what the book is, where
// this copy has been, and a tap to take it home (onto your shelf) and,
// once read, to leave it for the next person

export const meta: MetaFunction<typeof loader> = ({ loaderData }) =>
  seo({
    title: loaderData?.copy
      ? `You found ${loaderData.copy.title}`
      : "Found a book?",
    description:
      "Someone left this book for you to find. See where it's been, then pass it on.",
    noindex: true,
  });

export const handle = { breadcrumb: () => <span>Found a book</span> };

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  invariant(params.code, "code not found");
  const copy = await getFoundCopy(params.code);
  if (!copy)
    return data(
      {
        copy: null,
        trail: [],
        readers: 0,
        mine: false,
        signedIn: false,
        held: false,
        passToken: null,
        renderedAt: 0,
      },
      { status: 404 },
    );
  const url = pageUrl(request);
  if (copy.code !== params.code)
    return redirect(`/found/${copy.code}${url.search}`);
  const user = await getUser(request);
  if (
    !isbot(request.headers.get("user-agent")) &&
    !(user && (await isUserAdmin(user.id)))
  ) {
    await countScan(copy.id);
  }
  const timeZone = timeZoneFromRequest(request);
  const holder = holderOf(copy.events);
  // From the welcome email: whoever has it, with no password to sign in with
  const pass = passerFrom(url.searchParams.get("pass"), copy.id);
  const passToken =
    pass && holder?.userId === pass.userId
      ? url.searchParams.get("pass")
      : null;
  const me = user?.id ?? (passToken ? pass?.userId : null);
  return data({
    copy: {
      code: copy.code,
      title: copy.title,
      author: copy.author,
      cover: copy.cover,
    },
    trail: copy.events.map((event) => ({
      id: event.id,
      kind: event.kind,
      place: event.place,
      who:
        me && event.userId === me ? "You" : event.user?.firstname || "Someone",
      when: formatDate(
        event.createdAt,
        { month: "short", day: "numeric", year: "numeric" },
        timeZone,
      ),
    })),
    readers: readersOf(copy.events),
    mine: Boolean(me && holder?.userId === me),
    held: Boolean(holder),
    signedIn: Boolean(user),
    passToken,
    renderedAt: Date.now(),
  });
};

// Who a pass-on link is for, if it's real and for this copy
function passerFrom(token: string | null, copyId: string) {
  const pass = token
    ? readPassToken(token, process.env.SESSION_SECRET as string)
    : null;
  return pass?.copyId === copyId ? pass : null;
}

export const action = async ({ params, request }: ActionFunctionArgs) => {
  invariant(params.code, "code not found");
  const user = await getUser(request);
  const back = `/found/${params.code}`;
  const formData = await request.formData();
  const place = tidyPlace(formData.get("place"));

  if (formData.get("intent") === "pass") {
    const copy = await getFoundCopy(params.code);
    const passer = copy
      ? passerFrom(String(formData.get("pass") ?? ""), copy.id)
      : null;
    const who = user?.id ?? passer?.userId;
    if (!who) return redirect(`/login?redirectTo=${encodeURIComponent(back)}`);
    if (!place)
      return data(
        {
          error:
            "Say roughly where you left it, so the next reader's story starts somewhere.",
        },
        { status: 400 },
      );
    await passOn(params.code, who, place);
    return redirect(`${back}?passed=1`);
  }

  if (user) {
    await pickUp(params.code, user, place);
    return redirect(`${back}?picked=1`);
  }
  // No account: just an email address
  if (isbot(request.headers.get("user-agent")) || looksLikeBot(formData)) {
    return data(
      { error: "Something went wrong. Please try again." },
      { status: 400 },
    );
  }
  const result = await pickUpByEmail(params.code, {
    email: String(formData.get("email") ?? ""),
    name: String(formData.get("name") ?? ""),
    place,
  });
  if (result.ok) return data({ pickedBy: result.email });
  if ("signIn" in result) return data({ signIn: true as const });
  return data({ error: result.error }, { status: 400 });
};

const muted = "text-stone-600 dark:text-stone-300";
const labelClass =
  "block text-sm font-medium text-stone-700 dark:text-stone-300";

function step(kind: string, who: string) {
  if (kind === "left") return "Left out to be found";
  if (kind === "picked") return `${who} picked it up`;
  return `${who} passed it on`;
}

export default function Found() {
  const { copy, trail, readers, mine, held, signedIn, passToken, renderedAt } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const [params] = useSearchParams();
  const said = params.has("passed")
    ? "Thanks for passing it on. We'll keep its trail here, so you can see where it goes next."
    : params.has("picked") && mine
      ? "It's on your shelf. When you've read it, come back here to pass it on."
      : null;
  const error = actionData && "error" in actionData ? actionData.error : null;
  const pickedBy =
    actionData && "pickedBy" in actionData ? actionData.pickedBy : null;
  const signIn = Boolean(actionData && "signIn" in actionData);
  const back = `/found/${copy?.code ?? ""}`;

  if (!copy) {
    return (
      <main className="mx-auto w-full max-w-md px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-stone-900 dark:text-stone-50">
          We don&apos;t know that book
        </h1>
        <p className={`mt-3 ${muted}`}>
          Check the code on the sticker and try again. It&apos;s five letters
          and numbers, under the square code.
        </p>
        <Link to="/" className={`${primaryButton("lg")} mt-6 inline-block`}>
          What is Stacks?
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-md px-6 py-10 md:py-14">
      <div className="flex items-center gap-4">
        <div className="w-24 flex-shrink-0">
          <BookCover
            cover={copy.cover || null}
            title={copy.title}
            author={copy.author}
            alt=""
            className="aspect-[2/3]"
            eager
          />
        </div>
        <div className="min-w-0">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            {mine || pickedBy
              ? "It's yours for now"
              : "Someone left this for you"}
          </p>
          <h1 className="text-balance text-2xl font-semibold text-stone-900 dark:text-stone-50">
            {copy.title}
          </h1>
          {copy.author ? (
            <p className={`mt-0.5 ${muted}`}>{copy.author}</p>
          ) : null}
        </div>
      </div>

      {said ? (
        <p
          role="status"
          className="mt-6 rounded-lg bg-stone-100 px-4 py-3 text-sm text-stone-800 dark:bg-stone-900 dark:text-stone-200"
        >
          {said}
        </p>
      ) : null}

      <p className={`mt-6 ${muted}`}>
        {readers === 0
          ? "You're the first to find this copy. It's free: take it home, read it, then leave it somewhere for the next person."
          : `This copy has been read by ${readers} ${readers === 1 ? "person" : "people"} so far. It's free: take it home, read it, then leave it somewhere for the next person.`}
      </p>

      <section aria-labelledby="trail-heading" className="mt-8">
        <h2
          id="trail-heading"
          className="text-sm font-semibold text-stone-900 dark:text-stone-100"
        >
          Where it&apos;s been
        </h2>
        {trail.length ? (
          <ol className="mt-3 space-y-3 border-l border-stone-200 pl-4 dark:border-stone-800">
            {trail.map((event) => (
              <li key={event.id} className="relative text-sm">
                <span
                  aria-hidden
                  className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-stone-400 dark:bg-stone-500"
                />
                <p className="text-stone-900 dark:text-stone-100">
                  {step(event.kind, event.who)}
                  {event.place ? (
                    <span className={muted}> · {event.place}</span>
                  ) : null}
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {event.when}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className={`mt-2 text-sm ${muted}`}>
            Nowhere yet. You&apos;re where its story starts.
          </p>
        )}
      </section>

      {mine ? (
        <Form
          method="post"
          className="mt-8 space-y-3 rounded-xl bg-stone-50 p-4 dark:bg-stone-900"
        >
          {passToken ? (
            <input type="hidden" name="pass" value={passToken} />
          ) : null}
          <h2 className="font-semibold text-stone-900 dark:text-stone-100">
            Finished it?
          </h2>
          <p className={`text-sm ${muted}`}>
            Leave it somewhere someone will find it: a bench, a café shelf, a
            Little Free Library. Then tell us roughly where.
          </p>
          <div>
            <label htmlFor="place" className={labelClass}>
              Where did you leave it?
            </label>
            <input
              id="place"
              name="place"
              required
              maxLength={PLACE_MAX}
              placeholder="A café in Leeds"
              aria-describedby="found-error"
              className={`mt-1 ${textField}`}
            />
          </div>
          {error ? (
            <p
              id="found-error"
              role="alert"
              className="text-sm text-stone-900 dark:text-stone-100"
            >
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            name="intent"
            value="pass"
            disabled={busy}
            className={quietButton("lg")}
          >
            I passed it on
          </button>
        </Form>
      ) : pickedBy ? (
        <div
          role="status"
          className="mt-8 space-y-2 rounded-xl bg-stone-50 p-4 dark:bg-stone-900"
        >
          <h2 className="font-semibold text-stone-900 dark:text-stone-100">
            It&apos;s yours. Enjoy it.
          </h2>
          <p className={`text-sm ${muted}`}>
            We&apos;ve emailed {pickedBy} a link for when you&apos;re done:
            leave the book somewhere, tap the link, and say roughly where.
            We&apos;ll email you whenever someone finds it after you.
          </p>
        </div>
      ) : signIn ? (
        <div className="mt-8 space-y-3 rounded-xl bg-stone-50 p-4 dark:bg-stone-900">
          <p className={`text-sm ${muted}`}>
            That address already has a Stacks account. Sign in to take the book
            onto your shelf.
          </p>
          <Link
            to={`/login?redirectTo=${encodeURIComponent(back)}`}
            className={`${primaryButton("lg")} inline-block`}
          >
            Sign in
          </Link>
        </div>
      ) : signedIn ? (
        <Form method="post" className="mt-8 space-y-3">
          <div>
            <label htmlFor="place" className={labelClass}>
              Where did you find it?{" "}
              <span className="font-normal text-stone-500">(optional)</span>
            </label>
            <input
              id="place"
              name="place"
              maxLength={PLACE_MAX}
              placeholder="A bench in Hyde Park"
              className={`mt-1 ${textField}`}
            />
          </div>
          <button
            type="submit"
            name="intent"
            value="pick"
            disabled={busy}
            className={`${primaryButton("lg")} w-full`}
          >
            {held ? "I've got it now" : "I picked this up"}
          </button>
          <p className="text-center text-sm text-stone-500 dark:text-stone-400">
            It goes on your Stacks shelf until you pass it on.
          </p>
        </Form>
      ) : (
        <Form
          method="post"
          className="mt-8 space-y-3 rounded-xl border border-stone-200 p-4 dark:border-stone-800"
        >
          <h2 className="font-semibold text-stone-900 dark:text-stone-100">
            Taking it?
          </h2>
          <p className={`text-sm ${muted}`}>
            Leave your email and we&apos;ll tell you when the next person finds
            it.
          </p>
          <div>
            <label htmlFor="email" className={labelClass}>
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              aria-describedby="found-error"
              className={`mt-1 ${textField}`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="name" className={labelClass}>
                First name{" "}
                <span className="font-normal text-stone-500">(optional)</span>
              </label>
              <input
                id="name"
                name="name"
                autoComplete="given-name"
                maxLength={60}
                className={`mt-1 ${textField}`}
              />
            </div>
            <div>
              <label htmlFor="place" className={labelClass}>
                Found it where?{" "}
                <span className="font-normal text-stone-500">(optional)</span>
              </label>
              <input
                id="place"
                name="place"
                maxLength={PLACE_MAX}
                placeholder="A bench"
                className={`mt-1 ${textField}`}
              />
            </div>
          </div>
          {/* Hidden from people and screen readers; bots fill it in */}
          <div
            aria-hidden="true"
            className="absolute -left-[9999px] h-px w-px overflow-hidden"
          >
            <label htmlFor={HONEYPOT_FIELD}>Website</label>
            <input
              id={HONEYPOT_FIELD}
              name={HONEYPOT_FIELD}
              type="text"
              tabIndex={-1}
              autoComplete="off"
              defaultValue=""
            />
          </div>
          <input type="hidden" name="renderedAt" value={renderedAt} />
          {error ? (
            <p
              id="found-error"
              role="alert"
              className="text-sm text-stone-900 dark:text-stone-100"
            >
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            name="intent"
            value="pick"
            disabled={busy}
            className={`${primaryButton("lg")} w-full`}
          >
            {held ? "I've got it now" : "I picked this up"}
          </button>
          <p className="text-center text-sm text-stone-500 dark:text-stone-400">
            Already on Stacks?{" "}
            <Link
              to={`/login?redirectTo=${encodeURIComponent(back)}`}
              className="underline underline-offset-2"
            >
              Sign in
            </Link>{" "}
            instead.
          </p>
        </Form>
      )}

      <p
        className={`mt-10 border-t border-stone-200 pt-6 text-sm dark:border-stone-800 ${muted}`}
      >
        <Link
          to="/"
          className="font-medium text-stone-900 underline underline-offset-2 dark:text-stone-100"
        >
          Stacks
        </Link>{" "}
        is a free app for lending books to friends and keeping track of the ones
        you own.
      </p>
    </main>
  );
}
