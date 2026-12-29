# Working on Stacks

## Shipping changes
- When a change is ready, open a PR into `main` and merge it once ESLint, TypeScript and Vitest pass on it. Don't ask first. Merging to `main` deploys to production (bookstacks.app) through `.github/workflows/deploy.yml`, which deploys only once ESLint, TypeScript and Vitest (including its migrations-match-schema check) all pass on `main`. Stop doing this if the owner says otherwise.
- ESLint passes across the codebase; keep it that way.
- Old addresses (bookstacks.site, www) redirect to bookstacks.app; `SITE_URL` in `app/seo.ts` is the source of truth.
- A new public page (one search engines should index) goes in `PUBLIC_PAGES` in `app/seo.ts`; `robots.txt` and `sitemap.xml` are built from that list. Everything else is blocked from crawling and marked `noindex`.

## Database
- Schema changes come with a migration: `npx prisma migrate dev --name what-changed`. CI checks that `prisma/migrations` matches `prisma/schema.prisma`, and production runs `prisma migrate deploy` on start (see `start.sh`).
- A migration that changes data must not be able to fail on production data (a failed migration stops the server starting), e.g. skip rows that would break a unique constraint.
- Emails are stored trimmed and lowercased. Go through the functions in `app/models/user.server.ts`, which call `normalizeEmail`, rather than querying by email directly.

## Local setup
- `cp .env.example .env`, `npm install`, then `npm run setup` (generates the Prisma client, runs migrations and seeds).
- The seeded account is `graham@gmail.com` / `grahamiscool`. `/demo` creates a populated sandbox account. It skips requests whose user agent looks like a bot, including headless browsers, so give test browsers a normal user agent.
- Without `RESEND_API_KEY`, emails aren't sent; confirmation and password-reset links are logged to the server console instead.

## Style
- Tailwind `stone` grays, plus one accent: forest green (`forest-600`), for the main action on a page. Nothing else gets color, except the soft, muted tints of the placeholder covers in `app/components/cover-placeholder.tsx`, the icons on Alerts (`app/components/activity-icon.tsx`: dark gray, green for good news, the status colors, a pink heart), the Stats page, and the status colors below.
- Words are `stone-500` (dark: `stone-400`) at the faintest, so they can be read; `stone-400` (dark: `stone-500`) is for icons and placeholder text.
- Say "Sign in", "Sign out" and "Create account". The bell's page is Alerts; Activity is the friends' feed.
- The Stats page is the exception, with charts and book spines in the muted `cloth-*` colors from `app/styles/tailwind.css` (and forest): one color to a chart, always beside words, and nowhere else on the site.
- Two status colors, defined in `app/styles/tailwind.css`, for meaning only, never decoration, and always next to words or an icon: `danger` (muted red) for what's late, errors, and actions that can't be undone, and `warn` (soft amber) for what's due within two days. Tabs, badges, counts, stats and tags stay gray.
- Dates on pages go through `app/dates.ts`, `app/due.ts` or `useDates()`/`useTimeZone()` in `app/components/use-time-zone.ts`, in the person's time zone (from the `tz` cookie, see `app/time-zone.ts`), never a bare `toLocaleDateString()`: the server runs on UTC, and a date drawn differently there and in the browser breaks hydration.
- Profile pictures are line icons from `app/components/avatar.tsx` or initials, never emoji.
- Content sits in one centered `max-w-5xl` column. Breadcrumbs live in the header.
- The sticky header stays opaque: Safari 26 takes the status bar color from it, and shows white for a see-through one.
