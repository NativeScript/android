#!/bin/bash
set -euo pipefail
#
# Installs the prebuilt libffi libraries and headers for the pinned release.
#
# NativeScript/libffi-buildscripts builds them from upstream's checksummed
# release tarball and publishes them as GitHub release assets. Like
# download_v8.sh, this is a prerequisite you run once, and it only adds what a
# release directory lacks:
#
#   test-app/runtime/src/main/libffi/<release>/<abi>/lib/libffi.a
#   test-app/runtime/src/main/libffi/<release>/<abi>/include/{ffi,ffitarget}.h
#
# The build picks the directory named by LIBFFI_RELEASE.
#
# Usage: download_libffi.sh [--release <tag>] [--from-dir <dist>] [--abi <abi>]... [--force]
#

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
UPSTREAM="NativeScript/libffi-buildscripts"
RELEASE_FILE="$REPO_ROOT/LIBFFI_RELEASE"
CACHE_DIR="${LIBFFI_PREBUILT_CACHE:-$REPO_ROOT/.libffi-prebuilt}"
LIBFFI_ROOT="$REPO_ROOT/test-app/runtime/src/main/libffi"

RELEASE=""
FROM_DIR=""
FORCE=0
ABIS=()

usage() {
    cat <<USAGE
Usage: $(basename "$0") [--release <tag>] [--from-dir <dist>] [--abi <abi>]... [--force]

  --release <tag>   Release to install (default: contents of LIBFFI_RELEASE)
  --from-dir <dist> Install from a local libffi-buildscripts build instead, in
                    the place of the release: the directory holding its
                    android-<abi>/ folders (its dist/). Implies --force.
  --abi <abi>       Repeatable. armeabi-v7a, arm64-v8a, x86, x86_64
                    (default: all four)
  --force           Reinstall even if the release is already in place

Installs into $LIBFFI_ROOT/<release>.
Downloads are cached in $CACHE_DIR (override with \$LIBFFI_PREBUILT_CACHE).
USAGE
}

while [ $# -gt 0 ]; do
    case "$1" in
        --release)    RELEASE="$2"; shift 2 ;;
        --release=*)  RELEASE="${1#*=}"; shift ;;
        --from-dir)   FROM_DIR="$2"; FORCE=1; shift 2 ;;
        --from-dir=*) FROM_DIR="${1#*=}"; FORCE=1; shift ;;
        --abi)        ABIS+=("$2"); shift 2 ;;
        --abi=*)      ABIS+=("${1#*=}"); shift ;;
        --force)      FORCE=1; shift ;;
        -h|--help)    usage; exit 0 ;;
        *)            echo "Unknown argument: $1" >&2; usage >&2; exit 1 ;;
    esac
done

if [ -z "$RELEASE" ]; then
    [ -f "$RELEASE_FILE" ] || { echo "Missing $RELEASE_FILE" >&2; exit 1; }
    RELEASE="$(tr -d '[:space:]' < "$RELEASE_FILE")"
fi
[ ${#ABIS[@]} -gt 0 ] || ABIS=(arm64-v8a armeabi-v7a x86_64 x86)

DEST="$LIBFFI_ROOT/$RELEASE"

MISSING_ABIS=()
for abi in "${ABIS[@]}"; do
    if [ "$FORCE" = "1" ] || [ ! -f "$DEST/$abi/lib/libffi.a" ] || [ ! -f "$DEST/$abi/include/ffi.h" ]; then
        MISSING_ABIS+=("$abi")
    fi
done
if [ ${#MISSING_ABIS[@]} -eq 0 ]; then
    echo "libffi $RELEASE already installed for ${ABIS[*]}. Use --force to reinstall."
    exit 0
fi

# Staged next to the destination, so installing an ABI is a rename.
mkdir -p "$LIBFFI_ROOT"
STAGE="$(mktemp -d "$LIBFFI_ROOT/.staging.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

if [ -n "$FROM_DIR" ]; then
    echo "Installing libffi from $FROM_DIR as $RELEASE"
    for abi in "${MISSING_ABIS[@]}"; do
        [ -d "$FROM_DIR/android-$abi" ] || { echo "$FROM_DIR has no android-$abi/" >&2; exit 1; }
        cp -R "$FROM_DIR/android-$abi" "$STAGE/"
    done
else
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

    echo "Installing libffi $RELEASE from $UPSTREAM"
    fetch SHA256SUMS

    ASSETS=()
    for abi in "${MISSING_ABIS[@]}"; do
        asset="$(grep -oE "libffi-[^ ]*-android-$abi\.tar\.gz" "$DL/SHA256SUMS" | head -1 || true)"
        [ -n "$asset" ] || { echo "Release $RELEASE has no android-$abi archive." >&2; exit 1; }
        ASSETS+=("$asset")
        fetch "$asset"
    done

    # Verified before anything is unpacked.
    if command -v sha256sum > /dev/null 2>&1; then
        SHA256_CHECK="sha256sum -c -"
    else
        SHA256_CHECK="shasum -a 256 -c -"
    fi
    echo "Verifying checksums"
    for asset in "${ASSETS[@]}"; do
        ( cd "$DL" && grep -F "$asset" SHA256SUMS | $SHA256_CHECK ) \
            || { echo "Checksum verification FAILED for $asset" >&2; exit 1; }
    done

    for asset in "${ASSETS[@]}"; do tar -xzf "$DL/$asset" -C "$STAGE"; done
fi

mkdir -p "$DEST"
for abi in "${MISSING_ABIS[@]}"; do
    src="$STAGE/android-$abi"
    [ -f "$src/lib/libffi.a" ] && [ -f "$src/include/ffi.h" ] && [ -f "$src/include/ffitarget.h" ] \
        || { echo "android-$abi is incomplete" >&2; exit 1; }
    rm -rf "${DEST:?}/$abi"
    mv "$src" "$DEST/$abi"
done

echo "Installed libffi $RELEASE for ${MISSING_ABIS[*]} into $DEST"
