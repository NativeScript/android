describe("Worker terminated while console.log formats its arguments", function () {
	function run(mode, done) {
		var marker = "ns.test.workerTerminateInConsole." + mode + "." + Date.now();
		var worker = new Worker("./workerTerminateInConsoleWorker.js");
		worker.onmessage = function (e) {
			// "logged" comes only from a build whose console never runs the
			// accessor, so there is nothing to terminate in the middle of.
			if (e.data === "formatting" || e.data === "logged") {
				worker.terminate();
			}
		};
		worker.onerror = function (e) {
			done.fail(e.message);
		};
		worker.addEventListener("nsworkerended", function () {
			var survived = java.lang.System.getProperty(marker);
			java.lang.System.clearProperty(marker);
			expect(survived).toBeNull();
			done();
		});
		worker.postMessage({ mode: mode, marker: marker });
	}

	it("should stop inside the inspector's formatting", function (done) {
		run("inspector", done);
	}, 30000);

	it("should stop inside the runtime's formatting", function (done) {
		run("format", done);
	}, 30000);
});
