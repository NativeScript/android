// {import: url} imports url; {setHttpCacheEnabled: enabled} flips the
// process-wide HTTP module cache switch from this isolate. Either answers
// {ok: true}, or {ok: false, error} with the failure's message.
onmessage = function (msg) {
    function failed(error) {
        postMessage({ ok: false, error: String((error && error.message) || error) });
    }
    var request = msg.data;
    if (typeof request.setHttpCacheEnabled === "boolean") {
        try {
            require("ns:module").setHttpCacheEnabled(request.setHttpCacheEnabled);
        } catch (error) {
            failed(error);
            return;
        }
        postMessage({ ok: true });
        return;
    }
    import(request.import).then(function () {
        postMessage({ ok: true });
    }, failed);
};
