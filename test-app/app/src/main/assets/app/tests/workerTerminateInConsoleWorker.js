// Messages to the parent stop at terminate(), so what ran afterwards is
// recorded in a Java system property instead.
function spinUntilTerminated() {
	postMessage("formatting");
	var end = Date.now() + 10000;
	while (Date.now() < end) {}
}

onmessage = function (e) {
	var marker = e.data.marker;
	var formatted = false;
	if (e.data.mode === "inspector") {
		// Only V8's inspector reads this element; the runtime's formatter
		// shows [Getter]. V8 converts the second argument after it.
		var arg = [];
		Object.defineProperty(arg, 0, {
			get: function () {
				formatted = true;
				spinUntilTerminated();
				return 0;
			}
		});
		console.log(arg, 0);
	} else {
		var calls = 0;
		console.log("%s", {
			toString: function () {
				formatted = true;
				if (++calls > 1) {
					java.lang.System.setProperty(marker, "formatted again");
				}
				spinUntilTerminated();
				return "";
			}
		});
	}
	// Loop back edges are where a pending termination takes effect.
	var end = Date.now() + 2000;
	while (Date.now() < end) {}
	if (formatted) {
		java.lang.System.setProperty(marker, "ran past console.log");
	}
	postMessage("logged");
};
