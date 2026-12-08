import { toString as qrSvg } from "qrcode";
import { useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import { primaryButton } from "~/components/ui";
import { getFoundCopiesByCode } from "~/models/found-copy.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { seo, SITE_URL } from "~/seo";
import { requireUserId } from "~/session.server";

// Sheets of small removable labels, one for inside the front cover of each
// found copy: its QR code, a line saying what it is, and the address for
// anyone whose camera won't scan. Laid out for the common 1 x 2 5/8 inch
// address labels, 30 to a letter sheet (Avery 5160, or 6460 removable).

const PER_SHEET = 30;

export const meta: MetaFunction = () =>
  seo({ title: "Stickers · Admin", noindex: true });

// The page alone: no header, footer or tabs on the printout
export const handle = { standalone: true };

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId)))
    throw new Response("Forbidden", { status: 403 });
  const params = pageUrl(request).searchParams;
  const codes = params.getAll("code");
  // Labels already used on a part-used sheet, from the top left
  const skip = Math.min(
    PER_SHEET - 1,
    Math.max(0, Math.floor(Number(params.get("skip")) || 0)),
  );
  const copies = await getFoundCopiesByCode(codes);
  const host = new URL(SITE_URL).host;
  return {
    codes,
    skip,
    stickers: await Promise.all(
      copies.map(async (copy) => ({
        ...copy,
        address: `${host}/found/${copy.code}`,
        qr: await qrSvg(`${SITE_URL}/found/${copy.code}`, {
          type: "svg",
          margin: 0,
          errorCorrectionLevel: "M",
          color: { dark: "#1c1917", light: "#ffffff" },
        }),
      })),
    ),
  };
};

export default function PrintStickers() {
  const { stickers, codes, skip } = useLoaderData<typeof loader>();
  // Blank spots first for labels already peeled off, then a sheet at a time
  const cells = [...Array<null>(skip).fill(null), ...stickers];
  const sheets = Array.from(
    { length: Math.ceil(cells.length / PER_SHEET) },
    (_, index) => cells.slice(index * PER_SHEET, (index + 1) * PER_SHEET),
  );
  return (
    // Always on white, as it will be on paper
    <main className="min-h-screen bg-stone-100 px-4 py-8 text-stone-900 print:bg-white print:p-0">
      {/* The labels' own margins: the printer must add none, nor the site footer */}
      <style>
        {"@page { size: letter; margin: 0; } footer { display: none; }"}
      </style>
      <div className="mx-auto mb-6 max-w-[8.5in] space-y-3 print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">
              {stickers.length} {stickers.length === 1 ? "label" : "labels"}
            </h1>
            <p className="max-w-xl text-sm text-stone-600">
              For 1 &times; 2&#8541; inch removable address labels, 30 to a
              sheet (Avery 6460). Print at 100% or &ldquo;actual size&rdquo;,
              not &ldquo;fit to page&rdquo;, and stick one inside the front
              cover of the book named under its code.
            </p>
          </div>
          <div className="flex gap-2">
            <a
              href="/dashboard/found"
              className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm"
            >
              Back
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className={primaryButton("lg")}
            >
              Print
            </button>
          </div>
        </div>
        <form method="get" className="flex items-center gap-2 text-sm">
          {codes.map((code) => (
            <input key={code} type="hidden" name="code" value={code} />
          ))}
          <label htmlFor="skip" className="text-stone-700">
            Labels already used on this sheet
          </label>
          <input
            id="skip"
            name="skip"
            type="number"
            min={0}
            max={PER_SHEET - 1}
            defaultValue={skip}
            className="w-16 rounded-md border border-stone-300 bg-white px-2 py-1"
          />
          <button
            type="submit"
            className="rounded-md border border-stone-300 bg-white px-3 py-1"
          >
            Skip them
          </button>
        </form>
      </div>
      {stickers.length ? (
        sheets.map((sheet, index) => (
          <div
            key={index}
            className="mx-auto mb-6 grid h-[11in] w-[8.5in] break-after-page auto-rows-[1in] grid-cols-[repeat(3,2.625in)] content-start gap-x-[0.125in] bg-white px-[0.1875in] pt-[0.5in] shadow-sm print:mb-0 print:shadow-none"
          >
            {sheet.map((sticker, spot) =>
              sticker ? (
                <div
                  key={sticker.code}
                  // An outline on screen only: the labels come cut
                  className="flex items-center gap-[0.1in] overflow-hidden rounded-[0.08in] px-[0.12in] outline outline-1 -outline-offset-1 outline-stone-200 print:outline-none"
                >
                  <div
                    className="size-[0.78in] shrink-0 [&_svg]:size-full"
                    // Made on the server by the qrcode library from our own address
                    dangerouslySetInnerHTML={{ __html: sticker.qr }}
                  />
                  <div className="min-w-0 leading-tight">
                    <p className="font-serif text-[9.5pt] font-semibold">
                      Free book.
                      <br />
                      Take me home.
                    </p>
                    <p className="mt-[0.03in] text-[6.5pt] text-stone-700">
                      Scan to see where it&rsquo;s been,
                      <br />
                      then pass it on.
                    </p>
                    <p className="mt-[0.03in] font-mono text-[6pt] text-stone-600">
                      {sticker.address}
                    </p>
                    <p className="mt-[0.02in] truncate text-[5.5pt] text-stone-500">
                      {sticker.title}
                    </p>
                  </div>
                </div>
              ) : (
                <div key={`used-${spot}`} />
              ),
            )}
          </div>
        ))
      ) : (
        <p className="mx-auto max-w-[8.5in] text-stone-600">
          No copies picked. Go back and tick the ones to print.
        </p>
      )}
    </main>
  );
}
