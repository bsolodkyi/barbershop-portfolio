# cabinet.74

A barbershop website with online booking and a staff dashboard. Customers can choose an available time and confirm an appointment. Staff can view the booking after signing in.

## Live demo and QA automation portfolio

- [Live cabinet.74 website](https://cabinet74-preview.barbershop-project.workers.dev/)
- [Staff sign-in](https://cabinet74-preview.barbershop-project.workers.dev/admin/login)
- [TypeScript + Playwright Test](https://github.com/Fredd1337/barbershop-playwright-tests)
- [Python + pytest](https://github.com/Fredd1337/barbershop-pytest-tests)

Both suites cover booking through the UI and API, role-based access, and mobile layouts. Full end-to-end runs use isolated PostgreSQL databases with synthetic data. Smoke tests against the live demo perform read-only checks of public pages. [Test coverage and local setup](docs/automation.md)

The **Publish portfolio** workflow updates the public source when `main` changes. It exports the selected files and scans them for secrets before publishing. The demo uses the separate manual **CI** run with `target: preview`. [Portfolio source code](https://github.com/Fredd1337/barbershop-portfolio)

## Run locally

Use Node.js 22.12 or later in the 22.x series, or Node.js 24 and later, with npm. Run the commands below from the repository root.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Installing the dependencies is enough to open the landing page. Press Ctrl+C in the terminal to stop the server.

## Local PostgreSQL

Start Docker Desktop or a compatible Docker Engine with Compose v2. Create a local configuration file once.

```sh
cp -n .env.example .env.docker
```

In `.env.docker`, set different local passwords for `DB_DEV_PASSWORD` and `DB_TEST_PASSWORD`. Run `openssl rand -hex 24` twice to generate values you can use in connection URLs. Then start both databases.

```sh
docker compose --env-file .env.docker up -d --wait db db-test
docker compose --env-file .env.docker ps
```

| Service   | Host address     | Database and user | Connection variable |
| --------- | ---------------- | ----------------- | ------------------- |
| `db`      | `127.0.0.1:5432` | `barbershop_dev`  | `DATABASE_URL`      |
| `db-test` | `127.0.0.1:5433` | `barbershop_test` | `TEST_DATABASE_URL` |

If a port is already in use, change the corresponding `DB_DEV_PORT` or `DB_TEST_PORT` in `.env.docker`. To check both connections manually, run these commands.

```sh
docker compose --env-file .env.docker exec db psql -U barbershop_dev -d barbershop_dev -c 'SELECT current_database();'
docker compose --env-file .env.docker exec db-test psql -U barbershop_test -d barbershop_test -c 'SELECT current_database();'
```

Run `docker compose --env-file .env.docker down` to stop both services. Development data persists in a named volume. The test database runs in memory and clears when its container stops. PostgreSQL uses the container password during initial setup. To change the password for an existing development database, update it in PostgreSQL and in `.env.docker`.

## Demo booking data

After starting Docker Compose, run the migrations and seed the demo data.

```sh
npm run db:migrate:local
npm run db:seed:local
npm run db:seed:admin
npm run demo
```

`npm run demo` passes the local PostgreSQL connection URL from `.env.docker` to Next.js. You can rerun `db:seed:local` safely. It seeds one demo location, ten services, and two barbers, Bohdan and Makar, with Monday-to-Friday schedules and lunch breaks. Demo prices come from the supplied price list. Staff can edit the default service durations in the admin interface.

The demo interface is in Ukrainian. Open the [booking form](http://localhost:3000/booking) and the [staff dashboard](http://localhost:3000/admin). The `db:seed:admin` command creates the local `demo-admin@example.test` account and stores its password in the Git-ignored `.env.demo-auth` file. If the server is already running, restart it with `npm run demo` after creating the account.

Staff can open the [calendar](http://localhost:3000/admin), [create an appointment](http://localhost:3000/admin/appointments/new), and access the [barber schedules](http://localhost:3000/admin/schedule), [services](http://localhost:3000/admin/services), [barbers](http://localhost:3000/admin/barbers), and [appointment overview](http://localhost:3000/admin/overview). To see a customer's appointment history, open their booking from the calendar and select their name.

To create an individual staff login, open **Майстри**, save the barber's email, and open **Доступ до адмінки** on their card. Set an initial password of at least 8 characters and share it privately. New accounts receive the ADMIN role. Existing linked accounts keep their role. Staff can change their own password under **Мій пароль**.

The access page uses the saved profile email when creating a staff account or changing its sign-in address. If an existing account's profile email is cleared, it keeps its current sign-in address and an administrator can still reset its password. Revoking access ends active sessions and keeps the barber's availability and booking history.

To test the barber role after seeding the demo catalog, run `npm run db:seed:barber`. The credentials for `demo-barber@example.test` are stored in `.env.demo-barber`. A barber can open and cancel their own confirmed bookings. Before an appointment starts, they can also move it to an available time in their schedule.

To open the demo on a phone connected to the same Wi-Fi network, run `npm run demo -- --hostname 0.0.0.0` and open `http://<laptop-ip>:3000/booking`. To sign in to the staff dashboard on a phone, set `BOOKING_AUTH_URL` to the same origin (`http://<laptop-ip>:3000`) when starting the server. Use a trusted local network and demo data only.

Booking migrations live in `prisma/booking/migrations`. Each location determines its time zone. Working hours are stored as local minutes from midnight, while exceptions and appointments are stored as timestamps. Active barbers offer active services by default. An administrator can disable individual services or override their duration under «Налаштувати послуги» in each barber profile. Clearing a duration override restores the default. Existing bookings can still be moved with their original barber and retain their duration. Each appointment records the price, currency, and duration at the time of booking. Staff can deactivate barbers, services, and locations. Foreign keys prevent deletion of related rows that would break appointment history.

Booking tables use numeric IDs. If you created your local database with the old UUID schema, the command below deletes its data and applies the current schema. Then rerun the demo seed and admin account setup commands.

```sh
node scripts/booking-local.mjs dev npx prisma migrate reset --config prisma.booking.config.ts
```

## Barber profile photos

Administrators can open the profile photo editor on the [barbers page](http://localhost:3000/admin/barbers). Barbers can open their own photo editor. The uploader accepts JPG, PNG, and WebP files up to 8 MB. The server uses Sharp to resize the image, stores it as WebP in PostgreSQL, and displays it on the public profile cards of active barbers.

## Homepage gallery

In the [staff gallery](http://localhost:3000/admin/gallery), administrators can upload several JPG, PNG, or WebP images up to 8 MB each. Photos appear on the homepage after upload. Administrators can add a short description or delete a photo.

## Public contact details

Administrators can edit the address, map link, phone, opening hours, and Instagram profile in [Contacts](http://localhost:3000/admin/contacts). The site preserves line breaks in addresses and opening hours and uses the formatted phone number to generate the call link.

## Post-appointment reviews

After the scheduled end time, a barber or administrator can mark an appointment as completed or as a no-show. Open a completed appointment to copy its private review link and share it with the customer. If the booking includes an email address, an administrator can open a prefilled draft in their email client. The customer can submit one rating and review without signing in. Administrators can approve or hide a review on the [review moderation page](http://localhost:3000/admin/reviews). The [public reviews page](http://localhost:3000/reviews) shows the approved review text, rating, and the display name chosen by the customer.

## Google Calendar

For barbers with linked calendars, the site checks Google Calendar events when showing available slots, saving bookings, and rescheduling appointments. The staff calendar shows only the time and barber for busy Google events. Events marked as free leave the time slot available. The site creates a private appointment event with the customer's name and service in the description. Customer phone numbers and email addresses stay in the booking system. Reschedule or cancel these appointments from the staff dashboard.

1. Enable the Google Calendar API in Google Cloud and create a service account with a JSON key.
2. In Google Calendar, open the relevant calendar's settings. Share it with the service account's `client_email` address and grant permission to edit events. For a personal calendar, verify that it is the calendar where you create busy events.
3. In local `.env.local` or your hosting provider's secrets, set `GOOGLE_CALENDAR_SERVICE_ACCOUNT` to the full key JSON on one line, `GOOGLE_CALENDAR_IDS` to a JSON object mapping barber IDs to calendar IDs (Bohdan's local ID is `1`), `GOOGLE_CALENDAR_NAMESPACE` to a stable unique name for this database, and `GOOGLE_CALENDAR_SYNC_SECRET` to a long random secret. Find the calendar ID under **Integrate calendar** in Google Calendar settings. For tests, use a separate calendar and namespace.
4. Apply the migrations and restart the site. Create a test booking on the site, then create a separate busy event in Google Calendar and check its time in the booking form.

The site sends changes to Google after a booking is confirmed, rescheduled, or canceled. If delivery fails, the change stays in a queue. To retry automatically, configure a scheduler to send an HTTPS `POST /api/internal/calendar-sync` request every minute with the `Authorization: Bearer …` header set to `GOOGLE_CALENDAR_SYNC_SECRET`. Existing bookings start syncing the next time they are rescheduled. If Google is temporarily unavailable, a new booking with a linked barber requires another availability check.

Removing `GOOGLE_CALENDAR_SERVICE_ACCOUNT` disables Calendar lookups and delivery even if old calendar IDs remain configured. Bookings then use schedules and appointments in PostgreSQL. For a clean release, use only the new environment's authorized calendars and database.

## Booking emails

When email is configured, a new online booking queues one confirmation for the optional customer email and one notice for the assigned barber's profile email. A booking made in the staff interface queues the barber notice. Check the barber's profile under **Майстри**. The email link opens the staff appointment page, which still checks the staff member's session and role.

1. Verify your sending domain and sender in Brevo. Set `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` as server configuration, and set `PUBLIC_SITE_URL` to the HTTPS origin that staff should open from the email. Set the API key as a Cloudflare Worker secret for cloud deployments or use an ignored local environment file for development.
2. Apply the booking database migrations before enabling email. Restart the app after setting its environment.
3. For automatic retries, set a random `BOOKING_EMAIL_SYNC_SECRET` and configure a scheduler to send an HTTPS `POST /api/internal/booking-email-sync` every minute with `Authorization: Bearer …` set to that secret. Temporary failures retry for up to ten minutes from creation. Email failures leave the appointment confirmed.
4. In an isolated test environment, use addresses you control for both recipients and confirm the two messages arrive. The barber can enable inbox notifications in their mail app to receive a phone push.

Clearing a barber's email under **Майстри** stops booking emails to that profile. The profile stays bookable, and online customers can still get confirmation at their own email addresses. Removing either `BREVO_API_KEY` or `BREVO_SENDER_EMAIL` stops all booking emails and leaves the on-screen confirmation available.

## Release configuration and account handover

Use a separate production database and deployment environment. Apply booking migrations with `npm exec -- prisma migrate deploy --config prisma.booking.config.ts`. Set `DATABASE_URL`, `BOOKING_AUTH_URL` and a new `BOOKING_AUTH_SECRET` in that environment. The auth URL is the HTTPS origin staff actually use. Use `PUBLIC_SITE_URL` for the canonical HTTPS origin and links in booking emails. Load the approved location and catalog into the production database as part of release preparation.

On an environment with no active administrator, supply `DATABASE_URL`, `BOOKING_OWNER_NAME`, `BOOKING_OWNER_EMAIL` and `BOOKING_OWNER_PASSWORD` in the operator's shell using a private environment file or a secret manager. Run `npm run db:provision:first-admin`. The command creates an independent administrator in a single transaction. It refuses to run if an active administrator or an account with that email already exists. Verify sign-in on the intended deployment, then clear the temporary variables from the operator's shell.

On an existing environment, use an active administrator to provision business-owned staff access, verify the new account in a separate browser session, then revoke the outgoing account. Profile addresses for notifications are edited under **Майстри**. Replace or clear test addresses there and use the new Brevo key and verified sender in the target environment's runtime secrets. On Cloudflare, save them as Worker secrets. GitHub's deployment token is configured separately.

For a switch between Brevo accounts on the same database, pause booking emails by removing the key, allow ten minutes for old delivery jobs to expire, then deploy with the new key and sender. New bookings during the pause stay confirmed on screen. Verify one booking with emails disabled and one with the new configuration using controlled addresses. On production, use the barbershop's authenticated sending domain and verify inbox placement.

### Cloudflare production deployment

Set up the separate `cabinet74-production` Worker, its custom domain, and its runtime secrets before the first release. The Worker's `PUBLIC_SITE_URL` and `BOOKING_AUTH_URL` must use that HTTPS origin. Its `DATABASE_URL` must point to the same production database that GitHub Actions migrates.

In GitHub Actions settings, set repository variables `PRODUCTION_CLOUDFLARE_ACCOUNT_ID` and `PRODUCTION_SITE_URL`, and repository secrets `PRODUCTION_CLOUDFLARE_API_TOKEN` and `PRODUCTION_DATABASE_URL`. Use a token for the production Cloudflare account and a database separate from preview.

Select **Actions → CI → Run workflow → main → production**. That one run starts Project checks and TypeScript E2E. After both pass, it builds the production Worker from the tested commit, applies booking migrations, deploys the Worker, and sends read-only requests to the public site, booking page and staff sign-in page. If `main` has advanced when the deployment job checks the revision, the run stops before migrations. Use `target: verify` to run the full checks alone. [Production readiness checklist](DEVELOPMENT_PLAN.md#6-випуск)

## Demo data and request limits

This release is for demonstrations with synthetic data. Use fictitious names, phone numbers, email addresses, and calendar events. Use separate demo credentials and a private demo database. Keep only demo data required for the scenarios. Review and approve retention for real appointments before collecting customer data.

PostgreSQL shares rate limits across application instances. The slot lookup allows 45 requests per minute per trusted IP, new bookings allow 8 per 15 minutes, and sign-in allows 20 per minute plus 8 attempts per account per 15 minutes. A successful sign-in resets the account counter. A shared limit applies when a trusted client IP is unavailable. Booking limits return HTTP 429 and a `Retry-After` header. The sign-in form shows when to try again.

Cloudflare Workers preview uses `CF-Connecting-IP`. On a Node.js host, set `BOOKING_TRUSTED_IP_HEADER` only if the trusted edge replaces the configured header and direct access to the application is blocked. Limiter records use keyed hashes for IP addresses and email addresses. Expired records are removed in batches during requests. Staff sign-in logs store event outcomes. Keep request bodies, IP addresses, and private review URLs out of persistent access logs.

## Checks

| Command                | What it does                                                        |
| ---------------------- | ------------------------------------------------------------------- |
| `npm run lint`         | Runs ESLint with the Next.js and TypeScript rules.                  |
| `npm run format:check` | Checks formatting with Prettier.                                    |
| `npm run format`       | Applies Prettier formatting.                                        |
| `npm test`             | Runs Vitest checks, including available-slot calculation tests.     |
| `npm run typecheck`    | Generates Next.js route types and checks TypeScript in strict mode. |

GitHub Actions checks formatting, runs ESLint and type checks, and builds the project for pull requests into `main`. The **Checks** tab also shows the PostgreSQL integration tests and the TypeScript E2E suite on Chromium and mobile WebKit. Run the Python E2E suite on demand from **Booking end-to-end**. For a release, **CI** on `main` can verify the revision or deploy it to preview or production after the checks pass. [Release checks and local test setup](docs/automation.md)

To run the integration test for concurrent booking requests, start the separate `db-test` service and run the following commands.

```sh
npm run db:migrate:test
npm run db:generate
npm run test:booking:integration
```

The demo booking form is available at [localhost:3000/booking](http://localhost:3000/booking). PostgreSQL prevents overlapping confirmed bookings for the same barber. Canceling a booking frees its slot.

## Build

```sh
npm run build
```

## Hosting checks

The hosting notes document the commands and results for both local and cloud demos. [Cloudflare Workers and Neon notes](docs/hosting-spike.md)

## Search indexing

Administrators can open [SEO](http://localhost:3000/admin/seo) to edit a public page’s title and description. Empty fields restore the built-in values. The first gallery photo is used for social previews when a public URL is configured. The indexable homepage adds structured data from the public contact details. It includes opening times when the hours field uses the daily format shown by default.

Next.js renders the public catalog, barber profiles, and approved reviews on the server. Each catalog item with a saved description has a crawlable detail page with a booking link. Titles, descriptions, canonicals, and robots metadata are delivered in the initial HTML head.

The local demo and Cloudflare preview keep indexing disabled. After replacing the demo content in R01, set these variables when building and running the production site.

- `PUBLIC_SITE_URL` is the canonical HTTPS address at the domain root.
- `PUBLIC_SITE_INDEXABLE=true` sets the initial indexing preference. Once an administrator saves the **Дозволити індексацію в пошукових системах** setting in SEO, that saved preference takes precedence. It takes effect on the HTTPS production site without a redeploy.

`/robots.txt` and `/sitemap.xml` use these settings. The sitemap contains absolute canonical URLs for the homepage, services with published descriptions, the catalog, barbers, booking, and reviews once approved reviews exist. Staff and private review pages send `X-Robots-Tag: noindex, nofollow`. The production robots file lets crawlers read that directive. With indexing disabled, public pages also send `noindex` in their metadata and the sitemap lists no URLs. Search engines apply the change when they recrawl.

On the production host, redirect HTTP and alternate hostnames to the canonical HTTPS origin. Verify the domain in Google Search Console, submit `/sitemap.xml`, and use URL Inspection to check the homepage, catalog, and a service detail page. Use the Rich Results Test to check the homepage business markup and review Core Web Vitals once field data is available. Keep the verified Google Business Profile’s website, address, phone, and hours aligned with the site.

The demo image at `public/demo/barbershop-interior.webp` was created with ImageGen. Replace it with an approved photo before launching the site.

<details>
<summary>Demo image prompt</summary>

Use case: photorealistic-natural. Asset type: hero photograph for a Ukrainian barbershop demo website. An unbranded, fictional barbershop interior with an old dark oxblood leather barber chair on the right side, warm amber pendant lights, tall mirror and dark oak, rich black shadows, a little cream brick wall, evening light, cinematic 35mm editorial photograph, natural textures and realistic perspective. Landscape 3:2, compose the chair well inside the right half and ensure the right crop works on a phone. No people, no text, no logos, no watermark.

</details>
