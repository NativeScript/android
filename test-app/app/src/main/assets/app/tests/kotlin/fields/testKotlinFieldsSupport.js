describe("Tests Kotlin fields support", function () {
    var fields = com.tns.tests.kotlin.fields;

    it("Test Kotlin const fields of a companion object are static fields of its class", function () {
        expect(fields.KotlinFieldKinds.CONST_FIELD).toBe(3);
        expect(fields.KotlinInterfaceWithConst.INTERFACE_CONST).toBe(7);
    });

    it("Test Kotlin @JvmField fields of a companion object are static fields of its class", function () {
        expect(fields.KotlinFieldKinds.companionJvmField).toBe("companion");
        fields.KotlinFieldKinds.companionJvmField = "changed";
        expect(fields.KotlinFieldKinds.companionJvmField).toBe("changed");
        fields.KotlinFieldKinds.companionJvmField = "companion";
    });

    it("Test Kotlin const and @JvmField fields of an object should be supported", function () {
        expect(fields.KotlinObjectFields.OBJECT_CONST).toBe(5);
        expect(fields.KotlinObjectFields.objectJvmField).toBe("object");
    });

    it("Test Kotlin public fields of an internal companion object should be supported", function () {
        expect(fields.KotlinInternalCompanionFields.CONST).toBe(6);
        expect(fields.KotlinInternalCompanionFields.shared).toBe("shared");
    });

    it("Test Kotlin top-level const fields should be supported", function () {
        expect(fields.KotlinFieldKindsKt.TOP_LEVEL_CONST).toBe(8);
    });

    it("Test Kotlin internal fields should not be accessible", function () {
        var instance = new fields.KotlinFieldKinds();
        expect(instance.internalJvmField).toBeUndefined();
        expect(fields.KotlinFieldKinds.INTERNAL_CONST_FIELD).toBeUndefined();
        expect(fields.KotlinFieldKinds.internalCompanionJvmField).toBeUndefined();
    });

    it("Test Kotlin @JvmField and lateinit properties should stay accessible", function () {
        var instance = new fields.KotlinFieldKinds();
        expect(instance.jvmField).toBe(1);
        expect(instance.lateField).toBe("late");
        instance.lateField = "changed";
        expect(instance.getLateField()).toBe("changed");
    });
});
