var NativeClass = require("ns:interop").NativeClass;
// Read first, the deepest constant reaches shallow1 at the depth limit.
const shallow0 = { name: "com.example.Shallow" };
const shallow1 = { ...shallow0 };
const shallow2 = { ...shallow1 };
const shallow3 = { ...shallow2 };
const shallow4 = { ...shallow3 };
const shallow5 = { ...shallow4 };
const shallow6 = { ...shallow5 };
const shallow7 = { ...shallow6 };
const shallow8 = { ...shallow7 };
const shallow9 = { ...shallow8 };
const shallow10 = { ...shallow9 };
const shallow11 = { ...shallow10 };
const shallow12 = { ...shallow11 };
const shallow13 = { ...shallow12 };
const shallow14 = { ...shallow13 };
const shallow15 = { ...shallow14 };
const shallow16 = { ...shallow15 };
const shallow17 = { ...shallow16 };
const shallow18 = { ...shallow17 };
const shallow19 = { ...shallow18 };
const shallow20 = { ...shallow19 };
const shallow21 = { ...shallow20 };
const shallow22 = { ...shallow21 };
const shallow23 = { ...shallow22 };
const shallow24 = { ...shallow23 };
const shallow25 = { ...shallow24 };
const shallow26 = { ...shallow25 };
const shallow27 = { ...shallow26 };
const shallow28 = { ...shallow27 };
const shallow29 = { ...shallow28 };
const shallow30 = { ...shallow29 };
const shallow31 = { ...shallow30 };
const shallow32 = { ...shallow31 };
const shallow33 = { ...shallow32 };
var TooDeep = NativeClass(shallow33)(class extends android.view.View {
    tooDeepDraw() { }
});
var Shallow = NativeClass(shallow1)(class extends android.view.View {
    shallowDraw() { }
});
const shallowList0 = [android.view.View.OnClickListener];
const shallowList1 = [...shallowList0];
const shallowList2 = [...shallowList1];
const shallowList3 = [...shallowList2];
const shallowList4 = [...shallowList3];
const shallowList5 = [...shallowList4];
const shallowList6 = [...shallowList5];
const shallowList7 = [...shallowList6];
const shallowList8 = [...shallowList7];
const shallowList9 = [...shallowList8];
const shallowList10 = [...shallowList9];
const shallowList11 = [...shallowList10];
const shallowList12 = [...shallowList11];
const shallowList13 = [...shallowList12];
const shallowList14 = [...shallowList13];
const shallowList15 = [...shallowList14];
const shallowList16 = [...shallowList15];
const shallowList17 = [...shallowList16];
const shallowList18 = [...shallowList17];
const shallowList19 = [...shallowList18];
const shallowList20 = [...shallowList19];
const shallowList21 = [...shallowList20];
const shallowList22 = [...shallowList21];
const shallowList23 = [...shallowList22];
const shallowList24 = [...shallowList23];
const shallowList25 = [...shallowList24];
const shallowList26 = [...shallowList25];
const shallowList27 = [...shallowList26];
const shallowList28 = [...shallowList27];
const shallowList29 = [...shallowList28];
const shallowList30 = [...shallowList29];
const shallowList31 = [...shallowList30];
const shallowList32 = [...shallowList31];
const shallowList33 = [...shallowList32];
var TooDeepList = NativeClass({ name: "com.example.TooDeepList", android: { interfaces: shallowList33 } })(class extends android.view.View {
    tooDeepListDraw() { }
});
var ShallowList = NativeClass({ name: "com.example.ShallowList", android: { interfaces: shallowList2 } })(class extends android.view.View {
    shallowListDraw() { }
});
// Each constant spreads an entry the parser cannot name twice over.
const unnamed0 = [getInterface()];
const unnamed1 = [...unnamed0, ...unnamed0];
const unnamed2 = [...unnamed1, ...unnamed1];
const unnamed3 = [...unnamed2, ...unnamed2];
const unnamed4 = [...unnamed3, ...unnamed3];
const unnamed5 = [...unnamed4, ...unnamed4];
const unnamed6 = [...unnamed5, ...unnamed5];
const unnamed7 = [...unnamed6, ...unnamed6];
const unnamed8 = [...unnamed7, ...unnamed7];
const unnamed9 = [...unnamed8, ...unnamed8];
const unnamed10 = [...unnamed9, ...unnamed9];
const unnamed11 = [...unnamed10, ...unnamed10];
const unnamed12 = [...unnamed11, ...unnamed11];
const unnamed13 = [...unnamed12, ...unnamed12];
const unnamed14 = [...unnamed13, ...unnamed13];
const unnamed15 = [...unnamed14, ...unnamed14];
const unnamed16 = [...unnamed15, ...unnamed15];
const unnamed17 = [...unnamed16, ...unnamed16];
const unnamed18 = [...unnamed17, ...unnamed17];
const unnamed19 = [...unnamed18, ...unnamed18];
const unnamed20 = [...unnamed19, ...unnamed19];
const unnamed21 = [...unnamed20, ...unnamed20];
const unnamed22 = [...unnamed21, ...unnamed21];
const unnamed23 = [...unnamed22, ...unnamed22];
const unnamed24 = [...unnamed23, ...unnamed23];
const unnamed25 = [...unnamed24, ...unnamed24];
var UnnamedDoubled = NativeClass({ name: "com.example.UnnamedDoubled", android: { interfaces: unnamed25 } })(class extends android.view.View {
    unnamedDoubledDraw() { }
});
