#!/bin/bash
set -euo pipefail
#
# Installs the prebuilt V8 libraries and headers for the pinned release.
#
# The artifacts are built by NativeScript/v8-buildscripts and published as
# GitHub release assets; they are not committed here because two of the four
# monoliths exceed GitHub's 100 MiB per-file push limit, and because the full
# matrix cannot be produced on any single machine.
#
# Deliberately a standalone script rather than a Gradle task: it is a
# prerequisite you run once, trivial to skip when you already have the
# artifacts, and easy to override with a local V8 build.
#
# Each release installs into its own directory, test-app/runtime/src/main/v8/<release>:
#
#   libs/<abi>/libv8_monolith.a
#   include/                       public headers
#   v8_inspector/                  V8 internals the inspector glue compiles against
#
# The build picks the directory named by V8_RELEASE. Short of --force, this script
# only adds what a release directory lacks, so checkouts can share one v8/
# directory through a symlink.
#
# To build against a V8 you built yourself, lay it out the same way anywhere and
# pass -Pv8Dir=<dir> to Gradle. V8_SKIP_DOWNLOAD=1 makes this script a no-op.
#
# Usage: download_v8.sh [--release <tag>] [--abi <abi>]... [--force]
#

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
UPSTREAM="NativeScript/v8-buildscripts"
RELEASE_FILE="$REPO_ROOT/V8_RELEASE"
CACHE_DIR="${V8_PREBUILT_CACHE:-$REPO_ROOT/.v8-prebuilt}"
V8_ROOT="$REPO_ROOT/test-app/runtime/src/main/v8"

RELEASE=""
FORCE=0
ABIS=()

usage() {
    cat <<EOF
Usage: $(basename "$0") [--release <tag>] [--abi <abi>]... [--force]

  --release <tag>  Release to install (default: contents of V8_RELEASE)
  --abi <abi>      Repeatable. armeabi-v7a, arm64-v8a, x86, x86_64
                   (default: all four)
  --force          Reinstall even if the release is already in place

Installs into $V8_ROOT/<release>.
Downloads are cached in $CACHE_DIR (override with \$V8_PREBUILT_CACHE).
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --release)   RELEASE="$2"; shift 2 ;;
        --release=*) RELEASE="${1#*=}"; shift ;;
        --abi)       ABIS+=("$2"); shift 2 ;;
        --abi=*)     ABIS+=("${1#*=}"); shift ;;
        --force)     FORCE=1; shift ;;
        -h|--help)   usage; exit 0 ;;
        *)           echo "Unknown argument: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [ "${V8_SKIP_DOWNLOAD:-0}" != "0" ]; then
    echo "V8_SKIP_DOWNLOAD is set; leaving the libraries and headers alone."
    exit 0
fi

if [ -z "$RELEASE" ]; then
    [ -f "$RELEASE_FILE" ] || { echo "Missing $RELEASE_FILE" >&2; exit 1; }
    RELEASE="$(tr -d '[:space:]' < "$RELEASE_FILE")"
fi
[ ${#ABIS[@]} -gt 0 ] || ABIS=(arm64-v8a armeabi-v7a x86_64 x86)

DEST="$V8_ROOT/$RELEASE"

# Earlier versions of this script installed V8 among tracked files. Those paths
# are no longer ignored, so anything left there would show up as untracked.
remove_legacy_install() {
    local libs="$REPO_ROOT/test-app/runtime/src/main/libs"
    local cpp="$REPO_ROOT/test-app/runtime/src/main/cpp"
    local found=0
    for f in "$libs"/*/libv8_monolith.a "$libs"/*/.v8-release-stamp "$libs/.v8-release-stamp" \
             "$cpp/include/v8.h" "$cpp/v8_inspector/src"; do
        if [ -e "$f" ] || [ -L "$f" ]; then found=1; fi
    done
    [ "$found" = "1" ] || return 0

    echo "Removing V8 files installed by an earlier layout"
    rm -f "$libs"/*/libv8_monolith.a "$libs"/*/.v8-release-stamp "$libs/.v8-release-stamp"
    for entry in cppgc libplatform inspector; do
        rm -rf "${cpp:?}/include/$entry"
    done
    find "$cpp/include" -maxdepth 1 \( -type f -o -type l \) \
        ! -name 'zip.h' ! -name 'zipconf.h' -delete
    for entry in src third_party absl; do
        rm -rf "${cpp:?}/v8_inspector/$entry"
    done
}
remove_legacy_install

headers_installed() {
    [ -f "$DEST/include/v8.h" ] && [ -d "$DEST/v8_inspector/src" ] \
        && [ -f "$DEST/v8_inspector/third_party/inspector_protocol/crdtp/json.h" ]
}

MISSING_ABIS=()
for abi in "${ABIS[@]}"; do
    if [ "$FORCE" = "1" ] || [ ! -f "$DEST/libs/$abi/libv8_monolith.a" ]; then
        MISSING_ABIS+=("$abi")
    fi
done

if [ "$FORCE" = "0" ] && headers_installed && [ ${#MISSING_ABIS[@]} -eq 0 ]; then
    echo "V8 $RELEASE already installed for ${ABIS[*]}. Use --force to reinstall."
    exit 0
fi

BASE_URL="https://github.com/$UPSTREAM/releases/download/$RELEASE"
DL="$CACHE_DIR/$RELEASE"
mkdir -p "$DL"

fetch() {
    local name="$1"
    if [ -f "$DL/$name" ]; then return 0; fi
    echo "  downloading $name"
    curl -fSL --retry 3 -o "$DL/$name.part" "$BASE_URL/$name"
    mv "$DL/$name.part" "$DL/$name"
}

echo "Installing V8 $RELEASE from $UPSTREAM"
fetch SHA256SUMS

# The headers are taken from the first requested ABI's archive, so it is fetched
# even when its library is already installed.
ARCHIVE_ABIS=("${ABIS[0]}")
for abi in ${MISSING_ABIS[@]+"${MISSING_ABIS[@]}"}; do
    [ "$abi" = "${ABIS[0]}" ] || ARCHIVE_ABIS+=("$abi")
done

ASSETS=()
for ABI in "${ARCHIVE_ABIS[@]}"; do
    ASSETS+=("$(grep -oE "v8-[^ ]*-android-$ABI\.tar\.gz" "$DL/SHA256SUMS" | head -1)")
done
ASSETS+=("$(grep -oE 'v8-[^ ]*-src-headers\.tar\.gz' "$DL/SHA256SUMS" | head -1)")

for a in "${ASSETS[@]}"; do
    [ -n "$a" ] || { echo "Release $RELEASE is missing an expected asset." >&2; exit 1; }
    fetch "$a"
done

# Verify before unpacking anything. A release is only trustworthy because the
# archive matches the checksum published with it.
#
# Linux has sha256sum, macOS has shasum; neither has both reliably.
if command -v sha256sum > /dev/null 2>&1; then
    SHA256_CHECK="sha256sum -c -"
else
    SHA256_CHECK="shasum -a 256 -c -"
fi
echo "Verifying checksums"
( cd "$DL" && grep -E "$(printf '%s|' "${ASSETS[@]}" | sed 's/|$//')" SHA256SUMS | $SHA256_CHECK ) \
    || { echo "Checksum verification FAILED for $RELEASE" >&2; exit 1; }

# Staged next to the destination so every install step below is a rename on the
# same filesystem: a build or a concurrent install never sees a half-written file.
mkdir -p "$V8_ROOT"
STAGE="$(mktemp -d "$V8_ROOT/.staging.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
for a in "${ASSETS[@]}"; do tar -xzf "$DL/$a" -C "$STAGE"; done

if [ "$FORCE" = "1" ]; then
    rm -rf "${DEST:?}/include" "${DEST:?}/v8_inspector"
fi
mkdir -p "$DEST"

if ! headers_installed; then
    echo "Installing public headers"
    SRC_INC="$STAGE/android-${ABIS[0]}/include"
    [ -d "$SRC_INC" ] || { echo "Archive has no include/" >&2; exit 1; }

    echo "Vendoring the inspector's V8 internals"
    # The closure is computed here rather than shipped, because what the glue
    # includes is this repo's business, not the build repo's.
    python3 "$REPO_ROOT/tools/v8/vendor_inspector_sources.py" \
        --v8-dir "$STAGE/src-headers" \
        --gen-dir "$STAGE/src-headers" \
        --dest "$STAGE/v8_inspector"

    rm -rf "${DEST:?}/include" "${DEST:?}/v8_inspector"
    mv "$SRC_INC" "$DEST/include"
    mv "$STAGE/v8_inspector" "$DEST/v8_inspector"
fi

if [ ${#MISSING_ABIS[@]} -gt 0 ]; then
    echo "Installing libraries for ${MISSING_ABIS[*]}"
fi
for ABI in ${MISSING_ABIS[@]+"${MISSING_ABIS[@]}"}; do
    src="$STAGE/android-$ABI/lib/libv8_monolith.a"
    [ -f "$src" ] || { echo "Archive for $ABI has no libv8_monolith.a" >&2; exit 1; }
    mkdir -p "$DEST/libs/$ABI"
    mv -f "$src" "$DEST/libs/$ABI/libv8_monolith.a"
done

echo "Installed V8 $RELEASE into $DEST"
