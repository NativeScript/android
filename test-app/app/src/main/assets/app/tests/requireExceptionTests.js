describe("Tests require exceptions ", function () {
	
	var myCustomEquality = function(first, second) {
		return first == second;
	};
	
	beforeEach(function() {
		jasmine.addCustomEqualityTester(myCustomEquality);
	});
	
	it("when file is required by absolute path and is outside the project folder an exception should be thrown", function () {
	
		var illegalAccesExceptionCaught = false;
		var fileSeparator = "/";
		var nonExistingFileName = "nonExistingFile";
		var nonExistingFileExtension = ".js";
		
		//create a file in external storage
		var pathToExternalStorage = android.os.Environment.getExternalStorageDirectory().toString();
		var appDirectory = new java.io.File(pathToExternalStorage + fileSeparator + nonExistingFileName + nonExistingFileExtension);
		appDirectory.mkdirs();
		
		try
		{
			//try to require it with absolute path (requireing files with absolute path should not be possible)
			require(pathToExternalStorage + fileSeparator + nonExistingFileName);
		}
		catch(e)
		{
			exceptionCaught = true;
		}
		
		expect(exceptionCaught).toBe(true);
	});
	
	it("when requiring a relative extenal path an exception should be thrown", function () {
		
		var exceptionCaught = false;
		var partialMessage = "Error: com.tns.NativeScriptException: Module ../../../a.js is an external path. You can only load modules inside the application!";
		var thrownException;
		try
		{
			require("../../../a.js");
		}
		catch(e)
		{
			thrownException = e.toString().substr(0, partialMessage.length);
			exceptionCaught = true;
		}

		expect(exceptionCaught).toBe(true);
		//expect(partialMessage).toBe(thrownException);
	});
	
	it("when requiring a relative (../) non existing module and error should be thrown", function () {
		
		var exceptionCaught = false;
		var partialMessage = "Error: com.tns.NativeScriptException: Failed to find module: \"../aaa.js\", relative to: app/tests/";
		var thrownException;
		try
		{
			require("../aaa.js");
		}
		catch(e)
		{
			thrownException = e.toString().substr(0, partialMessage.length);			
			exceptionCaught = true;
		}

		expect(exceptionCaught).toBe(true);
		expect(partialMessage).toBe(thrownException);
	});
	
	it("when requiring a relative (~/) non existing module and error should be thrown", function () {
		
		var exceptionCaught = false;
		try
		{
			require("~/a.js");
		}
		catch(e)
		{
			exceptionCaught = true;
			// Just verify the exception contains the expected error type
			expect(e.toString()).toContain("Failed to find module");
		}

		expect(exceptionCaught).toBe(true);
	});
	
	it("when requiring a relative (./) non existing module and error should be thrown", function () {
		
		var exceptionCaught = false;
		var partialMessage = "Error: com.tns.NativeScriptException: Failed to find module: \"./a.js\", relative to: app/tests";
		var thrownException;
		try
		{
			require("./a.js");
		}
		catch(e)
		{
			thrownException = e.toString().substr(0, partialMessage.length);			
			exceptionCaught = true;
		}

		expect(exceptionCaught).toBe(true);
		expect(partialMessage).toBe(thrownException);
	});
	
	it("when requiring a relative non existing tns_module an error should be thrown", function () {
		
		var exceptionCaught = false;
		var partialMessage = "Error: com.tns.NativeScriptException: Failed to find module: \"a.js\", relative to: app/tns_modules/";
		var thrownException;
		try
		{
			require("a.js");
		}
		catch(e)
		{
			thrownException = e.toString().substr(0, partialMessage.length);			
			exceptionCaught = true;
		}

		expect(exceptionCaught).toBe(true);
		expect(partialMessage).toBe(thrownException);
	});
	
	it("when requiring a relative non existing tns_module from folder an error should be thrown", function () {
		
		var exceptionCaught = false;
		var partialMessage = "Error: com.tns.NativeScriptException: Failed to find module: \"a/a.js\", relative to: app/tns_modules/";
		var thrownException;
		try
		{
			require("a/a.js");
		}
		catch(e)
		{
			thrownException = e.toString().substr(0, partialMessage.length);			
			exceptionCaught = true;
		}

		expect(exceptionCaught).toBe(true);
		expect(partialMessage).toBe(thrownException);
	});
	
	it("TestRequire", function () {
		
		__log("TEST: TestRequire");
		
		var exceptionCaught = false;
		try{
			var myModule = require("../simplemodule");	
		}
		catch(e) {
			exceptionCaught = true;
		}
		
		myModule.myLog("Hello world from NativeScript!");
		
		expect(exceptionCaught).toBe(false);
	});

	it("throws when a script that exists cannot be read", function () {
		var name = "unreadable-" + Date.now() + ".js";
		var path = __dirname + "/" + name;
		var file = new java.io.File(path);
		var writer = new java.io.FileWriter(file);
		try {
			writer.write("module.exports = { loaded: true };");
		} finally {
			writer.close();
		}
		file.setReadable(false, false);
		var message;
		try {
			require(path);
			message = "loaded";
		} catch (e) {
			message = String(e.message || e);
		} finally {
			file.delete();
		}
		expect(message).toContain("Cannot read module ");
		expect(message).toContain(name);
	});
});