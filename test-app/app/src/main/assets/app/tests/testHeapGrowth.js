// The addon is compiled into libNativeScript.so for local Debug builds only;
// on any other runtime flavor the suite skips rather than fails.
var heapGrowthModuleAvailable = true;
try {
    require("heapgrowthtestmodule");
} catch (e) {
    heapGrowthModuleAvailable = false;
}

(heapGrowthModuleAvailable ? describe : xdescribe)("Main isolate heap growth", function () {
    var heapGrowth = heapGrowthModuleAvailable ? require("heapgrowthtestmodule") : {};

    // All sizes in MB: nextLimit(current, footprint, available, physical, reserveFraction, ceiling).
    function next(current, footprint, available, physical, reserveFraction, ceiling) {
        return heapGrowth.nextLimit(current, footprint, available, physical, reserveFraction, ceiling);
    }

    it("grows by a quarter of the current limit when the device has room", function () {
        expect(next(1400, 1500, 4000, 8192, 0.25, 0)).toBeCloseTo(1750, 3);
    });

    it("grows by what is left after the reserve when that is less than a step", function () {
        // budget 3000, reserve 750, room 250
        expect(next(1400, 2000, 1000, 0, 0.25, 0)).toBeCloseTo(1650, 3);
    });

    it("refuses a grant smaller than a quarter of a step", function () {
        // budget 2760, reserve 690, room 70 < 87.5
        expect(next(1400, 2000, 760, 0, 0.25, 0)).toBe(1400);
    });

    it("refuses when the system has nothing available", function () {
        expect(next(1400, 2000, 0, 8192, 0.25, 0)).toBe(1400);
    });

    it("caps the budget at physical memory", function () {
        // budget min(6000, 3000) = 3000, headroom 1000, reserve 750, room 250
        expect(next(1400, 2000, 4000, 3000, 0.25, 0)).toBeCloseTo(1650, 3);
    });

    it("never hands out more than the ceiling", function () {
        expect(next(1400, 1500, 4000, 8192, 0.25, 1500)).toBeCloseTo(1500, 3);
        // the last grant before the ceiling is taken however small it is
        expect(next(1400, 1500, 4000, 8192, 0.25, 1450)).toBeCloseTo(1450, 3);
        expect(next(1400, 1500, 4000, 8192, 0.25, 1400)).toBe(1400);
        expect(next(1400, 1500, 4000, 8192, 0.25, 1000)).toBe(1400);
    });

    it("keeps reserveFraction of the budget back", function () {
        expect(next(1400, 2000, 300, 0, 0, 0)).toBeCloseTo(1700, 3);
        // budget 2300, reserve 1150 > headroom 300
        expect(next(1400, 2000, 300, 0, 0.5, 0)).toBe(1400);
    });

    it("keeps everything in reserve when reserveFraction is not a number", function () {
        expect(next(1400, 2000, 1000, 0, NaN, 0)).toBe(1400);
    });

    it("reads system memory from the app's process", function () {
        var memory = heapGrowth.readMemory();
        expect(memory).not.toBeNull();
        expect(memory.totalMb).toBeGreaterThan(0);
        expect(memory.availableMb).toBeGreaterThan(0);
        expect(memory.availableMb).toBeLessThan(memory.totalMb);
        expect(memory.residentMb).toBeGreaterThan(0);
    });
});
