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
    public void reportsSkippedSitesAndClassSyntaxOnlyForClassesOnTheClasspath() throws Exception {
        Generator generator = generate(Arrays.asList(
                "skip\tlib.view.Widget\tapp/s.js:1:1\tit has a spread or computed member",
                "skip\tlib.view.Typo\tapp/s.js:2:1\tit has a spread or computed member",
                "skip\tjQuery.fn\tapp/s.js:3:1\tit has a spread or computed member",
                "class\tlib.view.Widget\tapp/c.js:1:1\tMine",
                "class\tlib.view.Widget\tapp/c.js:2:1\t",
                "class\tReact.Component\tapp/c.js:3:1\tComponent",
                "partial\tlib.view.Widget\tapp/p.js:1:1\ta.b.Mine\tit has a spread or computed member",
                "partial\tReact.Component\tapp/p.js:2:1\ta.b.NotJava\tit has a spread or computed member"));

        Assert.assertTrue(at(generator, "app/s.js:1:1").get(0).contains("the class extending lib.view.Widget is generated at runtime instead of prebuilt: it has a spread or computed member"));
        Assert.assertEquals(Collections.singletonList("Warning: app/c.js:1:1: class Mine extends lib.view.Widget but is not decorated with NativeClass,"
                        + " so the static binding generator does not prebuild a class for it. Every native subclass must be: add @NativeClass,"
                        + " imported from \"ns:interop\", to its declaration."),
                at(generator, "app/c.js:1:1"));
        Assert.assertTrue(at(generator, "app/c.js:2:1").get(0).contains(": an anonymous class extends lib.view.Widget but is not decorated with NativeClass"));
        Assert.assertTrue(at(generator, "app/p.js:1:1").get(0).contains("the prebuilt class a.b.Mine extending lib.view.Widget bridges only the members the static binding generator can name, and it has a spread or computed member"));
        Assert.assertEquals(generator.getUnboundSiteWarnings().toString(), 4, generator.getUnboundSiteWarnings().size());
    }

    @Test
    public void reportsNotesWithoutAJavaNameOrAboutAClassOnTheClasspath() throws Exception {
        Generator generator = generate(Arrays.asList(
                "note\tlib.view.Widget\tapp/n.js:14:1\tclass C declares a static interfaces, which ES classes do not read."
                        + " Pass its interfaces as NativeClass({ android: { interfaces: [...] } }) instead",
                "note\t\tapp/n.js:45:23\tan anonymous class is decorated with NativeClass but extends A, which the static binding"
                        + " generator cannot name as a Java type, so its Java class is generated at runtime",
                "note\tReact.Component\tapp/n.js:50:1\tclass D declares a static interfaces, which ES classes do not read",
                "note\tlib.view.Widget\tapp/n.js:60:1"));

        Assert.assertEquals(Collections.singletonList("Warning: app/n.js:14:1: class C declares a static interfaces, which ES classes do not read."
                        + " Pass its interfaces as NativeClass({ android: { interfaces: [...] } }) instead."),
                at(generator, "app/n.js:14:1"));
        Assert.assertEquals(Collections.singletonList("Warning: app/n.js:45:23: an anonymous class is decorated with NativeClass but extends A,"
                        + " which the static binding generator cannot name as a Java type, so its Java class is generated at runtime."),
                at(generator, "app/n.js:45:23"));
        Assert.assertEquals(generator.getUnboundSiteWarnings().toString(), 2, generator.getUnboundSiteWarnings().size());
    }

    @Test
    public void reportsOnlyRowsWhoseClassOnTheClasspathItCannotExtend() throws Exception {
        Generator generator = generate(Collections.singletonList("named\torg.example.Named\tapp/r.js:3:7"),
                "lib.view.Wigdet*app_r*1*1**draw***",
                "Backbone.Model*app_r*2*1**render***",
                "*****run*org.example.Named*app/r.js*",
                "lib.view.Sealed*app_r*4*1**draw***",
                "lib.view.Widget*app_r*5*1**draw***lib.view.NoListener",
                "lib.view.Sealed*****draw*org.example.SealedNamed*app/r.js*");

        Assert.assertTrue(at(generator, "app_r:4:1").get(0).contains("lib.view.Sealed is final"));
        Assert.assertTrue(at(generator, "app/r.js").get(0).contains("lib.view.Sealed is final"));
        Assert.assertEquals(generator.getUnboundSiteWarnings().toString(), 2, generator.getUnboundSiteWarnings().size());
    }

    @Test
    public void skipsRowsItCannotParse() throws Exception {
        Generator generator = generate(Collections.emptyList(),
                "lib.view.Widget*app_s*t*1*5**draw***",
                "lib.view.Widget*app_v*1*5**draw***");

        Assert.assertEquals(Collections.emptyList(), generator.getUnboundSiteWarnings());
        List<String> generated = generatedJavaFiles();
        Assert.assertEquals(generated.toString(), 1, generated.size());
    }

    private List<String> generatedJavaFiles() throws Exception {
        try (java.util.stream.Stream<java.nio.file.Path> files = Files.walk(outputDir.toPath())) {
            return files.filter(file -> file.toString().endsWith(".java")).map(file -> outputDir.toPath().relativize(file).toString()).collect(Collectors.toList());
        }
    }
}
