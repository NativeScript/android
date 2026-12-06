package com.tns.tests;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayOutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Loopback HTTP/1.1 fixture server for the in-app Jasmine suite. Mirrors the
 * module-serving routes of the iOS TestRunnerTests ModuleTestServer so the
 * HTTP ESM loader specs can run identically on both platforms.
 *
 * Connections are persistent unless the client sends `Connection: close`, so
 * specs can observe the loader reusing sockets. Like a dev server, every
 * response carries `Cache-Control: no-cache` unless its route sets its own: a
 * cacheable answer could otherwise reach a later spec, or a later run through
 * the loader's on-disk cache, instead of a request.
 */
public final class ModuleTestServer {
    private static final String JS_MIME = "application/javascript; charset=utf-8";
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private static ServerSocket serverSocket;
    private static Thread acceptThread;
    private static int boundPort = -1;
    private static final List<Thread> workers = new ArrayList<Thread>();
    // Requests received per target (path plus query), readable back through
    // /esm/request-stats.json so a spec can prove how often a module was
    // fetched, or that it never was.
    private static final Map<String, Integer> requestCounts = new HashMap<String, Integer>();
    // The latest request's Cache-Control and Pragma per target (null when
    // absent), guarded by requestCounts.
    private static final Map<String, String[]> lastCacheDirectives = new HashMap<String, String[]>();

    private static final List<Socket> openSockets = new ArrayList<Socket>();
    private static final Object connectionStatsLock = new Object();
    private static int connectionsAccepted = 0;
    // /esm/concurrency.mjs requests being served now, and the most seen at once
    // since the last resetPeakConcurrentRequests().
    private static int concurrencyRequestsInFlight = 0;
    private static int peakRequestsInFlight = 0;

    /** Per connection: what the current request asked for and whether it was answered. */
    private static final class Exchange {
        boolean clientWantsClose;
        String ifNoneMatch;
        String cacheControl;
        String pragma;
        boolean responded;
    }

    private static final ThreadLocal<Exchange> currentExchange = new ThreadLocal<Exchange>();

    private ModuleTestServer() {
    }

    /**
     * Starts the server if it is not already running and returns the port it is
     * bound to on 127.0.0.1. Safe to call from any thread, any number of times.
     */
    public static synchronized int ensureStarted() {
        if (serverSocket != null && !serverSocket.isClosed()) {
            return boundPort;
        }
        try {
            serverSocket = new ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"));
        } catch (IOException e) {
            throw new RuntimeException("ModuleTestServer failed to bind", e);
        }
        boundPort = serverSocket.getLocalPort();

        final ServerSocket listener = serverSocket;
        acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                acceptLoop(listener);
            }
        }, "ModuleTestServer");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return boundPort;
    }

    public static synchronized void stop() {
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
            serverSocket = null;
        }
        synchronized (workers) {
            for (Thread t : workers) {
                t.interrupt();
            }
            workers.clear();
        }
        // A worker parked reading an idle persistent connection ignores interrupts.
        synchronized (openSockets) {
            for (Socket socket : openSockets) {
                try {
                    socket.close();
                } catch (IOException ignored) {
                }
            }
            openSockets.clear();
        }
        acceptThread = null;
        boundPort = -1;
    }

    public static synchronized int getPort() {
        return boundPort;
    }

    /**
     * Requests received for `target` (path plus query), for a spec that must not
     * yield its thread to ask over HTTP.
     */
    public static int requestCount(String target) {
        synchronized (requestCounts) {
            Integer count = requestCounts.get(target);
            return count == null ? 0 : count;
        }
    }

    /** TCP connections accepted since the server started. */
    public static int connectionCount() {
        synchronized (connectionStatsLock) {
            return connectionsAccepted;
        }
    }

    /** The most /esm/concurrency.mjs requests served at once since the last reset. */
    public static int peakConcurrentRequests() {
        synchronized (connectionStatsLock) {
            return peakRequestsInFlight;
        }
    }

    public static void resetPeakConcurrentRequests() {
        synchronized (connectionStatsLock) {
            peakRequestsInFlight = concurrencyRequestsInFlight;
        }
    }

    private static void acceptLoop(ServerSocket listener) {
        while (!listener.isClosed()) {
            final Socket socket;
            try {
                socket = listener.accept();
            } catch (IOException e) {
                return;
            }
            synchronized (connectionStatsLock) {
                connectionsAccepted++;
            }
            synchronized (openSockets) {
                openSockets.add(socket);
            }
            // A thread per connection: the /esm/timeout.mjs route parks its own
            // thread for delayMs, and the module-graph walk fetches concurrently.
            Thread worker = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        handle(socket);
                    } catch (Throwable ignored) {
                    } finally {
                        try {
                            socket.close();
                        } catch (IOException ignored) {
                        }
                        synchronized (openSockets) {
                            openSockets.remove(socket);
                        }
                        synchronized (workers) {
                            workers.remove(Thread.currentThread());
                        }
                    }
                }
            }, "ModuleTestServer-conn");
            worker.setDaemon(true);
            synchronized (workers) {
                workers.add(worker);
            }
            worker.start();
        }
    }

    private static void handle(Socket socket) throws IOException {
        // Outlives both clients' 5-minute pooled-connection keep-alive, so a
        // reused socket is never one the server already closed.
        socket.setSoTimeout(330000);
        socket.setTcpNoDelay(true);

        Exchange exchange = new Exchange();
        currentExchange.set(exchange);
        try {
            InputStream in = socket.getInputStream();
            while (true) {
                String head = readHead(in);
                if (head == null) {
                    return;
                }
                exchange.clientWantsClose = "close".equalsIgnoreCase(requestHeader(head, "Connection"));
                exchange.ifNoneMatch = requestHeader(head, "If-None-Match");
                exchange.cacheControl = requestHeader(head, "Cache-Control");
                exchange.pragma = requestHeader(head, "Pragma");
                exchange.responded = false;
                handleRequest(socket, head);
                // A route that returned without answering (an interrupted
                // delay) leaves nothing that could frame the next response.
                if (!exchange.responded || exchange.clientWantsClose) {
                    return;
                }
            }
        } finally {
            currentExchange.remove();
        }
    }

    /** The first value of request header `name`, or null. */
    private static String requestHeader(String head, String name) {
        String[] lines = head.split("\r\n");
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon >= 0 && name.equalsIgnoreCase(lines[i].substring(0, colon).trim())) {
                return lines[i].substring(colon + 1).trim();
            }
        }
        return null;
    }

    private static void handleRequest(Socket socket, String head) throws IOException {
        int lineEnd = head.indexOf("\r\n");
        String requestLine = lineEnd < 0 ? head : head.substring(0, lineEnd);
        String[] parts = requestLine.split(" ");
        if (parts.length < 2) {
            respond(socket, "400 Bad Request", null, new byte[0]);
            return;
        }
        String method = parts[0];
        String target = parts[1];
        String path = target;
        String query = "";
        int q = target.indexOf('?');
        if (q >= 0) {
            path = target.substring(0, q);
            query = target.substring(q + 1);
        }

        if (!"GET".equals(method)) {
            respondNotFound(socket);
            return;
        }
        route(socket, path, query);
    }

    private static void route(Socket socket, String path, String query) throws IOException {
        if (!path.startsWith("/esm/") || "/esm/request-stats.json".equals(path)) {
            routeCounted(socket, path, query, 0);
            return;
        }
        String target = query.isEmpty() ? path : path + "?" + query;
        int ordinal;
        synchronized (requestCounts) {
            Integer count = requestCounts.get(target);
            ordinal = count == null ? 1 : count + 1;
            requestCounts.put(target, ordinal);
            Exchange exchange = currentExchange.get();
            if (exchange != null) {
                lastCacheDirectives.put(target, new String[] {exchange.cacheControl, exchange.pragma});
            }
        }
        // Only the cap spec's route counts: a slow route an earlier spec gave
        // up on can still hold a server thread.
        final boolean tracked = "/esm/concurrency.mjs".equals(path);
        if (tracked) {
            synchronized (connectionStatsLock) {
                concurrencyRequestsInFlight++;
                if (concurrencyRequestsInFlight > peakRequestsInFlight) {
                    peakRequestsInFlight = concurrencyRequestsInFlight;
                }
            }
        }
        try {
            routeCounted(socket, path, query, ordinal);
        } finally {
            if (tracked) {
                synchronized (connectionStatsLock) {
                    concurrencyRequestsInFlight--;
                }
            }
        }
    }

    /** `ordinal` is how many times this target has been requested, this one included. */
    private static void routeCounted(Socket socket, String path, String query, int ordinal)
            throws IOException {
        if ("/esm/revision.mjs".equals(path)) {
            String body = "export const revision = " + ordinal + ";\n";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8), "Cache-Control", "no-cache");
            return;
        }

        // Fresh for ten minutes, so an HTTP cache answers a repeat request
        // without reaching the server; the body numbers the requests that did.
        if ("/esm/cached.mjs".equals(path)) {
            String body = "export const revision = " + ordinal + ";\n";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8), "Cache-Control", "max-age=600");
            return;
        }

        // As cached.mjs, plus `Clear-Site-Data: <types>` (default `"cache"`).
        if ("/esm/clear-site-data.mjs".equals(path)) {
            String types = decodedParam(query, "types=");
            String body = "export const revision = " + ordinal + ";\n";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8), "Cache-Control", "max-age=600",
                    "Clear-Site-Data", types == null ? "\"cache\"" : types);
            return;
        }

        // `no-cache` with a validator: a conditional request that still holds
        // the current ETag gets a bodiless 304, so a revalidated module keeps
        // the revision of the response that was stored.
        if ("/esm/etag.mjs".equals(path)) {
            String etag = "\"" + path + "?" + query + "\"";
            Exchange exchange = currentExchange.get();
            if (exchange != null && etag.equals(exchange.ifNoneMatch)) {
                respond(socket, "304 Not Modified", null, new byte[0],
                        "Cache-Control", "no-cache", "ETag", etag);
                return;
            }
            String body = "export const revision = " + ordinal + ";\n";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8),
                    "Cache-Control", "no-cache", "ETag", etag);
            return;
        }

        // Answers after `delayMs` (default 150), so a burst of these overlaps
        // on the server and peakConcurrentRequests() shows how many the loader
        // let through at once.
        if ("/esm/concurrency.mjs".equals(path)) {
            if (!sleepFor(intParam(query, "delayMs=", 150))) {
                return;
            }
            respond(socket, "200 OK", JS_MIME, "export const ok = true;\n".getBytes(UTF8));
            return;
        }

        if ("/esm/request-stats.json".equals(path)) {
            // `target` is the percent-encoded request target to count.
            String raw = param(query, "target=");
            String wanted = raw == null ? "" : URLDecoder.decode(raw, "UTF-8");
            int count;
            String[] directives;
            synchronized (requestCounts) {
                Integer c = requestCounts.get(wanted);
                count = c == null ? 0 : c;
                directives = lastCacheDirectives.get(wanted);
            }
            String body = "{\"target\":\"" + jsStringLiteral(wanted) + "\",\"count\":" + count
                    + ",\"cacheControl\":" + jsonStringOrNull(directives == null ? null : directives[0])
                    + ",\"pragma\":" + jsonStringOrNull(directives == null ? null : directives[1]) + "}";
            respond(socket, "200 OK", "application/json; charset=utf-8", body.getBytes(UTF8));
            return;
        }

        if ("/esm/query.mjs".equals(path) || "/ns/m/query.mjs".equals(path)) {
            String body = "export const path = \"" + jsStringLiteral(path) + "\";\n"
                    + "export const query = \"" + jsStringLiteral(query) + "\";\n"
                    + "export const evaluatedAt = " + System.currentTimeMillis() + ";\n"
                    + "export default { path, query, evaluatedAt };";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        if ("/esm/query-forms.mjs".equals(path)) {
            // Every specifier shape a served module can use to reach a sibling
            // whose query is its identity. The server must receive each query
            // intact: `/esm/query.mjs?v=x` and `/esm/query.mjs` are different
            // modules to it, as `/ns/asm?path=...` and `/ns/asm` are to a dev
            // server.
            String body = "export * from \"/esm/query.mjs?v=root-abs\";\n"
                    + "export { default } from \"/esm/query.mjs?v=root-abs\";\n"
                    + "export { query as relativeQuery } from \"./query.mjs?v=relative\";\n"
                    + "export function loadRootAbs() { return import(\"/esm/query.mjs?v=dyn-root\"); }\n"
                    + "export function loadRelative() { return import(\"./query.mjs?v=dyn-rel\"); }\n";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        // Specifier resolution from an HTTP importer: `…/importer.mjs` exports
        // `load(spec)`, an import() issued from its own URL; `…/static.mjs`
        // statically imports the specifier in its `spec` param; any other path
        // answers with the request target it was reached at and its
        // import.meta.url.
        if (path.startsWith("/esm/resolve/")) {
            String body;
            if (path.endsWith("/importer.mjs")) {
                body = "export function load(spec) { return import(spec); }\n";
            } else if (path.endsWith("/static.mjs")) {
                String raw = param(query, "spec=");
                String spec = raw == null ? "" : URLDecoder.decode(raw, "UTF-8");
                body = "export * as dep from \"" + jsStringLiteral(spec) + "\";\n";
            } else {
                body = "export const path = \"" + jsStringLiteral(path) + "\";\n"
                        + "export const query = \"" + jsStringLiteral(query) + "\";\n"
                        + "export const url = import.meta.url;\n"
                        + "export const hasDirname = \"dirname\" in import.meta;\n";
            }
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        if ("/esm/html-fallback.mjs".equals(path)) {
            // The SPA-fallback shape: an unknown path answered with the index
            // document, 200 OK. The module loader must reject it on MIME rather
            // than hand HTML to the JS parser.
            String body = "<!doctype html>\n<html><body>index</body></html>\n";
            respond(socket, "200 OK", "text/html; charset=utf-8", body.getBytes(UTF8));
            return;
        }

        if ("/esm/data.json".equals(path)) {
            String body = "{\"kind\":\"json-module\",\"n\":41}";
            respond(socket, "200 OK", "application/json; charset=utf-8", body.getBytes(UTF8));
            return;
        }

        // Serves the `text` param, decoded, as a JSON module: any text, JSON
        // or not, under its own URL per text.
        if ("/esm/json-text.json".equals(path)) {
            String raw = param(query, "text=");
            String body = raw == null ? "" : URLDecoder.decode(raw, "UTF-8");
            respond(socket, "200 OK", "application/json; charset=utf-8", body.getBytes(UTF8));
            return;
        }

        if ("/esm/empty.mjs".equals(path)) {
            respond(socket, "200 OK", JS_MIME, new byte[0]);
            return;
        }

        if ("/esm/no-mime.mjs".equals(path)) {
            // Content-Type is omitted deliberately: this route exercises the
            // loader's missing-MIME branch.
            respond(socket, "200 OK", null, "export const ok = true;\n".getBytes(UTF8));
            return;
        }

        if ("/esm/graph-leaf.mjs".equals(path)) {
            // `k` gives each importer its own module identity (the query is part
            // of the key when no canonicalization vocabulary is configured), so
            // several specs share this one route.
            String key = param(query, "k=");
            if (key == null) {
                key = "x";
            }
            String body = "const bucket = \"__nsMixedOrder\" + \"" + key + "\";\n"
                    + "(globalThis[bucket] = globalThis[bucket] || []).push(\"leaf\");\n"
                    + "export const name = \"" + key + "\";";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        if ("/esm/worker-entry.mjs".equals(path)) {
            // A worker entry served over HTTP, importing one relative dependency
            // so the entry exercises the graph walk and not just the root fetch.
            String body = "import { WORKER_TAG } from \"./worker-entry-dep.mjs\";\n"
                    + "globalThis.onmessage = function (msg) {\n"
                    + "    postMessage(WORKER_TAG + \":\" + msg.data);\n"
                    + "};\n";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        if ("/esm/worker-entry-dep.mjs".equals(path)) {
            String body = "export const WORKER_TAG = \"http-worker-entry\";\n";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        if ("/esm/syntax-error.mjs".equals(path)) {
            // Deliberately unparseable: pins that the loader surfaces V8's real
            // compile error instead of a generic failure.
            respond(socket, "200 OK", JS_MIME, "export const ok = ;\n".getBytes(UTF8));
            return;
        }

        // Simulates a dev server answering a cold module transform in
        // `delayMs`. The parent re-exports the child, a transitive HTTP edge
        // the graph walk discovers after the slow fetch lands.
        if (path.startsWith("/esm/slow/")) {
            int delayMs = intParam(query, "delayMs=", "/esm/slow/child.mjs".equals(path) ? 0 : 7000);
            String key = param(query, "k=");
            if (key == null) {
                key = "slow";
            }
            String body;
            if ("/esm/slow/parent.mjs".equals(path)) {
                body = "export { value } from \"./child.mjs?from=" + key + "\";\n"
                        + "export const parent = \"" + key + "\";\n";
            } else {
                body = "export const value = 42; export const name = \"" + key + "\";\n";
            }
            if (!sleepFor(delayMs)) {
                return;
            }
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        // Generated modules of a requested size.
        // /esm/big.mjs: `lines` real declarations whose evaluation folds into
        // `total`, so a value depends on the whole body.
        //   k        module id (also the evaluation counter's key)
        //   unicode  1 adds non-ASCII string literals (strs/first/last)
        //   error    1 ends the body with a syntax error at line lines+3
        //   nest     appends an array literal nested `nest` deep
        //   delayMs  answers after a delay
        // /esm/big-parent.mjs?k=…&child=<encoded big.mjs query> statically
        // imports that big.mjs and re-exports it as `child`.
        if ("/esm/big.mjs".equals(path) || "/esm/big-parent.mjs".equals(path)) {
            String rawKey = decodedParam(query, "k=");
            StringBuilder keyBuilder = new StringBuilder();
            for (char c : (rawKey == null ? "x" : rawKey).toCharArray()) {
                if (Character.isLetterOrDigit(c) || c == '-') {
                    keyBuilder.append(c);
                }
            }
            String key = keyBuilder.toString();
            int delayMs = intParam(query, "delayMs=", 0);
            StringBuilder body = new StringBuilder();
            if ("/esm/big-parent.mjs".equals(path)) {
                String child = decodedParam(query, "child=");
                child = child == null ? "" : child.replace("\"", "");
                body.append("export * as child from \"./big.mjs?").append(child).append("\";\n")
                        .append("export const parent = \"").append(key).append("\";\n");
            } else {
                int lines = intParam(query, "lines=", 0);
                boolean unicode = "1".equals(param(query, "unicode="));
                body.append("let acc = 0;\nconst strs = [];\n");
                for (int i = 0; i < lines; i++) {
                    body.append("function f").append(i).append("(x) { return (x * 3 + ").append(i)
                            .append(") % 1000; } acc += f").append(i).append("(").append(i).append(");");
                    if (unicode) {
                        body.append(" strs.push(\"café 日本語 😀 ")
                                .append(i).append("\");");
                    }
                    body.append("\n");
                }
                int depth = intParam(query, "nest=", 0);
                if (depth > 0) {
                    body.append("export const deep = ");
                    for (int i = 0; i < depth; i++) {
                        body.append('[');
                    }
                    for (int i = 0; i < depth; i++) {
                        body.append(']');
                    }
                    body.append(";\n");
                }
                if ("1".equals(param(query, "error="))) {
                    body.append("export const broken = ;\n");
                }
                body.append("const evaluations = globalThis.__nsBigModuleEvaluations || (globalThis.__nsBigModuleEvaluations = {});\n")
                        .append("evaluations[\"").append(key).append("\"] = (evaluations[\"").append(key).append("\"] || 0) + 1;\n")
                        .append("export const id = \"").append(key).append("\";\n")
                        .append("export const count = ").append(lines).append(";\n")
                        .append("export const total = acc;\n")
                        .append("export const first = strs[0];\n")
                        .append("export const last = strs[strs.length - 1];\n")
                        .append("export const joinedLength = strs.join(\"\").length;\n");
                body.append("export const bytes = ").append(body.toString().getBytes(UTF8).length).append(";\n");
            }
            if (!sleepFor(delayMs)) {
                return;
            }
            respond(socket, "200 OK", JS_MIME, body.toString().getBytes(UTF8));
            return;
        }

        if ("/esm/timeout.mjs".equals(path)) {
            int delayMs = 12000;
            String raw = param(query, "delayMs=");
            if (raw != null) {
                try {
                    delayMs = Integer.parseInt(raw);
                } catch (NumberFormatException ignored) {
                }
            }
            try {
                Thread.sleep(delayMs);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
            String body = "export const evaluatedAt = " + System.currentTimeMillis()
                    + "; export default { evaluatedAt };";
            respond(socket, "200 OK", JS_MIME, body.getBytes(UTF8));
            return;
        }

        respondNotFound(socket);
    }

    private static void respondNotFound(Socket socket) throws IOException {
        respond(socket, "404 Not Found", "text/plain; charset=utf-8", "Not Found".getBytes(UTF8));
    }

    /** Reads bytes up to and including the CRLFCRLF header terminator. */
    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        int matched = 0;
        while (matched < 4) {
            int b = in.read();
            if (b < 0) {
                return null;
            }
            buffer.write(b);
            char expected = (matched == 0 || matched == 2) ? '\r' : '\n';
            matched = (b == expected) ? matched + 1 : (b == '\r' ? 1 : 0);
            if (buffer.size() > 64 * 1024) {
                return null;
            }
        }
        byte[] bytes = buffer.toByteArray();
        return new String(bytes, 0, bytes.length - 4, UTF8);
    }

    /**
     * Value of the first `&`-separated query component starting with `prefix`,
     * undecoded. Unknown components are ignored.
     */
    private static String param(String query, String prefix) {
        if (query == null || query.length() == 0) {
            return null;
        }
        for (String pair : query.split("&")) {
            if (pair.startsWith(prefix)) {
                return pair.substring(prefix.length());
            }
        }
        return null;
    }

    private static String decodedParam(String query, String prefix) {
        String raw = param(query, prefix);
        if (raw == null) {
            return null;
        }
        try {
            return URLDecoder.decode(raw, "UTF-8");
        } catch (Exception e) {
            return raw;
        }
    }

    private static int intParam(String query, String prefix, int fallback) {
        String raw = param(query, prefix);
        if (raw == null) {
            return fallback;
        }
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    /** False when the connection thread was interrupted (the server is stopping). */
    private static boolean sleepFor(int delayMs) {
        if (delayMs <= 0) {
            return true;
        }
        try {
            Thread.sleep(delayMs);
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private static String jsStringLiteral(String s) {
        return s.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "\\r")
                .replace("\u0000", "\\u0000");
    }

    private static String jsonStringOrNull(String s) {
        return s == null ? "null" : "\"" + jsStringLiteral(s) + "\"";
    }

    /** `extraHeaders` alternates names and values. */
    private static void respond(Socket socket, String status, String contentType, byte[] body,
                                String... extraHeaders) throws IOException {
        StringBuilder headers = new StringBuilder();
        headers.append("HTTP/1.1 ").append(status).append("\r\n");
        if (contentType != null) {
            headers.append("Content-Type: ").append(contentType).append("\r\n");
        }
        boolean hasCacheControl = false;
        for (int i = 0; i + 1 < extraHeaders.length; i += 2) {
            headers.append(extraHeaders[i]).append(": ").append(extraHeaders[i + 1]).append("\r\n");
            hasCacheControl |= "cache-control".equalsIgnoreCase(extraHeaders[i]);
        }
        if (!hasCacheControl) {
            headers.append("Cache-Control: no-cache\r\n");
        }
        headers.append("Content-Length: ").append(body.length).append("\r\n");
        Exchange exchange = currentExchange.get();
        if (exchange == null || exchange.clientWantsClose) {
            headers.append("Connection: close\r\n");
        }
        headers.append("\r\n");
        if (exchange != null) {
            exchange.responded = true;
        }

        OutputStream out = socket.getOutputStream();
        out.write(headers.toString().getBytes(UTF8));
        out.write(body);
        out.flush();
    }
}
