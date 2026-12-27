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
./android/gradlew -p android --max-workers=3 --console=plain \
  -Dorg.gradle.jvmargs="-Xmx3072m -XX:MaxMetaspaceSize=512m" \
  --init-script "$PWD/scripts/sign-release.gradle" :app:assembleRelease
out=android/app/build/outputs/apk/release
tools="$ANDROID_HOME/build-tools/36.0.0"
version=$(node -p 'require("./app.json").expo.version')
expected=$(keytool -exportcert -alias expense -keystore .signing/expense.p12 \
  -storepass:file .signing/storepass | openssl dgst -sha256 | awk '{print $NF}')
for variant in arm64-v8a universal; do
  apk="$out/app-$variant-release.apk"
  "$tools/apksigner" verify --print-certs "$apk" | grep -Fi "certificate SHA-256 digest: $expected"
  "$tools/zipalign" -c -P 16 4 "$apk"
  abis=$(unzip -Z1 "$apk" | awk -F/ '$1 == "lib" && $3 ~ /\.so$/ {print $2}' | LC_ALL=C sort -u | paste -sd ' ' -)
  required="arm64-v8a"
  if [[ "$variant" == universal ]]; then
    required="arm64-v8a armeabi-v7a x86 x86_64"
  fi
  if [[ "$abis" != "$required" ]]; then
    echo "Unexpected ABIs for $apk: $abis" >&2
    exit 1
  fi
done
for variant in arm64-v8a universal; do
  target="dist/Expense-$version-$variant.apk"
  cp "$out/app-$variant-release.apk" "$target"
  openssl dgst -sha256 "$target"
done
