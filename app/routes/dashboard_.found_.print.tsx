import { toString as qrSvg } from "qrcode";
import { useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";

import { primaryButton } from "~/components/ui";
import { getFoundCopiesByCode } from "~/models/found-copy.server";
import { isUserAdmin } from "~/models/user.server";
import { pageUrl } from "~/page-url";
import { seo, SITE_URL } from "~/seo";
import { requireUserId } from "~/session.server";

// A sheet of stickers to print, cut out and stick inside the front cover
// of each found copy: its QR code, an invitation, and the address under
// it for anyone whose camera won't scan

export const meta: MetaFunction = () =>
  seo({ title: "Stickers · Admin", noindex: true });

// The page alone: no header, footer or tabs on the printout
export const handle = { standalone: true };

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const userId = await requireUserId(request);
  if (!(await isUserAdmin(userId)))
    throw new Response("Forbidden", { status: 403 });
  const codes = pageUrl(request).searchParams.getAll("code");
  const copies = await getFoundCopiesByCode(codes);
  const host = new URL(SITE_URL).host;
  return {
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
  const { stickers } = useLoaderData<typeof loader>();
  return (
    // Always on white, as it will be on paper
    <main className="min-h-screen bg-white px-6 py-8 text-stone-900 print:p-0">
      {/* The site footer stays off the sheet, on screen and on paper */}
      <style>
        {"@page { size: letter; margin: 0.5in; } footer { display: none; }"}
      </style>
      <div className="mx-auto mb-6 flex max-w-[7.5in] flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-lg font-semibold">
            {stickers.length} {stickers.length === 1 ? "sticker" : "stickers"}
          </h1>
          <p className="text-sm text-stone-600">
            Print on sticker paper (or plain paper and tape), cut along the
            dashed lines, and stick one inside the front cover of its book.
          </p>
        </div>
        <div className="flex gap-2">
          <a
            href="/dashboard/found"
            className="rounded-md border border-stone-200 px-4 py-2 text-sm"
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
      {stickers.length ? (
        <div className="mx-auto grid max-w-[7.5in] grid-cols-3 print:max-w-none">
          {stickers.map((sticker) => (
            <div
              key={sticker.code}
              className="flex h-[3.2in] break-inside-avoid flex-col items-center justify-center border border-dashed border-stone-300 p-[0.2in] text-center"
            >
              <p className="font-serif text-[15pt] font-semibold leading-tight">
                Free book. Take me home.
              </p>
              <div
                className="my-[0.12in] size-[1.35in] [&_svg]:size-full"
                // Made on the server by the qrcode library from our own address
                dangerouslySetInnerHTML={{ __html: sticker.qr }}
              />
              <p className="text-[8.5pt] leading-snug text-stone-700">
                Scan to see where this copy has been. Read it, then leave it
                somewhere for the next person.
              </p>
              <p className="mt-[0.06in] font-mono text-[7.5pt] text-stone-500">
                {sticker.address}
              </p>
              <p className="mt-[0.04in] w-full truncate text-[7pt] text-stone-500">
                {sticker.title}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mx-auto max-w-[7.5in] text-stone-600">
          No copies picked. Go back and tick the ones to print.
        </p>
      )}
    </main>
  );
}
