"use strict";
(self.webpackChunk = self.webpackChunk || []).push([[4], {
    400: (e) => {
        e.exports = require /* external */ ("ns:interop");
    },
    410: (e, t, n) => {
        var i = n(400);
        t.Spaced = (0, i.NativeClass)({ name: "com.example.SpacedRequire" })(class extends android.view.View {
            spacedRequireDraw() { }
        });
    },
}]);
