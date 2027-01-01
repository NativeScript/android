#!/usr/bin/env bash
set -euo pipefail
#
# Writes sqlite3-<abi>.bin and UnthreadedSQLite-<abi>.bin, the metadata of the two
# SQLites the runtime's CMakeLists.txt builds for the specs, with a built metadata-generator
# (https://github.com/NativeScript/metadata-generator).
#
# Usage: regenerate.sh <metadata-generator> <libclang> <NDK> <folder with sqlite3.h>
#
folder=$(dirname "$0")
generator=$1 libclang=$2 ndk=$3 sqlite=$4
prebuilt=("$ndk"/toolchains/llvm/prebuilt/*)
resources=("${prebuilt[0]}"/lib/clang/*)
for pair in arm64-v8a:aarch64-linux-android armeabi-v7a:armv7a-linux-androideabi \
            x86:i686-linux-android x86_64:x86_64-linux-android; do
    for library in sqlite3:libsqlite3.so UnthreadedSQLite:libsqlite3_unthreaded.so; do
        "$generator" generate --module "android/${library%%:*}" --library "${library#*:}" \
            --libclang "$libclang" --target "${pair#*:}21" --header sqlite3.h \
            --output "$folder/${library%%:*}-${pair%%:*}.bin" -- --sysroot="${prebuilt[0]}/sysroot" \
            -resource-dir "${resources[0]}" -I"$sqlite"
    done
done
