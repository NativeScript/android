describe("Worker nested console call", function () {
	it("should keep running when formatting a logged argument logs again", function (done) {
		var worker = new Worker("./workerNestedConsoleWorker.js");
		worker.onmessage = function (e) {
			expect(e.data).toBe("alive");
			worker.terminate();
			done();
		};
		worker.onerror = function (e) {
			done.fail(e.message);
		};
	});
});
