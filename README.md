# Tallo

An offline-first personal and shared expense tracker built with Expo, React Native, TypeScript, and SQLite.

## Features

- Home dashboard with exactly three totals: current month, week, and day
- Manual expense entry with amount, optional title, category, and ledger
- Category editing and archiving without losing historical labels; recurring schedules require a replacement category
- Daily, weekly, monthly, and yearly expenses with pause and resume
- Personal and group ledgers
- Optional email/password accounts and retry-safe Supabase synchronization
- Seven-day reusable group links and codes with optional owner approval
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

Install one signed APK from GitHub Releases. Choose **arm64-v8a** for a 64-bit ARM phone, or **universal** if unsure. The universal APK includes arm64-v8a, armeabi-v7a, x86 and x86_64. Both packages have the same app ID, version and signing certificate. Install over an older release to retain local data.

To build locally, use JDK 17, Android SDK platform 36, Build Tools 36.0.0, NDK 27.1.12297006, CMake 3.22.1, OpenSSL and unzip.

Run `npm run build:apk` from the project root. The build sources `scripts/android-env.sh`, which respects `JAVA_HOME` and `ANDROID_HOME`. On macOS it can also find JDK 17 via `/usr/libexec/java_home` and the SDK at `~/Library/Android/sdk`. Gradle and the emulator use their normal user directories (`~/.gradle` and `~/.android/avd` by default). No project-local toolchain is required.

The command regenerates the ignored Android project, enables R8 optimization and resource shrinking, and compresses native libraries for direct downloads. Android extracts the required libraries at install time. The script checks the signing certificate, alignment and CPU architectures before copying `Tallo-<version>-arm64-v8a.apk` and `Tallo-<version>-universal.apk` to `dist/` and printing their SHA-256 checksums. The original `com.hasti.expense` application ID is retained for in-place updates. Use a native build to test Credential Manager, not Expo Go.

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
2. Apply every file in `supabase/migrations` in filename order with the Supabase CLI (`supabase db push`) or SQL editor. The second migration preserves immediate owner access when a newly created group is returned by PostgREST.
3. Copy `.env.example` to `.env` and add the HTTPS project URL and a Supabase publishable key (`sb_publishable_`). These public client values are embedded in the binary. Never use secret keys, service-role credentials or database passwords.
4. Restart Expo and open Settings → Sign in or create account.

The migrations enable row-level security on every exposed table. Personal records are limited to their owner, while group records are readable only by members. Apply `202612270002_group_invite_links.sql` before rolling out 1.1.0. It retires existing email-bound invitation APIs and links, without changing memberships. Share fresh codes from the updated app.

Guest records stay on the device until imported at sign-up or via **Settings → Import guest expenses**. Anyone with access to the signed-out app can see guest records. Signed-in records are scoped to the active account. Sync runs on local changes, reconnect, foreground and once per active minute. Pull down on Home, Expenses or Groups to refresh immediately. Failed changes remain pending. Recurring entries are generated when the owner's app opens or refreshes. Resuming a schedule skips dates during the pause.

## Sharing a group

Anyone signed in with a current link or code can join as a member and see group history unless the owner turns on **Require owner approval**. Verify a requester's reference with them directly before approving; names are not verified. Replacing or revoking the invite cancels pending requests, not existing memberships. Codes expire after seven days. The old private links do not become public invites.

The Netlify site is static. Deploy only the contents of `invite-site/`, including `_headers` and `_redirects`. The code travels in a URL fragment and the page has no analytics or API client. The Android asset association must return JSON without a redirect from `https://join-tallo.netlify.app/.well-known/assetlinks.json`. For forks, replace the host in the app manifest and invite helper, the download target, and the public signing fingerprint. Never put the keystore on the site.

The dashboard sums CAD transactions across accessible ledgers and uses Monday as the start of the week. Use Expenses to filter by ledger. Deleting an expense hides it and syncs a deletion marker. Native login sessions use SecureStore. SQLite data remains in the app sandbox without separate database encryption. Android backup is disabled. Use a device lock to protect cached records. Web builds use the browser's local storage for sessions.
