var es5_visitors = (function() {

    var types = require("@babel/types"),

        defaultExtendDecoratorName = "JavaProxy",
        columnOffset = 1,
        ASTERISK_SEPARATOR = "*",
        customExtendsArr = [],
        normalExtendsArr = [],
        interfacesArr = [],
        siteRecordsArr = [],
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
     *	one tab-separated record per line, which it reports when <java name> is on its classpath:
     *	  skip  <java name> <site> <reason>      a call site left to the runtime
     *	  class <java name> <site> <class name>  class syntax extending a possibly Java type;
     *	                                         <class name> is empty for an anonymous class
     *	  named <java name> <site>               where an extend that names its class is, which its row lacks
     *	  partial <java name> <site> <class name> <reason>
     *	                                         a named class prebuilt without the members it
     *	                                         defines dynamically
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
            _warnUnresolvedInterfaces(unresolvedInterfaces, "class " + (isDecoratedWithExtend ? customExtendDecoratorValue : declaredClassName || extendClass), config);
            return;
        }

        // The runtime looks an anonymous class up by its call site alone, so its prebuilt class
        // has to list every member. A named class keeps the members the parser can name (see
        // _recordPartialClass).
        if (overriddenMethodNames.hasUnnamedMembers && !isDecoratedWithExtend) {
            _skipIncompleteClass(config, "a computed prototype member", extendClass, path.node.loc.start, !!nsBase || _isGlobalChain(superCall.node.arguments[0], superCall.scope));
            return;
        }

        if (isDecoratedWithExtend) {
            _addSiteRecord(["named", customExtendDecoratorValue, _site(config, path.node.loc.start)]);
            if (overriddenMethodNames.hasUnnamedMembers) {
                _recordPartialClass(config, "a computed prototype member", customExtendDecoratorValue, extendClass, path.node.loc.start, !!nsBase || _isGlobalChain(superCall.node.arguments[0], superCall.scope));
            }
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
            var lineToWrite = _generateLineToWrite("", currentInterface, overriddenInterfaceMethods.join(","), extendInfo, "");
            if (config.logger) {
                config.logger.info(lineToWrite)
            }

            interfacesArr.push(lineToWrite)
        }
    }

    /*
     *	`class X extends Y {}` in the output. A class NativeClass (from ns:interop) decorates is
     *	bound as an ES class row, named as the runtime names it: by its `name` option, or after
     *	where V8 places its constructor. An undecorated one is only reported: the runtime warns
     *	about it, and a class the generator cannot find by its decorator is not prebuilt.
     */
    function traverseClassSyntax(path, config) {
        var node = path.node;
        var className = _inferredClassName(path);
        var base = _classBase(node.superClass, path.scope, config);
        var decoration = _findNativeClassDecoration(path, config);
        var members = _classMembers(node);
        var site = _site(config, node.loc.start);
        var description = className ? "class " + className : "an anonymous class";
        var options = decoration ? _readNativeClassOptions(decoration.options, decoration.scope) : null;
        var legacy = _legacyInterfaces(path, config);

        if (legacy && (decoration || base.name)) {
            _addSiteRecord(["note", base.name || "", site, options && !options.problem && options.hasInterfaces ?
                description + " has " + legacy.form + ", which is ignored because NativeClass({ android: { interfaces } }) " +
                "sets its interfaces. Remove it" :
                description + " declares its interfaces as " + legacy.form + ", which is deprecated. Pass them as " +
                "NativeClass({ android: { interfaces: [...] } }) instead"]);
        }

        if (!decoration) {
            if (base.name) {
                _addSiteRecord(["class", base.name, site, className]);
            }
            return;
        }
        if (decoration.ambiguous) {
            if (base.name) {
                _addSiteRecord(["skip", base.name, site, "it is assigned to a variable that holds another value too, " +
                    "and the static binding generator cannot tell which one NativeClass is applied to"]);
            }
            return;
        }

        if (!base.name) {
            if (base.status !== "foreign") {
                _addSiteRecord(["note", "", site, description + " is decorated with NativeClass but extends " + base.description +
                    ", which the static binding generator cannot name as a Java type, so its Java class is generated at runtime" +
                    " (a class extending another ES class always is)"]);
            }
            return;
        }

        if (options.problem) {
            _addSiteRecord(["skip", base.name, site, "it has " + options.problem]);
            return;
        }
        if (!options.hasInterfaces && legacy && legacy.ambiguous) {
            _addSiteRecord(["skip", base.name, site, "it has " + legacy.form + " assigned in more than one place, " +
                "and the static binding generator cannot tell which list the runtime reads"]);
            return;
        }
        if (!options.hasInterfaces && legacy && options.eager && !_setBeforeRegistration(legacy, decoration)) {
            _addSiteRecord(["skip", base.name, site, "it registers eagerly, and the static binding generator cannot tell " +
                "whether its interfaces are set before that"]);
            return;
        }
        var interfaceList = options.hasInterfaces ? options.interfaces :
            (legacy ? _resolveInterfaceList(legacy.node, legacy.scope, 0, true, legacy.node) : options.interfaces);
        if (interfaceList.unresolved.length) {
            // One reached through ns:native that the parser cannot name is the runtime's to report.
            var unnamed = interfaceList.unresolved.filter(function (entry) { return !entry.fromNsNative; });
            if (unnamed.length) {
                _addSiteRecord(["skip", base.name, site, "it has " + (options.hasInterfaces ? "android.interfaces" : "interfaces") +
                    " the static binding generator cannot name (" + unnamed.join(", ") +
                    "); list them by their full Java name to prebuild it"]);
            }
            return;
        }
        if (members.hasInit && (config.interfaceNames || []).indexOf(base.name) === -1) {
            _addSiteRecord(["skip", base.name, site, "it has an init() method, which an ES class extending a Java class " +
                "cannot define: the runtime rejects the class"]);
            return;
        }

        var interfaces = interfaceList.names;
        if (options.name) {
            if (members.dynamic) {
                _recordPartialClass(config, "members with computed names", options.name, base.name, node.loc.start, true);
            }
            _addSiteRecord(["named", options.name, site]);
            addCustomExtend(options.name, config.fullPathName,
                _esClassRow(_generateLineToWrite(options.name, base.name, members.names, "", config.fullPathName, interfaces)));
            return;
        }

        if (members.dynamic) {
            _skipIncompleteClass(config, "members with computed names", base.name, node.loc.start, true);
            return;
        }
        var position = _constructorPosition(node, config.source);
        if (!position) {
            _addSiteRecord(["skip", base.name, site, "it has a constructor the static binding generator cannot locate"]);
            return;
        }
        normalExtendsArr.push(_esClassRow(_generateLineToWrite("", base.name, members.names, {
            file: config.filePath,
            line: position.line,
            column: position.column + columnOffset,
            className: /^[A-Za-z0-9_]+$/.test(className) ? className : ""
        }, "", interfaces)));
    }

    // Marks a row as an ES class: the generator names and shares its class as the runtime
    // does for one, which differs from an extend().
    function _esClassRow(line) {
        return line + ASTERISK_SEPARATOR + "es";
    }

    // The Java type a class extends: { name } when the generator can name it, else a
    // description of the expression, and status "foreign" for another platform's type.
    function _classBase(superClass, scope, config) {
        var nsBase = _nsBase(superClass, scope, config);
        if (nsBase) {
            return nsBase.status === "type" ? { name: nsBase.name } : { status: nsBase.status, description: _describeNode(superClass) };
        }
        var name = _resolveJavaTypeName(superClass, scope);
        if (name && name.indexOf(".") > 0) {
            return { name: name };
        }
        // `let _classSuper = Base` in TypeScript's output for standard decorators.
        if (types.isIdentifier(superClass)) {
            var value = _constantValue(scope && scope.getBinding(superClass.name), superClass.name);
            if (value && value.member === null) {
                var aliased = _nsBase(value.init, scope.getBinding(superClass.name).path.scope, config);
                if (aliased && aliased.status === "type") {
                    return { name: aliased.name };
                }
            }
        }
        return { description: _describeNode(superClass) };
    }

    // The name V8 gives a class: its own, or the one it takes from what it is assigned to.
    function _inferredClassName(path) {
        var node = path.node;
        if (node.id) {
            return node.id.name;
        }
        var parent = path.parentPath;
        while (parent && parent.isParenthesizedExpression()) {
            parent = parent.parentPath;
        }
        if (!parent) {
            return "";
        }
        if (parent.isVariableDeclarator() && types.isIdentifier(parent.node.id)) {
            return parent.node.id.name;
        }
        if (parent.isAssignmentExpression({ operator: "=" }) && types.isIdentifier(parent.node.left)) {
            return parent.node.left.name;
        }
        if (parent.isExportDefaultDeclaration()) {
            return "default";
        }
        if (parent.isObjectProperty() && !parent.node.computed) {
            return types.isIdentifier(parent.node.key) ? parent.node.key.name :
                (types.isStringLiteral(parent.node.key) ? parent.node.key.value : "");
        }
        return "";
    }

    function _isNativeClass(node, scope, config) {
        if (types.isSequenceExpression(node)) {
            node = node.expressions[node.expressions.length - 1];
        }
        return !!(config.nsNative && node && config.nsNative.isNativeClass(node, scope));
    }

    // `NativeClass` or `NativeClass(options)` as a decorator; options is null for the bare form.
    function _nativeClassDecorator(expression, scope, config) {
        if (_isNativeClass(expression, scope, config)) {
            return { options: null, scope: scope };
        }
        if (types.isCallExpression(expression) && _isNativeClass(expression.callee, scope, config)) {
            return { options: expression.arguments.length ? expression.arguments[0] : null, scope: scope };
        }
        return null;
    }

    function _nativeClassInList(list, scope, config) {
        if (!types.isArrayExpression(list)) {
            return null;
        }
        for (var i = 0; i < list.elements.length; i++) {
            var found = _nativeClassDecorator(list.elements[i], scope, config);
            if (found) {
                found.list = list;
                found.index = i;
                return found;
            }
        }
        return null;
    }

    function _helperName(callee) {
        if (types.isSequenceExpression(callee)) {
            callee = callee.expressions[callee.expressions.length - 1];
        }
        if (types.isIdentifier(callee)) {
            return callee.name;
        }
        if (types.isMemberExpression(callee) && !callee.computed && types.isIdentifier(callee.property)) {
            return callee.property.name;
        }
        return null;
    }

    var DECORATE_HELPER = /(^|_)__decorate(Class)?$/;
    var ES_DECORATE_HELPER = /(^|_)__esDecorate$/;

    /*
     *	Where NativeClass is applied to the class, in the forms compiled output has: decorator
     *	syntax, the plain call `NativeClass(options)(class ...)`, TypeScript's and esbuild's
     *	`X = __decorate([NativeClass(...)], X)`, and TypeScript's standard decorators, which
     *	pass a `_classDecorators` list to `__esDecorate` in a static block.
     *	`path` is the call that applies it, null when the class definition does; `list` and
     *	`index` place it in the list of decorators applied with it.
     */
    function _findNativeClassDecoration(path, config) {
        var node = path.node;
        var found;

        var decorators = node.decorators || [];
        for (var i = 0; i < decorators.length; i++) {
            found = _nativeClassDecorator(decorators[i].expression, path.scope, config);
            if (found) {
                found.path = null;
                found.list = decorators;
                found.index = i;
                return found;
            }
        }

        var parent = path.parentPath;
        while (parent && parent.isParenthesizedExpression()) {
            parent = parent.parentPath;
        }
        if (parent && parent.isCallExpression() && parent.node.arguments[0] === (path.parentPath.isParenthesizedExpression() ? path.parentPath.node : node)) {
            found = _nativeClassApplication(parent.node.callee, parent.scope, config);
            if (found) {
                found.path = parent;
                return found;
            }
        }

        var binding = _classBinding(path);
        if (binding) {
            for (var r = 0; r < binding.referencePaths.length && !found; r++) {
                var reference = binding.referencePaths[r];
                var call = reference.parentPath;
                if (call && call.isCallExpression() && call.node.arguments[0] === reference.node) {
                    found = _nativeClassApplication(call.node.callee, call.scope, config);
                }
                if (!found && call && call.isCallExpression() && call.node.arguments.length >= 2 &&
                    call.node.arguments[call.node.arguments.length - 1] === reference.node &&
                    DECORATE_HELPER.test(_helperName(call.node.callee) || "")) {
                    found = _nativeClassInList(call.node.arguments[0], call.scope, config);
                }
                if (found) {
                    found.path = call;
                }
            }
            if (found) {
                return _holdsOnlyClass(binding, node) ? found : { ambiguous: true };
            }
        }

        var body = node.body.body;
        for (var b = 0; b < body.length; b++) {
            if (!types.isStaticBlock(body[b])) {
                continue;
            }
            var statements = body[b].body;
            for (var st = 0; st < statements.length; st++) {
                var expression = statements[st].expression;
                if (!types.isCallExpression(expression) || !ES_DECORATE_HELPER.test(_helperName(expression.callee) || "") ||
                    !types.isIdentifier(expression.arguments[2])) {
                    continue;
                }
                var listName = expression.arguments[2].name;
                var listBinding = path.scope.getBinding(listName);
                var list = listBinding && listBinding.path.isVariableDeclarator() ? listBinding.path.node.init : null;
                found = _nativeClassInList(list, listBinding ? listBinding.path.scope : null, config);
                if (found) {
                    // Standard decorators register in addInitializer, once every decorator has run.
                    found.path = null;
                    found.list = null;
                    return found;
                }
            }
        }
        return null;
    }

    // Whether a variable holds no class but this one: besides the class, it is only assigned
    // what applying decorators to it returns, `X = __decorate([...], X)` with a decorator the
    // parser reads in the list, or `X = NativeClass(...)(X)`. Any other call may return
    // another class.
    function _holdsOnlyClass(binding, classNode) {
        function isClass(value) {
            while (types.isParenthesizedExpression(value)) {
                value = value.expression;
            }
            return value === classNode;
        }
        function isBinding(argument, scope) {
            return types.isIdentifier(argument, { name: binding.identifier.name }) && scope.getBinding(argument.name) === binding;
        }
        function decorates(value, scope) {
            while (types.isParenthesizedExpression(value)) {
                value = value.expression;
            }
            if (!types.isCallExpression(value)) {
                return false;
            }
            var args = value.arguments;
            if (args.length >= 2 && isBinding(args[args.length - 1], scope) && DECORATE_HELPER.test(_helperName(value.callee) || "")) {
                return types.isArrayExpression(args[0]) && args[0].elements.some(function (decorator) {
                    return _knownDecorator(decorator, scope);
                });
            }
            return args.length > 0 && isBinding(args[0], scope) && !!_nativeClassApplication(value.callee, scope, currentConfig);
        }
        var declaration = binding.path;
        var declared = declaration.isClassDeclaration() ? declaration.node === classNode :
            declaration.isVariableDeclarator() && (!declaration.node.init || isClass(declaration.node.init));
        if (!declared) {
            return false;
        }
        return binding.constantViolations.every(function (violation) {
            if (!violation.isAssignmentExpression({ operator: "=" })) {
                return false;
            }
            var value = getRightExpression(violation.node);
            return isClass(value) || decorates(value, violation.scope);
        });
    }

    // NativeClass, or the legacy JavaProxy or Interfaces decorator.
    function _knownDecorator(expression, scope) {
        if (_nativeClassDecorator(expression, scope, currentConfig)) {
            return true;
        }
        return types.isCallExpression(expression) && types.isIdentifier(expression.callee) &&
            (expression.callee.name === currentConfig.interfacesDecoratorName ||
                expression.callee.name === currentConfig.extendDecoratorName);
    }

    // The variable a class is assigned to, which a `__decorate` call is passed.
    function _classBinding(path) {
        var node = path.node;
        if (path.isClassDeclaration() && node.id) {
            return path.parentPath.scope.getBinding(node.id.name);
        }
        var parent = path.parentPath;
        if (parent.isVariableDeclarator() && types.isIdentifier(parent.node.id)) {
            return parent.scope.getBinding(parent.node.id.name);
        }
        if (parent.isAssignmentExpression({ operator: "=" }) && types.isIdentifier(parent.node.left)) {
            return parent.scope.getBinding(parent.node.left.name);
        }
        return null;
    }

    // The callee of a plain call applying NativeClass to a class: `NativeClass(cls)` or
    // `NativeClass(options)(cls)`.
    function _nativeClassApplication(callee, scope, config) {
        if (_isNativeClass(callee, scope, config)) {
            return { options: null, scope: scope };
        }
        if (types.isCallExpression(callee) && _isNativeClass(callee.callee, scope, config)) {
            return { options: callee.arguments.length ? callee.arguments[0] : null, scope: scope };
        }
        return null;
    }

    function _isStaticallyFalsy(node, scope) {
        return _isNullish(node, scope) || types.isBooleanLiteral(node, { value: false }) ||
            types.isNumericLiteral(node, { value: 0 }) || types.isStringLiteral(node, { value: "" });
    }

    function _isNullish(node, scope) {
        return types.isNullLiteral(node) || types.isUnaryExpression(node, { operator: "void" }) ||
            (types.isIdentifier(node, { name: "undefined" }) && !(scope && scope.getBinding("undefined")));
    }

    // `Interfaces(list)`, the legacy decorator that sets a class's prototype `interfaces`.
    function _interfacesDecoratorList(expression, scope, config) {
        if (types.isCallExpression(expression) && types.isIdentifier(expression.callee) &&
            expression.callee.name === config.interfacesDecoratorName && expression.arguments.length) {
            return { node: expression.arguments[0], scope: scope };
        }
        return null;
    }

    function _interfacesDecoratorInList(list, scope, config) {
        if (!types.isArrayExpression(list)) {
            return null;
        }
        for (var i = 0; i < list.elements.length; i++) {
            var found = _interfacesDecoratorList(list.elements[i], scope, config);
            if (found) {
                found.list = list;
                found.index = i;
                return found;
            }
        }
        return null;
    }

    // `<target>.interfaces = value`: the value, when `assignment` is that statement's expression.
    function _interfacesAssignment(assignment, isTarget) {
        if (!types.isAssignmentExpression(assignment, { operator: "=" }) || !types.isMemberExpression(assignment.left) ||
            assignment.left.computed || !types.isIdentifier(assignment.left.property, { name: "interfaces" }) ||
            !isTarget(assignment.left.object)) {
            return null;
        }
        return assignment.right;
    }

    /*
     *	An interfaces list declared the legacy way, which the runtime still reads when the
     *	NativeClass options have none: a static `interfaces` (in the class body, a static
     *	block, or assigned to the class), or the prototype `interfaces` that @Interfaces or an
     *	assignment sets. The runtime prefers the static one, and reads the value it has when the
     *	class registers. { form, node, scope, path, list, index }, { form, ambiguous } when the
     *	static one is assigned both in and after the class body or more than once after it, or
     *	the prototype one is set in more than one place, or null. `path` is the expression that
     *	sets the list, null when the class definition does; `list` and `index` place an
     *	@Interfaces in its list of decorators.
     */
    function _legacyInterfaces(path, config) {
        var node = path.node;
        var binding = _classBinding(path);
        var className = node.id ? node.id.name : (binding ? binding.identifier.name : null);
        var prototypeList = null;

        function isClass(object) {
            return types.isThisExpression(object) || (className !== null && types.isIdentifier(object, { name: className }));
        }
        function isPrototype(object) {
            return types.isMemberExpression(object) && !object.computed &&
                types.isIdentifier(object.property, { name: "prototype" }) && isClass(object.object);
        }
        function staticFound(value, scope, setter) {
            return { form: "a static interfaces", node: value, scope: scope, path: setter };
        }

        // Class elements are defined in order, so the last one in the body is in force.
        var bodyStatic = null;
        var bodyStaticCount = 0;
        var outsideStatics = [];
        var body = node.body.body;
        for (var i = 0; i < body.length; i++) {
            var member = body[i];
            if (types.isClassProperty(member) && member.static && _staticKey(member) === "interfaces") {
                bodyStatic = member.value ? staticFound(member.value, path.scope, null) : null;
                bodyStaticCount++;
            }
            if (types.isStaticBlock(member)) {
                for (var st = 0; st < member.body.length; st++) {
                    var inBlock = types.isExpressionStatement(member.body[st]) ?
                        _interfacesAssignment(member.body[st].expression, isClass) : null;
                    if (inBlock) {
                        bodyStatic = staticFound(inBlock, path.get("body.body." + i).scope, null);
                        bodyStaticCount++;
                    }
                }
            }
        }

        // The runtime reads whichever of the prototype ones was set last.
        var prototypeCount = 0;
        function prototypeFound(found, setter, list, index) {
            if (found) {
                prototypeCount++;
                if (!prototypeList) {
                    prototypeList = { node: found.node, scope: found.scope, path: setter, list: list, index: index };
                }
            }
        }

        var decorators = node.decorators || [];
        for (var d = 0; d < decorators.length; d++) {
            prototypeFound(_interfacesDecoratorList(decorators[d].expression, path.scope, config), null, decorators, d);
        }

        if (binding) {
            for (var r = 0; r < binding.referencePaths.length; r++) {
                var reference = binding.referencePaths[r];
                var memberPath = reference.parentPath;
                if (memberPath && memberPath.isMemberExpression() && memberPath.node.object === reference.node) {
                    var statement = memberPath.parentPath;
                    var assigned = statement && _interfacesAssignment(statement.node, isClass);
                    if (assigned) {
                        outsideStatics.push(staticFound(assigned, statement.scope, statement));
                        continue;
                    }
                    var prototypeAssignment = statement && statement.parentPath;
                    var onPrototype = prototypeAssignment && _interfacesAssignment(prototypeAssignment.node, isPrototype);
                    if (onPrototype) {
                        prototypeFound({ node: onPrototype, scope: prototypeAssignment.scope }, prototypeAssignment);
                    }
                }
                var call = reference.parentPath;
                if (call && call.isCallExpression() && call.node.arguments[0] === reference.node) {
                    prototypeFound(_interfacesDecoratorList(call.node.callee, call.scope, config), call);
                }
                if (call && call.isCallExpression() && call.node.arguments.length >= 2 &&
                    call.node.arguments[call.node.arguments.length - 1] === reference.node &&
                    DECORATE_HELPER.test(_helperName(call.node.callee) || "")) {
                    var inList = _interfacesDecoratorInList(call.node.arguments[0], call.scope, config);
                    prototypeFound(inList, call, inList && inList.list, inList && inList.index);
                }
            }
        }

        if (outsideStatics.length > 1 || (outsideStatics.length && bodyStaticCount)) {
            return { form: "a static interfaces", ambiguous: true };
        }
        if (outsideStatics.length || bodyStatic) {
            return outsideStatics[0] || bodyStatic;
        }

        for (var b = 0; b < body.length; b++) {
            if (!types.isStaticBlock(body[b])) {
                continue;
            }
            var statements = body[b].body;
            for (var s = 0; s < statements.length; s++) {
                var expression = statements[s].expression;
                if (!types.isCallExpression(expression) || !ES_DECORATE_HELPER.test(_helperName(expression.callee) || "") ||
                    !types.isIdentifier(expression.arguments[2])) {
                    continue;
                }
                var listBinding = path.scope.getBinding(expression.arguments[2].name);
                var list = listBinding && listBinding.path.isVariableDeclarator() ? listBinding.path.node.init : null;
                prototypeFound(_interfacesDecoratorInList(list, listBinding ? listBinding.path.scope : null, config), null, null);
            }
        }

        if (prototypeCount > 1) {
            return { form: "an interfaces on its prototype", ambiguous: true };
        }
        return prototypeList ? { form: "an interfaces on its prototype (what @Interfaces sets)", node: prototypeList.node,
            scope: prototypeList.scope, path: prototypeList.path, list: prototypeList.list, index: prototypeList.index } : null;
    }

    /*
     *	Whether a legacy interfaces list is provably set before NativeClass registers the class
     *	eagerly, which happens as NativeClass is applied, or for standard decorators once every
     *	decorator has run. Decorators in one list apply last to first under the legacy proposal.
     */
    function _setBeforeRegistration(legacy, decoration) {
        if (legacy.list && legacy.list === decoration.list) {
            return legacy.index > decoration.index;
        }
        if (!legacy.path) {
            return true;
        }
        if (!decoration.path) {
            return false;
        }
        var setter = legacy.path.parentPath;
        var application = decoration.path.getStatementParent();
        return !!setter && !!application && setter.isExpressionStatement() &&
            setter.container === application.container && setter.key < application.key;
    }

    function _staticObject(node, scope, depth) {
        depth = depth || 0;
        if (types.isObjectExpression(node)) {
            return { node: node, scope: scope };
        }
        if (types.isIdentifier(node) && depth < MAX_ALIAS_DEPTH) {
            var binding = scope && scope.getBinding(node.name);
            var value = _constantValue(binding, node.name);
            if (value && value.member === null) {
                return _onlyReadAsOptions(binding, depth) ? _staticObject(value.init, binding.path.scope, depth + 1) : { escapes: true };
            }
        }
        return null;
    }

    /*
     *	Whether every use of an options variable only hands it to NativeClass, directly or as the
     *	`android` of options that are, so nothing can change the object before the runtime reads
     *	it: `const` stops reassignment, not mutation.
     *	Memoized: options variables shared at every level make the walk exponential.
     */
    var onlyReadAsOptionsResults = new WeakMap();

    function _onlyReadAsOptions(binding, depth) {
        var results = onlyReadAsOptionsResults.get(binding);
        if (!results) {
            results = [];
            onlyReadAsOptionsResults.set(binding, results);
        }
        if (results[depth] === undefined) {
            results[depth] = _checkOnlyReadAsOptions(binding, depth);
        }
        return results[depth];
    }

    function _checkOnlyReadAsOptions(binding, depth) {
        var declaration = binding.path.parentPath;
        if (depth >= MAX_ALIAS_DEPTH || (declaration && declaration.parentPath && declaration.parentPath.isExportNamedDeclaration())) {
            return false;
        }
        return binding.referencePaths.every(function (reference) {
            var parent = reference.parentPath;
            if (parent.isObjectProperty() && parent.node.value === reference.node && _staticKey(parent.node) === "android") {
                return _handedToNativeClass(parent.parentPath, depth);
            }
            return _handedToNativeClass(reference, depth);
        });
    }

    // Whether an expression is NativeClass's options argument, or the initializer of a
    // variable only read as such.
    function _handedToNativeClass(path, depth) {
        var parent = path.parentPath;
        if (parent.isCallExpression() && parent.node.arguments[0] === path.node) {
            return !!currentConfig && _isNativeClass(parent.node.callee, parent.scope, currentConfig);
        }
        if (parent.isVariableDeclarator() && parent.node.init === path.node && types.isIdentifier(parent.node.id)) {
            var binding = parent.scope.getBinding(parent.node.id.name);
            return !!binding && binding.constant && _onlyReadAsOptions(binding, depth + 1);
        }
        return false;
    }

    function _staticKey(property) {
        if (!property.computed && types.isIdentifier(property.key)) {
            return property.key.name;
        }
        return types.isStringLiteral(property.key) ? property.key.value : null;
    }

    function _staticStringValue(node, scope) {
        if (types.isStringLiteral(node)) {
            return node.value;
        }
        if (types.isTemplateLiteral(node) && node.expressions.length === 0) {
            return node.quasis[0].value.cooked;
        }
        if (types.isIdentifier(node)) {
            var binding = scope && scope.getBinding(node.name);
            var value = _constantValue(binding, node.name);
            if (value && value.member === null && (types.isStringLiteral(value.init) || types.isTemplateLiteral(value.init))) {
                return _staticStringValue(value.init, binding.path.scope);
            }
        }
        return null;
    }

    /*
     *	The options of a NativeClass application that decide the Java class: `name` and
     *	`android.interfaces`, and whether `eager` may register it as NativeClass is applied.
     *	`problem` says why they cannot be read statically.
     */
    function _readNativeClassOptions(node, scope) {
        var result = { name: "", eager: false, hasInterfaces: false, interfaces: { names: [], unresolved: [] } };
        if (!node || _isNullish(node, scope)) {
            return result;
        }
        var options = _staticObject(node, scope);
        if (!options) {
            result.problem = "NativeClass options that are not an object literal";
            return result;
        }
        if (options.escapes) {
            result.problem = "NativeClass options in a variable used for more than NativeClass options, which may change them";
            return result;
        }
        if (_inheritsProperties(options.node)) {
            result.problem = "NativeClass options that set their prototype with __proto__";
            return result;
        }
        var properties = _lastProperties(options.node);
        if (!properties) {
            result.problem = "NativeClass options built with a spread, a method or a computed key";
            return result;
        }
        if (properties.name) {
            var name = _staticStringValue(properties.name.value, options.scope);
            if (name === null) {
                result.problem = "a NativeClass name that is not a string literal";
                return result;
            }
            var nameProblem = _nativeClassNameProblem(name);
            if (nameProblem) {
                result.problem = nameProblem;
                return result;
            }
            result.name = name;
        }
        if (properties.eager) {
            result.eager = !_isStaticallyFalsy(properties.eager.value, options.scope);
        }
        if (properties.interfaces) {
            result.problem = "a top-level NativeClass interfaces option, which the runtime rejects: " +
                "pass it as { android: { interfaces } }";
            return result;
        }
        if (properties.android && !_isNullish(properties.android.value, options.scope)) {
            var android = _staticObject(properties.android.value, options.scope);
            if (android && android.escapes) {
                result.problem = "NativeClass android options in a variable used for more than NativeClass options, which may change them";
                return result;
            }
            if (android && _inheritsProperties(android.node)) {
                result.problem = "NativeClass android options that set their prototype with __proto__";
                return result;
            }
            var androidProperties = android ? _lastProperties(android.node) : null;
            if (!androidProperties) {
                result.problem = android ? "NativeClass android options built with a spread, a method or a computed key" :
                    "NativeClass android options that are not an object literal";
                return result;
            }
            var interfaces = androidProperties.interfaces;
            if (interfaces && !_isNullish(interfaces.value, android.scope)) {
                result.hasInterfaces = true;
                result.interfaces = _resolveInterfaceList(interfaces.value, android.scope, 0, true);
            }
        }
        return result;
    }

    // Whether an object literal has a prototype the runtime may read options through: a plain
    // `__proto__: value` sets it, where a computed or shorthand `__proto__` is an own property.
    function _inheritsProperties(objectNode) {
        return objectNode.properties.some(function (property) {
            return types.isObjectProperty(property) && !property.computed && !property.shorthand &&
                (types.isIdentifier(property.key, { name: "__proto__" }) || types.isStringLiteral(property.key, { value: "__proto__" })) &&
                !types.isNullLiteral(property.value);
        });
    }

    // The property that defines each key of an object literal: the last one with that key.
    // Null when the object has a spread, a method or a computed key.
    function _lastProperties(objectNode) {
        var result = Object.create(null);
        var properties = objectNode.properties;
        for (var i = 0; i < properties.length; i++) {
            var key = types.isObjectProperty(properties[i]) ? _staticKey(properties[i]) : null;
            if (key === null) {
                return null;
            }
            result[key] = properties[i];
        }
        return result;
    }

    // The generator writes `$` in a name as `_`, so a name with one is not the class it generates.
    var GENERATED_NAME_PART = /^[A-Za-z_][A-Za-z0-9_]*$/;
    var JAVA_RESERVED_WORDS = ["abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class",
        "const", "continue", "default", "do", "double", "else", "enum", "extends", "false", "final", "finally", "float",
        "for", "goto", "if", "implements", "import", "instanceof", "int", "interface", "long", "native", "new", "null",
        "package", "private", "protected", "public", "return", "short", "static", "strictfp", "super", "switch",
        "synchronized", "this", "throw", "throws", "transient", "true", "try", "void", "volatile", "while", "_"];

    /*
     *	Why a NativeClass name cannot be prebuilt, or null. The runtime (ValidateJavaClassName)
     *	admits any dex class name, but the generator writes Java source, so every part must be an
     *	ASCII Java identifier.
     */
    function _nativeClassNameProblem(name) {
        var runtimeParts = name.split(/[./]/);
        var rejected = name.indexOf(".") === -1 || runtimeParts.some(function (part) {
            return part === "" || /[\u0000-\u007f]/.test(part.replace(/[A-Za-z0-9_$-]/g, ""));
        });
        if (rejected) {
            return "a NativeClass name that is not a fully qualified Java class name, which the runtime rejects";
        }
        var generated = name.split(".").every(function (part) {
            return GENERATED_NAME_PART.test(part) && JAVA_RESERVED_WORDS.indexOf(part) === -1;
        });
        if (!generated) {
            return "a NativeClass name the static binding generator cannot generate a Java class under (" + name + ")";
        }
        return null;
    }

    /*
     *	The prototype methods the runtime reads from an ES class: own, plainly named, with a
     *	function value. Accessors, fields and statics are not among them, and an accessor
     *	defined after a method of the same name replaces it.
     */
    function _classMembers(classNode) {
        var result = { names: [], dynamic: false, hasInit: false };
        var isMethod = Object.create(null);
        var body = classNode.body.body;
        for (var i = 0; i < body.length; i++) {
            var member = body[i];
            if (!types.isClassMethod(member) || member.kind === "constructor" || member.static) {
                continue;
            }
            var name = types.isStringLiteral(member.key) ? member.key.value :
                (!member.computed && types.isIdentifier(member.key) ? member.key.name : null);
            if (name === null) {
                result.dynamic = result.dynamic || member.kind === "method";
                continue;
            }
            if (name === "init") {
                result.hasInit = true;
            }
            isMethod[name] = member.kind === "method";
            if (MEMBER_NAME_PATTERN.test(name)) {
                _pushUnique(result.names, name);
            }
        }
        result.names = result.names.filter(function (name) { return isMethod[name]; });
        return result;
    }

    /*
     *	Where V8 places the class's constructor function, which the runtime names the class
     *	after: the `(` of an explicit constructor's parameters, otherwise the `class` keyword.
     *	{ line (1-based), column (0-based) }, or null when the source does not show it.
     */
    function _constructorPosition(classNode, source) {
        if (typeof source !== "string") {
            return null;
        }
        var body = classNode.body.body;
        for (var i = 0; i < body.length; i++) {
            if (types.isClassMethod(body[i]) && body[i].kind === "constructor") {
                return _scanTo(source, body[i].key.end, body[i].key.loc.end, "(");
            }
        }
        var decorators = classNode.decorators || [];
        if (decorators.length) {
            var last = decorators[decorators.length - 1];
            var position = { offset: last.end, line: last.loc.end.line, column: last.loc.end.column };
            // `@dec export class` and `@dec export default class`.
            ["export", "default"].forEach(function (modifier) {
                var at = _scanTo(source, position.offset, position, modifier);
                if (at && !/[A-Za-z0-9_$]/.test(source[at.offset + modifier.length] || "")) {
                    position = { offset: at.offset + modifier.length, line: at.line, column: at.column + modifier.length };
                }
            });
            return _scanTo(source, position.offset, position, "class");
        }
        return { line: classNode.loc.start.line, column: classNode.loc.start.column };
    }

    // The position of `token`, skipping whitespace and comments from offset/loc.
    function _scanTo(source, offset, loc, token) {
        var line = loc.line;
        var column = loc.column;
        var i = offset;
        while (i < source.length) {
            var c = source[i];
            if (c === "\r" && source[i + 1] === "\n") {
                i += 2;
                line++;
                column = 0;
            } else if (c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029") {
                i++;
                line++;
                column = 0;
            } else if (/\s/.test(c)) {
                i++;
                column++;
            } else if (c === "/" && source[i + 1] === "/") {
                while (i < source.length && !/[\n\r\u2028\u2029]/.test(source[i])) {
                    i++;
                    column++;
                }
            } else if (c === "/" && source[i + 1] === "*") {
                i += 2;
                column += 2;
                while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
                    if (source[i] === "\r" && source[i + 1] === "\n") {
                        i += 2;
                        line++;
                        column = 0;
                    } else if (/[\n\r\u2028\u2029]/.test(source[i])) {
                        i++;
                        line++;
                        column = 0;
                    } else {
                        i++;
                        column++;
                    }
                }
                i += 2;
                column += 2;
            } else {
                break;
            }
        }
        return source.substr(i, token.length) === token ? { offset: i, line: line, column: column } : null;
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
            // The runtime reports the name; a parser error would fail the build over it.
            if (className && !isCorrectClassName && !isCorrectExtendClassName && nsBase) {
                return;
            }
            if (className && !isCorrectClassName && !isCorrectExtendClassName) {
                throw {
                    message: "JSParser Error: The 'extend' you are trying to make has an invalid name. Example: '...extend(\"a.b.C\", {...overrides...})'), for class: " + extendClass + " file: " + config.fullPathName,
                    errCode: 1
                }
            }

            // The runtime looks an anonymous class up by its call site alone, so its prebuilt
            // class has to list every member. A named class keeps the members the parser can
            // name (see _recordPartialClass).
            if (methodsAndInterfaces[3] && !isCorrectExtendClassName) {
                _skipIncompleteClass(config, "a spread or computed member", extendClass.slice().reverse().join("."), path.node.property.loc.start, !!nsBase || _isGlobalChain(o, path.scope));
                return;
            }

            if (unresolvedInterfaces.length) {
                var extendDescription = (className ? "class " + className + ", " : "") +
                    "the extend of " + extendClass.slice().reverse().join(".") + " at line " + path.node.property.loc.start.line;
                _warnUnresolvedInterfaces(unresolvedInterfaces, extendDescription, config);
                return;
            }

            var lineToWrite = "";
            if (isCorrectExtendClassName) {
                if (config.logger) {
                    config.logger.info(lineToWrite)
                }

                var classNameFromDecorator = isCorrectExtendClassName ? className : "";
                lineToWrite = _generateLineToWrite(classNameFromDecorator, extendClass.reverse().join("."), overriddenMethodNames, "", config.fullPathName, implementedInterfaces);
                _addSiteRecord(["named", classNameFromDecorator, _site(config, path.node.property.loc.start)]);
                if (methodsAndInterfaces[3]) {
                    _recordPartialClass(config, "a spread or computed member", classNameFromDecorator, extendClass.join("."), path.node.property.loc.start, !!nsBase || _isGlobalChain(o, path.scope));
                }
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
        return node ? "<" + node.type + ">" : "<empty>";
    }

    /*
     *	The Java names in an interfaces list (`@Interfaces([...])` or extend's `interfaces: [...]`).
     *	`unresolved` lists the entries that could not be named statically: a class built from the
     *	rest would not implement them. `legacyDeclaration` is the value of the class's own legacy
     *	interfaces when that is what is resolved.
     */
    function _resolveInterfaceList(node, scope, depth, unsharedAliasesOnly, legacyDeclaration) {
        depth = depth || 0;
        var result = { names: [], unresolved: [] };

        if (types.isArrayExpression(node)) {
            node.elements.forEach(function (element) {
                var nsType = types.isSpreadElement(element) ? null : _nsBase(element, scope, currentConfig);
                if (nsType) {
                    if (nsType.status === "type") {
                        result.names.push(nsType.name);
                    } else {
                        result.unresolved.push({ fromNsNative: true });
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
            if (value && value.member === null && (!unsharedAliasesOnly || _onlyReadAsInterfaces(binding, legacyDeclaration))) {
                return _resolveInterfaceList(value.init, binding.path.scope, depth + 1, unsharedAliasesOnly);
            }
        }

        result.unresolved.push(_describeNode(node));
        return result;
    }

    /*
     *	Whether every use of a list variable only hands it to an interfaces slot, so nothing can
     *	change the array before the runtime reads it: `const` stops reassignment, not mutation.
     *	A field, an assignment or @Interfaces exposes the list through its owner, so the only one
     *	allowed is `legacyDeclaration`, the decorated class's own.
     */
    function _onlyReadAsInterfaces(binding, legacyDeclaration) {
        var declaration = binding.path.parentPath;
        if (declaration && declaration.parentPath && declaration.parentPath.isExportNamedDeclaration()) {
            return false;
        }
        return binding.referencePaths.every(function (reference) {
            var parent = reference.parent;
            if (types.isObjectProperty(parent) && parent.value === reference.node) {
                return _staticKey(parent) === "interfaces" && _interfacesOwner(reference.parentPath.parentPath);
            }
            if ((types.isClassProperty(parent) && parent.value === reference.node) ||
                (types.isAssignmentExpression(parent, { operator: "=" }) && parent.right === reference.node)) {
                return reference.node === legacyDeclaration;
            }
            return reference.node === legacyDeclaration && types.isCallExpression(parent) && parent.arguments[0] === reference.node &&
                types.isIdentifier(parent.callee) && !!currentConfig && parent.callee.name === currentConfig.interfacesDecoratorName;
        });
    }

    // Whether an object literal is one whose `interfaces` is read as a class's interfaces:
    // NativeClass options, their `android`, or the implementation object passed to the
    // extend() of a Java type. Any other `extend` may change it.
    function _interfacesOwner(objectPath) {
        var parent = objectPath.parentPath;
        if (parent.isObjectProperty() && parent.node.value === objectPath.node && _staticKey(parent.node) === "android") {
            return _handedToNativeClass(parent.parentPath, 0);
        }
        if (parent.isCallExpression() && types.isMemberExpression(parent.node.callee) && !parent.node.callee.computed &&
            types.isIdentifier(parent.node.callee.property, { name: "extend" }) &&
            !!_classBase(parent.node.callee.object, parent.scope, currentConfig).name) {
            var args = parent.node.arguments;
            return args.length > 0 && args.length <= 2 && args[args.length - 1] === objectPath.node;
        }
        return _handedToNativeClass(objectPath, 0);
    }

    // A class built from part of its members would never call the others from Java; the
    // runtime generates the class from all of them instead. Vendor code calls
    // `.extend({ ...spread })` too, so only a base that may be a Java type is recorded.
    function _skipIncompleteClass(config, reason, baseName, loc, mayBeJava) {
        if (config.logger) {
            config.logger.info("Not prebuilding a class in " + config.fullPathName + ": it has " + reason);
        }
        if (mayBeJava) {
            _addSiteRecord(["skip", baseName || "", _site(config, loc), "it has " + reason]);
        }
    }

    // A named class is prebuilt with the members the parser can name even when others are
    // defined dynamically: Android creates it by its name (an activity the manifest names, say)
    // before any script runs, so it has to be in the APK.
    function _recordPartialClass(config, reason, className, baseName, loc, mayBeJava) {
        if (mayBeJava) {
            _addSiteRecord(["partial", baseName || "", _site(config, loc), className, "it has " + reason]);
        }
    }

    // No class is better than one missing interfaces: printed whatever the parser's log settings.
    // An interface reached through ns:native that the parser cannot name is the runtime's to report.
    function _warnUnresolvedInterfaces(unresolved, classDescription, config) {
        var unnamed = unresolved.filter(function (entry) { return !entry.fromNsNative; });
        if (!unnamed.length) {
            return;
        }
        console.warn("WARNING: the static binding generator cannot determine the Java interface(s) " +
            unnamed.join(", ") + " of " + classDescription + " in " + config.fullPathName +
            ", so it does not prebuild that class. List the interfaces by their full Java name to prebuild it.");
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