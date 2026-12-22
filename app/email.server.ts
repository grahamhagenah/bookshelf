import { Resend } from "resend";

import { groupPath } from "~/group-links";
import type { Digest } from "~/models/digest.server";
import type { EmailKind } from "~/models/user.server";
import { unsubscribeUrl } from "~/unsubscribe.server";
import { coverSrc, isDemoEmail } from "~/utils";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const APP_URL = process.env.APP_URL || "http://localhost:3000";
const FROM_EMAIL = process.env.FROM_EMAIL || "Stacks <onboarding@resend.dev>";

// ---- One look for every email ----
// The site's stone palette and its one green, inline because email clients
// drop stylesheets

const ink = "#1c1917";
const body = "#44403c";
const muted = "#78716c";
const faint = "#a8a29e";
const line = "#e7e5e4";
const page = "#fafaf9";
const green = "#1f6b4e";
const red = "#b91c1c";
const font =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const esc = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );

const plural = (n: number, word: string) =>
  `${n} ${n === 1 ? word : `${word}s`}`;

// The logo and name, a white card for the message, and a quiet footer.
// The preheader is the line inboxes show beside the subject.
// The wordmark, linking home: a picture, since mail clients don't load
// the serif. It's drawn at twice this size, 150 by 45, for sharp screens.
// From public/, at an address that stays put: imported, the build inlined
// it (it's under Vite's 4 KB limit) and the address came out as the site
// followed by raw image data, which no mail client could show. A hashed
// asset would also vanish from under old emails at the next deploy.
const WORDMARK = `${APP_URL}/wordmark.png`;
const brand = (width: number, margin = "0") => `
      <a href="${APP_URL}" style="display: inline-block; margin: ${margin};"><img src="${WORDMARK}" width="${width}" height="${Math.round((width * 45) / 150)}" alt="Stacks" style="display: block; border: 0;"></a>`;

function layout({
  preheader,
  masthead = "",
  content,
  footer,
}: {
  preheader: string;
  // A full-bleed strip at the top of the card, above the message. It
  // carries the brand itself, so none goes above the card.
  masthead?: string;
  content: string;
  footer: string;
}) {
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
  </head>
  <body style="margin: 0; padding: 32px 16px; background: ${page}; font-family: ${font}; color: ${ink};">
    <div style="display: none; max-height: 0; overflow: hidden;">${esc(preheader)}</div>
    <div style="max-width: 560px; margin: 0 auto;">
      ${masthead ? "" : brand(80, "0 0 16px")}
      <div style="background: #ffffff; border: 1px solid ${line}; border-radius: 12px; overflow: hidden;">
        ${masthead}
        <div style="padding: 28px 24px;">
        ${content}
        </div>
      </div>
      <p style="margin: 16px 4px 0; font-size: 12px; line-height: 1.5; color: ${faint};">${footer}</p>
    </div>
  </body>
</html>`;
}

const paragraph = (html: string) =>
  `<p style="margin: 0 0 16px; font-size: 16px; line-height: 1.55; color: ${body};">${html}</p>`;

function button(href: string, label: string) {
  return `<p style="margin: 24px 0 0;"><a href="${href}" style="display: inline-block; background: ${green}; color: #ffffff; padding: 12px 22px; border-radius: 8px; text-decoration: none; font-size: 15px; font-weight: 600;">${esc(label)}</a></p>`;
}

const footerLink = (href: string, label: string) =>
  `<a href="${href}" style="color: ${muted};">${esc(label)}</a>`;

// Every email someone can opt out of ends with a link that turns off just
// that kind, no sign-in needed, beside a link to all their settings
const optOutFooter = (
  userId: string | undefined,
  kind: EmailKind,
  label: string,
) =>
  [
    userId ? footerLink(unsubscribeUrl(userId, kind), label) : null,
    footerLink(`${APP_URL}/account`, "Email settings"),
  ]
    .filter(Boolean)
    .join(" · ");

const optOutText = (
  userId: string | undefined,
  kind: EmailKind,
  label: string,
) =>
  userId
    ? `${label}: ${unsubscribeUrl(userId, kind)}`
    : `Email settings: ${APP_URL}/account`;

// Lets inboxes show their own Unsubscribe button (RFC 8058)
const optOutHeaders = (userId: string, kind: EmailKind) => ({
  "List-Unsubscribe": `<${unsubscribeUrl(userId, kind)}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

// Covers go out as full addresses; a book without one gets a plain tile
function cover(url: string | null | undefined, width: number) {
  const height = Math.round(width * 1.5);
  const box = `width: ${width}px; height: ${height}px; border-radius: 3px;`;
  if (!url)
    return `<div style="${box} background: #f5f5f4; border: 1px solid ${line};"></div>`;
  const src = coverSrc(url, "M");
  const absolute = src.startsWith("/") ? `${APP_URL}${src}` : src;
  return `<img src="${absolute}" width="${width}" height="${height}" alt="" style="${box} display: block; object-fit: cover; background: #f5f5f4; border: 0;">`;
}

// A note's own line breaks, kept, after escaping
const paragraphs = (text: string) => esc(text).replace(/\n/g, "<br>");

const bookLink = (id: string | null, title: string) =>
  id
    ? `<a href="${APP_URL}/books/${id}" style="color: ${ink}; font-weight: 600; text-decoration: none;">${esc(title)}</a>`
    : `<strong style="color: ${ink};">${esc(title)}</strong>`;

async function send(message: {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}) {
  // Someone lent to by name only has a stand-in address that can't
  // receive anything; whatever would have gone to them doesn't go
  if (message.to.endsWith("@stacks.invalid")) {
    return { success: false, error: "No email address for this person" };
  }
  if (!resend) {
    console.log("Email not sent (RESEND_API_KEY not configured):", {
      to: message.to,
      subject: message.subject,
    });
    return { success: false, error: "Email service not configured" };
  }
  try {
    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      ...message,
    });
    if (error) {
      console.error("Failed to send email:", error);
      return { success: false, error: error.message };
    }
    return { success: true, id: data?.id };
  } catch (error) {
    console.error("Error sending email:", error);
    return { success: false, error: String(error) };
  }
}

// ---- Someone wants to borrow a book ----

export function renderBookRequest({
  toUserId,
  toName,
  requesterName,
  bookTitle,
  bookAuthor,
  bookCover,
  message,
}: {
  toUserId?: string;
  toName: string;
  requesterName: string;
  bookTitle: string;
  bookAuthor?: string | null;
  bookCover?: string | null;
  // What the borrower said with the request
  message?: string | null;
}) {
  const link = `${APP_URL}/notifications`;
  const subject = `${requesterName} wants to borrow ${bookTitle}`;
  const note = message?.trim() || null;
  const html = layout({
    preheader: `Say yes or no from your notifications.`,
    content: `
        ${paragraph(`Hi ${esc(toName)}, <strong style="color: ${ink};">${esc(requesterName)}</strong> would like to borrow a book from your shelf.`)}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 8px 0 0; border-collapse: collapse;">
          <tr>
            <td style="padding: 0 16px 0 0; vertical-align: top;">${cover(bookCover, 64)}</td>
            <td style="vertical-align: middle;">
              <p style="margin: 0; font-size: 18px; font-weight: 600; line-height: 1.3; color: ${ink};">${esc(bookTitle)}</p>
              ${bookAuthor ? `<p style="margin: 4px 0 0; font-size: 15px; color: ${muted};">${esc(bookAuthor)}</p>` : ""}
            </td>
          </tr>
        </table>
        ${note ? `<blockquote style="margin: 16px 0 0; padding: 0 0 0 12px; border-left: 2px solid ${line}; font-size: 15px; line-height: 1.5; color: ${body}; white-space: pre-wrap;">${esc(note)}</blockquote>` : ""}
        ${button(link, "See the request")}`,
    footer: optOutFooter(
      toUserId,
      "requests",
      "Stop emails about borrow requests",
    ),
  });
  const text = `Hi ${toName},

${requesterName} would like to borrow ${bookTitle}${bookAuthor ? ` by ${bookAuthor}` : ""} from your shelf.
${note ? `\nThey said: ${note}\n` : ""}
Say yes or no here: ${link}

${optOutText(toUserId, "requests", "Stop emails about borrow requests")}`;
  return { subject, html, text };
}

export async function sendBookRequestEmail({
  toEmail,
  ...details
}: Parameters<typeof renderBookRequest>[0] & {
  toEmail: string;
  toUserId: string;
}) {
  // Demo sandbox addresses are undeliverable by design
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderBookRequest(details),
    headers: optOutHeaders(details.toUserId, "requests"),
  });
}

// ---- A borrower asked for more time ----

export function renderExtensionRequest({
  toUserId,
  toName,
  borrowerName,
  bookTitle,
  weeks,
  note,
  dueDate,
}: {
  toUserId?: string;
  toName: string;
  borrowerName: string;
  bookTitle: string;
  weeks: number;
  // What the borrower said with it
  note?: string | null;
  // When it's due back now, already written out for the owner
  dueDate?: string | null;
}) {
  const link = `${APP_URL}/notifications`;
  const more = `${weeks} more ${weeks === 1 ? "week" : "weeks"}`;
  const subject = `${borrowerName} would like ${more} with ${bookTitle}`;
  const due = dueDate ? ` It's due back ${dueDate}.` : "";
  const said = note?.trim() || null;
  const html = layout({
    preheader: `Say yes or no from your notifications.`,
    content: `
        ${paragraph(`Hi ${esc(toName)}, <strong style="color: ${ink};">${esc(borrowerName)}</strong> would like ${more} with <strong style="color: ${ink};">${esc(bookTitle)}</strong>.${esc(due)}`)}
        ${said ? `<blockquote style="margin: 16px 0 0; padding: 0 0 0 12px; border-left: 2px solid ${line}; font-size: 15px; line-height: 1.5; color: ${body}; white-space: pre-wrap;">${esc(said)}</blockquote>` : ""}
        ${button(link, "See the request")}`,
    footer: optOutFooter(
      toUserId,
      "requests",
      "Stop emails about borrow requests",
    ),
  });
  const text = `Hi ${toName},

${borrowerName} would like ${more} with ${bookTitle}.${due}
${said ? `\nThey said: ${said}\n` : ""}
Say yes or no here: ${link}

${optOutText(toUserId, "requests", "Stop emails about borrow requests")}`;
  return { subject, html, text };
}

export async function sendExtensionRequestEmail({
  toEmail,
  ...details
}: Parameters<typeof renderExtensionRequest>[0] & {
  toEmail: string;
  toUserId: string;
}) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderExtensionRequest(details),
    headers: optOutHeaders(details.toUserId, "requests"),
  });
}

// ---- The owner answered a borrow request ----

export function renderRequestAnswer({
  toUserId,
  toName,
  ownerName,
  bookTitle,
  bookId,
  approved,
  message,
}: {
  toUserId?: string;
  toName: string;
  ownerName: string;
  bookTitle: string;
  bookId?: string | null;
  approved: boolean;
  // What the owner said with their answer
  message?: string | null;
}) {
  const note = message?.trim() || null;
  const link =
    approved && bookId
      ? `${APP_URL}/books/${bookId}`
      : `${APP_URL}/notifications`;
  const subject = approved
    ? `${ownerName} is lending you ${bookTitle}`
    : `${ownerName} can't lend ${bookTitle} right now`;
  const lead = approved
    ? `Hi ${esc(toName)}, <strong style="color: ${ink};">${esc(ownerName)}</strong> said yes: ${bookBold(bookTitle)} is yours to borrow.`
    : `Hi ${esc(toName)}, <strong style="color: ${ink};">${esc(ownerName)}</strong> can't lend ${bookBold(bookTitle)} right now.`;
  const html = layout({
    preheader:
      note ?? (approved ? "Time to pick it up." : "Maybe another time."),
    content: `
        ${paragraph(lead)}
        ${note ? `<blockquote style="margin: 0 0 16px; padding: 0 0 0 12px; border-left: 2px solid ${line}; font-size: 15px; line-height: 1.5; color: ${body}; white-space: pre-wrap;">${esc(note)}</blockquote>` : ""}
        ${button(link, approved ? "See the book" : "Open Stacks")}`,
    footer: optOutFooter(
      toUserId,
      "requests",
      "Stop emails about borrow requests",
    ),
  });
  const text = `Hi ${toName},

${approved ? `${ownerName} said yes: ${bookTitle} is yours to borrow.` : `${ownerName} can't lend ${bookTitle} right now.`}
${note ? `\nThey said: ${note}\n` : ""}
${link}

${optOutText(toUserId, "requests", "Stop emails about borrow requests")}`;
  return { subject, html, text };
}

const bookBold = (title: string) =>
  `<strong style="color: ${ink};">${esc(title)}</strong>`;

export async function sendRequestAnswerEmail({
  toEmail,
  ...details
}: Parameters<typeof renderRequestAnswer>[0] & {
  toEmail: string;
  toUserId: string;
}) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderRequestAnswer(details),
    headers: optOutHeaders(details.toUserId, "requests"),
  });
}

// ---- A book lent by name only is late back ----

// The lender's reminder, since there's no one else to send it to: who has
// the book, since when, and when it was due
export function renderLoanLate({
  toUserId,
  toName,
  borrowerName,
  title,
  bookId,
  borrowedAt,
  dueDate,
  timeZone,
}: {
  toUserId: string;
  toName: string;
  borrowerName: string;
  title: string;
  bookId: string;
  borrowedAt: Date | null;
  dueDate: Date;
  // The owner's, from their browser; UTC until it's said
  timeZone?: string | null;
}) {
  const link = `${APP_URL}/books/${bookId}`;
  const since = borrowedAt ? ` since ${longDay(borrowedAt, timeZone)}` : "";
  const subject = `${title} is late back from ${borrowerName}`;
  const html = layout({
    preheader: `It was due on ${longDay(dueDate, timeZone)}.`,
    content: `
        ${paragraph(`Hi ${esc(toName)}, <strong style="color: ${ink};">${esc(borrowerName)}</strong> has had ${bookBold(title)}${esc(since)}, and it was due back on ${esc(longDay(dueDate, timeZone))}.`)}
        ${paragraph(`You lent it by name, so this reminder comes to you. Time to ask for it, or give ${esc(borrowerName)} more time.`)}
        ${button(link, "See the loan")}`,
    footer: optOutFooter(
      toUserId,
      "requests",
      "Stop emails about loans and requests",
    ),
  });
  const text = `Hi ${toName},

${borrowerName} has had ${title}${since}, and it was due back on ${longDay(dueDate, timeZone)}.

You lent it by name, so this reminder comes to you. Time to ask for it, or give ${borrowerName} more time:

${link}

${optOutText(toUserId, "requests", "Stop emails about loans and requests")}`;
  return { subject, html, text };
}

export async function sendLoanLateEmail({
  toEmail,
  ...details
}: Parameters<typeof renderLoanLate>[0] & { toEmail: string }) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderLoanLate(details),
    headers: optOutHeaders(details.toUserId, "requests"),
  });
}

// ---- Someone lent you a book, and you're not on Stacks yet ----

// "May 3", for a due date, on the calendar of whoever set or reads it
const longDay = (date: Date, timeZone: string | null | undefined) =>
  date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: timeZone ?? "UTC",
  });

export function renderLoanInvite({
  toName,
  token,
  loans,
}: {
  toName: string;
  token: string;
  // What they have, newest first; the first is the one this email is about
  loans: {
    title: string;
    author: string;
    cover?: string | null;
    lenderName: string;
    dueDate: Date | null;
    // The lender's: they're the one who said when it's due
    lenderTimeZone?: string | null;
  }[];
}) {
  const [loan, ...others] = loans;
  const timeZone = loan.lenderTimeZone;
  const lender = loan.lenderName;
  const link = `${APP_URL}/lent/${encodeURIComponent(token)}`;
  const subject = `${lender} lent you ${loan.title}`;
  const due = loan.dueDate
    ? ` It's due back on ${longDay(loan.dueDate, timeZone)}.`
    : "";
  const html = layout({
    preheader: `${lender} keeps track of their books on Stacks.${due}`,
    content: `
        ${paragraph(`Hi ${esc(toName)}, <strong style="color: ${ink};">${esc(lender)}</strong> lent you a book.${esc(due)}`)}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 8px 0 16px; border-collapse: collapse;">
          <tr>
            <td style="padding: 0 16px 0 0; vertical-align: top;">${cover(loan.cover, 64)}</td>
            <td style="vertical-align: middle;">
              <p style="margin: 0; font-size: 18px; font-weight: 600; line-height: 1.3; color: ${ink};">${esc(loan.title)}</p>
              <p style="margin: 4px 0 0; font-size: 15px; color: ${muted};">${esc(loan.author)}</p>
            </td>
          </tr>
        </table>
        ${others.length > 0 ? paragraph(`You also have ${others.map((other) => `${bookBold(other.title)} from ${esc(other.lenderName)}`).join(", ")}.`) : ""}
        ${paragraph(`${esc(lender)} keeps track of their books on Stacks. Set up a free account to see when it's due, ask for more time, and borrow from ${esc(lender)}'s shelf.`)}
        ${button(link, "See the loan")}`,
    footer: `If you don't know ${esc(lender)}, ignore this email. Stacks won't email you again unless someone lends you another book.`,
  });
  const text = `Hi ${toName},

${lender} lent you ${loan.title} by ${loan.author}.${due}
${others.length > 0 ? `\nYou also have ${others.map((other) => `${other.title} from ${other.lenderName}`).join(", ")}.\n` : ""}
${lender} keeps track of their books on Stacks. Set up a free account to see when it's due, ask for more time, and borrow from ${lender}'s shelf:

${link}

If you don't know ${lender}, ignore this email. Stacks won't email you again unless someone lends you another book.`;
  return { subject, html, text };
}

export async function sendLoanInviteEmail({
  toEmail,
  ...details
}: Parameters<typeof renderLoanInvite>[0] & { toEmail: string }) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  if (!resend)
    console.log(
      "Loan invite link (email not configured):",
      `${APP_URL}/lent/${encodeURIComponent(details.token)}`,
    );
  return send({ to: toEmail, ...renderLoanInvite(details) });
}

// ---- Found books: a used book left out with a QR sticker inside ----

// Right after someone takes a found book with just their email: it's
// theirs for now, the link that passes it on when they're done, and the
// link that sets up their account whenever they like
export function renderFoundWelcome({
  toUserId,
  toName,
  title,
  author,
  cover: coverUrl,
  passLink,
  claimLink,
}: {
  toUserId: string;
  toName: string;
  title: string;
  author: string;
  cover: string;
  passLink: string;
  // Only for someone without an account yet
  claimLink: string | null;
}) {
  const subject = `${title} is yours for now`;
  const html = layout({
    preheader: "When you've read it, leave it somewhere for the next person.",
    content: `
        ${paragraph(`Hi ${esc(toName)}, you picked up a found book. Enjoy it.`)}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 8px 0 16px; border-collapse: collapse;">
          <tr>
            <td style="padding: 0 16px 0 0; vertical-align: top;">${cover(coverUrl, 64)}</td>
            <td style="vertical-align: middle;">
              <p style="margin: 0; font-size: 18px; font-weight: 600; line-height: 1.3; color: ${ink};">${esc(title)}</p>
              <p style="margin: 4px 0 0; font-size: 15px; color: ${muted};">${esc(author)}</p>
            </td>
          </tr>
        </table>
        ${paragraph("When you've finished, leave it somewhere someone will find it: a bench, a caf&eacute; shelf, a Little Free Library. Then tap below to say roughly where, so the next reader knows where it's been.")}
        ${paragraph("We'll email you whenever someone finds it after you.")}
        ${button(passLink, "I passed it on")}
        ${claimLink ? `<p style="margin: 24px 0 0; font-size: 15px; line-height: 1.55; color: ${body};">Stacks keeps track of the books you own and lend to friends. <a href="${claimLink}" style="color: ${green};">Set up your free account</a> whenever you like.</p>` : ""}`,
    footer: `You're getting this because you picked up a found book and left this address. ${optOutFooter(toUserId, "found", "Stop emails about found books")}`,
  });
  const text = `Hi ${toName},

You picked up ${title}${author ? ` by ${author}` : ""}. Enjoy it.

When you've finished, leave it somewhere someone will find it: a bench, a café shelf, a Little Free Library. Then say roughly where, so the next reader knows where it's been:

${passLink}

We'll email you whenever someone finds it after you.
${
  claimLink
    ? `
Stacks keeps track of the books you own and lend to friends. Set up your free account whenever you like:
${claimLink}
`
    : ""
}
You're getting this because you picked up a found book and left this address.
${optOutText(toUserId, "found", "Stop emails about found books")}`;
  return { subject, html, text };
}

export async function sendFoundWelcomeEmail({
  toEmail,
  ...details
}: Parameters<typeof renderFoundWelcome>[0] & { toEmail: string }) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  if (!resend)
    console.log(
      "Found book pass-on link (email not configured):",
      details.passLink,
    );
  return send({
    to: toEmail,
    ...renderFoundWelcome(details),
    headers: optOutHeaders(details.toUserId, "found"),
  });
}

// Someone else picked up a found book this person once had: where, and
// how far it's gone
export function renderFoundAgain({
  toUserId,
  toName,
  title,
  cover: coverUrl,
  place,
  readers,
  link,
  claimLink,
}: {
  toUserId: string;
  toName: string;
  title: string;
  cover: string;
  place: string | null;
  readers: number;
  link: string;
  // Only for someone without an account yet
  claimLink: string | null;
}) {
  const where = place ? ` at ${place}` : "";
  const subject = `Your copy of ${title} was found again`;
  const html = layout({
    preheader: `It's been read by ${readers} ${readers === 1 ? "person" : "people"} now.`,
    content: `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 0 0 16px; border-collapse: collapse;">
          <tr>
            <td style="padding: 0 16px 0 0; vertical-align: top;">${cover(coverUrl, 56)}</td>
            <td style="vertical-align: middle;">
              ${paragraph(`Hi ${esc(toName)}, someone just picked up ${bookBold(title)}${esc(where)}. It's been read by ${readers} ${readers === 1 ? "person" : "people"} now.`)}
            </td>
          </tr>
        </table>
        ${button(link, "See where it's been")}
        ${claimLink ? `<p style="margin: 24px 0 0; font-size: 15px; line-height: 1.55; color: ${body};">Got books of your own? Stacks keeps track of the ones you lend to friends, so they come back. <a href="${claimLink}" style="color: ${green};">Set up your free account</a>.</p>` : ""}`,
    footer: optOutFooter(toUserId, "found", "Stop emails about found books"),
  });
  const text = `Hi ${toName},

Someone just picked up ${title}${where}. It's been read by ${readers} ${readers === 1 ? "person" : "people"} now.

See where it's been: ${link}
${
  claimLink
    ? `
Got books of your own? Stacks keeps track of the ones you lend to friends, so they come back. Set up your free account: ${claimLink}
`
    : ""
}
${optOutText(toUserId, "found", "Stop emails about found books")}`;
  return { subject, html, text };
}

export async function sendFoundAgainEmail({
  toEmail,
  ...details
}: Parameters<typeof renderFoundAgain>[0] & { toEmail: string }) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderFoundAgain(details),
    headers: optOutHeaders(details.toUserId, "found"),
  });
}

// ---- A link to choose a new password ----

export function renderPasswordReset({
  toName,
  token,
}: {
  toName: string;
  token: string;
}) {
  const link = `${APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
  const html = layout({
    preheader: "Choose a new password for Stacks.",
    content: `
        ${paragraph(`Hi ${esc(toName)}, someone asked to reset the password for your Stacks account. If it was you, tap the button to choose a new one.`)}
        ${button(link, "Choose a new password")}`,
    footer:
      "The link works for an hour, and only once. If you didn't ask for this, ignore this email: your password hasn't changed.",
  });
  const text = `Hi ${toName},

Someone asked to reset the password for your Stacks account. If it was you, choose a new one here:

${link}

The link works for an hour, and only once. If you didn't ask for this, ignore this email: your password hasn't changed.`;
  return { subject: "Reset your Stacks password", html, text };
}

export async function sendPasswordResetEmail({
  toEmail,
  ...details
}: Parameters<typeof renderPasswordReset>[0] & { toEmail: string }) {
  // Demo sandbox addresses are undeliverable by design
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  if (!resend)
    console.log(
      "Password reset link (email not configured):",
      renderPasswordReset(details).text.split("\n")[4],
    );
  return send({ to: toEmail, ...renderPasswordReset(details) });
}

// ---- The weekly digest ----

// "due in 2 days", "due tomorrow", "due today", "3 days late"
function dueWords(days: number) {
  if (days < 0) return `${plural(-days, "day")} late`;
  if (days === 0) return "due today";
  if (days === 1) return "due tomorrow";
  return `due in ${days} days`;
}

// The plain-text version, line by line
function digestLines(digest: Digest) {
  const activity = digest.activity.map((item) => {
    const name = `${item.friend.firstname} ${item.friend.surname}`;
    if (item.kind === "added") {
      const titles = item.books.slice(0, 3).map((book) => book.title);
      const more = item.books.length - titles.length;
      return `${name} added ${item.books.length === 1 ? "" : `${item.books.length} books: `}${titles.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
    }
    if (item.kind === "elsewhere")
      return `${name} wrote about ${item.work.title}: “${item.body}”`;
    if (item.kind === "pick")
      return `${item.group.name} is reading ${item.work.title}, picked by ${item.friend.firstname}`;
    if (item.kind === "loved") return `${name} loved ${item.book.title}`;
    return `${name} wrote about ${item.book.title}${item.body ? `: “${item.body}”` : ""}`;
  });
  const due = digest.due.map(
    (item) =>
      `${item.title} · ${item.direction === "borrowed" ? "back to" : "with"} ${item.person} · ${dueWords(item.days)}`,
  );
  const wanted = digest.wanted.map(
    (item) => `${item.friend} added ${item.title}`,
  );
  return { activity, due, wanted };
}

const rowStyle = `padding: 12px 0; border-top: 1px solid ${line}; vertical-align: top;`;

function rows(cells: string[]) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse: collapse;">${cells
    .map((cell) => `<tr>${cell}</tr>`)
    .join("")}</table>`;
}

// A small cover beside a line or two of text
const withCover = (coverUrl: string | null, text: string) =>
  `<td style="${rowStyle} width: 48px; padding-right: 12px;">${cover(coverUrl, 36)}</td><td style="${rowStyle} font-size: 15px; line-height: 1.5; color: ${body};">${text}</td>`;

const textOnly = (text: string) =>
  `<td colspan="2" style="${rowStyle} font-size: 15px; line-height: 1.5; color: ${body};">${text}</td>`;

function dueRow(item: Digest["due"][number]) {
  const who = `${item.direction === "borrowed" ? "Back to" : "With"} ${esc(item.person)}`;
  const when =
    item.days < 0
      ? `<span style="color: ${red}; font-weight: 600;">${dueWords(item.days)}</span>`
      : dueWords(item.days);
  return withCover(
    item.cover,
    `${bookLink(item.bookId, item.title)}<br><span style="font-size: 14px; color: ${muted};">${who} · ${when}</span>`,
  );
}

function activityRow(item: Digest["activity"][number]) {
  const name = `<strong style="color: ${ink};">${esc(`${item.friend.firstname} ${item.friend.surname}`)}</strong>`;
  if (item.kind === "added") {
    if (item.books.length === 1) {
      const [book] = item.books;
      return withCover(
        book.cover,
        `${name} added ${bookLink(book.id, book.title)}<br><span style="font-size: 14px; color: ${muted};">${esc(book.author)}</span>`,
      );
    }
    // A row of up to four covers, each linking to its book
    const shown = item.books.slice(0, 4);
    const more = item.books.length - shown.length;
    const covers = shown
      .map(
        (book) =>
          `<td style="padding: 8px 8px 0 0; vertical-align: top;"><a href="${APP_URL}/books/${book.id}" title="${esc(book.title)}">${cover(book.cover, 44)}</a></td>`,
      )
      .join("");
    return textOnly(
      `${name} added ${plural(item.books.length, "book")}${more > 0 ? `, including these` : ""}
      <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: collapse;"><tr>${covers}</tr></table>`,
    );
  }
  if (item.kind === "elsewhere") {
    const work = `<a href="${APP_URL}${item.work.key}" style="color: ${ink}; font-weight: 600; text-decoration: none;">${esc(item.work.title)}</a>`;
    return withCover(
      item.work.cover,
      `${name} wrote about ${work}<br><span style="display: inline-block; margin-top: 6px; padding-left: 10px; border-left: 2px solid ${line}; font-style: italic; color: ${body};">“${paragraphs(item.body)}”</span>`,
    );
  }
  if (item.kind === "pick") {
    const group = `<a href="${APP_URL}${groupPath(item.group)}" style="color: ${ink}; font-weight: 600; text-decoration: none;">${esc(item.group.name)}</a>`;
    const work = item.work.key
      ? `<a href="${APP_URL}${item.work.key}" style="color: ${ink}; font-weight: 600; text-decoration: none;">${esc(item.work.title)}</a>`
      : `<strong style="color: ${ink};">${esc(item.work.title)}</strong>`;
    return withCover(
      item.work.cover,
      `${group} is reading ${work}<br><span style="font-size: 14px; color: ${muted};">Picked by ${esc(item.friend.firstname)}</span>`,
    );
  }
  if (item.kind === "loved") {
    return withCover(
      item.book.cover,
      `${name} loved ${bookLink(item.book.id, item.book.title)} <span style="color: #e11d48;">♥</span>`,
    );
  }
  const quote = item.body
    ? `<br><span style="display: inline-block; margin-top: 6px; padding-left: 10px; border-left: 2px solid ${line}; font-style: italic; color: ${body};">“${paragraphs(item.body)}”</span>`
    : "";
  return withCover(
    item.book.cover,
    `${name} wrote about ${bookLink(item.book.id, item.book.title)}${quote}`,
  );
}

function wantedRow(item: Digest["wanted"][number]) {
  return textOnly(
    `<strong style="color: ${ink};">${esc(item.friend)}</strong> added ${bookLink(item.bookId, item.title)}, which is on your Want to read list`,
  );
}

export function renderDigest({
  toUserId,
  toName,
  digest,
}: {
  toUserId?: string;
  toName: string;
  digest: Digest;
}) {
  const lines = digestLines(digest);
  const sections: [string, string[], string][] = [
    ["Due back", digest.due.map(dueRow), `${APP_URL}/`],
    [
      "From your Want to read list",
      digest.wanted.map(wantedRow),
      `${APP_URL}/want-to-read`,
    ],
    [
      "This week from your friends",
      digest.activity.map(activityRow),
      `${APP_URL}/feed`,
    ],
  ];
  const filled = sections.filter(([, cells]) => cells.length > 0);

  const html = layout({
    preheader:
      lines.due.length > 0
        ? `${plural(lines.due.length, "book")} due back, and what your friends have been reading.`
        : "What your friends have been reading this week.",
    content: `
        <p style="margin: 0; font-size: 16px; line-height: 1.55; color: ${body};">Hi ${esc(toName)}, here's your week.</p>
        ${filled
          .map(
            ([title, cells, link]) => `
        <h2 style="margin: 28px 0 4px; font-size: 13px; font-weight: 600; letter-spacing: 0.02em; color: ${muted};">${esc(title)}</h2>
        ${rows(cells)}
        <p style="margin: 4px 0 0;"><a href="${link}" style="font-size: 14px; font-weight: 600; color: ${green}; text-decoration: none;">Open in Stacks →</a></p>`,
          )
          .join("")}`,
    footer: optOutFooter(toUserId, "weekly", "Stop the weekly roundup"),
  });

  const text = [
    `Hi ${toName}, here's your week on Stacks.`,
    ...[
      ["Due back", lines.due, `${APP_URL}/`] as const,
      [
        "From your Want to read list",
        lines.wanted,
        `${APP_URL}/want-to-read`,
      ] as const,
      [
        "This week from your friends",
        lines.activity,
        `${APP_URL}/feed`,
      ] as const,
    ]
      .filter(([, items]) => items.length > 0)
      .flatMap(([title, items, link]) => [
        "",
        title.toUpperCase(),
        ...items.map((item) => `- ${item}`),
        link,
      ]),
    "",
    optOutText(toUserId, "weekly", "Stop the weekly roundup"),
  ].join("\n");

  const subject =
    lines.due.length > 0
      ? `${plural(lines.due.length, "book")} due back this week`
      : `Your week with ${plural(lines.activity.length + lines.wanted.length, "update")}`;
  return { subject, html, text };
}

export async function sendDigestEmail({
  toEmail,
  ...details
}: Parameters<typeof renderDigest>[0] & { toEmail: string; toUserId: string }) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderDigest(details),
    headers: optOutHeaders(details.toUserId, "weekly"),
  });
}

// ---- A shelf, as a strip for the top of an announcement ----

// The wordmark, and three books from the front page standing on the card's
// edge like a shelf, different heights. Nothing about anyone's loans: a
// "due soon" note here read as news about the reader's own books. Tables
// and plain boxes only, since mail clients drop transforms. On a narrow
// screen the books wrap under the wordmark and still stand on the line.
const SCENE_COVERS = [
  { isbn: "9780063251922", width: 60 },
  { isbn: "9780593321447", width: 70 },
  { isbn: "9780670026197", width: 64 },
];

function scene() {
  const books = SCENE_COVERS.map(
    ({ isbn, width }) =>
      `<td style="padding: 0 8px 0 0; vertical-align: bottom;">${cover(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`, width).replace("border-radius: 3px;", "border-radius: 3px 3px 0 0;")}</td>`,
  ).join("");
  return `
      <div style="background: ${page}; border-bottom: 1px solid ${line}; padding: 20px 24px 0; font-size: 0; line-height: 0;">
        <div style="display: inline-block; vertical-align: top; margin: 4px 28px 18px 0; line-height: 0;">${brand(75)}</div>
        <div style="display: inline-block; vertical-align: bottom; white-space: nowrap;">
          <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: collapse;"><tr>${books}</tr></table>
        </div>
      </div>`;
}

// ---- A word from Stacks to everyone ----

// The same message that lands in Activity, as an email. It goes out under
// the email-notifications switch, so the opt-out link turns that off.
export function renderAnnouncement({
  toUserId,
  toName,
  headline,
  message,
}: {
  toUserId?: string;
  toName: string;
  // A short title above the message, and the subject
  headline?: string | null;
  message: string;
}) {
  const link = `${APP_URL}/notifications`;
  const title = headline?.trim() || "";
  // Blank lines in the message are paragraph breaks
  const paragraphs = message
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  const html = layout({
    // The subject is the headline, so the preview starts on the message
    preheader: message.slice(0, 140),
    masthead: scene(),
    content: `
        ${title ? `<h1 style="margin: 0 0 14px; font-size: 24px; line-height: 1.25; font-weight: 600; color: ${ink};">${esc(title)}</h1>` : ""}
        ${paragraph(`Hi ${esc(toName)},`)}
        ${paragraphs
          .map(
            (part) =>
              `<p style="margin: 0 0 16px; white-space: pre-wrap; font-size: 16px; line-height: 1.55; color: ${body};">${esc(part)}</p>`,
          )
          .join("")}
        ${button(link, "Open Stacks")}`,
    footer: optOutFooter(toUserId, "requests", "Stop email notifications"),
  });
  const text = `${title ? `${title.toUpperCase()}\n\n` : ""}Hi ${toName},

${message}

${link}

${optOutText(toUserId, "requests", "Stop email notifications")}`;
  return {
    // From Stacks already, so the subject doesn't say it again
    subject: title || "News from Stacks",
    html,
    text,
  };
}

export async function sendAnnouncementEmail({
  toEmail,
  ...details
}: Parameters<typeof renderAnnouncement>[0] & {
  toEmail: string;
  toUserId: string;
}) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderAnnouncement(details),
    headers: optOutHeaders(details.toUserId, "requests"),
  });
}

// ---- A new shelf that stopped short: the quick ways to fill it ----

export function renderShelfNudge({
  toUserId,
  toName,
  bookCount,
}: {
  toUserId?: string;
  toName: string;
  bookCount: number;
}) {
  const add = `${APP_URL}/search`;
  const importLink = `${APP_URL}/import`;
  const subject = "Your shelf on Stacks";
  const sofar =
    bookCount === 0
      ? "Your shelf on Stacks is still empty."
      : `You've got ${plural(bookCount, "book")} on your shelf so far.`;
  const html = layout({
    preheader: "Two quick ways to add the rest of your books.",
    content: `
        ${paragraph(`Hi ${esc(toName)},`)}
        ${paragraph(`${sofar} Two quick ways to add the rest:`)}
        ${paragraph(`<strong style="color: ${ink};">Scan them.</strong> On your phone, stand in front of a shelf and scan the barcodes one after another. A shelf takes a few minutes.`)}
        ${paragraph(`<strong style="color: ${ink};">Import them.</strong> If you keep a list on Goodreads or StoryGraph, <a href="${importLink}" style="color: ${green};">bring it over in one go</a>.`)}
        ${paragraph("Once your books are on, friends can see what you own and ask to borrow, and you can keep track of who has what.")}
        ${button(add, "Add books")}
        <p style="margin: 24px 0 0; font-size: 15px; line-height: 1.55; color: ${body};">Graham, who makes Stacks</p>`,
    footer: optOutFooter(toUserId, "requests", "Stop email notifications"),
  });
  const text = `Hi ${toName},

${sofar} Two quick ways to add the rest:

Scan them. On your phone, stand in front of a shelf and scan the barcodes one after another. A shelf takes a few minutes.

Import them. If you keep a list on Goodreads or StoryGraph, bring it over in one go: ${importLink}

Once your books are on, friends can see what you own and ask to borrow, and you can keep track of who has what.

Add books: ${add}

Graham, who makes Stacks

${optOutText(toUserId, "requests", "Stop email notifications")}`;
  return { subject, html, text };
}

export async function sendShelfNudgeEmail({
  toEmail,
  ...details
}: Parameters<typeof renderShelfNudge>[0] & {
  toEmail: string;
  toUserId: string;
}) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderShelfNudge(details),
    headers: optOutHeaders(details.toUserId, "requests"),
  });
}

// ---- A full shelf and no friends yet: the invite link to pass on ----

export function renderFriendNudge({
  toUserId,
  toName,
  bookCount,
  invite,
}: {
  toUserId?: string;
  toName: string;
  bookCount: number;
  invite: string;
}) {
  // The page with a message ready to send, not the link itself: opened by
  // its owner, that only says it's theirs
  const add = `${APP_URL}/friends/add`;
  const link = `${APP_URL}/invite/${invite}`;
  const books = plural(bookCount, "book");
  const subject = `Your ${books} are ready to lend`;
  const html = layout({
    preheader: "All that's missing is a friend to lend them to.",
    content: `
        ${paragraph(`Hi ${esc(toName)},`)}
        ${paragraph(`You've put ${books} on your shelf. No one can borrow them yet, because you haven't added a friend on Stacks.`)}
        ${paragraph("Think of one person you already swap books with, and send them your link:")}
        ${paragraph(`<strong style="color: ${ink}; word-break: break-all;">${esc(link)}</strong>`)}
        ${paragraph("When they join from it, you're friends right away. They can see your shelf and ask to borrow, and you can see theirs.")}
        ${paragraph("If they'd rather not join, you can still lend to them by name, and Stacks keeps track of who has what.")}
        ${button(add, "Invite a friend")}
        <p style="margin: 24px 0 0; font-size: 15px; line-height: 1.55; color: ${body};">Graham, who makes Stacks</p>`,
    footer: optOutFooter(toUserId, "requests", "Stop email notifications"),
  });
  const text = `Hi ${toName},

You've put ${books} on your shelf. No one can borrow them yet, because you haven't added a friend on Stacks.

Think of one person you already swap books with, and send them your link:

${link}

When they join from it, you're friends right away. They can see your shelf and ask to borrow, and you can see theirs.

If they'd rather not join, you can still lend to them by name, and Stacks keeps track of who has what.

A message ready to send: ${add}

Graham, who makes Stacks

${optOutText(toUserId, "requests", "Stop email notifications")}`;
  return { subject, html, text };
}

export async function sendFriendNudgeEmail({
  toEmail,
  ...details
}: Parameters<typeof renderFriendNudge>[0] & {
  toEmail: string;
  toUserId: string;
}) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  return send({
    to: toEmail,
    ...renderFriendNudge(details),
    headers: optOutHeaders(details.toUserId, "requests"),
  });
}

// ---- A note to the admins when someone sends feedback ----

const ADMIN_FOOTER =
  "You get these because you're an admin of Stacks. Change which ones you get on the dashboard.";

export function renderFeedback({
  from,
  body: message,
  page: sentFrom,
}: {
  from: string;
  body: string;
  page: string | null;
}) {
  const subject = `Feedback from ${from.replace(/ <.*>$/, "")}`;
  const html = layout({
    preheader: message.slice(0, 120),
    content: `
        <p style="margin: 0 0 12px; font-size: 14px; color: ${muted};">${esc(from)} wrote:</p>
        <p style="margin: 0; white-space: pre-wrap; font-size: 16px; line-height: 1.55; color: ${ink};">${esc(message)}</p>
        ${sentFrom ? `<p style="margin: 16px 0 0; font-size: 13px; color: ${muted};">Sent from ${esc(sentFrom)}</p>` : ""}
        ${button(`${APP_URL}/dashboard?tab=messages#feedback`, "See all feedback")}`,
    footer: ADMIN_FOOTER,
  });
  const text = `${from} wrote:\n\n${message}\n\n${sentFrom ? `Sent from ${sentFrom}\n` : ""}${APP_URL}/dashboard?tab=messages#feedback`;
  return { subject, html, text };
}

export async function sendFeedbackEmail({
  toEmail,
  ...details
}: Parameters<typeof renderFeedback>[0] & { toEmail: string }) {
  return send({ to: toEmail, ...renderFeedback(details) });
}

// ---- A note to the admins when someone new signs up ----

export function renderNewSignup({
  name,
  email,
  invitedBy,
  lentBy = null,
  total,
}: {
  name: string;
  email: string;
  invitedBy: string | null;
  // Who lent them a book before they had an account
  lentBy?: string | null;
  total: number;
}) {
  const count = `That makes ${total.toLocaleString("en-US")} ${total === 1 ? "account" : "accounts"}.`;
  const html = layout({
    preheader: `${name} just joined Stacks.`,
    content: `
        ${paragraph(`<strong style="color: ${ink};">${esc(name)}</strong> just created an account with ${esc(email)}.`)}
        ${invitedBy ? paragraph(`They joined from ${esc(invitedBy)}'s shared shelf.`) : ""}
        ${lentBy ? paragraph(`They joined from a book ${esc(lentBy)} lent them.`) : ""}
        <p style="margin: 0; font-size: 14px; color: ${muted};">${count}</p>
        ${button(`${APP_URL}/dashboard`, "Open the dashboard")}`,
    footer: ADMIN_FOOTER,
  });
  const text = [
    `${name} just created an account with ${email}.`,
    invitedBy ? `They joined from ${invitedBy}'s shared shelf.` : null,
    lentBy ? `They joined from a book ${lentBy} lent them.` : null,
    count,
    `${APP_URL}/dashboard`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject: `New sign-up: ${name}`, html, text };
}

export async function sendNewSignupEmail({
  toEmail,
  ...details
}: Parameters<typeof renderNewSignup>[0] & { toEmail: string }) {
  return send({ to: toEmail, ...renderNewSignup(details) });
}

// ---- The same, as one summary a day, for admins who chose that ----

export function renderSignupSummary({
  signups,
  total,
}: {
  signups: { name: string; email: string }[];
  total: number;
}) {
  const n = signups.length;
  const headline = `${n} new ${n === 1 ? "sign-up" : "sign-ups"} in the last day`;
  const count = `That makes ${total.toLocaleString("en-US")} ${total === 1 ? "account" : "accounts"}.`;
  const list = signups
    .map(
      (person) =>
        `<li style="margin: 0 0 6px;"><strong style="color: ${ink};">${esc(person.name)}</strong> <span style="color: ${muted};">${esc(person.email)}</span></li>`,
    )
    .join("");
  const html = layout({
    preheader: headline,
    content: `
        ${paragraph(`${headline}:`)}
        <ul style="margin: 0 0 16px; padding-left: 20px; font-size: 15px; line-height: 1.5;">${list}</ul>
        <p style="margin: 0; font-size: 14px; color: ${muted};">${count}</p>
        ${button(`${APP_URL}/dashboard`, "Open the dashboard")}`,
    footer: ADMIN_FOOTER,
  });
  const text = [
    `${headline}:`,
    signups.map((person) => `- ${person.name} (${person.email})`).join("\n"),
    count,
    `${APP_URL}/dashboard`,
  ].join("\n\n");
  return { subject: headline, html, text };
}

export async function sendSignupSummaryEmail({
  toEmail,
  ...details
}: Parameters<typeof renderSignupSummary>[0] & { toEmail: string }) {
  return send({ to: toEmail, ...renderSignupSummary(details) });
}

// ---- The link that confirms an address is really theirs ----

export function renderVerification({
  toName,
  token,
}: {
  toName: string;
  token: string;
}) {
  const link = `${APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
  const html = layout({
    preheader: "One tap to confirm your email for Stacks.",
    content: `
        ${paragraph(`Hi ${esc(toName)}, tap the button to confirm this is your email address. Then Stacks can let you know when friends want to borrow your books.`)}
        ${button(link, "Confirm email")}`,
    footer:
      "The link works for a week. If you didn't sign up for Stacks, ignore this email and nothing will happen.",
  });
  const text = `Hi ${toName}, confirm this is your email address for Stacks:\n\n${link}\n\nThe link works for a week. If you didn't sign up for Stacks, ignore this email and nothing will happen.`;
  return { subject: "Confirm your email for Stacks", html, text };
}

export async function sendVerificationEmail({
  toEmail,
  ...details
}: Parameters<typeof renderVerification>[0] & { toEmail: string }) {
  if (isDemoEmail(toEmail)) return { success: false, error: "Demo account" };
  if (!resend)
    console.log(
      "Verification link (email not configured):",
      renderVerification(details).text.split("\n")[2],
    );
  return send({ to: toEmail, ...renderVerification(details) });
}
