// Static `import` of a namespace, so the ES module resolve callback is
// exercised too (dynamic import() has its own fast path).
import view from "ns:native/android/android.view";
import * as viewNamespace from "ns:native/android/android.view";
import { resolve } from "ns:native";

const View = view.View;
const resolved = resolve("ns:native/android/android.view/View.OnClickListener");

export { view, viewNamespace, View, resolved };
