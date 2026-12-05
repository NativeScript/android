// Imports the module named by each message, reporting "loading" as soon as
// import() has returned and the module's id and line count once it settles.
onmessage = function (msg) {
    import(msg.data).then(function (mod) {
        postMessage("ok:" + mod.id + ":" + mod.count);
    }, function (error) {
        postMessage("error:" + String((error && error.message) || error));
    });
    postMessage("loading");
};
