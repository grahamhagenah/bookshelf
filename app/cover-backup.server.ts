import { AwsClient } from "aws4fetch";

// A copy of every kept cover in the R2 bucket the database is backed up
// to (see "Backups" in the README), under covers/. Open Library's covers
// could be fetched again if the disk were lost, but covers people pasted
// a link to are kept nowhere else. Off unless the backup secrets are set.

const PREFIX = "covers/";

function config() {
  const {
    LITESTREAM_BUCKET: bucket,
    LITESTREAM_ENDPOINT: endpoint,
    LITESTREAM_ACCESS_KEY_ID: accessKeyId,
    LITESTREAM_SECRET_ACCESS_KEY: secretAccessKey,
  } = process.env;
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;
  return {
    base: `${endpoint.replace(/\/+$/, "")}/${bucket}`,
    client: new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto" }),
  };
}

export function coverBackupEnabled() {
  return config() !== null;
}

// A cover path such as b/id/123-L.jpg, as an address in the bucket
const objectUrl = (base: string, coverPath: string) =>
  `${base}/${PREFIX}${coverPath.split("/").map(encodeURIComponent).join("/")}`;

const TIMEOUT_MS = 20000;

// Copies a cover to the bucket; false when it couldn't be
export async function backUpCover(coverPath: string, bytes: Buffer) {
  const r2 = config();
  if (!r2) return false;
  try {
    const res = await r2.client.fetch(objectUrl(r2.base, coverPath), {
      method: "PUT",
      body: new Uint8Array(bytes),
      headers: { "Content-Type": "image/jpeg" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// A cover's copy from the bucket; null when there's none or no bucket
export async function restoreCover(coverPath: string) {
  const r2 = config();
  if (!r2) return null;
  try {
    const res = await r2.client.fetch(objectUrl(r2.base, coverPath), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

const unescapeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

// Every cover path with a copy in the bucket; null when the bucket
// couldn't be listed
export async function backedUpCoverPaths() {
  const r2 = config();
  if (!r2) return null;
  const paths = new Set<string>();
  let token: string | null = null;
  try {
    do {
      const url = new URL(r2.base);
      url.searchParams.set("list-type", "2");
      url.searchParams.set("prefix", PREFIX);
      if (token) url.searchParams.set("continuation-token", token);
      const res = await r2.client.fetch(url.toString(), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const xml = await res.text();
      for (const [, key] of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) {
        paths.add(unescapeXml(key).slice(PREFIX.length));
      }
      const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      token = truncated
        ? unescapeXml(xml.match(/<NextContinuationToken>([^<]*)</)?.[1] ?? "") || null
        : null;
    } while (token);
  } catch {
    return null;
  }
  return paths;
}
