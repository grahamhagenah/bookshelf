import { PassThrough } from "node:stream";

import { createReadableStreamFromReadable } from "@react-router/node";
import { isbot } from "isbot";
import { renderToPipeableStream } from "react-dom/server";
import type { EntryContext } from "react-router";
import { ServerRouter } from "react-router";

import { startCoverKeeper } from "~/models/cover-keeper.server";

// Fetches covers ahead of time, so nobody waits on Open Library for one
startCoverKeeper();

// How long a page may keep streaming deferred data before the server
// gives up on it. The search page waits up to twelve seconds for Open
// Library, so this has to outlast that.
export const streamTimeout = 15_000;

// What every page tells the browser, to close off the common tricks:
// HTTPS only from here on (production only, where there's HTTPS), never
// shown inside another site's frame (clickjacking), no guessing at file
// types, only the site's own address passed on to links it opens, and
// the camera for barcode scanning but nothing else of the device's
function setSecurityHeaders(headers: Headers) {
  if (process.env.NODE_ENV === "production") {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=()");
}

// Crawlers get the whole page at once; people get it as it's ready
export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
) {
  const bot = isbot(request.headers.get("user-agent"));
  return new Promise((resolve, reject) => {
    const send = () => {
      const body = new PassThrough();

      responseHeaders.set("Content-Type", "text/html");
      setSecurityHeaders(responseHeaders);

      resolve(
        new Response(createReadableStreamFromReadable(body), {
          headers: responseHeaders,
          status: responseStatusCode,
        }),
      );

      pipe(body);
    };
    const { abort, pipe } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} />,
      {
        onShellReady: bot ? undefined : send,
        onAllReady: bot ? send : undefined,
        onShellError(error: unknown) {
          reject(error);
        },
        onError(error: unknown) {
          responseStatusCode = 500;
          console.error(error);
        },
      },
    );

    // A little past the stream's own limit, so it can reject what's left
    // first
    setTimeout(abort, streamTimeout + 1000);
  });
}
