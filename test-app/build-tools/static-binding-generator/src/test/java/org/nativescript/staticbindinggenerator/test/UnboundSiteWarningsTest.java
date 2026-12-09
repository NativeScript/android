package org.nativescript.staticbindinggenerator.test;

import org.junit.After;
import org.junit.Assert;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.nativescript.staticbindinggenerator.DataRow;
import org.nativescript.staticbindinggenerator.Generator;
import org.nativescript.staticbindinggenerator.InputParameters;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

import javax.tools.JavaCompiler;
import javax.tools.ToolProvider;

public class UnboundSiteWarningsTest {

    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    private File libDir;
    private File outputDir;

    @Before
    public void setUp() throws Exception {
        InputParameters.parseCommand(new String[0]);
        outputDir = temp.newFolder("out");
        File srcDir = temp.newFolder("lib-src");
        libDir = temp.newFolder("lib");
        String[][] sources = {
                {"lib/view/Widget.java", "package lib.view; public class Widget { public void draw() { } public interface Listener { void on(); } }"},
                {"lib/view/Sealed.java", "package lib.view; public final class Sealed { }"},
        };
        List<String> args = new ArrayList<>(Arrays.asList("-d", libDir.getAbsolutePath(), "-proc:none", "-nowarn"));
        for (String[] source : sources) {
            File file = new File(srcDir, source[0]);
            file.getParentFile().mkdirs();
            Files.write(file.toPath(), source[1].getBytes(StandardCharsets.UTF_8));
            args.add(file.getAbsolutePath());
        }
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        Assert.assertEquals("javac failed", 0, compiler.run(null, null, null, args.toArray(new String[0])));
    }

    @After
    public void tearDown() {
        InputParameters.parseCommand(new String[0]);
    }

    private Generator generate(List<String> sites, String... rows) throws Exception {
        File rowsFile = temp.newFile();
        Files.write(rowsFile.toPath(), Arrays.asList(rows), StandardCharsets.UTF_8);
        File sitesFile = temp.newFile();
        Files.write(sitesFile.toPath(), sites, StandardCharsets.UTF_8);
        List<DataRow> libs = Collections.singletonList(new DataRow(libDir.getAbsolutePath()));
        Generator generator = new Generator(outputDir, libs, false, Collections.emptyList());
        PrintStream originalOut = System.out;
        System.setOut(new PrintStream(new ByteArrayOutputStream(), true, "UTF-8"));
        try {
            generator.readParserSites(sitesFile);
            generator.writeBindings(rowsFile.getAbsolutePath());
        } finally {
            System.setOut(originalOut);
        }
        return generator;
    }

    private static List<String> at(Generator generator, String site) {
        return generator.getUnboundSiteWarnings().stream()
                .filter(warning -> warning.startsWith("Warning: " + site + ":"))
                .collect(Collectors.toList());
    }

    @Test
    public void reportsNsNativeTypesMissingFromTheClasspathButNotThoseItHas() throws Exception {
        Generator generator = generate(Arrays.asList(
                "ref\tlib.view.Widget\tapp/a.js:1:5\textends\tlib.view\tWidget\t0\tlib.view.Widget*app_a*1*5**draw***",
                "ref\tlib.view.Widget.Listener\tapp/a.js:2:5\timplements\tlib.view\tWidget.Listener\t0\t",
                "ref\tlib.view.Missing\tapp/a.js:3:5\textends\tlib.view\tMissing\t0\tlib.view.Missing*app_a*3*5**draw***",
                "ref\tcom.unknown.Thing\tapp/a.js:4:5\timplements\tcom.unknown\tThing\t0\t"),
                "lib.view.Widget*app_a*1*5**draw***",
                "lib.view.Missing*app_a*3*5**draw***");

        Assert.assertEquals(Collections.emptyList(), at(generator, "app/a.js:1:5"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app/a.js:2:5"));
        List<String> missing = at(generator, "app/a.js:3:5");
        Assert.assertEquals(generator.getUnboundSiteWarnings().toString(), 1, missing.size());
        Assert.assertTrue(missing.get(0), missing.get(0).contains("lib.view.Missing, which it reaches through ns:native, is not on the classpath the static binding generator reads"));
        Assert.assertTrue(at(generator, "app/a.js:4:5").get(0).contains("the implementation of com.unknown.Thing"));
        // The row's own missing base is reported once, by the ref.
        Assert.assertEquals(Collections.emptyList(), at(generator, "app_a:3:5"));
    }

    @Test
    public void reportsSkippedSitesAndClassSyntaxOnlyForJavaTypes() throws Exception {
        Generator generator = generate(Arrays.asList(
                "warn\tWarning: app/w.js:9:9: printed as is.",
                "skip\tlib.view.Widget\tapp/s.js:1:1\tit has a spread or computed member\t0",
                "skip\tlib.view.Typo\tapp/s.js:2:1\tit has a spread or computed member\t0",
                "skip\tjQuery.fn\tapp/s.js:3:1\tit has a spread or computed member\t0",
                "skip\tanything.Else\tapp/s.js:4:1\tit has a spread or computed member\t1",
                "class\tlib.view.Widget\tapp/c.js:1:1\tMine\t0",
                "class\tReact.Component\tapp/c.js:2:1\tComponent\t0",
                "class\tcom.unknown.Thing\tapp/c.js:3:1\tFromNs\t1"));

        Assert.assertTrue(generator.getUnboundSiteWarnings().contains("Warning: app/w.js:9:9: printed as is."));
        Assert.assertEquals(1, at(generator, "app/s.js:1:1").size());
        Assert.assertEquals(1, at(generator, "app/s.js:2:1").size());
        Assert.assertEquals(Collections.emptyList(), at(generator, "app/s.js:3:1"));
        Assert.assertEquals(1, at(generator, "app/s.js:4:1").size());
        Assert.assertTrue(at(generator, "app/c.js:1:1").get(0).contains("class Mine extends lib.view.Widget with class syntax"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app/c.js:2:1"));
        Assert.assertEquals(1, at(generator, "app/c.js:3:1").size());
    }

    @Test
    public void reportsRowsWhoseJavaBaseItCannotBind() throws Exception {
        Generator generator = generate(Collections.singletonList("named\torg.example.Named\tapp/r.js:3:7"),
                "lib.view.Wigdet*app_r*1*1**draw***",
                "Backbone.Model*app_r*2*1**render***",
                "*****run*org.example.Named*app/r.js*",
                "lib.view.Sealed*app_r*4*1**draw***",
                "lib.view.Widget*app_r*5*1**draw***lib.view.NoListener");

        Assert.assertTrue(at(generator, "app_r:1:1").get(0).contains("lib.view.Wigdet is not on the classpath the static binding generator reads"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app_r:2:1"));
        Assert.assertTrue(at(generator, "app/r.js:3:7").get(0).contains("the class org.example.Named is generated at runtime instead of prebuilt: the static binding generator cannot tell its base class"));
        Assert.assertTrue(at(generator, "app_r:4:1").get(0).contains("lib.view.Sealed is final"));
        Assert.assertTrue(at(generator, "app_r:5:1").get(0).contains("its interface lib.view.NoListener is not on the classpath"));
    }

    @Test
    public void dropsRowsWhoseNsNativeNamespaceLacksTheType() throws Exception {
        Generator generator = generate(Arrays.asList(
                "ref\tlib.view.Widget\tapp/b.js:1:5\textends\tlib\tview.Widget\t0\tlib.view.Widget*app_b*1*5**draw***",
                "ref\tlib.view.Widget.Listener\tapp/b.js:2:5\timplements\tlib.view.Widget\tListener\t0\tlib.view.Widget.Listener*app_b*2*5**on***",
                "ref\tlib.view.Widget\tapp/b.js:3:5\textends\tlib.view\tWidget\t0\tlib.view.Widget*app_b*3*5**draw***",
                "ref\tlib.view.Widget\tapp/b.js:4:5\textends\tlib\tview.Widget\t1\tlib.view.Widget*****draw*org.example.Named*app/b.js*"),
                "lib.view.Widget*app_b*1*5**draw***",
                "lib.view.Widget.Listener*app_b*2*5**on***",
                "lib.view.Widget*app_b*3*5**draw***",
                "lib.view.Widget*****draw*org.example.Named*app/b.js*");

        Assert.assertTrue(at(generator, "app/b.js:1:5").get(0).contains(
                "the class extending lib.view.Widget fails at runtime, so no class is prebuilt for it: ns:native/android/lib has no type view.Widget; lib.view.Widget is a type of ns:native/android/lib.view."));
        Assert.assertTrue(at(generator, "app/b.js:2:5").get(0).contains("ns:native/android/lib.view.Widget has no type Listener"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app/b.js:3:5"));
        Assert.assertTrue(at(generator, "app/b.js:4:5").get(0).contains("ns:native/android/lib has no type view.Widget"));
        List<String> generated = generatedJavaFiles();
        Assert.assertEquals(generated.toString(), 1, generated.size());
    }

    @Test
    public void reportsNoMissingTryResolveTypeAndNoDistantPackageMember() throws Exception {
        Generator generator = generate(Arrays.asList(
                "ref\tlib.view.Future\tapp/o.js:1:5\textends\tlib.view\tFuture\t1\tlib.view.Future*app_o*1*5**draw***",
                "skip\tlib.view.extra.Callbacks\tapp/o.js:2:1\tit has a spread or computed member\t0",
                "class\tlib.view.extra.Callbacks\tapp/o.js:3:1\t\t0",
                "class\tlib.view.Wigdet\tapp/o.js:4:1\t\t0"),
                "lib.view.Future*app_o*1*5**draw***",
                "lib.view.extra.Callbacks*app_o*5*1**onCreate***");

        Assert.assertEquals(Collections.emptyList(), at(generator, "app/o.js:1:5"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app_o:1:5"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app/o.js:2:1"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app/o.js:3:1"));
        Assert.assertTrue(at(generator, "app/o.js:4:1").get(0).contains("an anonymous class extends lib.view.Wigdet with class syntax"));
        Assert.assertEquals(Collections.emptyList(), at(generator, "app_o:5:1"));
    }

    @Test
    public void dropsOnlyTheRejectedSiteOfANamedClass() throws Exception {
        generate(Collections.singletonList(
                "ref\tlib.view.Widget\tapp/n.js:1:5\textends\tlib\tview.Widget\t0\tlib.view.Widget*****draw*org.example.Widget*app/n.js*"),
                "lib.view.Widget*****draw*org.example.Widget*app/n.js*",
                "lib.view.Widget*****draw*org.example.Widget*app/m.js*");

        List<String> generated = generatedJavaFiles();
        Assert.assertEquals(generated.toString(), 1, generated.size());
        Assert.assertTrue(generated.toString(), generated.get(0).endsWith("Widget.java"));
    }

    @Test
    public void skipsRowsItCannotParse() throws Exception {
        Generator generator = generate(Collections.singletonList(
                "ref\tlib.view.Widget\tapp/s*t.js:1:5\textends\tlib.view\tWidget\t0\tlib.view.Widget*app_s*t*1*5**draw***"),
                "lib.view.Widget*app_s*t*1*5**draw***",
                "lib.view.Widget*app_v*1*5**draw***");

        Assert.assertEquals(generator.getUnboundSiteWarnings().toString(), Collections.emptyList(), generator.getUnboundSiteWarnings());
        List<String> generated = generatedJavaFiles();
        Assert.assertEquals(generated.toString(), 1, generated.size());
    }

    @Test
    public void reportsAGlobalChainTypeAnOptionalNsNativeRefNamesToo() throws Exception {
        Generator generator = generate(Collections.singletonList(
                "ref\tlib.view.Future\tapp/f.js:1:5\textends\tlib.view\tFuture\t1\tlib.view.Future*app_f*1*5**draw***"),
                "lib.view.Future*app_f*1*5**draw***",
                "lib.view.Future*app_g*2*1**draw***");

        Assert.assertEquals(Collections.emptyList(), at(generator, "app_f:1:5"));
        List<String> global = at(generator, "app_g:2:1");
        Assert.assertEquals(generator.getUnboundSiteWarnings().toString(), 1, global.size());
        Assert.assertTrue(global.get(0), global.get(0).contains("lib.view.Future is not on the classpath the static binding generator reads"));
    }

    private List<String> generatedJavaFiles() throws Exception {
        try (java.util.stream.Stream<java.nio.file.Path> files = Files.walk(outputDir.toPath())) {
            return files.filter(file -> file.toString().endsWith(".java")).map(file -> outputDir.toPath().relativize(file).toString()).collect(Collectors.toList());
        }
    }
}
