// Entry for testWorkerConcurrentStartup: reports the fixture values it
// observed, keyed by module name. Each entry loads the modules in a
// different order, so workers starting together hit different files at once.
var values = {};
values.modE = require("./modE").value;
values.modF = require("./modF").value;
values.modA = require("./modA").value;
values.modB = require("./modB").value;
values.modC = require("./modC").value;
values.modD = require("./modD").value;

postMessage({ values: values });
