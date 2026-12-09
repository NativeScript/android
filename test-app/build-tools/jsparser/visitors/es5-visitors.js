var es5_visitors = (function() {

    var types = require("@babel/types"),

        defaultExtendDecoratorName = "JavaProxy",
        columnOffset = 1,
        ASTERISK_SEPARATOR = "*",
        customExtendsArr = [],
        normalExtendsArr = [],
        interfacesArr = [],
        siteRecordsArr = [],
        // The ns:native types the call site being visited needs, and the row it writes for it.
        pendingNsRefs = [],
        pendingRowKey = "",
        UNSUPPORTED_TYPESCRIPT_EXTEND_FORMAT_MESSAGE = "[WARN] TypeScript-extended class has a super() call in an unsupported format.",

        customExtendsArrGlobal = [];

    /* 	ENTRY POINT!
     *	Traverses each passed node with several visitors.
     *	Result from visit can be got from static methods.
     *
     *	Input parameters:
     *		path - node to visit
     *		config - filename, decorator name ...
     */
    function es5Visitor(path, config) {

        if (!config.filePath) {
            config.filePath = "No file path provided";
        }
        currentConfig = config;

        if (path.node.skipMeOnVisit) {
            return;
        }

        pendingNsRefs = [];
        pendingRowKey = "";
        try {
            _visitNode(path, config);
        } finally {
            _flushNsRefs();
        }
    }

    function _visitNode(path, config) {

        if (config.nsNative && (types.isCallExpression(path.node) || path.node.type === "ImportExpression")) {
            _checkNsNativeSpecifier(path, config);
        }

        if ((types.isClassDeclaration(path.node) || types.isClassExpression(path.node)) && path.node.superClass) {
            traverseClassSyntax(path, config);
        }

        // ES5 Syntax
        // anchor is extend (normal extend pattern + custom extend pattern)
        if (types.isMemberExpression(path) && path.node.property.name === "extend") {
            traverseEs5Extend(path, config);
        }

        //anchor is new keyword (interface pattern)
        if (types.isNewExpression(path)) {
            traverseInterface(path, config);
        }

        // // Parsed Typescript to ES5 Syntax (normal extend pattern + custom extend pattern)
        // 	// anchor is __extends
        if (types.isIdentifier(path) && path.node.name === "__extends") {
            traverseTsExtend(path, config);
        }
        // Maybe it's not a good idea to expose this scenario because it can be explicitly covered
        // //anchor is JavaProxy (optional)
        // var customDecoratorName = config.extendDecoratorName === undefined ? defaultExtendDecoratorName : config.extendDecoratorName;
        // if(t.isIdentifier(path) && path.node.name === customDecoratorName) {
        // if(path.node.skipMeOnVisit) {
        // 	return;
        // }
        // console.log("enters because there is a java proxy down the way")
        // traverseJavaProxyExtend(path, config, customDecoratorName);
        // }

    }

    /*
     *	Returns the custom extends array generated from visitor
     */
    es5Visitor.getProxyExtendInfo = function() {
        var res = customExtendsArr.slice();
        customExtendsArr = [];
        return res;
    }

    /*
     *       Returns the common extends array generated from visitor
     */
    es5Visitor.getCommonExtendInfo = function() {
        var res = [];
        for (var index in normalExtendsArr) {
            if (normalExtendsArr[index][0] !== "*") {
                res.push(normalExtendsArr[index]);
            }
        }

        normalExtendsArr = [];
        return res;
    }

    /*
     *	Returns the extended interfaces array generated from visitor
     */
    es5Visitor.getInterfaceInfo = function() {
        var res = interfacesArr.slice();
        interfacesArr = [];
        return res;
    }

    /*
     *	Returns what the visitor tells the static binding generator besides the bindings,
     *	one tab-separated record per line:
     *	  warn  <message>                       printed as is
     *	  ref   <java name> <site> <use> <namespace> <name in it> <optional> <row>
     *	                                        an ns:native type a binding needs, and the row
     *	                                        (<file>*<line>*<column>, or the Java name of a
     *	                                        named extend) the generator drops if the namespace
     *	                                        has no such type
     *	  skip  <java name> <site> <reason> <ns>  a call site left to the runtime; reported when
     *	                                        <ns> is 1 or the name is a Java type or package
     *	  class <java name> <site> <class name> <ns>  class syntax extending a possibly Java type;
     *	                                        <class name> is empty for an anonymous class
     *	  named <java name> <site>             where an extend that names its class is, which its row lacks
     */
    es5Visitor.getSiteRecords = function() {
        var res = siteRecordsArr.slice();
        siteRecordsArr = [];
        return res;
    }

    /*
     *	Traverses the typescript extend case (__extends())
     *	Write results in "normalExtendsArr" or "customExtendsArr".
     */
    function traverseTsExtend(path, config) {
        // information for normal extend (unnamed)
        var extendClass;
        try {
            extendClass = _getArgumentFromNodeAsString(path, 5, config)
        } catch (e) {
            config.logger.warn(e.message)
            return;
        }

        var superCall = _getParent(path, 5, config);
        var nsBase = _nsBase(superCall.node.arguments[0], superCall.scope, config);
        if (nsBase && nsBase.status !== "type") {
            if (nsBase.status === "unresolved") {
                _warnNsUnresolved(config, path.node.loc.start, "the class extending " + _describeNode(superCall.node.arguments[0]), nsBase);
            }
            return;
        }
        if (nsBase) {
            extendClass = nsBase.name;
        }

        var overriddenMethodNames = _getOverriddenMethodsTypescript(path, 3);

        var extendPath = _getParent(path, 3, config);
        var declaredClassName = "";

        var typescriptClassExtendSuperCallLocation = getTypeScriptExtendSuperCallLocation(extendPath, config);
        var extendParent = _getParent(path, 1, config);

        if (types.isCallExpression(extendParent)) {
            declaredClassName = extendParent.node.arguments[0].name;
        }

        var decorateNodes = traverseForDecorate(path, config, 3);
        var decorateScope = decorateNodes ? _getParent(path, 3, config).scope : null;

        var isDecoratedWithExtend = false,
            customExtendDecoratorName,
            customExtendDecoratorValue,
            implementedInterfaces = [],
            unresolvedInterfaces = [];

        if (!decorateNodes) {
            // 7 -> Takes 7 levels up to get to the scope where the class is declared
            decorateNodes = traverseForDecorateSpecial(path, config, 7);
            if (decorateNodes) {
                decorateScope = _getParent(path, 7, config).parentPath.scope;
            }
        }

        if (decorateNodes) {
            for (var i in decorateNodes) {
                var currentDecorator = decorateNodes[i];
                if (types.isCallExpression(currentDecorator)) {
                    // Interfaces/Implements
                    if (currentDecorator.callee.name === config.interfacesDecoratorName) {
                        currentDecorator.callee.skipMeOnVisit = true;

                        var interfaceList = _resolveInterfaceList(currentDecorator.arguments[0], decorateScope);
                        implementedInterfaces = implementedInterfaces.concat(interfaceList.names);
                        unresolvedInterfaces = unresolvedInterfaces.concat(interfaceList.unresolved);
                    }

                    // JavaProxy
                    if (currentDecorator.callee.name === config.extendDecoratorName) {
                        currentDecorator.callee.skipMeOnVisit = true;

                        isDecoratedWithExtend = true;

                        customExtendDecoratorName = config.extendDecoratorName === undefined ? defaultExtendDecoratorName : config.extendDecoratorName;
                        customExtendDecoratorValue = currentDecorator.arguments[0].value;
                    }
                }
            }
        }

        if (unresolvedInterfaces.length) {
            _warnUnresolvedInterfaces(unresolvedInterfaces, "class " + (isDecoratedWithExtend ? customExtendDecoratorValue : declaredClassName || extendClass), config, path.node.loc.start);
            return;
        }

        // The runtime looks an anonymous class up by its call site alone, so its prebuilt class
        // has to list every member. A named class keeps the members the parser can name.
        if (overriddenMethodNames.hasUnnamedMembers && !isDecoratedWithExtend) {
            _skipIncompleteClass(config, "a computed prototype member", extendClass, path.node.loc.start, !!nsBase, _isGlobalChain(superCall.node.arguments[0], superCall.scope));
            return;
        }

        _addNsRef(config, nsBase, path.node.loc.start, "extends");

        if (isDecoratedWithExtend) {
            _addSiteRecord(["named", customExtendDecoratorValue, _site(config, path.node.loc.start)]);
            traverseJavaProxyExtend(customExtendDecoratorValue, config, customExtendDecoratorName, extendClass, overriddenMethodNames, implementedInterfaces);
        } else {
            var lineToWrite;

            lineToWrite = _generateLineToWrite("", extendClass, overriddenMethodNames, { file: config.filePath, line: typescriptClassExtendSuperCallLocation.line, column: typescriptClassExtendSuperCallLocation.column, className: declaredClassName }, "", implementedInterfaces);

            if (config.logger) {
                config.logger.info(lineToWrite)
            }

            normalExtendsArr.push(lineToWrite);
        }
    }

    function getTypeScriptExtendSuperCallLocation(extendPath, config) {
        var constructorFunctionName;
        var returnIdentifierName;
        var superCalleeStartColumn;
        var superCalleeLine;
        var locationAssigned = false;

        // checks if constructor function and return identifiers match in a transpiled typescript class extend
        if (extendPath.node.body && extendPath.node.body.length >= 3) {
            if (types.isFunctionDeclaration(extendPath.node.body[1]) && extendPath.node.body[1].id)
                constructorFunctionName = extendPath.node.body[1].id.name;
            if (types.isReturnStatement(extendPath.node.body[extendPath.node.body.length - 1]))
                returnIdentifierName = extendPath.node.body[extendPath.node.body.length - 1].argument.name;
        }

        // checks the typescript-extended class for a strict format, and a super call/apply inside
        /**
         *      function MyBtn() {
                    var _this = _super.call(this) || this;
                    return global.__native(_this);
                }

                **UGLIFIED extended class**

                function t(t) {
                    var r = e.call(this) || this;
                    r.textBase = t;
                    return global.__native(r);
                }
         */
        if (constructorFunctionName === returnIdentifierName && !!constructorFunctionName) {
            var constructorFunctionScope = extendPath.node.body[1];
            // the 'super' variable will always be passed as the second argument to the __extends call
            // try to find the 'super' identifier which may be uglified
            var superVariableIdentifier = getSuperVariableIdentifier(extendPath.node.body[0]);

            //// helper functions to find the correct super.call(this) node
            function getSuperVariableIdentifier(__extendsNode) {
                if (types.isExpressionStatement(__extendsNode) && types.isCallExpression(__extendsNode.expression)) {
                    var __extendsCallArguments = __extendsNode.expression.arguments;
                    if (__extendsCallArguments.length == 2) {
                        return __extendsCallArguments[1].name;
                    }
                }
            }

            /** Getting the super.call node from assignment
                if expressionStatement => check possibleExpressionStatements[0]
                if possibleExpressionStatements[0].expression is assignment expression
                if possibleExpressionStatements[0].expression.right is logical expression
                if possibleExpressionStatements[0].expression.right.left is Call expression
                if possibleExpressionStatements[0].expression.right.left.callee.object.name === superVariableIdentifier
                if the above is valid, then variableRHS = possibleVariableDeclarations[0].expression.right.left
             */
            function isSuperCall(node, superIdentifier) {
                return types.isCallExpression(node) &&
                    types.isMemberExpression(node.callee) &&
                    node.callee.object.name === superIdentifier;
            }

            // `_super.call(this) || this` or `_super !== null && _super.apply(this, arguments) || this`
            function getSuperCallFromLogicalExpression(node, superIdentifier) {
                if (!types.isLogicalExpression(node)) {
                    return null;
                }
                var left = node.left;
                if (isSuperCall(left, superIdentifier)) {
                    return left;
                }
                if (types.isLogicalExpression(left) && isSuperCall(left.right, superIdentifier)) {
                    return left.right;
                }
                return null;
            }

            function getThisAssignmentSuperCallLineNode(nodes, superIdentifier) {
                for (var i = 0; i < nodes.length; i++) {
                    var expression = nodes[i].expression;
                    var superCall = types.isAssignmentExpression(expression) &&
                        getSuperCallFromLogicalExpression(expression.right, superIdentifier);
                    if (superCall) {
                        return superCall;
                    }
                }
                return null;
            }

            /** Getting the super.call node from declaration
                if variableDeclaration => check possibleVariableDeclarations[0].declarations[0].init  isn't null
                if possibleNodesForSuperCall[0].declarations[0].init is logical expression
                if possibleNodesForSuperCall[0].declarations[0].init.left is Call Expression
                if possibleNodesForSuperCall[0].declarations[0].init.left.callee.object.name === superVariableIdentifier
                if the above is valid, then variableRHS = possibleVariableDeclarations[0].declarations[0].init.left
             */
            function getThisDeclarationSuperCallLineNode(nodes, superIdentifier) {
                for (var i = 0; i < nodes.length; i++) {
                    var superCall = getSuperCallFromLogicalExpression(nodes[i].declarations[0].init, superIdentifier);
                    if (superCall) {
                        return superCall;
                    }
                }
                return null;
            }

            /** Getting the super.apply node from the return of a class without a constructor
                return _super !== null && _super.apply(this, arguments) || this;
                return _super.apply(this, arguments) || this;
             */
            function getReturnSuperCallLineNode(nodes, superIdentifier) {
                for (var i = 0; i < nodes.length; i++) {
                    var superCall = getSuperCallFromLogicalExpression(nodes[i].argument, superIdentifier);
                    if (superCall) {
                        return superCall;
                    }
                }
                return null;
            }
            ////

            if (superVariableIdentifier) {
                var possibleVariableDeclarations = [];
                var possibleExpressionStatements = [];
                var possibleReturnStatements = [];

                constructorFunctionScope.body.body.forEach(node => {
                    if (types.isVariableDeclaration(node)) {
                        possibleVariableDeclarations.push(node);
                    } else if (types.isExpressionStatement(node)) {
                        possibleExpressionStatements.push(node);
                    } else if (types.isReturnStatement(node)) {
                        possibleReturnStatements.push(node);
                    }
                });

                if (possibleVariableDeclarations.length > 0 || possibleExpressionStatements.length > 0 || possibleReturnStatements.length > 0) {
                    var superCallRHS = getThisDeclarationSuperCallLineNode(possibleVariableDeclarations, superVariableIdentifier) ||
                        getThisAssignmentSuperCallLineNode(possibleExpressionStatements, superVariableIdentifier) ||
                        getReturnSuperCallLineNode(possibleReturnStatements, superVariableIdentifier);

                    if (superCallRHS) {
                        var superCallee = superCallRHS.callee.property;
                        superCalleeStartColumn = superCallee.loc.start.column + 1;
                        superCalleeLine = superCallee.loc.start.line;

                        locationAssigned = true;
                    }
                }
            }
        }

        if (!locationAssigned) {
            config.logger.info(UNSUPPORTED_TYPESCRIPT_EXTEND_FORMAT_MESSAGE + " ctor function name: " + constructorFunctionName);
        }

        return {
            line: superCalleeLine,
            column: superCalleeStartColumn
        };
    }

    function traverseForDecorate(path, config, depth) {
        var iifeRoot = _getParent(path, depth)
        var body = iifeRoot.node.body;
        for (var index in body) {
            var ci = body[index];
            if (isDecorateStatement(ci)) {
                // returns the node of the decorate (node.expression.right.callee)
                // __decorate([..])
                return getRightExpression(ci.expression).arguments[0].elements;
            }
        }

        return null;
    }

    function traverseForDecorateSpecial(path, config, depth) {
        var iifeRoot = _getParent(path, depth);

        var sibling = iifeRoot.getSibling(iifeRoot.key + 1).node;
        if (sibling) {
            if (isDecorateStatement(sibling)) {
                // returns the node of the decorate (node.expression.right.callee)
                // __decorate([..])
                return getRightExpression(sibling.expression).arguments[0].elements;
            }
        }

        return null;
    }

    function getRightExpression(expression) {
        if(!expression) {
            return null;
        }
        var rightExpression = expression.right;
        // if the right expression is a new assignment, get the right expression from that assignment
        while (types.isAssignmentExpression(rightExpression)) {
            rightExpression = rightExpression.right;
        }
        return rightExpression;
    }

    function isDecorateStatement(node) {
        var rightExpression = getRightExpression(node.expression);
        return types.isExpressionStatement(node) &&
            types.isAssignmentExpression(node.expression) &&
            rightExpression.callee &&
            rightExpression.callee.name === "__decorate" &&
            rightExpression.arguments &&
            types.isArrayExpression(rightExpression.arguments[0])
    }

    /*
     *	Traverses the node, which is a "new" expression and find if it's a native interface or not.
     *	Write results in "interfacesArr".
     */
    function traverseInterface(path, config) {
        if (!config.interfaceNames) {
            throw "JSParser Error: No interface names are provided! You can pass them in config.interfaceNames as an array!"
        }

        var o = path.node.callee,
            interfaceArr = _getWholeName(o),
            foundInterface = false,
            interfaceNames = config.interfaceNames

        var currentInterface = interfaceArr.reverse().join(".");
        var nsBase = _nsBase(o, path.scope, config);
        if (nsBase) {
            if (nsBase.status !== "type") {
                if (nsBase.status === "unresolved" && _isImplementationArguments(path.node.arguments)) {
                    _warnNsUnresolved(config, path.node.loc.start, "the implementation of " + _describeNode(o), nsBase);
                }
                return;
            }
            currentInterface = nsBase.name;
        }
        for (var i in interfaceNames) {
            var interfaceName = interfaceNames[i].trim();
            if (interfaceName === currentInterface) {
                currentInterface = interfaceName;
                foundInterface = true;
                break;
            }
        }

        if (foundInterface) {
            var arg0 = "",
                arg1;
            if (path.node.arguments.length === 1) {
                arg1 = path.node.arguments[0];
            } else if (path.node.arguments.length === 2) {
                arg0 = path.node.arguments[0];
                arg1 = path.node.arguments[1];
            } else if (nsBase) {
                _addSiteRecord(["warn", "Warning: " + _site(config, path.node.loc.start) + ": the implementation of " + currentInterface +
                    " gets no prebuilt class: it is passed " + path.node.arguments.length + " arguments, where the static binding generator binds" +
                    " new Interface({ ...members }) and new Interface(\"a.b.C\", { ...members })."]);
                return;
            } else {
                throw {
                    message: "JSParser Error: Not enough or too many arguments passed(" + path.node.arguments.length + ") when trying to extend interface: " + interfaceName + " in file: " + config.fullPathName,
                    errCode: 1
                }
            }

            var isCorrectInterfaceName = _testClassName(arg0.value);
            var overriddenInterfaceMethods = _getOverriddenMethods(arg1, config);
            var extendInfo = {
                file: config.filePath,
                line: path.node.loc.start.line,
                column: path.node.loc.start.column + columnOffset,
                className: (isCorrectInterfaceName ? arg0.value : "")
            }
            _addNsRef(config, nsBase, path.node.loc.start, "implements");
            var lineToWrite = _generateLineToWrite("", currentInterface, overriddenInterfaceMethods.join(","), extendInfo, "");
            if (config.logger) {
                config.logger.info(lineToWrite)
            }

            interfacesArr.push(lineToWrite)
        } else if (nsBase && _isImplementationArguments(path.node.arguments)) {
            // Not an interface the generator knows: a class, or a type the classpath lacks.
            _addNsRef(config, nsBase, path.node.loc.start, "implements");
        }
    }

    function _isImplementationArguments(args) {
        return (args.length === 1 && types.isObjectExpression(args[0])) ||
            (args.length === 2 && types.isStringLiteral(args[0]) && types.isObjectExpression(args[1]));
    }

    /*
     *	`class X extends Y {}` in the output is never bound: the generator binds `.extend()` and
     *	the ES5 form @NativeClass classes compile to.
     */
    function traverseClassSyntax(path, config) {
        var superClass = path.node.superClass;
        var className = path.node.id ? path.node.id.name : "";
        var nsBase = _nsBase(superClass, path.scope, config);
        if (nsBase) {
            if (nsBase.status === "unresolved") {
                _warnNsUnresolved(config, superClass.loc.start, "the class " + (className || "") + " extending " + _describeNode(superClass), nsBase);
            } else if (nsBase.status === "type") {
                _addSiteRecord(["class", nsBase.name, _site(config, superClass.loc.start), className, "1"]);
            }
            return;
        }
        var chain = _getWholeName(superClass);
        if (chain.length > 1 && _isGlobalChain(superClass, path.scope)) {
            _addSiteRecord(["class", chain.reverse().join("."), _site(config, superClass.loc.start), className, "0"]);
        }
    }

    /*
     *	Finds the java proxy name from custom class decorator.
     *	Write results in "customExtendsArr"
     */
    function traverseJavaProxyExtend(path, config, customDecoratorName, extendClass, overriddenMethodNames, implementedInterfaces) {
        if (config.logger) {
            config.logger.info("\t+in " + customDecoratorName + " anchor");
        }

        var classNameFromDecorator = path; //_getDecoratorArgument(path, config, customDecoratorName);

        var lineToWrite = _generateLineToWrite(classNameFromDecorator, extendClass, overriddenMethodNames, "", config.fullPathName, implementedInterfaces);
        if (config.logger) {
            config.logger.info(lineToWrite)
        }
        addCustomExtend(classNameFromDecorator, config.fullPathName, lineToWrite)
    }

    /*
     *	Finds the normal extend name, overridden methods and possibly java proxy name from passed node.
     *	Writes to "customExtendsArr" or "normalExtendsArr".
     *	Left whole for readability.
     */
    function traverseEs5Extend(path, config) {
        var callee = path.parent.callee;

        if (callee) {
            var o = callee.object
            extendClass = _getWholeName(o);
            var nsBase = _nsBase(o, path.scope, config);

            var extendArguments = path.parent.arguments;
            var arg0,
                arg1;
            if (extendArguments.length === 1 && types.isObjectExpression(arg0)) {
                arg0 = extendArguments[0];
            } else if (types.isStringLiteral(arg0)) {

            }

            var arg0 = "",
                arg1;
            if (extendArguments.length) {
                // Get implementation object when there is only 1 argument
                if (extendArguments.length === 1 && types.isObjectExpression(extendArguments[0])) {
                    arg1 = extendArguments[0];
                }
                // Get the name of the extended class and the implementation object when both arguments are present
                else if (extendArguments.length === 2) {
                    if (types.isStringLiteral(extendArguments[0]) && types.isObjectExpression(extendArguments[1])) {
                        arg0 = extendArguments[0];
                        arg1 = extendArguments[1];
                    }
                } else {
                    // don't throw here, because there can be a valid js extend that has nothing to do with NS
                    return;
                    throw {
                        message: "JSParser Error: Not enough or too many arguments passed(" + extendArguments.length + ") when trying to extend class: " + extendClass + " in file: " + config.fullPathName,
                        errCode: 1
                    }
                }
            } else {
                // don't throw here, because there can be a valid js extend that has nothing to do with NS
                return;
                throw {
                    message: "JSParser Error: You need to call the extend with parameters. Example: '...extend(\"a.b.C\", {...overrides...})') for class: " + extendClass + " in file: " + config.fullPathName,
                    errCode: 1
                }
            }

            if (nsBase && nsBase.status !== "type") {
                if (nsBase.status === "unresolved") {
                    _warnNsUnresolved(config, path.node.property.loc.start, "the extend of " + _describeNode(o), nsBase);
                }
                return;
            }
            if (nsBase) {
                extendClass = nsBase.name.split(".").reverse();
            }

            className = arg0.value ? arg0.value : "";

            // Get all methods from the implementation object
            var methodsAndInterfaces = _getOverridenMethodsAndImplementedInterfaces(arg1, config, path.scope);
            var overriddenMethodNames = methodsAndInterfaces[0];
            var implementedInterfaces = methodsAndInterfaces[1];
            var unresolvedInterfaces = methodsAndInterfaces[2];

            var isCorrectExtendClassName = _testJavaProxyName(className);
            var isCorrectClassName = _testClassName(className);
            if (className && !isCorrectClassName && !isCorrectExtendClassName && nsBase) {
                _addSiteRecord(["warn", "Warning: " + _site(config, path.node.property.loc.start) + ": the extend of " + nsBase.name +
                    " gets no prebuilt class: '" + className + "' is not a class name the static binding generator accepts, such as 'a.b.C' or 'C'."]);
                return;
            }
            if (className && !isCorrectClassName && !isCorrectExtendClassName) {
                throw {
                    message: "JSParser Error: The 'extend' you are trying to make has an invalid name. Example: '...extend(\"a.b.C\", {...overrides...})'), for class: " + extendClass + " file: " + config.fullPathName,
                    errCode: 1
                }
            }

            // The runtime looks an anonymous class up by its call site alone, so its prebuilt
            // class has to list every member.
            if (methodsAndInterfaces[3] && !isCorrectExtendClassName) {
                _skipIncompleteClass(config, "a spread or computed member", extendClass.slice().reverse().join("."), path.node.property.loc.start, !!nsBase, _isGlobalChain(o, path.scope));
                return;
            }

            if (unresolvedInterfaces.length) {
                var extendDescription = (className ? "class " + className + ", " : "") +
                    "the extend of " + extendClass.slice().reverse().join(".") + " at line " + path.node.property.loc.start.line;
                _warnUnresolvedInterfaces(unresolvedInterfaces, extendDescription, config, path.node.property.loc.start);
                return;
            }

            _addNsRef(config, nsBase, path.node.property.loc.start, "extends");

            var lineToWrite = "";
            if (isCorrectExtendClassName) {
                if (config.logger) {
                    config.logger.info(lineToWrite)
                }

                var classNameFromDecorator = isCorrectExtendClassName ? className : "";
                lineToWrite = _generateLineToWrite(classNameFromDecorator, extendClass.reverse().join("."), overriddenMethodNames, "", config.fullPathName, implementedInterfaces);
                _addSiteRecord(["named", classNameFromDecorator, _site(config, path.node.property.loc.start)]);
                addCustomExtend(classNameFromDecorator, config.fullPathName, lineToWrite);

                return;
            }

            if (config.logger) {
                config.logger.info(lineToWrite)
            }
            var extendInfo = {
                file: config.filePath,
                line: path.node.property.loc.start.line,
                column: path.node.property.loc.start.column + columnOffset,
                className: className
            };
            lineToWrite = _generateLineToWrite(isCorrectExtendClassName ? className : "", extendClass.reverse().join("."), overriddenMethodNames, extendInfo, "", implementedInterfaces);
            normalExtendsArr.push(lineToWrite)
        } else {
            // don't throw here, because there can be a valid js extend that has nothing to do with NS
            return;
            throw {
                message: "JSParser Error: You need to call the extend '...extend(\"extend_name\", {...overrides...})'), for class: " + extendClass + " file: " + config.fullPathName,
                errCode: 1
            }
        }
    }

    /*
     *	HELPER METHODS
     */

    // The member names the runtime can see as own properties of an
    // implementation object, which is what it names and generates a class from.
    var MEMBER_NAME_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

    // Prefixes a member an object literal defines as a getter or setter. The
    // runtime finds method overrides behind getters but leaves accessors out of
    // content keys, so the static binding generator decides per mode.
    var ACCESSOR_PREFIX = "~";

    function _isAccessor(property) {
        return types.isObjectMethod(property) && (property.kind === "get" || property.kind === "set");
    }

    // Returns the name an object literal property defines as an own property,
    // or null for spreads, computed keys, and keys that cannot name a Java method.
    function _getMemberKeyName(property) {
        if (!property || property.computed || !property.key) {
            return null;
        }

        var name;
        if (types.isIdentifier(property.key)) {
            name = property.key.name;
        } else if (types.isStringLiteral(property.key)) {
            name = property.key.value;
        } else {
            return null;
        }

        // `__proto__: value` sets the prototype instead of defining a property.
        if (name === "__proto__" && types.isObjectProperty(property) && !property.shorthand) {
            return null;
        }

        return MEMBER_NAME_PATTERN.test(name) ? name : null;
    }

    function _pushUnique(array, value) {
        if (array.indexOf(value) === -1) {
            array.push(value);
        }
    }

    // A redefined property keeps its first position and takes the kind of its
    // last definition, as in the object the literal creates.
    function _addLiteralMember(members, name, isAccessor) {
        var index = members.indexOf(name);
        if (index === -1) {
            index = members.indexOf(ACCESSOR_PREFIX + name);
        }
        var entry = isAccessor ? ACCESSOR_PREFIX + name : name;
        if (index === -1) {
            members.push(entry);
        } else {
            members[index] = entry;
        }
    }

    function _getOverriddenMethods(node, config) {
        var overriddenMethodNames = [];
        if (types.isObjectExpression(node)) {
            var objectProperties = node.properties;

            for (var index in objectProperties) {
                var keyName = _getMemberKeyName(objectProperties[index]);
                if (keyName === null) {
                    continue;
                }
                _addLiteralMember(overriddenMethodNames, keyName, _isAccessor(objectProperties[index]));
            }
        }

        return overriddenMethodNames;
    }

    // NOTE: It's a near-identical method to _getOverridenMethods for optimisation reasons
    // we do not want to check for interfaces while creating an interface
    // and likewise, we do not want to iterate twice through the impl. object's properties to read the interfaces
    function _getOverridenMethodsAndImplementedInterfaces(node, config, scope) {
        var result = [];
        var overriddenMethodNames = [];
        var implementedInterfaces = [];
        var unresolvedInterfaces = [];
        var hasUnnamedMembers = false;

        var interfacesFound = false;

        if (types.isObjectExpression(node)) {
            var objectProperties = node.properties;

            /*
            	Iterates through all properties of the implementation object, e.g.

            		{
            			method1: function() {

            			},
            			method3: function() {

            			}
            		}

            	will get 'method1' and 'method3'
            */
            for (var index in objectProperties) {
                var property = objectProperties[index];
                if (types.isSpreadElement(property) || property.computed) {
                    hasUnnamedMembers = true;
                    continue;
                }
                var keyName = _getMemberKeyName(property);
                // Without this guard, valid (non-NS) `.extend({ ...other, foo })`
                // calls in bundled vendor code (e.g. Zod schemas) would crash the parser.
                if (keyName === null) {
                    continue;
                }

                // if the user has declared interfaces that he is implementing
                if (!interfacesFound &&
                    keyName.toLowerCase() === "interfaces" &&
                    types.isObjectProperty(property)) {
                    interfacesFound = true;
                    var interfaceList = _resolveInterfaceList(property.value, scope);
                    implementedInterfaces = interfaceList.names;
                    unresolvedInterfaces = interfaceList.unresolved;
                } else {
                    _addLiteralMember(overriddenMethodNames, keyName, _isAccessor(property));
                }
            }
        }

        result.push(overriddenMethodNames);
        result.push(implementedInterfaces);
        result.push(unresolvedInterfaces);
        result.push(hasUnnamedMembers);

        return result;
    }

    var MAX_ALIAS_DEPTH = 32;

    /*
     *	What a variable that is never reassigned stands for, or null: the initializer of
     *	`const name = init`, or for `const { member } = init` and `const { member: name } = init`
     *	the member of it. Any other pattern binds something the parser cannot tell.
     */
    function _constantValue(binding, name) {
        if (!binding || !binding.constant || !binding.path.isVariableDeclarator() || !binding.path.node.init) {
            return null;
        }
        var declarator = binding.path.node;
        if (types.isIdentifier(declarator.id)) {
            return { init: declarator.init, member: null };
        }
        if (types.isObjectPattern(declarator.id)) {
            var properties = declarator.id.properties;
            for (var i = 0; i < properties.length; i++) {
                var property = properties[i];
                if (types.isObjectProperty(property) && !property.computed &&
                    types.isIdentifier(property.value, { name: name })) {
                    if (types.isIdentifier(property.key)) {
                        return { init: declarator.init, member: property.key.name };
                    }
                    if (types.isStringLiteral(property.key)) {
                        return { init: declarator.init, member: property.key.value };
                    }
                }
            }
        }
        return null;
    }

    /*
     *	The dotted Java name an expression stands for, following local aliases such as
     *	`const IMarker = com.example.IMarker`, or null when only running the script could tell:
     *	an import, a parameter, a reassigned variable, a call.
     */
    function _resolveJavaTypeName(node, scope, depth) {
        depth = depth || 0;
        if (!node || depth > MAX_ALIAS_DEPTH) {
            return null;
        }

        if (types.isMemberExpression(node)) {
            var propertyName;
            if (!node.computed && types.isIdentifier(node.property)) {
                propertyName = node.property.name;
            } else if (node.computed && types.isStringLiteral(node.property)) {
                propertyName = node.property.value;
            } else {
                return null;
            }

            // `global.com.example.IMarker` names the same type as `com.example.IMarker`.
            if (types.isIdentifier(node.object) &&
                (node.object.name === "global" || node.object.name === "globalThis") &&
                !(scope && scope.getBinding(node.object.name))) {
                return propertyName;
            }

            var owner = _resolveJavaTypeName(node.object, scope, depth + 1);
            return owner === null ? null : owner + "." + propertyName;
        }

        if (types.isIdentifier(node)) {
            var binding = scope && scope.getBinding(node.name);
            if (!binding) {
                // A global, such as the `com` or `android` package roots.
                return node.name;
            }
            var value = _constantValue(binding, node.name);
            var owner = value ? _resolveJavaTypeName(value.init, binding.path.scope, depth + 1) : null;
            if (owner === null) {
                return null;
            }
            return value.member === null ? owner : owner + "." + value.member;
        }

        return null;
    }

    function _describeNode(node) {
        if (types.isIdentifier(node)) {
            return node.name;
        }
        if (types.isMemberExpression(node) && !node.computed && types.isIdentifier(node.property)) {
            return _describeNode(node.object) + "." + node.property.name;
        }
        if (types.isMemberExpression(node) && node.computed && types.isStringLiteral(node.property)) {
            return _describeNode(node.object) + "[\"" + node.property.value + "\"]";
        }
        if (types.isCallExpression(node) && !types.isFunction(node.callee)) {
            return _describeNode(node.callee) + "(...)";
        }
        if (types.isSequenceExpression(node)) {
            return _describeNode(node.expressions[node.expressions.length - 1]);
        }
        return node ? "<" + node.type + ">" : "<empty>";
    }

    /*
     *	The Java names in an interfaces list (`@Interfaces([...])` or extend's `interfaces: [...]`).
     *	`unresolved` lists the entries that could not be named statically: a class built from the
     *	rest would not implement them.
     */
    function _resolveInterfaceList(node, scope, depth) {
        depth = depth || 0;
        var result = { names: [], unresolved: [] };

        if (types.isArrayExpression(node)) {
            node.elements.forEach(function (element) {
                var nsType = types.isSpreadElement(element) ? null : _nsBase(element, scope, currentConfig);
                if (nsType) {
                    if (nsType.status === "type") {
                        result.names.push(nsType.name);
                        _addNsRef(currentConfig, nsType, element.loc.start, "implements");
                    } else {
                        var entry = _describeNode(element) + " (" + (nsType.status === "foreign" ? "a type of another platform" : nsType.reason) + ")";
                        result.unresolved.push(nsType.undefinedAtRuntime ? { undefinedAtRuntime: true, toString: function () { return entry; } } : entry);
                    }
                    return;
                }
                var name = types.isSpreadElement(element) ? null : _resolveJavaTypeName(element, scope);
                // A Java interface always has a package; a bare name is an unknown global.
                if (name && name.indexOf(".") > 0) {
                    result.names.push(name);
                } else {
                    result.unresolved.push(_describeNode(element));
                }
            });
            return result;
        }

        if (types.isIdentifier(node) && depth < MAX_ALIAS_DEPTH) {
            var binding = scope && scope.getBinding(node.name);
            var value = _constantValue(binding, node.name);
            if (value && value.member === null) {
                return _resolveInterfaceList(value.init, binding.path.scope, depth + 1);
            }
        }

        result.unresolved.push(_describeNode(node));
        return result;
    }

    // A class built from part of its members would never call the others from Java; the
    // runtime generates the class from all of them instead.
    // Vendor code calls `.extend({ ...spread })` too: the generator only reports the sites
    // whose base is an ns:native type, or a global chain naming a Java type or package.
    function _skipIncompleteClass(config, reason, baseName, loc, viaNsNative, isGlobalChain) {
        if (config.logger) {
            config.logger.info("Not prebuilding a class in " + config.fullPathName + ": it has " + reason);
        }
        if (!viaNsNative && !isGlobalChain) {
            return;
        }
        _addSiteRecord(["skip", baseName || "", _site(config, loc), "it has " + reason, viaNsNative ? "1" : "0"]);
    }

    // No class is better than one missing interfaces: printed whatever the parser's log settings.
    function _warnUnresolvedInterfaces(unresolved, classDescription, config, loc) {
        var failing = unresolved.filter(function (entry) { return entry.undefinedAtRuntime; });
        if (failing.length) {
            _addSiteRecord(["warn", "Warning: " + _site(config, loc) + ": " + classDescription + " fails at runtime, so no class is prebuilt for it: it lists " + failing.join(", ") + "."]);
            return;
        }
        console.warn("WARNING: the static binding generator cannot determine the Java interface(s) " +
            unresolved.join(", ") + " of " + classDescription + " in " + config.fullPathName +
            ", so it does not prebuild that class. List the interfaces by their full Java name to prebuild it.");
        _addSiteRecord(["warn", "Warning: " + _site(config, loc) + ": " + classDescription + " is generated at runtime instead of prebuilt: " +
            "the static binding generator cannot determine its Java interface(s) " + unresolved.join(", ") +
            ". List them by their full Java name, or reach them through ns:native with a static specifier."]);
    }

    var currentConfig = null;

    function _site(config, loc) {
        return config.fullPathName + (loc ? ":" + loc.line + ":" + (loc.column + 1) : "");
    }

    function _addSiteRecord(fields) {
        siteRecordsArr.push(fields.map(function (field) {
            return String(field).replace(/[\t\r\n]+/g, " ");
        }).join("\t"));
    }

    function _isGlobalChain(node, scope) {
        while (types.isMemberExpression(node) && !node.computed) {
            node = node.object;
        }
        return types.isIdentifier(node) && node.name !== "__webpack_require__" && !(scope && scope.getBinding(node.name));
    }

    /*
     *	What an extend base or interface names through ns:native (see ns-native.js), or null
     *	for an expression that does not involve it, which keeps the global-chain handling.
     */
    function _nsBase(node, scope, config) {
        if (!node || !config || !config.nsNative || _isGlobalChain(node, scope)) {
            return null;
        }
        return config.nsNative.javaType(node, scope);
    }

    // A tryResolve() result may be absent from the app on purpose.
    // A tryResolve() type is recorded too: the generator must know it came from ns:native.
    function _addNsRef(config, nsBase, loc, use) {
        if (nsBase && nsBase.status === "type") {
            pendingNsRefs.push(["ref", nsBase.name, _site(config, loc), use, nsBase.pkg, nsBase.member, nsBase.optional ? "1" : "0"]);
        }
    }

    function _flushNsRefs() {
        pendingNsRefs.forEach(function (fields) {
            _addSiteRecord(fields.concat([pendingRowKey]));
        });
        pendingNsRefs = [];
    }

    function _warnNsUnresolved(config, loc, subject, nsBase) {
        var where = nsBase.loc ? " (line " + nsBase.loc.line + ", column " + (nsBase.loc.column + 1) + ")" : "";
        if (nsBase.undefinedAtRuntime) {
            _addSiteRecord(["warn", "Warning: " + _site(config, loc) + ": " + subject + " fails at runtime, so no class is prebuilt for it: " +
                nsBase.reason + where + "."]);
            return;
        }
        _addSiteRecord(["warn", "Warning: " + _site(config, loc) + ": " + subject + " is generated at runtime instead of prebuilt: " +
            "the static binding generator cannot tell which Java type it names through ns:native: " + nsBase.reason + where + "."]);
    }

    function _checkNsNativeSpecifier(path, config) {
        var reason = config.nsNative.nonStaticSpecifier(path.node.type === "ImportExpression" ?
            { callee: types.import(), arguments: [path.node.source] } : path.node, path.scope);
        if (reason !== null) {
            _addSiteRecord(["warn", "Warning: " + _site(config, path.node.loc.start) + ": " + reason +
                ", so the static binding generator cannot see the types it names: classes that extend or implement them are generated at runtime instead of prebuilt."]);
        }
    }

    function _getWholeName(node) {
        var arr = [],
            isAndroidInterface = false;

        while (node !== undefined) {
            if (!types.isMemberExpression(node)) {
                if (isAndroidInterface) {
                    arr.push(node.name)
                }
                break;
            }

            isAndroidInterface = true;
            arr.push(node.property.name)
            node = node.object
        }

        return arr;
    }

    function _getArgumentFromNodeAsString(path, count, config) {

        var extClassArr = [];
        var extendedClass = _getParent(path, count, config);

        if (extendedClass) {
            if (types.isCallExpression(extendedClass.node)) {
                var o = extendedClass.node.arguments[0];
            } else {
                throw {
                    message: "JSParser Error: Node type is not a call expression. File=" + config.fullPathName + " line=" + path.node.loc.start.line,
                    errCode: 1
                }
            }
        }

        extClassArr = _getWholeName(o);

        return extClassArr.reverse().join(".");
    }

    function _getDecoratorArgument(path, config, customDecoratorName) {
        if (path.parent && types.isCallExpression(path.parent)) {

            if (path.parent.arguments && path.parent.arguments.length > 0) {

                var classNameFromDecorator = path.parent.arguments[0].value
                var isCorrectExtendClassName = _testJavaProxyName(classNameFromDecorator);
                if (isCorrectExtendClassName) {
                    return path.parent.arguments[0].value;
                } else {
                    throw {
                        message: "JSParser Error: The first argument '" + classNameFromDecorator + "' of the " + customDecoratorName + " decorator is not following the right pattern which is: '[namespace.]ClassName'. Example: '" + customDecoratorName + "(\"a.b.ClassName\", {overrides...})', file: " + config.fullPathName,
                        errCode: 1
                    }
                }
            } else {
                throw {
                    message: "JSParser Error: No arguments passed to " + customDecoratorName + " decorator. Example: '" + customDecoratorName + "(\"a.b.ClassName\", {overrides...})', file: " + config.fullPathName,
                    errCode: 1
                }
            }
        } else {
            throw {
                message: "JSParser Error: Decorator " + customDecoratorName + " must be called with parameters: Example: '" + customDecoratorName + "(\"a.b.ClassName\", {overrides...})', file: " + config.fullPathName,
                errCode: 1
            }
        }
        return undefined;
    }

    // The prototype members of the class declared by `__extends(X, _super)`:
    // `X.prototype.name = ...` statements, including chained and comma-joined
    // ones. Statics, and accessors (`Object.defineProperty(X.prototype, ...)`),
    // are not data properties of the prototype the runtime reads.
    function _getOverriddenMethodsTypescript(path, count) {
        var overriddenMethods = [];

        var extendsCall = path.parentPath && path.parentPath.node;
        var classIdentifier = types.isCallExpression(extendsCall) && extendsCall.arguments[0];
        if (!types.isIdentifier(classIdentifier)) {
            return overriddenMethods;
        }
        var className = classIdentifier.name;

        function prototypeMemberName(left) {
            if (!types.isMemberExpression(left)) {
                return null;
            }
            var target = left.object;
            if (!types.isMemberExpression(target) || target.computed ||
                !types.isIdentifier(target.object, { name: className }) ||
                !types.isIdentifier(target.property, { name: "prototype" })) {
                return null;
            }
            var name = null;
            if (!left.computed && types.isIdentifier(left.property)) {
                name = left.property.name;
            } else if (left.computed && types.isStringLiteral(left.property)) {
                name = left.property.value;
            } else {
                overriddenMethods.hasUnnamedMembers = true;
            }
            return name !== null && MEMBER_NAME_PATTERN.test(name) ? name : null;
        }

        function collect(expression) {
            if (types.isSequenceExpression(expression)) {
                expression.expressions.forEach(collect);
            } else if (types.isAssignmentExpression(expression) && expression.operator === "=") {
                var name = prototypeMemberName(expression.left);
                if (name !== null) {
                    _pushUnique(overriddenMethods, name);
                }
                collect(expression.right);
            }
        }

        var cn = _getParent(path, count)

        // this pattern follows typescript generated syntax
        for (var item in cn.node.body) {
            var ci = cn.node.body[item];
            if (types.isExpressionStatement(ci)) {
                collect(ci.expression);
            }
        }

        return overriddenMethods;
    }

    function _getParent(node, numberOfParents, config) {
        if (!node) {
            throw {
                message: "JSParser Error: No parent found for node in file: " + config.fullPathName,
                errCode: 1
            }
        }
        if (numberOfParents === 0) {
            return node;
        }

        return _getParent(node.parentPath, --numberOfParents)
    }

    function _testJavaProxyName(name) {
        if (name) {
            return /^((\w+\.)+\w+)$/.test(name)
        }
        return false;
    }

    function _testClassName(name) {
        if (name && name != "") {
            return /^(\w+)$/.test(name)
        }
        return false;
    }

    function _generateLineToWrite(classNameFromDecorator, extendClass, overriddenMethodNames, extendInfo, filePath, implementedInterfaces = "") {
        const extendInfoFile = extendInfo.file ? extendInfo.file.replace(/[-\\/\\. ]/g, "_") : "";
        const extendInfoLine = extendInfo.line ? extendInfo.line : "";
        const extendInfoColumn = extendInfo.column ? extendInfo.column : "";
        const extendInfoNewClassName = extendInfo.className ? extendInfo.className : "";
        pendingRowKey = classNameFromDecorator ? classNameFromDecorator : `${extendInfoFile}${ASTERISK_SEPARATOR}${extendInfoLine}${ASTERISK_SEPARATOR}${extendInfoColumn}`;

        var lineToWrite = `${extendClass}${ASTERISK_SEPARATOR}` +
            `${extendInfoFile}${ASTERISK_SEPARATOR}` +
            `${extendInfoLine}${ASTERISK_SEPARATOR}` +
            `${extendInfoColumn}${ASTERISK_SEPARATOR}` +
            `${extendInfoNewClassName}${ASTERISK_SEPARATOR}` +
            `${overriddenMethodNames}${ASTERISK_SEPARATOR}` +
            `${classNameFromDecorator}${ASTERISK_SEPARATOR}` +
            `${filePath}${ASTERISK_SEPARATOR}` +
            `${implementedInterfaces}`

        return lineToWrite;
    }

    function addCustomExtend(param, extendPath, lineToWrite) {
        if (customExtendsArrGlobal.indexOf(param) === -1) {
            customExtendsArr.push(lineToWrite)
            customExtendsArrGlobal.push(param)
        } else {
            console.log("Warning: there already is an extend called " + param + ".")
            if (extendPath.indexOf("tns_modules") === -1) {
                // app folder will take precedence over tns_modules
                console.log("Warning: The static binding generator will generate extend from:" + extendPath + " implementation")
                customExtendsArr.push(lineToWrite)
                customExtendsArrGlobal.push(param)
            }
        }
    }

    return {
        es5Visitor: es5Visitor
    }
})();

module.exports = es5_visitors;