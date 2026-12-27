# Expense

An offline-first personal and shared expense tracker built with Expo, React Native, TypeScript, and SQLite.

## Features

- Home dashboard with exactly three totals: current month, week, and day
- Manual expense entry with amount, optional title, category, and ledger
- Custom categories
- Daily, weekly, monthly, and yearly expenses with pause and resume
- Personal and group ledgers
- Optional email/password accounts and retry-safe Supabase synchronization
- Private, expiring group invitation links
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

The command regenerates the ignored Android project, enables R8 optimization and resource shrinking, and compresses native libraries for direct downloads. Android extracts the required libraries at install time. The script checks the signing certificate, alignment and CPU architectures before copying `Expense-<version>-arm64-v8a.apk` and `Expense-<version>-universal.apk` to `dist/` and printing their SHA-256 checksums.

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

1. Create a Supabase project and keep email confirmation enabled.
2. Apply every file in `supabase/migrations` in filename order with the Supabase CLI (`supabase db push`) or SQL editor. The second migration preserves immediate owner access when a newly created group is returned by PostgREST.
3. Copy `.env.example` to `.env` and add the HTTPS project URL and a Supabase publishable key (`sb_publishable_`). These public client values are embedded in the binary. Never use secret keys, service-role credentials or database passwords.
4. Restart Expo and open Settings → Connect cloud sync.

The migrations enable row-level security on every exposed table. Personal records are limited to their owner, while group records are readable only by members. Invite tokens expire after seven days and can only be accepted by an authenticated account with the invited email address.

Guest records stay on the device until you choose **Settings → Import guest data**. All device users who can open the signed-out app can see guest records. Signed-in records are scoped to the active account. Sync pushes parent records before expenses, refreshes memberships and pulls historical entries when you join a group. Failed changes remain pending. Recurring entries are generated when the owner's app opens or refreshes. Resuming a schedule skips dates during the pause.

The dashboard sums CAD transactions across accessible ledgers and uses Monday as the start of the week. Use Expenses to filter by ledger. Deleting an expense hides it and syncs a deletion marker. Native login sessions use SecureStore. SQLite data remains in the app sandbox without separate database encryption. Android backup is disabled. Use a device lock to protect cached records. Web builds use the browser's local storage for sessions.
