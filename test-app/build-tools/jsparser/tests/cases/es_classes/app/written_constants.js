var NativeClass = require("ns:interop").NativeClass;
const OnClick = android.view.View.OnClickListener;

// Not prebuilt: the file writes to the constant through its own name.
const assignedName = { name: "com.example.AssignedName" };
assignedName.name = "com.example.Renamed";
var AssignedName = NativeClass(assignedName)(class extends android.view.View {
    assignedNameDraw() { }
});
const computedName = { name: "com.example.ComputedName" };
computedName["na" + "me"] = "com.example.Renamed";
var ComputedName = NativeClass(computedName)(class extends android.view.View {
    computedNameDraw() { }
});
const compoundName = { name: "com.example.CompoundName" };
compoundName.name += "Suffix";
var CompoundName = NativeClass(compoundName)(class extends android.view.View {
    compoundNameDraw() { }
});
const updatedOptions = { name: "com.example.UpdatedOptions", count: 0 };
updatedOptions.count++;
var UpdatedOptions = NativeClass(updatedOptions)(class extends android.view.View {
    updatedOptionsDraw() { }
});
const deletedName = { name: "com.example.DeletedName" };
delete deletedName.name;
var DeletedName = NativeClass(deletedName)(class extends android.view.View {
    deletedNameDraw() { }
});
const nestedWrite = { name: "com.example.NestedWrite", android: { interfaces: [OnClick] } };
nestedWrite.android.interfaces = [];
var NestedWrite = NativeClass(nestedWrite)(class extends android.view.View {
    nestedWriteDraw() { }
});
const writtenAndroid = { interfaces: [OnClick] };
writtenAndroid.interfaces = [];
var WrittenAndroid = NativeClass({ name: "com.example.WrittenAndroid", android: writtenAndroid })(class extends android.view.View {
    writtenAndroidDraw() { }
});
const writtenSpreadSource = { name: "com.example.WrittenSpreadSource" };
writtenSpreadSource.name = "com.example.Renamed";
var WrittenSpread = NativeClass({ ...writtenSpreadSource })(class extends android.view.View {
    writtenSpreadDraw() { }
});
const pushedList = [OnClick];
pushedList.push(android.view.View.OnLongClickListener);
var PushedList = NativeClass({ name: "com.example.PushedList", android: { interfaces: pushedList } })(class extends android.view.View {
    pushedListDraw() { }
});
const splicedList = [OnClick];
splicedList.splice(0, 1);
var SplicedList = NativeClass({ name: "com.example.SplicedList", android: { interfaces: [...splicedList] } })(class extends android.view.View {
    splicedListDraw() { }
});
const indexedList = [OnClick];
indexedList[0] = android.view.View.OnLongClickListener;
class IndexedList extends android.view.View {
    static interfaces = indexedList;
    indexedListDraw() { }
}
NativeClass({ name: "com.example.IndexedList" })(IndexedList);
const listInOptions = { name: "com.example.ListInOptions", android: { interfaces: [OnClick] } };
listInOptions.android.interfaces.push(android.view.View.OnLongClickListener);
var ListInOptions = NativeClass(listInOptions)(class extends android.view.View {
    listInOptionsDraw() { }
});

// Prebuilt: the file only reads the constants.
const readOptions = { name: "com.example.ReadOptions", android: { interfaces: [OnClick] } };
console.log(readOptions.name, readOptions.android.interfaces.length, readOptions.android.interfaces.indexOf(OnClick));
var ReadOptions = NativeClass(readOptions)(class extends android.view.View {
    readOptionsDraw() { }
});
const readList = [OnClick];
readList.forEach(function (type) { console.log(type); });
var ReadList = NativeClass({ name: "com.example.ReadList", android: { interfaces: [...readList] } })(class extends android.view.View {
    readListDraw() { }
});
