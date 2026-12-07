// The runtime's on-disk code caches, as the shared core lays them out:
// <code_cache>/v8/<16 hex digits of the FNV-1a 64 hash of the key>, then
// ".mcache" for an ES module or ".cache" for a classic script. The key is the
// source's path relative to the app root, or its absolute path outside it.
// A file is a header (magic "NSCC", version, kind, key length, source size,
// freshness token length, payload length, module format, key, token), then
// V8's payload. The module format is 0 for a classic script, 1 for a CommonJS
// file reached through import (a marker with no payload), 2 for an ES module.
var context = com.tns.NativeScriptApplication.getInstance();
var dir = String(new java.io.File(context.getCodeCacheDir(), "v8").getAbsolutePath());
var appRoot = String(context.getFilesDir().getCanonicalPath()) + "/app";

var FNV_OFFSET = BigInt("0xcbf29ce484222325");
var FNV_PRIME = BigInt("0x100000001b3");
var MASK_64 = (BigInt(1) << BigInt(64)) - BigInt(1);

function fnv1a64(text) {
    var bytes = unescape(encodeURIComponent(text));
    var hash = FNV_OFFSET;
    for (var i = 0; i < bytes.length; i++) {
        hash = ((hash ^ BigInt(bytes.charCodeAt(i))) * FNV_PRIME) & MASK_64;
    }
    var hex = hash.toString(16);
    while (hex.length < 16) {
        hex = "0" + hex;
    }
    return hex;
}

function keyFor(path) {
    return path.indexOf(appRoot + "/") === 0 ? path.substring(appRoot.length + 1) : path;
}

// `kind` is "module" or "script".
function fileFor(path, kind) {
    return dir + "/" + fnv1a64(keyFor(path)) + (kind === "script" ? ".cache" : ".mcache");
}

// What platform::Stat reports as the source's freshness token: its mtime with
// nanoseconds.
function sourceToken(path) {
    var mtime = android.system.Os.stat(path).st_mtim;
    var nanos = String(mtime.tv_nsec);
    while (nanos.length < 9) {
        nanos = "0" + nanos;
    }
    return String(mtime.tv_sec) + "." + nanos;
}

function readBytes(file) {
    var f = new java.io.File(file);
    return f.exists() ? java.nio.file.Files.readAllBytes(f.toPath()) : null;
}

// The cache file's header, or null when there is no file or it is not a cache.
function readHeader(file) {
    var bytes = readBytes(file);
    if (bytes === null || bytes.length < 36) {
        return null;
    }
    var u8 = function (i) {
        return bytes[i] & 0xff;
    };
    var u32 = function (i) {
        return (u8(i) | (u8(i + 1) << 8) | (u8(i + 2) << 16) | (u8(i + 3) << 24)) >>> 0;
    };
    var text = function (start, length) {
        var out = "";
        for (var i = start; i < start + length; i++) {
            out += String.fromCharCode(u8(i));
        }
        return decodeURIComponent(escape(out));
    };
    if (text(0, 4) !== "NSCC") {
        return null;
    }
    var keyLength = u32(12);
    var tokenLength = u32(24);
    var payloadStart = 36 + keyLength + tokenLength;
    var zeroPayload = true;
    for (var i = payloadStart; i < bytes.length && zeroPayload; i++) {
        zeroPayload = bytes[i] === 0;
    }
    return {
        version: u32(4),
        format: u32(32),
        key: text(36, keyLength),
        sourceSize: u32(16) + u32(20) * 4294967296,
        token: text(36 + keyLength, tokenLength),
        payloadStart: payloadStart,
        payloadLength: u32(28),
        fileLength: bytes.length,
        zeroPayload: zeroPayload
    };
}

// Whether `file` is a cache for the source at `path` as it is now.
function isFresh(file, path) {
    var header = readHeader(file);
    return header !== null && header.key === keyFor(path) &&
        header.sourceSize === new java.io.File(path).length() &&
        header.token === sourceToken(path) &&
        header.fileLength === header.payloadStart + header.payloadLength;
}

// Overwrites the payload with zeros and keeps the header, so the cache still
// reads as fresh and V8 rejects it.
function zeroPayload(file) {
    var header = readHeader(file);
    var bytes = readBytes(file);
    for (var i = header.payloadStart; i < bytes.length; i++) {
        bytes[i] = 0;
    }
    var out = new java.io.FileOutputStream(file);
    try {
        out.write(bytes);
    } finally {
        out.close();
    }
}

// Names in the cache directory that start with `file`'s name and a dot: the
// writer's temporaries.
function temporariesOf(file) {
    var name = file.substring(file.lastIndexOf("/") + 1) + ".";
    var names = new java.io.File(dir).list();
    var found = [];
    for (var i = 0; names && i < names.length; i++) {
        if (String(names[i]).indexOf(name) === 0) {
            found.push(String(names[i]));
        }
    }
    return found;
}

module.exports = {
    dir: dir,
    fileFor: fileFor,
    sourceToken: sourceToken,
    readHeader: readHeader,
    isFresh: isFresh,
    zeroPayload: zeroPayload,
    temporariesOf: temporariesOf
};
