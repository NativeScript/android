const { JUnitXmlReporter } = require("jasmine-reporters");

jasmine.getEnv().addReporter(new JUnitXmlReporter({
    savePath: "test-results",
    filePrefix: "results"
}));
