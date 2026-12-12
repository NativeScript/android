package org.nativescript.staticbindinggenerator.test;

import org.junit.Assert;
import org.junit.Test;
import org.nativescript.staticbindinggenerator.DataRow;

import java.io.IOException;
import java.util.List;

public class DataRowTest {
    @Test
    public void testParseInterface() throws IOException {
        List<String> lines = Utils.getDataRowsFromResource("datarow-interface.txt");

        DataRow row = new DataRow(lines.get(0));

        Assert.assertEquals(row.getBaseClassname(), "android.view.View.OnClickListener");
        Assert.assertEquals(row.getFile(), "MyActivity");
        Assert.assertEquals(row.getLine(), "54");
        Assert.assertEquals(row.getColumn(), "32");
        Assert.assertEquals(row.getNewClassName(), "AppClickListener");
        Assert.assertEquals(row.getMethods(true)[0], "onClick");
        Assert.assertEquals(row.getFilename(), "");
        Assert.assertEquals(row.getJsFilename(), "");
        Assert.assertEquals(row.getInterfaces()[0], "");
    }

    @Test
    public void testParseNamedExtend() throws IOException {
        List<String> lines = Utils.getDataRowsFromResource("datarow-named-extend.txt");

        DataRow row = new DataRow(lines.get(0));

        Assert.assertEquals(row.getBaseClassname(), "java.lang.Object");
        Assert.assertEquals(row.getFile(), "");
        Assert.assertEquals(row.getLine(), "");
        Assert.assertEquals(row.getColumn(), "");
        Assert.assertEquals(row.getNewClassName(), "");
        Assert.assertEquals(row.getMethods(true)[0], "toString");
        Assert.assertEquals(row.getFilename(), "com.tns.NativeScriptActivity");
        Assert.assertEquals(row.getJsFilename(), "MyActivity.js");
        Assert.assertEquals(row.getInterfaces()[0], "");
    }

    @Test
    public void readsAccessorMembers() {
        DataRow row = new DataRow("com.example.View*tests_a*3*5**createView,~onClick,~createView,toString***");

        Assert.assertArrayEquals(new String[]{"createView", "onClick", "toString"}, row.getMethods(true));
        Assert.assertArrayEquals(new String[]{"createView", "toString"}, row.getMethods(false));
    }

    @Test
    public void readsESClassRows() {
        DataRow named = new DataRow("java.util.ArrayList*****run*com.example.B*app/bundle.js*java.lang.Runnable*es");
        Assert.assertTrue(named.isESClass());
        Assert.assertEquals("java.util.ArrayList", named.getBaseClassname());
        Assert.assertEquals("com.example.B", named.getFilename());
        Assert.assertEquals("app/bundle.js", named.getJsFilename());
        Assert.assertArrayEquals(new String[]{"run"}, named.getMethods(true));
        Assert.assertArrayEquals(new String[]{"java.lang.Runnable"}, named.getInterfaces());

        DataRow anonymous = new DataRow("java.util.ArrayList*app_bundle*3*23**add****es");
        Assert.assertTrue(anonymous.isESClass());
        Assert.assertEquals("app_bundle", anonymous.getFile());
        Assert.assertEquals("3", anonymous.getLine());
        Assert.assertEquals("23", anonymous.getColumn());
        Assert.assertEquals("", anonymous.getNewClassName());
        Assert.assertEquals("", anonymous.getFilename());
        Assert.assertArrayEquals(new String[]{""}, anonymous.getInterfaces());

        DataRow className = new DataRow("java.util.ArrayList*app_bundle*24*9*E*m****es");
        Assert.assertTrue(className.isESClass());
        Assert.assertEquals("E", className.getNewClassName());
        Assert.assertArrayEquals(new String[]{"m"}, className.getMethods(true));

        DataRow implementation = new DataRow("java.lang.Runnable*app_bundle*47*21**run****es");
        Assert.assertTrue(implementation.isESClass());
        Assert.assertEquals("java.lang.Runnable", implementation.getBaseClassname());

        Assert.assertFalse(new DataRow("java.util.ArrayList*app_bundle*3*23**add***").isESClass());
    }

    @Test
    public void ignoresRowsWithAnUnknownTenthField() {
        DataRow row = new DataRow("lib.view.Widget*app_s*t*1*5**draw***");

        Assert.assertNull(row.getBaseClassname());
        Assert.assertFalse(row.isESClass());
    }

    @Test
    public void testParseClassWithMultipleInterfaces() throws IOException {
        List<String> lines = Utils.getDataRowsFromResource("datarow-class-extends-interfaces.txt");

        DataRow row = new DataRow(lines.get(0));

        Assert.assertEquals(row.getBaseClassname(), "java.lang.Object");
        Assert.assertEquals(row.getFilename(), "com.tns.ComplexClass");
        Assert.assertEquals(row.getJsFilename(), "app.js");

        String[] methods = row.getMethods(true);
        Assert.assertEquals(6, methods.length);

        String[] interfaces = row.getInterfaces();
        Assert.assertEquals(2, interfaces.length);

        Assert.assertEquals(interfaces[0], "java.util.Formattable");
        Assert.assertEquals(interfaces[1], "java.util.Observer");
    }
}
