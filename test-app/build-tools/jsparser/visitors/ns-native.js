/*
 *	Static evaluation of the values an app reaches through the `ns:native` builtin
 *	(docs/ns-builtin-modules.md): the module, its namespace(), resolve() and tryResolve()
 *	functions, the namespace objects and modules of `ns:native/<platform>/<namespace>`,
 *	and the Java types read from them, through local constants, destructuring, ES imports,
 *	`require()`, `import()`, and the module factories webpack emits for externals.
 *
 *	evaluate() returns null for anything that is not one of these values, so callers keep
 *	their own handling of every other expression.
 */
var types = require("@babel/types");

var MAX_DEPTH = 64;
var NS_NATIVE = "ns:native";
var FUNCTION_NAMES = ["namespace", "resolve", "tryResolve"];
var JAVA_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
var PACKAGE_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;
// Read from a namespace object or a type, these are not nested types.
var NON_TYPE_MEMBERS = ["prototype", "constructor", "extend", "call", "apply", "bind", "class",
    "length", "name", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf",
    "propertyIsEnumerable", "toLocaleString", "__proto__", "then", "default"];

// The runtime loads such a namespace, but no package matches it, so it has no members.
function noPackage(specifier, node) {
    var value = unresolved("'" + specifier + "' names no Java package, so every member of it is undefined at runtime", node);
    value.undefinedAtRuntime = true;
    return value;
}

function fns() {
    return { kind: "fns" };
}

function unresolved(reason, node) {
    return { kind: "unresolved", reason: reason, loc: node && node.loc ? node.loc.start : null };
}

// `via` names the object for warnings: the module namespace object, or a wrapper of the
// module that `__importStar`, `__importDefault` or webpack's `.t` makes. A namespace's
// members become own, non-enumerable properties when first read, so `__importStar` copies
// none of them and `.t` (Object.getOwnPropertyNames) only those read before it ran.
function esm(def, named, via) {
    return { kind: "esm", def: def, named: named || {}, via: via || "the module namespace object of" };
}

function fnMembers() {
    var named = {};
    FUNCTION_NAMES.forEach(function (name) {
        named[name] = { kind: "fn", name: name };
    });
    return named;
}

// The value of a CommonJS `require(specifier)`, or null for a specifier outside ns:native.
function moduleValue(specifier, node) {
    if (specifier === NS_NATIVE) {
        return fns();
    }
    if (specifier.indexOf(NS_NATIVE + "/") !== 0) {
        return null;
    }
    var parts = specifier.split("/");
    if (parts.length !== 3 || !parts[1] || !parts[2]) {
        return unresolved("'" + specifier + "' is not an ns:native namespace specifier", node);
    }
    if (!JAVA_NAME_PATTERN.test(parts[1]) || !PACKAGE_PATTERN.test(parts[2])) {
        return noPackage(specifier, node);
    }
    return { kind: "pkg", platform: parts[1], pkg: parts[2] };
}

// The module namespace object an ES import of the specifier sees: only `default`, and
// for `ns:native` the three functions as well.
function esModuleValue(specifier, node) {
    var value = moduleValue(specifier, node);
    if (value === null || value.kind === "unresolved") {
        return value;
    }
    return asEsModule(value);
}

function asEsModule(value, via) {
    if (value.kind === "esm" || value.kind === "unresolved") {
        return value;
    }
    return esm(value, value.kind === "fns" ? fnMembers() : {}, via);
}

function fakeNamespace(value) {
    if (value.kind === "esm" || value.kind === "unresolved") {
        return value;
    }
    var ns = asEsModule(value, "the namespace object webpack's import() makes of");
    ns.copiesReadMembers = true;
    return ns;
}

function isNsValue(value) {
    return value !== null && value !== undefined;
}

function create(options) {
    options = options || {};
    var externals = options.externals || {};
    var localExternals = options.localExternals || {};
    // The module ids the file defines factories for, found when first needed.
    var ast = options.ast || null;
    var ownModuleIds = null;
    var isEsModuleFile = !!options.isEsModuleFile;
    var cache = new WeakMap();
    var computing = new WeakSet();
    var truncations = 0;

    function staticString(node, scope) {
        if (types.isStringLiteral(node)) {
            return node.value;
        }
        if (types.isTemplateLiteral(node) && node.expressions.length === 0) {
            return node.quasis[0].value.cooked;
        }
        if (types.isIdentifier(node)) {
            var binding = scope && scope.getBinding(node.name);
            if (binding && binding.kind === "const" && binding.path.isVariableDeclarator() &&
                types.isIdentifier(binding.path.node.id) && binding.path.node.init &&
                (types.isStringLiteral(binding.path.node.init) ||
                    (types.isTemplateLiteral(binding.path.node.init) && binding.path.node.init.expressions.length === 0))) {
                return staticString(binding.path.node.init, null);
            }
        }
        return null;
    }

    // Whether a specifier that is not static still visibly names ns:native: its leading
    // text, through concatenation, templates and string variables.
    function mentionsNsNative(node, scope, depth) {
        depth = depth || 0;
        if (!node || depth > MAX_DEPTH) {
            return false;
        }
        if (types.isStringLiteral(node)) {
            return node.value.indexOf(NS_NATIVE) === 0;
        }
        if (types.isTemplateLiteral(node)) {
            return node.quasis[0].value.cooked.indexOf(NS_NATIVE) === 0 ||
                (node.quasis[0].value.cooked === "" && node.expressions.length > 0 && mentionsNsNative(node.expressions[0], scope, depth + 1));
        }
        if (types.isBinaryExpression(node, { operator: "+" })) {
            return mentionsNsNative(node.left, scope, depth + 1);
        }
        if (types.isIdentifier(node)) {
            var binding = scope && scope.getBinding(node.name);
            if (binding && binding.path.isVariableDeclarator() && types.isIdentifier(binding.path.node.id)) {
                return mentionsNsNative(binding.path.node.init, binding.path.scope, depth + 1);
            }
        }
        return false;
    }

    function isFreeIdentifier(node, scope, name) {
        return types.isIdentifier(node, { name: name }) && !(scope && scope.getBinding(name));
    }

    // webpack's require function: the third parameter of a module factory, or the
    // function of that name in the runtime.
    function isWebpackRequireBinding(binding, name) {
        if (name === "__webpack_require__") {
            return true;
        }
        if (binding.kind !== "param") {
            return false;
        }
        var param = binding.path;
        var fn = param.parentPath;
        return param.listKey === "params" && param.key === 2 && fn && fn.isFunction() &&
            fn.parentPath && fn.parentPath.isObjectProperty() && fn.key === "value";
    }

    function externalModule(id, node) {
        var key = String(id);
        if (Object.prototype.hasOwnProperty.call(localExternals, key)) {
            return localExternals[key];
        }
        // A chunk's require reaches its own module of an id before another chunk's.
        if (Object.prototype.hasOwnProperty.call(externals, key) && !definesModule(key)) {
            return externals[key];
        }
        // In development builds and in ES module output the id is the request.
        if (typeof id === "string" && id.indexOf(NS_NATIVE) === 0) {
            return isEsModuleFile ? esModuleValue(id, node) : moduleValue(id, node);
        }
        return null;
    }

    function definesModule(key) {
        if (ownModuleIds === null) {
            ownModuleIds = ast ? moduleIds(ast) : {};
        }
        return Object.prototype.hasOwnProperty.call(ownModuleIds, key);
    }

    function member(value, name, node) {
        if (!isNsValue(value)) {
            return null;
        }
        switch (value.kind) {
            case "unresolved":
                return value;
            case "fns":
                return FUNCTION_NAMES.indexOf(name) !== -1 ? { kind: "fn", name: name } : null;
            case "esm":
                if (name === "default") {
                    return value.def;
                }
                if (Object.prototype.hasOwnProperty.call(value.named, name)) {
                    return value.named[name];
                }
                if (value.def && value.def.kind === "pkg" && value.def.platform !== "android") {
                    return member(value.def, name, node);
                }
                var readsMember = value.def && ((value.def.kind === "pkg" && NON_TYPE_MEMBERS.indexOf(name) === -1 && JAVA_NAME_PATTERN.test(name)) ||
                    (value.def.kind === "fns" && FUNCTION_NAMES.indexOf(name) !== -1));
                if (readsMember) {
                    var spec = value.def.kind === "fns" ? NS_NATIVE : NS_NATIVE + "/" + value.def.platform + "/" + value.def.pkg;
                    var missing = unresolved(name + " is undefined at runtime" + (value.copiesReadMembers ? " unless the app read it from " + spec + " before" : "") +
                        ": it is read from " + value.via + " " + spec + (value.copiesReadMembers ? ", which copies only the members read so far" : ", whose only member is default") +
                        "; read default." + name + ", or import the module's default export", node);
                    missing.undefinedAtRuntime = true;
                    return missing;
                }
                return null;
            case "pkg":
                if (NON_TYPE_MEMBERS.indexOf(name) !== -1 || !JAVA_NAME_PATTERN.test(name)) {
                    return null;
                }
                return { kind: "type", platform: value.platform, pkg: value.pkg, name: name, optional: false };
            case "type":
                if (NON_TYPE_MEMBERS.indexOf(name) !== -1 || !JAVA_NAME_PATTERN.test(name)) {
                    return null;
                }
                return { kind: "type", platform: value.platform, pkg: value.pkg, name: value.name + "." + name, optional: value.optional };
            case "wreq":
                if (name === "n") {
                    return { kind: "wreqInterop" };
                }
                if (name === "t") {
                    return { kind: "wreqFakeNamespace" };
                }
                if (name === "bind") {
                    return { kind: "bind", of: value };
                }
                return null;
            case "wreqFakeNamespace":
                return name === "bind" ? { kind: "bind", of: value } : null;
            default:
                return null;
        }
    }

    function memberName(node, scope) {
        if (!node.computed && types.isIdentifier(node.property)) {
            return node.property.name;
        }
        if (node.computed) {
            return staticString(node.property, scope);
        }
        return null;
    }

    function evaluateBinding(binding, name, node, depth) {
        if (cache.has(binding)) {
            return cache.get(binding);
        }
        if (computing.has(binding)) {
            return null;
        }
        computing.add(binding);
        var truncatedBefore = truncations;
        var value = null;
        try {
            value = computeBinding(binding, name, node, depth);
        } finally {
            computing.delete(binding);
        }
        // A value cut off by the depth limit may differ when evaluated from closer by.
        if (truncations === truncatedBefore) {
            cache.set(binding, value);
        }
        return value;
    }

    function computeBinding(binding, name, node, depth) {
        if (isWebpackRequireBinding(binding, name)) {
            return { kind: "wreq" };
        }
        var path = binding.path;
        if (binding.kind === "module") {
            var declaration = path.parentPath && path.parentPath.node;
            if (!types.isImportDeclaration(declaration)) {
                return null;
            }
            var specifier = declaration.source.value;
            var module = esModuleValue(specifier, declaration);
            if (!isNsValue(module)) {
                return null;
            }
            if (path.isImportNamespaceSpecifier()) {
                return module;
            }
            if (path.isImportDefaultSpecifier()) {
                return member(module, "default", declaration);
            }
            if (path.isImportSpecifier()) {
                var imported = types.isIdentifier(path.node.imported) ? path.node.imported.name : path.node.imported.value;
                if (module.kind === "esm" && Object.prototype.hasOwnProperty.call(module.named, imported)) {
                    return module.named[imported];
                }
                if (imported === "default") {
                    return member(module, "default", declaration);
                }
                return unresolved("'" + specifier + "' has only a default export, so it has no '" + imported + "' to import", path.node);
            }
            return null;
        }
        if (!path.isVariableDeclarator() || !path.node.init) {
            return null;
        }
        var init = evaluate(path.node.init, path.scope, depth + 1);
        if (!isNsValue(init)) {
            return null;
        }
        if (!binding.constant) {
            return unresolved("'" + name + "' is reassigned", binding.identifier);
        }
        var id = path.node.id;
        if (types.isIdentifier(id)) {
            return init;
        }
        if (types.isObjectPattern(id)) {
            for (var i = 0; i < id.properties.length; i++) {
                var property = id.properties[i];
                if (!types.isObjectProperty(property)) {
                    continue;
                }
                if (types.isIdentifier(property.value, { name: name })) {
                    var key = property.computed ? staticString(property.key, path.scope) :
                        (types.isIdentifier(property.key) ? property.key.name : (types.isStringLiteral(property.key) ? property.key.value : null));
                    return key === null ? unresolved("'" + name + "' is destructured from a computed key", property) : member(init, key, property);
                }
            }
        }
        return unresolved("'" + name + "' is bound by a destructuring pattern the static binding generator cannot follow", binding.identifier);
    }

    // webpack's helper for the exports of an ES module external that a bundle uses:
    // `var x = (y) => { var x = {}; __webpack_require__.d(x, y); return x; }`, which minified
    // builds inline.
    function isExportsHelper(fn, scope) {
        if (!types.isFunction(fn) || fn.async || fn.generator || fn.params.length !== 1 || !types.isIdentifier(fn.params[0]) ||
            !types.isBlockStatement(fn.body) || fn.body.body.length !== 3) {
            return false;
        }
        var param = fn.params[0].name;
        var statements = fn.body.body;
        var declaration = statements[0];
        if (!types.isVariableDeclaration(declaration) || declaration.declarations.length !== 1 ||
            !types.isIdentifier(declaration.declarations[0].id) || !types.isObjectExpression(declaration.declarations[0].init) ||
            declaration.declarations[0].init.properties.length !== 0) {
            return false;
        }
        var object = declaration.declarations[0].id.name;
        var define = types.isExpressionStatement(statements[1]) ? statements[1].expression : null;
        if (!types.isCallExpression(define) || !types.isMemberExpression(define.callee) || define.callee.computed ||
            !types.isIdentifier(define.callee.property, { name: "d" }) || !types.isIdentifier(define.callee.object) ||
            define.arguments.length !== 2 || !types.isIdentifier(define.arguments[0], { name: object }) ||
            !types.isIdentifier(define.arguments[1], { name: param })) {
            return false;
        }
        var require = define.callee.object.name;
        if (require === param || require === object ||
            !types.isReturnStatement(statements[2]) || !types.isIdentifier(statements[2].argument, { name: object })) {
            return false;
        }
        var wreq = evaluate(define.callee.object, scope);
        return isNsValue(wreq) && wreq.kind === "wreq";
    }

    function exportsHelperCallee(callee, scope) {
        if (types.isFunction(callee)) {
            return isExportsHelper(callee, scope);
        }
        var binding = types.isIdentifier(callee) && scope ? scope.getBinding(callee.name) : null;
        if (!binding || !binding.constant) {
            return false;
        }
        if (binding.path.isFunctionDeclaration()) {
            return isExportsHelper(binding.path.node, binding.path.scope);
        }
        return binding.path.isVariableDeclarator() && types.isIdentifier(binding.path.node.id) &&
            isExportsHelper(binding.path.node.init, binding.path.scope);
    }

    // `x({ default: () => r.default })`: webpack's namespace object for the exports of an
    // ES module external, with a getter for each export the bundle uses.
    function exportsObject(node, scope) {
        if (node.arguments.length !== 1 || !types.isObjectExpression(node.arguments[0]) || !exportsHelperCallee(node.callee, scope)) {
            return null;
        }
        var named = {};
        var def = null;
        var found = false;
        var properties = node.arguments[0].properties;
        for (var i = 0; i < properties.length; i++) {
            var property = properties[i];
            if (!types.isObjectProperty(property) || !types.isArrowFunctionExpression(property.value) ||
                property.value.params.length !== 0 || types.isBlockStatement(property.value.body)) {
                return null;
            }
            var key = property.computed ? (types.isStringLiteral(property.key) ? property.key.value : null) :
                (types.isIdentifier(property.key) ? property.key.name : (types.isStringLiteral(property.key) ? property.key.value : null));
            var value = evaluate(property.value.body, scope);
            if (key === null || !isNsValue(value)) {
                continue;
            }
            found = true;
            if (key === "default") {
                def = value;
            } else {
                named[key] = value;
            }
        }
        return found ? esm(def, named) : null;
    }

    function evaluateCall(node, scope, depth) {
        var callee = node.callee;
        var args = node.arguments;

        if (types.isImport(callee)) {
            var importSpecifier = args.length ? staticString(args[0], scope) : null;
            if (importSpecifier !== null) {
                var imported = esModuleValue(importSpecifier, node);
                return isNsValue(imported) ? { kind: "promise", value: imported } : null;
            }
            return args.length && mentionsNsNative(args[0], scope) ? unresolved("the import() specifier is not static", node) : null;
        }

        if (isFreeIdentifier(callee, scope, "require")) {
            var requireSpecifier = args.length ? staticString(args[0], scope) : null;
            if (requireSpecifier !== null) {
                return moduleValue(requireSpecifier, node);
            }
            return args.length && mentionsNsNative(args[0], scope) ? unresolved("the require() specifier is not static", node) : null;
        }

        // `promise.then(loader)`, for webpack's lowering of import().
        if (types.isMemberExpression(callee) && memberName(callee, scope) === "then" && args.length >= 1) {
            var loader = evaluate(args[0], scope, depth + 1);
            if (loader && loader.kind === "loader") {
                return { kind: "promise", value: loader.value };
            }
        }

        var exports = exportsObject(node, scope);
        if (exports !== null || types.isFunction(callee)) {
            return exports;
        }

        if (types.isIdentifier(callee) && /(^|_)__import(Default|Star)$/.test(callee.name) && args.length === 1) {
            var wrapped = evaluate(args[0], scope, depth + 1);
            if (!isNsValue(wrapped)) {
                return null;
            }
            var helper = callee.name.replace(/^.*(__import(Default|Star))$/, "$1");
            if (helper === "__importDefault" && wrapped.kind !== "esm" && wrapped.kind !== "unresolved") {
                // `{ default: mod }`: not even the ns:native functions.
                return esm(wrapped, {}, "the object __importDefault makes of");
            }
            return asEsModule(wrapped, "the object " + helper + " makes of");
        }

        var fn = evaluate(callee, scope, depth + 1);
        if (!isNsValue(fn)) {
            return null;
        }
        switch (fn.kind) {
            case "unresolved":
                return fn;
            case "fn":
                return callNsFunction(fn.name, node, scope);
            case "wreq":
                if (args.length && (types.isNumericLiteral(args[0]) || types.isStringLiteral(args[0]))) {
                    return externalModule(args[0].value, node);
                }
                return null;
            case "wreqInterop":
                var interop = args.length ? evaluate(args[0], scope, depth + 1) : null;
                return isNsValue(interop) ? { kind: "getter", value: interop } : null;
            case "getter":
                return fn.value;
            case "bind":
                // `__webpack_require__.bind(__webpack_require__, id)` and
                // `__webpack_require__.t.bind(__webpack_require__, id, mode)`.
                if (args.length >= 2 && (types.isNumericLiteral(args[1]) || types.isStringLiteral(args[1]))) {
                    var bound = externalModule(args[1].value, node);
                    if (!isNsValue(bound)) {
                        return null;
                    }
                    return { kind: "loader", value: fn.of.kind === "wreqFakeNamespace" ? fakeNamespace(bound) : bound };
                }
                return null;
            default:
                return null;
        }
    }

    function callNsFunction(name, node, scope) {
        var specifier = node.arguments.length ? staticString(node.arguments[0], scope) : null;
        if (specifier === null) {
            return unresolved("the specifier passed to " + name + "() is not a string literal or a const declared with one in this file", node);
        }
        var parts = specifier.split("/");
        if (parts[0] !== NS_NATIVE || !parts[1] || !parts[2]) {
            return unresolved("'" + specifier + "' is not an ns:native specifier", node);
        }
        if (!JAVA_NAME_PATTERN.test(parts[1]) || !PACKAGE_PATTERN.test(parts[2])) {
            return noPackage(specifier, node);
        }
        if (name === "namespace") {
            return parts.length === 3 ? { kind: "pkg", platform: parts[1], pkg: parts[2] } :
                unresolved("'" + specifier + "' is not a namespace specifier", node);
        }
        if (parts.length !== 4 || !parts[3] || parts[3].split(".").some(function (part) { return !JAVA_NAME_PATTERN.test(part); })) {
            return unresolved("'" + specifier + "' is not a symbol specifier", node);
        }
        return { kind: "type", platform: parts[1], pkg: parts[2], name: parts[3], optional: name === "tryResolve" };
    }

    function evaluate(node, scope, depth) {
        depth = depth || 0;
        if (!node) {
            return null;
        }
        if (depth > MAX_DEPTH) {
            truncations++;
            return null;
        }
        if (types.isIdentifier(node)) {
            var binding = scope && scope.getBinding(node.name);
            if (!binding) {
                return node.name === "__webpack_require__" ? { kind: "wreq" } : null;
            }
            return evaluateBinding(binding, node.name, node, depth);
        }
        if (types.isMemberExpression(node) || types.isOptionalMemberExpression(node)) {
            var object = evaluate(node.object, scope, depth + 1);
            if (!isNsValue(object)) {
                return null;
            }
            var name = memberName(node, scope);
            if (name === null) {
                return object.kind === "unresolved" ? object : unresolved("a computed member is read from an ns:native value", node);
            }
            return member(object, name, node);
        }
        if (types.isSequenceExpression(node)) {
            return evaluate(node.expressions[node.expressions.length - 1], scope, depth + 1);
        }
        if (types.isParenthesizedExpression(node)) {
            return evaluate(node.expression, scope, depth + 1);
        }
        if (types.isCallExpression(node) || types.isOptionalCallExpression(node)) {
            return evaluateCall(node, scope, depth);
        }
        if (types.isAwaitExpression(node)) {
            var awaited = evaluate(node.argument, scope, depth + 1);
            return awaited && awaited.kind === "promise" ? awaited.value : (awaited && awaited.kind === "unresolved" ? awaited : null);
        }
        if (types.isConditionalExpression(node) || types.isLogicalExpression(node)) {
            var sides = types.isConditionalExpression(node) ? [node.consequent, node.alternate] : [node.left, node.right];
            for (var i = 0; i < sides.length; i++) {
                if (isNsValue(evaluate(sides[i], scope, depth + 1))) {
                    return unresolved("which ns:native value the expression has is decided at run time", node);
                }
            }
            return null;
        }
        if (node.type === "ImportExpression") {
            return evaluateCall({ callee: types.import(), arguments: [node.source], loc: node.loc }, scope, depth);
        }
        return null;
    }

    /*
     *	What an expression names as a Java type:
     *	  { status: "type", name, pkg, member, optional }  a type of the `android` platform: its
     *	                                      dotted name, its namespace and the name in it;
     *	  { status: "foreign" }               a type of another platform, nothing to bind;
     *	  { status: "unresolved", reason, loc, undefinedAtRuntime } an ns:native value the
     *	                                      generator cannot name, or one the app reads as undefined;
     *	or null when the expression has nothing to do with ns:native.
     */
    function javaType(node, scope) {
        var value = evaluate(node, scope);
        if (!isNsValue(value)) {
            return null;
        }
        if (value.kind === "type") {
            if (value.platform !== "android") {
                return { status: "foreign" };
            }
            return { status: "type", name: value.pkg + "." + value.name, pkg: value.pkg, member: value.name, optional: value.optional };
        }
        if (value.kind === "pkg" && value.platform !== "android") {
            return { status: "foreign" };
        }
        if (value.kind === "unresolved") {
            return { status: "unresolved", reason: value.reason, loc: value.loc, undefinedAtRuntime: value.undefinedAtRuntime === true };
        }
        return { status: "unresolved", reason: "it is the " + describe(value) + ", not a class or interface", loc: node.loc ? node.loc.start : null };
    }

    function describe(value) {
        switch (value.kind) {
            case "fns":
                return "ns:native module";
            case "fn":
                return "ns:native " + value.name + "() function";
            case "pkg":
                return "namespace object of ns:native/" + value.platform + "/" + value.pkg;
            case "esm":
                return "module namespace of an ns:native module";
            default:
                return "ns:native value";
        }
    }

    /*
     *	For a call whose callee is one of the ns:native functions, or a require()/import()
     *	of an ns:native specifier, the reason its specifier is not static, or null.
     */
    function nonStaticSpecifier(node, scope) {
        if (types.isImport(node.callee) || isFreeIdentifier(node.callee, scope, "require")) {
            var arg = node.arguments[0];
            if (!arg || staticString(arg, scope) !== null || !mentionsNsNative(arg, scope)) {
                return null;
            }
            return "the " + (types.isImport(node.callee) ? "import()" : "require()") + " specifier is not a string literal or a const declared with one in this file";
        }
        var callee = evaluate(node.callee, scope);
        if (callee && callee.kind === "fn" && (!node.arguments.length || staticString(node.arguments[0], scope) === null)) {
            return "the specifier passed to ns:native's " + callee.name + "() is not a string literal or a const declared with one in this file";
        }
        return null;
    }

    // Whatever the evaluator cannot handle binds nothing at that site; it must never cost the
    // file its other bindings.
    function failClosed(fn) {
        return function () {
            try {
                return fn.apply(null, arguments);
            } catch (e) {
                return null;
            }
        };
    }

    return {
        evaluate: failClosed(evaluate),
        javaType: failClosed(javaType),
        nonStaticSpecifier: failClosed(nonStaticSpecifier),
    };
}

function isModuleFactory(node) {
    return types.isObjectProperty(node) && !node.computed && (types.isNumericLiteral(node.key) || types.isStringLiteral(node.key)) &&
        types.isFunction(node.value);
}

// The ids of the module factories a file defines, whatever they export.
function moduleIds(ast) {
    var ids = {};
    var stack = [ast];
    while (stack.length) {
        var node = stack.pop();
        if (!node || typeof node.type !== "string") {
            continue;
        }
        if (isModuleFactory(node)) {
            ids[String(node.key.value)] = true;
        }
        var keys = types.VISITOR_KEYS[node.type] || [];
        for (var i = 0; i < keys.length; i++) {
            var child = node[keys[i]];
            if (Array.isArray(child)) {
                for (var j = 0; j < child.length; j++) {
                    stack.push(child[j]);
                }
            } else if (child) {
                stack.push(child);
            }
        }
    }
    return ids;
}

/*
 *	The ns:native modules among the module factories of a webpack chunk, by module id:
 *	`<id>: (module) => { module.exports = require("ns:native/...") }` in CommonJS output,
 *	`module.exports = <import * as x from "ns:native/...">` in ES module output.
 */
function collectExternals(ast, traverse, isEsModuleFile) {
    var result = {};
    traverse(ast, {
        ObjectProperty: function (path) {
            if (!isModuleFactory(path.node)) {
                return;
            }
            var key = path.node.key;
            var factory = path.get("value");
            if (!types.isBlockStatement(factory.node.body) || !factory.node.params.length ||
                !types.isIdentifier(factory.node.params[0])) {
                return;
            }
            var moduleParam = factory.node.params[0].name;
            var body = factory.node.body.body;
            for (var i = 0; i < body.length; i++) {
                var expression = body[i].expression;
                if (types.isAssignmentExpression(expression, { operator: "=" }) &&
                    types.isMemberExpression(expression.left) && !expression.left.computed &&
                    types.isIdentifier(expression.left.object, { name: moduleParam }) &&
                    types.isIdentifier(expression.left.property, { name: "exports" })) {
                    var value = create({ isEsModuleFile: isEsModuleFile }).evaluate(expression.right, factory.scope);
                    if (isNsValue(value) && value.kind !== "unresolved") {
                        result[String(key.value)] = value;
                    }
                    return;
                }
            }
        },
    });
    return result;
}

module.exports = {
    create: create,
    collectExternals: collectExternals,
    NS_NATIVE: NS_NATIVE,
};
