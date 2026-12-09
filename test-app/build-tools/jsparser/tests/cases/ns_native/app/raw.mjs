import view from "ns:native/android/android.view";
import * as viewModule from "ns:native/android/android.view";
import { namespace as ns, resolve } from "ns:native";
import * as nsNative from "ns:native";
import nsDefault from "ns:native";

const VIEW = "ns:native/android/android.view";

export const rawDefault = view.View.extend({ rawDefault() { } });
export const rawStar = viewModule.default.ViewGroup.extend({ rawStar() { } });
export const rawAlias = ns(VIEW).View.extend({ rawAlias() { } });
const OnClickListener = resolve("ns:native/android/android.view/View.OnClickListener");
export const rawNested = new OnClickListener({ rawNested() { } });
export const rawStarFunction = nsNative.namespace(VIEW).View.extend({ rawStarFunction() { } });
export const rawDefaultFunction = nsDefault.namespace(VIEW).View.extend({ rawDefaultFunction() { } });
export async function lazy() {
    const m = await import("ns:native/android/android.text");
    return new m.default.TextWatcher({ rawDynamic() { } });
}
