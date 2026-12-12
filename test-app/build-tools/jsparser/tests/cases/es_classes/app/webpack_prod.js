"use strict";
(self.webpackChunk = self.webpackChunk || []).push([[1], {
    100: (e) => {
        e.exports = require("ns:interop");
    },
    200: (e, t, n) => {
        var i = n(100);
        t.Minified = (0, i.NativeClass)({ name: "com.example.Minified" })(class extends android.view.View {
            minifiedDraw() { }
        });
    },
}]);
