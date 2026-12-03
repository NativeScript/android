// Starts a small and a large HTTP import, queues a microtask that imports
// `probe`, reports "spinning" and spins until terminated: the small import's
// fetch completion and the microtask are still pending when it is.
onmessage = function (msg) {
    import(msg.data.small);
    import(msg.data.big);
    Promise.resolve().then(function () {
        import(msg.data.probe);
    });
    postMessage("spinning");
    for (;;) {}
};
