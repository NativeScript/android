var __extends = function (d, b) { };
var __extends$1 = __extends;
var __decorate = function (decorators, target) {
    for (var i = decorators.length - 1; i >= 0; i--) target = decorators[i](target) || target;
    return target;
};
var __decorate$1 = __decorate;
var ControlActivity = (function (_super) {
    __extends(ControlActivity, _super);
    function ControlActivity() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    ControlActivity.prototype.onCreate = function (savedInstanceState) { };
    ControlActivity = __decorate([
        JavaProxy("org.example.ControlActivity")
    ], ControlActivity);
    return ControlActivity;
}(android.app.Activity));
var RenamedDecorateActivity = (function (_super) {
    __extends(RenamedDecorateActivity, _super);
    function RenamedDecorateActivity() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    RenamedDecorateActivity.prototype.onCreate = function (savedInstanceState) { };
    RenamedDecorateActivity = __decorate$1([
        JavaProxy("org.example.RenamedDecorateActivity")
    ], RenamedDecorateActivity);
    return RenamedDecorateActivity;
}(android.app.Activity));
var RenamedExtendsActivity = (function (_super) {
    __extends$1(RenamedExtendsActivity, _super);
    function RenamedExtendsActivity() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    RenamedExtendsActivity.prototype.onCreate = function (savedInstanceState) { };
    return RenamedExtendsActivity;
}(android.app.Activity));
RenamedExtendsActivity = __decorate$1([
    JavaProxy("org.example.RenamedExtendsActivity"),
    Interfaces([android.view.View.OnClickListener])
], RenamedExtendsActivity);
var OuterActivity = (function (_super) {
    __extends(OuterActivity, _super);
    function OuterActivity() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    var InnerRunnable = (function (_super) {
        __extends(InnerRunnable, _super);
        function InnerRunnable() {
            return _super !== null && _super.apply(this, arguments) || this;
        }
        InnerRunnable.prototype.toString = function () { return ""; };
        return InnerRunnable;
    }(java.lang.Object));
    InnerRunnable = __decorate([
        JavaProxy("org.example.InnerRunnable")
    ], InnerRunnable);
    OuterActivity.prototype.onCreate = function (savedInstanceState) { };
    OuterActivity = __decorate([
        JavaProxy("org.example.OuterActivity")
    ], OuterActivity);
    return OuterActivity;
}(android.app.Activity));
var unrelated = 0, OuterRenamedActivity = (function (_super) {
    __extends(OuterRenamedActivity2, _super);
    function OuterRenamedActivity2() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    OuterRenamedActivity2.prototype.onCreate = function (savedInstanceState) { };
    return OuterRenamedActivity2;
}(android.app.Activity));
OuterRenamedActivity = __decorate$1([
    JavaProxy("org.example.OuterRenamedActivity")
], OuterRenamedActivity);
