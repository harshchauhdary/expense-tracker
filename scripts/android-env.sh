#!/usr/bin/env bash
# Source from the project root. Fall back to the system setup on other Macs.
if [ -d "$PWD/.tools/jdk-17/Contents/Home" ]; then
  export JAVA_HOME="$PWD/.tools/jdk-17/Contents/Home"
fi
if [ -d "$PWD/.tools/android-sdk" ]; then
  export ANDROID_HOME="$PWD/.tools/android-sdk"
  export GRADLE_USER_HOME="$PWD/.tools/gradle"
  export ANDROID_AVD_HOME="$PWD/.tools/avd"
fi
if [ -n "${JAVA_HOME:-}" ]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi
if [ -n "${ANDROID_HOME:-}" ]; then
  export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
fi
