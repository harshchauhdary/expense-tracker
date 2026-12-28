# Tallo

An offline-first personal and family expense tracker built with Expo, React Native, TypeScript, and SQLite.

## Features

- Home dashboard with exactly three totals: current month, week, and day
- Manual expense entry with amount, optional title, category, and privacy
- Category editing and archiving without losing historical labels; recurring schedules require a replacement category
- Daily, weekly, monthly, and yearly expenses with pause and resume
- Personal and Family views with member and category breakdowns
- Optional email/password accounts and retry-safe Supabase synchronization
- Seven-day reusable Family links and codes with mandatory owner approval
- Profile and password settings, Android Credential Manager save prompts and a one-time guest import offer
- Expense history and deeper category insights
- Versioned SQLite schema with pending/synced fields for the cloud sync layer

## Run it

```sh
npm ci
npm start
```

Use Node.js 22.21 or newer. For native development, use `npm run android` or `npm run ios` with the platform toolchain installed. The SQLite web build needs WebAssembly and cross-origin isolation.

The repository includes that SDK 57 WASM and cross-origin header configuration, so `npm run web` is also available for local development and responsive visual testing.

## Quality checks

```sh
npm run check
```

The checks run TypeScript, Node tests with SQLite, and database permission tests with a disposable PGlite instance and simulated Supabase Auth roles. Run `npm run test:database` to exercise the SQL independently. This test never connects to production.

## Android release

Install one signed APK from GitHub Releases. Choose **arm64-v8a** for a 64-bit ARM phone, or **universal** if unsure. The universal APK includes arm64-v8a, armeabi-v7a, x86 and x86_64. Both packages have the same app ID, version and signing certificate. Tallo 2 uses `com.harshch.tallo` and installs separately from 1.x. There is no data migration.

To build locally, use JDK 17, Android SDK platform 36, Build Tools 36.0.0, NDK 27.1.12297006, CMake 3.22.1, OpenSSL and unzip.

Run `npm run build:apk` from the project root. The build sources `scripts/android-env.sh`, which respects `JAVA_HOME` and `ANDROID_HOME`. On macOS it can also find JDK 17 via `/usr/libexec/java_home` and the SDK at `~/Library/Android/sdk`. Gradle and the emulator use their normal user directories (`~/.gradle` and `~/.android/avd` by default). No project-local toolchain is required.

The command regenerates the ignored Android project, enables R8 optimization and resource shrinking, and compresses native libraries for direct downloads. Android extracts the required libraries at install time. The script checks the signing certificate, alignment and CPU architectures before copying `Tallo-<version>-arm64-v8a.apk` and `Tallo-<version>-universal.apk` to `dist/` and printing their SHA-256 checksums. Use a native build to test Credential Manager, not Expo Go.

Keep a private copy of `android/app/build/outputs/mapping/release/mapping.txt` per published build for decoding crash reports. A subsequent prebuild may replace the Android output directory.

First builds generate a signing key and password in the private `.signing/` directory. Back these up securely outside Git. Updates require the same signing key and application ID, and an increased Android version code. A new clone without the original key produces an independently signed build.

## Architecture

- `src/domain`: money, calendar, and recurrence rules without UI dependencies
- `src/data`: SQLite migration and repository
- `src/context`: application data orchestration
- `src/screens`: mobile flows and dashboards
- `test`: focused domain tests

Money is stored in integer minor units. Dates use local `YYYY-MM-DD` keys so the daily and weekly cards follow the user's calendar rather than UTC boundaries. Recurring transactions are protected by a unique schedule/occurrence constraint.

## Enable cloud sync

The app remains fully local when cloud configuration is absent. To connect a Supabase project:

1. Create a Supabase project with email/password authentication. Invitations do not rely on ownership of an email address.
2. Apply `supabase/migrations` to a **fresh project** with the Supabase CLI (`supabase db push`) or SQL editor.
3. Copy `.env.example` to `.env` and add the HTTPS project URL and a Supabase publishable key (`sb_publishable_`). These public client values are embedded in the binary. Never use secret keys, service-role credentials or database passwords.
4. Restart Expo and open Settings → Sign in or create account.

Personal tables use owner-only row-level security. Memberships and detail grants are not exposed as client tables. Authenticated RPCs validate membership and visibility before returning any spending data.

Guest records stay on the device until imported at sign-up or via **Settings → Import guest expenses**. Anyone with access to the signed-out app can see guest records. Signed-in records are scoped to the active account. Sync runs on local changes, reconnect, foreground and once per active minute. Pull down on Home or Expenses to refresh immediately. Failed changes remain pending. Recurring entries are generated when the owner's app opens or refreshes. Resuming a schedule skips dates during the pause.

## Family

Use **Settings → Family** to create a family or request access. One account belongs to at most one family. Check request references directly with the person before approving; names are not verified. Replacing or revoking a seven-day invitation cancels pending requests. Owners can transfer ownership or dissolve the family.

Each person chooses a sharing level and whether to include new expenses by default. Switch off **Share with family** to keep a purchase entirely private, even from counts. A recurring schedule controls future entries; change a single purchase in Personal → Expenses.

- Totals only: daily sums and counts by person and currency. A single purchase can be inferred from a daily total.
- Categories: totals plus category names and sums.
- Individual expenses: explicitly approved people see categories and individual amounts, dates and titles. Other members see totals only.

Newly approved members can browse the entire shared history month by month in Expenses. The same daily totals are used for every member; categories and purchase details still depend on each contributor’s permissions. Personal spending from before joining is not included. Family reports use the creator’s time zone, CAD, and Monday-based weeks. Manual entries use their creation time in that zone; recurring entries retain their scheduled calendar date. The current-month detail list may show less than the total. Reports are fetched online, not synced to SQLite. Pausing hides past contributions until resumed. Leaving or removal revokes access and removes contributions, without deleting personal records. Rejoining restores access to the family’s shared history, without restoring previous grants or sharing the returning member’s old purchases. Changes to an expense apply remotely after sync. Already displayed data can remain visible until the next refresh; previously seen information or screenshots cannot be recalled.

The Netlify site is static. Deploy only the contents of `invite-site/`, including `_headers` and `_redirects`. The code travels in a URL fragment and the page has no analytics or API client. The Android asset association must return JSON without a redirect from `https://join-tallo.netlify.app/.well-known/assetlinks.json`. For forks, replace the host in the app manifest and invite helper, the download target, and the public signing fingerprint. Never put the keystore on the site.

After changing the invite script, update its SHA-256 hash in the HTML and CSP header. Deleting an expense hides it and syncs a deletion marker. Native login sessions use SecureStore. SQLite data remains in the app sandbox without separate database encryption. Android backup is disabled. Use a device lock to protect cached records. Web builds use the browser's local storage for sessions.
