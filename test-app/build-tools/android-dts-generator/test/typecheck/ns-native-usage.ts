// The module form and its global aliases, used side by side: both spellings name one type.
import { Badge, Bounded, Cache, Circle, Greeting, Interceptor, Ranker, Shelf, StrictRanker } from "ns:native/android/fixture";
import type { NativeModules } from "ns:native";
import type { ClassOptions, NativeOptions } from "ns:interop";
import type { JavaArray } from "ns:interop/android";

const editor: Cache.Editor = new Cache.Editor(new Cache(), "key", null);
const committed: boolean = editor.commit();
const viaGlobal: fixture.Cache.Editor = editor;
const back: Cache.Editor = viaGlobal;

const bounded = new Bounded<string>("error");
const error: string = bounded.getError();

class Upper extends fixture.Interceptor {
    intercept(value: string): string {
        return value.toUpperCase();
    }
}
const interceptor: Interceptor = new Upper();

// Circle extends a Circle$base constant, since its Builder shadows Shape.Builder.
const shape: fixture.Shape = new Circle();
const builder: fixture.Circle.Builder = new fixture.Circle.Builder().radius(1);
const circleBuilder: Circle.Builder = builder;

type FixtureModule = NativeModules["ns:native/android/fixture"];
const cacheClass: FixtureModule["Cache"] = Cache;

// An implementation object needs only the abstract methods, and fails without any one of them.
const ranker = new Ranker<string>({ rank: (value: string) => value.length });
// @ts-expect-error rank is abstract
new Ranker<string>({ reversed: () => ranker });

const scored = new fixture.ScoredRanker<string>({ rank: () => 0, score: () => 1 });
// @ts-expect-error score is abstract
new fixture.ScoredRanker<string>({ rank: () => 0 });

const strict = new StrictRanker<string>({ rank: () => 0, reversed: () => ranker });
// @ts-expect-error StrictRanker redeclares the default reversed() as abstract
new StrictRanker<string>({ rank: () => 0 });

const greeting = new Greeting({ name: () => "world" });
// @ts-expect-error name is abstract
new Greeting({ get: () => "hello" });

const formatter = new fixture.Formatter({ format: (value: string) => value });
// @ts-expect-error format is abstract
new fixture.Formatter({ prefix: () => "" });

// A class that can be subclassed takes its Java constructors' arguments or the options a native
// subclass passes on to super(), and nothing else.
const badge = new Badge("new");
const counted = new fixture.Badge("new", 3);
// @ts-expect-error a number is neither a label nor an options object
new Badge(5);
// @ts-expect-error an unrelated object is not an options object
new Badge({ foo: 1 });
const panel = new fixture.Panel({});
// @ts-expect-error a string is not an options object
new fixture.Panel("not options");
// A class with a no-argument constructor takes ClassOptions, one without takes NativeOptions, even
// when its typings repeat its base's no-argument constructor.
declare const classOptions: ClassOptions;
declare const nativeOptions: NativeOptions;
const panelOptions = new fixture.Panel(classOptions);
const badgeOptions = new Badge(nativeOptions);
const noticeOptions = new fixture.Notice(nativeOptions);
// @ts-expect-error Notice's Java class has no no-argument constructor
new fixture.Notice(classOptions);
// @ts-expect-error a final class cannot be subclassed, so it takes no options
new Cache({});
class NativeBadge extends Badge {}
const nativeBadge: Badge = new NativeBadge("new", 3);
// @ts-expect-error an interface takes an implementation object, not an options object
new Ranker<string>(classOptions);

declare const counts: JavaArray<number>;
const badges: JavaArray<Badge> = new Shelf().badges(counts);
const firstBadge: fixture.Badge = badges[0];
// @ts-expect-error a Java string array is not an int array
new fixture.Shelf().badges(null as unknown as JavaArray<string>);

// @ts-expect-error a nested class is not a member of its package
import { Editor } from "ns:native/android/fixture";

export { committed, back, error, interceptor, shape, circleBuilder, cacheClass, Editor, ranker, scored, strict, greeting, formatter, badge, counted, panel, panelOptions, badgeOptions, noticeOptions, nativeBadge, firstBadge };
