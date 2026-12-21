import { useEffect, useRef } from "react";
import { data, Form, redirect, useActionData, useNavigation, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";

import Layout from "~/components/layout";
import { primaryButton, sectionHeading, textField } from "~/components/ui";
import { createBook } from "~/models/book.server";
import { notifyWanters } from "~/models/wish.server";
import { LIMIT_MESSAGES } from "~/plan";
import { roomForBooks } from "~/plan.server";
import { seo } from "~/seo";
import { requireUserId } from "~/session.server";

// A book Open Library doesn't have, typed in: a title and an author, and
// the rest if you like. Its page, where it opens next, has the way to add
// a cover. Search links here when it comes up short.

export const meta: MetaFunction = () =>
  seo({ title: "Add a book by hand", noindex: true });

export const handle = {
  breadcrumbs: () => [
    { label: "My shelf", href: "/books" },
    { label: "Add a book by hand" },
  ],
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireUserId(request);
  return null;
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const userId = await requireUserId(request);
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const title = text("title");
  const author = text("author");
  const errors = {
    title: title ? null : "What's it called?",
    author: author ? null : "Who wrote it?",
    limit: null as string | null,
  };
  if (errors.title || errors.author) return data({ errors }, { status: 400 });
  if ((await roomForBooks(userId)) < 1) {
    return data({ errors: { ...errors, limit: LIMIT_MESSAGES.books } }, { status: 403 });
  }

  const book = await createBook({
    title,
    author,
    body: text("body"),
    cover: "",
    datePublished: text("datePublished") || null,
    userId,
  });
  await notifyWanters(userId, [book]);
  return redirect(`/books/${book.id}`);
};

const label = "mb-1 block text-sm font-medium text-stone-700 dark:text-stone-200";
const optional = "font-normal text-stone-500 dark:text-stone-400";
const problem = "mt-1 text-sm text-danger-700 dark:text-danger-400";

export default function NewBookPage() {
  const [searchParams] = useSearchParams();
  const errors = useActionData<typeof action>()?.errors;
  const saving = useNavigation().state !== "idle";
  const titleRef = useRef<HTMLInputElement>(null);
  const authorRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (errors?.title) titleRef.current?.focus();
    else if (errors?.author) authorRef.current?.focus();
  }, [errors]);

  return (
    <Layout title="Add a book by hand">
      <section className="max-w-xl">
        <h2 className={sectionHeading}>Add a book by hand</h2>
        <p className="mt-1 text-pretty text-stone-500 dark:text-stone-400">
          For books that search can&apos;t find. You can add a cover on its page next.
        </p>
        <Form method="post" className="mt-5 space-y-5">
          <div>
            <label htmlFor="title" className={label}>Title</label>
            <input
              ref={titleRef}
              id="title"
              name="title"
              required
              defaultValue={searchParams.get("title") ?? ""}
              aria-invalid={errors?.title ? true : undefined}
              aria-describedby={errors?.title ? "title-error" : undefined}
              className={textField}
            />
            {errors?.title ? <p id="title-error" role="alert" className={problem}>{errors.title}</p> : null}
          </div>
          <div>
            <label htmlFor="author" className={label}>Author</label>
            <input
              ref={authorRef}
              id="author"
              name="author"
              required
              aria-invalid={errors?.author ? true : undefined}
              aria-describedby={errors?.author ? "author-error" : undefined}
              className={textField}
            />
            {errors?.author ? <p id="author-error" role="alert" className={problem}>{errors.author}</p> : null}
          </div>
          <div>
            <label htmlFor="datePublished" className={label}>
              Year published <span className={optional}>(optional)</span>
            </label>
            <input id="datePublished" name="datePublished" inputMode="numeric" className={`${textField} max-w-32`} />
          </div>
          <div>
            <label htmlFor="body" className={label}>
              What it&apos;s about <span className={optional}>(optional)</span>
            </label>
            <textarea id="body" name="body" rows={4} className={`${textField} leading-relaxed`} />
          </div>
          {errors?.limit ? <p role="alert" className={problem}>{errors.limit}</p> : null}
          <button type="submit" disabled={saving} className={primaryButton("lg")}>
            {saving ? "Adding…" : "Add to my shelf"}
          </button>
        </Form>
      </section>
    </Layout>
  );
}
