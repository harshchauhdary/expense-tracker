#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/android-env.sh
umask 077
export NODE_ENV=production
mkdir -p .signing dist
if [[ ! -e .signing/expense.p12 && ! -e .signing/storepass ]]; then
  openssl rand -hex -out .signing/storepass 32
  keytool -genkeypair -alias expense -keyalg RSA -keysize 3072 -validity 10000 \
    -storetype PKCS12 -keystore .signing/expense.p12 -storepass:file .signing/storepass \
    -dname 'CN=Expense Android Release'
fi
if [[ ! -s .signing/expense.p12 || ! -s .signing/storepass ]]; then
  echo "Restore the complete .signing directory before building." >&2
  exit 1
fi
node_modules/.bin/expo prebuild --platform android --no-install
./android/gradlew -p android --max-workers=4 --console=plain \
  --init-script "$PWD/scripts/sign-release.gradle" :app:assembleRelease
apk="android/app/build/outputs/apk/release/app-release.apk"
signer="$ANDROID_HOME/build-tools/36.0.0/apksigner"
"$signer" verify --print-certs "$apk"
expected=$(keytool -exportcert -alias expense -keystore .signing/expense.p12 \
  -storepass:file .signing/storepass | openssl dgst -sha256 | awk '{print $NF}')
"$signer" verify --print-certs "$apk" | grep -Fi "certificate SHA-256 digest: $expected"
cp "$apk" "dist/Expense-$(node -p 'require("./app.json").expo.version').apk"
