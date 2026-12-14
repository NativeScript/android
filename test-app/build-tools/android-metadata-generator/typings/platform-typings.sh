#!/usr/bin/env bash
# Generates the platform typings @nativescript/types-android ships, in two variants laid out like
# its src/lib directory:
#
#   <out>/modules  ns:native modules, one `declare module "ns:native/android/<package>"` per Java
#                  package, with global aliases that keep `android.widget.Button` compiling.
#   <out>/global   global namespaces only, the form the package has always shipped.
#
# Each variant has two sets: every given platform merged into one (android-<min>-<max>-merged),
# and the newest platform alone (android-<max>). lib/android.d.ts points at the merged set. The
# entry files also reference android/<androidx>.d.ts and android/common.d.ts, which the package
# keeps by hand.
set -euo pipefail

usage() {
	cat <<USAGE
Usage: $(basename "$0") --jar <dts-generator.jar> --sdk-root <sdk> --out <dir> [options] <platform>...

Each <platform> is a directory under <sdk>/platforms, such as android-21 or android-37.1.
The newest platform describes each class, the older ones fill in the members it dropped, and
its data/api-versions.xml annotates them.

Options:
  --androidx <name>   androidx typings the entry files reference (default: androidx-32)
  --min-sdk <n>       lowest API level worth an @since (default: 21)
USAGE
}

die() {
	printf 'error: %s\n' "$1" >&2
	exit 1
}

JAR=
SDK_ROOT=
OUT=
ANDROIDX=androidx-32
MIN_SDK=21
PLATFORMS=()
while [ $# -gt 0 ]; do
	case "$1" in
		--jar) JAR=$2; shift 2 ;;
		--sdk-root) SDK_ROOT=$2; shift 2 ;;
		--out) OUT=$2; shift 2 ;;
		--androidx) ANDROIDX=$2; shift 2 ;;
		--min-sdk) MIN_SDK=$2; shift 2 ;;
		-h | --help) usage; exit 0 ;;
		-*) die "unknown option: $1" ;;
		*) PLATFORMS+=("$1"); shift ;;
	esac
done

[ -f "$JAR" ] || die "--jar must name the dts-generator.jar"
[ -d "$SDK_ROOT/platforms" ] || die "--sdk-root must be an Android SDK with a platforms directory"
[ -n "$OUT" ] || die "--out is required"
[ "${#PLATFORMS[@]}" -gt 0 ] || { usage >&2; exit 1; }
case "$ANDROIDX" in '' | *[!A-Za-z0-9.-]*) die "--androidx $ANDROIDX is not a name" ;; esac
case "$MIN_SDK" in '' | *[!0-9]*) die "--min-sdk $MIN_SDK is not an API level" ;; esac

for platform in "${PLATFORMS[@]}"; do
	[[ "$platform" =~ ^android-[0-9]+(\.[0-9]+)?$ ]] || die "\"$platform\" is not a platform directory name"
	[ -f "$SDK_ROOT/platforms/$platform/android.jar" ] || die "$SDK_ROOT/platforms/$platform/android.jar does not exist"
done

# Newest first: with --merge-class-versions the leading jar is the one each class is described from.
mapfile -t PLATFORMS < <(printf '%s\n' "${PLATFORMS[@]}" | sed 's/^android-//' | sort -rVu | sed 's/^/android-/')
level() {
	local version=${1#android-}
	printf '%s' "${version%%.*}"
}
NEWEST=${PLATFORMS[0]}
MAX=$(level "$NEWEST")
MIN=$(level "${PLATFORMS[${#PLATFORMS[@]} - 1]}")
API_VERSIONS="$SDK_ROOT/platforms/$NEWEST/data/api-versions.xml"
[ -f "$API_VERSIONS" ] || die "$API_VERSIONS does not exist; reinstall platforms;$NEWEST"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
rm -rf "$OUT/modules" "$OUT/global"
mkdir -p "$OUT/modules/lib/android" "$OUT/global/lib/android"

# generate <name> <platform>...
generate() {
	local name=$1
	shift
	local jars=() platform
	for platform in "$@"; do
		jars+=("$SDK_ROOT/platforms/$platform/android.jar")
	done
	local args=(--input "${jars[@]}" --api-versions "$API_VERSIONS" --min-sdk "$MIN_SDK")
	if [ ${#jars[@]} -gt 1 ]; then
		args+=(--merge-class-versions)
	fi
	echo "android-$name from: $*"

	java ${DTS_JAVA_OPTS:-} -jar "$JAR" "${args[@]}" --output "$WORK/$name-global" > "$WORK/$name-global.log"
	cp "$WORK/$name-global/android.d.ts" "$OUT/global/lib/android/android-platform-$name.d.ts"

	# Every platform jar is named android.jar, so --per-library puts them all in one library.
	java ${DTS_JAVA_OPTS:-} -jar "$JAR" "${args[@]}" --output "$WORK/$name-modules" --ns-native-modules --per-library > "$WORK/$name-modules.log"
	[ -f "$WORK/$name-modules/ns!android.d.ts" ] && [ -f "$WORK/$name-modules/global!android.d.ts" ] \
		|| die "the generator did not write one module file for the platform"
	# The module file pulls in its global aliases and both declarations files, so a reference to it
	# alone keeps the global spelling working. The package's android-declarations.d.ts is not the
	# generator's: the generator's goes in under its own name.
	{
		printf '/* eslint-disable */\n// Android platform typings: android-%s\n' "$name"
		printf '/// <reference path="./android-declarations.d.ts" />\n'
		printf '/// <reference path="./ns-native-declarations.d.ts" />\n'
		printf '/// <reference path="./android-platform-%s.globals.d.ts" />\n' "$name"
		grep -v -e '^/\* eslint-disable \*/$' -e '^// android\.jar$' -e '^/// <reference path="./android-declarations.d.ts" />$' "$WORK/$name-modules/ns!android.d.ts"
	} > "$OUT/modules/lib/android/android-platform-$name.d.ts"
	sed "s|/// <reference path=\"./ns!android.d.ts\" />|/// <reference path=\"./android-platform-$name.d.ts\" />|" \
		"$WORK/$name-modules/global!android.d.ts" > "$OUT/modules/lib/android/android-platform-$name.globals.d.ts"
	cp "$WORK/$name-modules/android-declarations.d.ts" "$OUT/modules/lib/android/ns-native-declarations.d.ts"

	local variant
	for variant in modules global; do
		printf '/// <reference path="./android/android-platform-%s.d.ts" />\n/// <reference path="./android/%s.d.ts" />\n/// <reference path="./android/common.d.ts" />\n' \
			"$name" "$ANDROIDX" > "$OUT/$variant/lib/android-$name.d.ts"
	done
}

MERGED="$MIN-$MAX-merged"
if [ ${#PLATFORMS[@]} -gt 1 ]; then
	generate "$MERGED" "${PLATFORMS[@]}"
else
	MERGED=$MAX
fi
generate "$MAX" "$NEWEST"

for variant in modules global; do
	printf '/// <reference path="./android-%s.d.ts" />\n' "$MERGED" > "$OUT/$variant/lib/android.d.ts"
done
echo "Wrote $OUT/modules and $OUT/global"
