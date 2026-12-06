// Issues an import() of every specifier it is sent, reports "issued", and,
// when told to, closes itself in the same task, so its runtime tears down with
// those imports still loading.
onmessage = function (msg) {
    var specs = msg.data.specs;
    for (var i = 0; i < specs.length; i++) {
        import(specs[i]).catch(function () {});
    }
    postMessage("issued");
    if (msg.data.close) {
        close();
        for (var j = 0; j < specs.length; j++) {
            import(specs[j]).catch(function () {});
        }
    }
};
