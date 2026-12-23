describe("Test console.log arguments", () => {
    it("console.log with number param should not crash", () => {
        console.log(123);
    });

    it("console.log with string param should not crash", () => {
        console.log("123");
    });

    it("console.log with object param should not crash", () => {
        console.log({ num: 123 });
    });

    it("console.log with function param should not crash", () => {
        console.log(function() {});
    });

    it("console.log with arrow function param should not crash", () => {
        console.log(() => {});
    });

    it("console.log with primitive array param should not crash", () => {
        console.log([1, 2, 3]);
    });

    it("console.log with object array param should not crash", () => {
        console.log([{
            num: 123
        }]);
    });
});

describe("Test console.debug", () => {
    it("should be a function", () => {
        expect(typeof console.debug).toBe("function");
    });

    it("should not crash with any arguments", () => {
        console.debug();
        console.debug("%s is %d", "answer", 42, { num: 123 });
    });
});