package com.tns;

import android.util.Log;
import android.util.Pair;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.IOException;
import java.lang.reflect.Array;
import java.net.SocketException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedList;
import java.util.List;
import java.util.Queue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import fi.iki.elonen.NanoHTTPD;
import fi.iki.elonen.NanoWSD;

class AndroidJsV8Inspector {
    private JsV8InspectorServer server;
    private static String ApplicationDir;
    private String packageName;

    // A frontend's output still unsent, past which whoever sends to it waits
    // for the socket. Sending never fails for being too far behind: the bound
    // keeps a large output (a heap snapshot) paced by the socket instead of
    // held in the Java heap.
    private static final long MAX_PENDING_CHARS = 16L * 1024 * 1024;

    // A frontend that is that far behind and has read nothing for this long is
    // assumed gone (e.g. a half-open socket whose peer vanished without a FIN)
    // and closed, so that it no longer holds up whoever sends to it.
    private static final long WRITE_STALL_NANOS = TimeUnit.SECONDS.toNanos(30);

    private static final AtomicLong lastConnectionId = new AtomicLong();

    protected native final void init();

    private native void waitForFrontends(boolean shouldBreak);

    // For one connection: connected before its first message, and
    // disconnected, once, after its last.
    private static native void frontendConnected(long connectionId, Object socket);

    private static native void frontendMessage(long connectionId, String message);

    private static native void frontendDisconnected(long connectionId);

    private Logger currentRuntimeLogger;

    AndroidJsV8Inspector(String filesDir, String packageName) {
        ApplicationDir = filesDir;
        this.packageName = packageName;
    }

    public void start() throws IOException {
        if (this.server == null) {
            Runtime currentRuntime = Runtime.getCurrentRuntime();

            currentRuntimeLogger = currentRuntime.getLogger();

            // Before the server: a frontend may connect as soon as it listens.
            init();

            this.server = new JsV8InspectorServer(this.packageName + "-inspectorServer", currentRuntimeLogger);
            this.server.start(-1);

            if (currentRuntimeLogger.isEnabled()) {
                Log.d("V8Inspector", "start debugger ThreadId:" + Thread.currentThread().getId());
            }
        }
    }

    // With shouldBreak (--debug-brk), holds the main thread for up to 30
    // seconds, until every connected frontend is ready, then stops before the
    // app's code runs.
    protected void waitForDebugger(boolean shouldBreak) {
        waitForFrontends(shouldBreak);
    }

    @RuntimeCallable
    private static void send(Object connection, String payload) {
        ((JsV8InspectorWebSocket) connection).enqueue(payload);
    }

    @RuntimeCallable
    public static Pair<String, String>[] getPageResources() {
        // necessary to align the data dir returned by context (emulator) and that used by the v8 inspector
        if (ApplicationDir.startsWith("/data/user/0/")) {
            ApplicationDir = ApplicationDir.replaceFirst("/data/user/0/", "/data/data/");
        }

        String dataDir = ApplicationDir;
        File rootFilesDir = new File(dataDir, "app");


        List<Pair<String, String>> resources = traverseResources(rootFilesDir);

        @SuppressWarnings("unchecked")
        Pair<String, String>[] result = resources.toArray((Pair<String, String>[]) Array.newInstance(resources.get(0).getClass(), resources.size()));
        return result;
    }

    private static List<Pair<String, String>> traverseResources(File dir) {
        List<Pair<String, String>> resources = new ArrayList<>();

        Queue<File> directories = new LinkedList<>();
        directories.add(dir);

        while (!directories.isEmpty()) {
            File currentDir = directories.poll();

            File[] files = currentDir.listFiles();
            for (File file : files) {
                if (file.isDirectory()) {
                    directories.add(file);
                } else {
                    resources.add(new Pair<>("file://" + file.getAbsolutePath(), getMimeType(file.getAbsolutePath())));
                }
            }
        }

        return resources;
    }

    private static String getMimeType(String url) {
        String type = null;
        String extension = MimeTypeMap.getFileExtensionFromUrl(url);
        if (!extension.isEmpty()) {
            type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);

            // getMimeType may sometime return incorrect results in the context of NativeScript
            // e.g. `.ts` returns video/MP2TS
            switch (extension) {
                case "js":
                    type = "text/javascript";
                    break;
                case "json":
                    type = "application/json";
                    break;
                case "css":
                    type = "text/css";
                    break;
                case "ts":
                    type = "text/typescript";
                    break;
                // handle shared libraries so they are marked properly and don't appear in the sources tab
                case "so":
                    type = "application/binary";
                    break;
            }
        }

        return type;
    }

    // The peer went away; routine, not worth a stack trace.
    private static boolean isDisconnect(IOException exception) {
        if (exception instanceof java.io.EOFException) {
            return true;
        }
        String message = exception.getMessage();
        if (exception instanceof SocketException || message == null) {
            return true;
        }
        message = message.toLowerCase(java.util.Locale.ROOT);
        return message.contains("broken pipe") || message.contains("connection reset") ||
                message.contains("socket closed");
    }

    private class JsV8InspectorServer extends NanoWSD {
        private Logger currentRuntimeLogger;

        JsV8InspectorServer(String name, Logger runtimeLogger) {
            super(name);
            currentRuntimeLogger = runtimeLogger;
        }

        @Override
        protected Response serveHttp(IHTTPSession session) {
            if (currentRuntimeLogger.isEnabled()) {
                Log.d("{N}.v8-inspector", "http request for " + session.getUri());
            }
            return super.serveHttp(session);
        }

        @Override
        protected WebSocket openWebSocket(IHTTPSession handshake) {
            return new JsV8InspectorWebSocket(handshake, currentRuntimeLogger);
        }
    }

    // One frontend. Its messages are read on the server's thread for the
    // connection and its output is written by a thread of its own, so sending
    // to it never waits for the socket unless it is far behind.
    private class JsV8InspectorWebSocket extends NanoWSD.WebSocket {
        private final Logger currentRuntimeLogger;
        private final long connectionId = lastConnectionId.incrementAndGet();

        // Orders the runtime's callbacks for this connection; held across them.
        private final Object inbound = new Object();
        private boolean connected;
        private boolean disconnected;

        private final Object outbound = new Object();
        private final ArrayDeque<String> pending = new ArrayDeque<>();
        // Of `pending`, including the message being written.
        private long pendingChars;
        private boolean writerOpen = true;
        private volatile long lastProgressNanos;

        JsV8InspectorWebSocket(NanoHTTPD.IHTTPSession handshakeRequest, Logger runtimeLogger) {
            super(handshakeRequest);
            currentRuntimeLogger = runtimeLogger;
        }

        @Override
        protected void onOpen() {
            if (currentRuntimeLogger.isEnabled()) {
                Log.d("V8Inspector", "onOpen: ThreadID:  " + Thread.currentThread().getId());
            }

            Thread writer = new Thread(this::writeLoop, "NativeScript inspector writer " + connectionId);
            writer.setDaemon(true);
            writer.start();

            synchronized (inbound) {
                if (disconnected) {
                    return;
                }
                connected = true;
                frontendConnected(connectionId, this);
            }
        }

        @Override
        protected void onClose(NanoWSD.WebSocketFrame.CloseCode code, String reason, boolean initiatedByRemote) {
            if (currentRuntimeLogger.isEnabled()) {
                Log.d("V8Inspector", "onClose");
            }
            shutDown();
        }

        @Override
        protected void onMessage(final NanoWSD.WebSocketFrame message) {
            String payload = message.getTextPayload();
            if (currentRuntimeLogger.isEnabled()) {
                Log.d("V8Inspector", "To dbg backend: " + payload + " ThreadId:" + Thread.currentThread().getId());
            }

            synchronized (inbound) {
                // A write error may have closed the connection after this was
                // read; a message must never follow the disconnect.
                if (!connected || disconnected) {
                    return;
                }
                frontendMessage(connectionId, payload);
            }
        }

        @Override
        protected void onPong(NanoWSD.WebSocketFrame pong) {
        }

        @Override
        protected void onException(IOException exception) {
            if (currentRuntimeLogger.isEnabled() || (com.tns.Runtime.isDebuggable() && !isDisconnect(exception))) {
                exception.printStackTrace();
            }
            shutDown();
        }

        @Override
        protected void onBytesWritten() {
            lastProgressNanos = System.nanoTime();
        }

        // Any thread: the runtime calls it while holding its own locks, so it
        // never calls back into the runtime.
        void enqueue(String payload) {
            boolean stalled = false;
            synchronized (outbound) {
                boolean interrupted = false;
                while (writerOpen && pendingChars > MAX_PENDING_CHARS) {
                    long stalledFor = System.nanoTime() - lastProgressNanos;
                    if (stalledFor >= WRITE_STALL_NANOS) {
                        stalled = true;
                        closeWriterLocked();
                        break;
                    }
                    try {
                        TimeUnit.NANOSECONDS.timedWait(outbound, WRITE_STALL_NANOS - stalledFor);
                    } catch (InterruptedException e) {
                        interrupted = true;
                    }
                }
                if (interrupted) {
                    Thread.currentThread().interrupt();
                }
                if (writerOpen) {
                    if (pendingChars == 0) {
                        lastProgressNanos = System.nanoTime();
                    }
                    pending.addLast(payload);
                    pendingChars += payload.length();
                    outbound.notifyAll();
                }
            }

            if (stalled) {
                Log.w("V8Inspector", "Closing a DevTools client that stopped reading");
                // Not on this thread, which may hold the runtime's locks that
                // the disconnect takes.
                Thread closer = new Thread(this::shutDown, "NativeScript inspector close " + connectionId);
                closer.setDaemon(true);
                closer.start();
            }
        }

        private void writeLoop() {
            while (true) {
                String payload;
                synchronized (outbound) {
                    while (writerOpen && pending.isEmpty()) {
                        try {
                            outbound.wait();
                        } catch (InterruptedException e) {
                            // Only shutDown ends the writer.
                        }
                    }
                    if (!writerOpen) {
                        return;
                    }
                    payload = pending.peekFirst();
                }

                if (currentRuntimeLogger.isEnabled()) {
                    Log.d("V8Inspector", "To dbg client: " + payload);
                }
                try {
                    send(payload);
                } catch (IOException e) {
                    boolean closedHere;
                    synchronized (outbound) {
                        closedHere = !writerOpen;
                    }
                    if (!closedHere && com.tns.Runtime.isDebuggable() && !isDisconnect(e)) {
                        e.printStackTrace();
                    }
                    shutDown();
                    return;
                }

                synchronized (outbound) {
                    if (!writerOpen) {
                        return;
                    }
                    pending.pollFirst();
                    pendingChars -= payload.length();
                    lastProgressNanos = System.nanoTime();
                    outbound.notifyAll();
                }
            }
        }

        private void closeWriterLocked() {
            writerOpen = false;
            pending.clear();
            pendingChars = 0;
            outbound.notifyAll();
        }

        // Any thread holding none of the runtime's locks. Idempotent.
        private void shutDown() {
            synchronized (outbound) {
                closeWriterLocked();
            }
            abort("DevTools client closed");

            synchronized (inbound) {
                if (disconnected) {
                    return;
                }
                disconnected = true;
                if (connected) {
                    frontendDisconnected(connectionId);
                }
            }
        }
    }
}
