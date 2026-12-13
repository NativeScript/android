#include "LeakProbe.h"

#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <chrono>
#include <cstring>
#include <deque>
#include <memory>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include "ArgConverter.h"
#include "JEnv.h"
#include "JsV8InspectorClient.h"
#include "JniLocalRef.h"
#include "ObjectManager.h"
#include "Runtime.h"
#include "RuntimeState.h"
#include "WrapperLifetime.h"
#include "v8-profiler.h"

using namespace v8;

namespace tns {

namespace {

constexpr uint32_t kNone = UINT32_MAX;

// --- The Java heap, from an HPROF dump --------------------------------------

// Big-endian reader over the mapped dump; any read past the end clears ok.
struct Reader {
  const uint8_t* p;
  const uint8_t* end;
  uint32_t idSize = 4;
  bool ok = true;

  bool Has(size_t n) {
    if (!ok || static_cast<size_t>(end - p) < n) {
      ok = false;
      return false;
    }
    return true;
  }
  uint64_t Read(size_t n) {
    if (!Has(n)) {
      return 0;
    }
    uint64_t value = 0;
    for (size_t i = 0; i < n; i++) {
      value = (value << 8) | p[i];
    }
    p += n;
    return value;
  }
  uint8_t U1() { return static_cast<uint8_t>(Read(1)); }
  uint16_t U2() { return static_cast<uint16_t>(Read(2)); }
  uint32_t U4() { return static_cast<uint32_t>(Read(4)); }
  uint64_t Id() { return Read(idSize); }
  void Skip(size_t n) {
    if (Has(n)) {
      p += n;
    }
  }
};

size_t TypeSize(uint8_t type, uint32_t idSize) {
  switch (type) {
    case 2:  // object
      return idSize;
    case 4:  // boolean
    case 8:  // byte
      return 1;
    case 5:  // char
    case 9:  // short
      return 2;
    case 6:   // float
    case 10:  // int
      return 4;
    case 7:   // double
    case 11:  // long
      return 8;
    default:
      return 0;
  }
}

struct JavaClass {
  uint64_t nameId = 0;
  uint64_t super = 0;
  uint32_t instanceSize = 0;
  // Instance fields this class declares: name string id, type.
  std::vector<std::pair<uint64_t, uint8_t>> fields;
  // Object-typed static fields: name string id, value.
  std::vector<std::pair<uint64_t, uint64_t>> statics;
};

struct JavaObject {
  uint64_t id;
  uint64_t classId;  // the instance's class, the array's class, or the class itself
  const uint8_t* data;  // into the mapped dump; null once it is unmapped
  uint32_t length;   // instance: bytes; object array: element count; primitive array: bytes
  uint8_t kind;      // 0 instance, 1 object array, 2 class, 3 primitive array
  uint8_t elementType = 0;  // primitive array: its HPROF basic type
};

const char* PrimitiveArrayName(uint8_t type) {
  switch (type) {
    case 4:
      return "boolean[]";
    case 5:
      return "char[]";
    case 6:
      return "float[]";
    case 7:
      return "double[]";
    case 8:
      return "byte[]";
    case 9:
      return "short[]";
    case 10:
      return "int[]";
    case 11:
      return "long[]";
    default:
      return "<array>[]";
  }
}

struct JavaHeap {
  uint32_t idSize = 4;
  std::unordered_map<uint64_t, std::string> strings;
  std::unordered_map<uint64_t, uint64_t> classNameIds;  // class id -> name string id
  std::unordered_map<uint64_t, JavaClass> classes;
  std::vector<JavaObject> objects;
  std::unordered_map<uint64_t, uint32_t> indexOf;
  std::vector<uint64_t> roots;

  // Edges by object index, built after the parse.
  std::vector<uint32_t> edgeStart;
  std::vector<uint32_t> edgeTo;
  std::vector<uint32_t> edgeLabel;
  std::vector<std::string> labels;
  std::unordered_map<std::string, uint32_t> labelIndex;

  const std::string& String(uint64_t id) const {
    static const std::string empty;
    auto it = strings.find(id);
    return it != strings.end() ? it->second : empty;
  }

  std::string ClassName(uint64_t classId) const {
    auto it = classNameIds.find(classId);
    return it != classNameIds.end() ? String(it->second) : std::string("<class>");
  }

  uint32_t Label(const std::string& label) {
    auto it = labelIndex.find(label);
    if (it != labelIndex.end()) {
      return it->second;
    }
    labels.push_back(label);
    return labelIndex.emplace(label, static_cast<uint32_t>(labels.size() - 1)).first->second;
  }

  uint32_t IndexOf(uint64_t id) const {
    auto it = indexOf.find(id);
    return it != indexOf.end() ? it->second : kNone;
  }

  std::string ObjectLabel(uint32_t index) const {
    const JavaObject& object = objects[index];
    if (object.kind == 2) {
      return "class " + ClassName(object.id);
    }
    if (object.kind == 3) {
      return PrimitiveArrayName(object.elementType);
    }
    return ClassName(object.classId);
  }

  // ART's layout: an 8-byte header, and a 4-byte length for arrays. A class
  // dump gives no size for the class object itself.
  uint32_t ShallowSize(uint32_t index) const {
    const JavaObject& object = objects[index];
    auto align = [](uint64_t bytes) { return static_cast<uint32_t>((bytes + 7) & ~uint64_t{7}); };
    switch (object.kind) {
      case 0: {
        auto it = classes.find(object.classId);
        return it != classes.end() && it->second.instanceSize != 0 ? it->second.instanceSize
                                                                   : align(8 + object.length);
      }
      case 1:
        return align(12 + static_cast<uint64_t>(object.length) * idSize);
      case 3:
        return align(12 + static_cast<uint64_t>(object.length));
      default:
        return 0;
    }
  }
};

// primitiveArrays: parses primitive arrays as objects with no edges.
bool ParseRecords(Reader& in, JavaHeap& heap, bool primitiveArrays, std::string& error) {
  while (in.ok && in.p < in.end) {
    uint8_t tag = in.U1();
    in.U4();  // time
    uint32_t length = in.U4();
    if (!in.Has(length)) {
      error = "truncated HPROF record";
      return false;
    }
    const uint8_t* recordEnd = in.p + length;
    if (tag == 0x01) {  // STRING
      uint64_t id = in.Id();
      if (!in.ok || in.p > recordEnd) {
        error = "malformed HPROF string record";
        return false;
      }
      heap.strings.emplace(id, std::string(reinterpret_cast<const char*>(in.p),
                                           recordEnd - in.p));
    } else if (tag == 0x02) {  // LOAD CLASS
      in.U4();
      uint64_t classId = in.Id();
      in.U4();
      heap.classNameIds[classId] = in.Id();
    } else if (tag == 0x0C || tag == 0x1C) {  // HEAP DUMP (SEGMENT)
      Reader sub{in.p, recordEnd, heap.idSize};
      while (sub.ok && sub.p < sub.end) {
        uint8_t subtag = sub.U1();
        switch (subtag) {
          case 0xFF:  // ROOT UNKNOWN
          case 0x05:  // STICKY CLASS
          case 0x07:  // MONITOR USED
          case 0x89:  // INTERNED STRING
          case 0x8A:  // FINALIZING
          case 0x8B:  // DEBUGGER
          case 0x8C:  // REFERENCE CLEANUP
          case 0x8D:  // VM INTERNAL
            heap.roots.push_back(sub.Id());
            break;
          case 0x90:  // UNREACHABLE: not a root
            sub.Id();
            break;
          case 0x01:  // JNI GLOBAL
            heap.roots.push_back(sub.Id());
            sub.Id();
            break;
          case 0x02:  // JNI LOCAL
          case 0x03:  // JAVA FRAME
          case 0x08:  // THREAD OBJECT
          case 0x8E:  // JNI MONITOR
            heap.roots.push_back(sub.Id());
            sub.U4();
            sub.U4();
            break;
          case 0x04:  // NATIVE STACK
          case 0x06:  // THREAD BLOCK
            heap.roots.push_back(sub.Id());
            sub.U4();
            break;
          case 0xFE:  // HEAP DUMP INFO
            sub.U4();
            sub.Id();
            break;
          case 0x20: {  // CLASS DUMP
            uint64_t classId = sub.Id();
            sub.U4();
            JavaClass& cls = heap.classes[classId];
            cls.super = sub.Id();
            sub.Skip(5 * heap.idSize);  // loader, signers, protection domain, 2 reserved
            cls.instanceSize = sub.U4();
            uint16_t constants = sub.U2();
            for (uint16_t i = 0; i < constants && sub.ok; i++) {
              sub.U2();
              sub.Skip(TypeSize(sub.U1(), heap.idSize));
            }
            uint16_t statics = sub.U2();
            for (uint16_t i = 0; i < statics && sub.ok; i++) {
              uint64_t name = sub.Id();
              uint8_t type = sub.U1();
              if (type == 2) {
                uint64_t value = sub.Id();
                if (value != 0) {
                  cls.statics.emplace_back(name, value);
                }
              } else {
                sub.Skip(TypeSize(type, heap.idSize));
              }
            }
            uint16_t fields = sub.U2();
            for (uint16_t i = 0; i < fields && sub.ok; i++) {
              uint64_t name = sub.Id();
              cls.fields.emplace_back(name, sub.U1());
            }
            heap.objects.push_back({classId, classId, nullptr, 0, 2});
            break;
          }
          case 0x21: {  // INSTANCE DUMP
            uint64_t id = sub.Id();
            sub.U4();
            uint64_t classId = sub.Id();
            uint32_t bytes = sub.U4();
            const uint8_t* data = sub.p;
            sub.Skip(bytes);
            heap.objects.push_back({id, classId, data, bytes, 0});
            break;
          }
          case 0x22: {  // OBJECT ARRAY DUMP
            uint64_t id = sub.Id();
            sub.U4();
            uint32_t count = sub.U4();
            uint64_t classId = sub.Id();
            const uint8_t* data = sub.p;
            sub.Skip(static_cast<size_t>(count) * heap.idSize);
            heap.objects.push_back({id, classId, data, count, 1});
            break;
          }
          case 0x23:     // PRIMITIVE ARRAY DUMP
          case 0xC3: {  // PRIMITIVE ARRAY NODATA
            uint64_t id = sub.Id();
            sub.U4();
            uint32_t count = sub.U4();
            uint8_t type = sub.U1();
            size_t bytes = static_cast<size_t>(count) * TypeSize(type, heap.idSize);
            if (subtag == 0x23) {
              sub.Skip(bytes);
            }
            if (primitiveArrays) {
              heap.objects.push_back(
                  {id, 0, nullptr, static_cast<uint32_t>(std::min<size_t>(bytes, UINT32_MAX)), 3,
                   type});
            }
            break;
          }
          default:
            char hex[3];
            snprintf(hex, sizeof(hex), "%02x", subtag);
            error = std::string("unknown HPROF heap dump subrecord 0x") + hex;
            return false;
        }
      }
      if (!sub.ok) {
        error = "truncated HPROF heap dump segment";
        return false;
      }
    }
    in.p = recordEnd;
  }
  if (!in.ok) {
    error = "truncated HPROF record";
  }
  return in.ok;
}

// The array LeakProbe.pinned holds, by class name.
uint64_t FindPinnedArray(const JavaHeap& heap) {
  for (const auto& [classId, cls] : heap.classes) {
    if (heap.ClassName(classId) != "com.tns.LeakProbe") {
      continue;
    }
    for (const auto& [name, value] : cls.statics) {
      if (heap.String(name) == "pinned") {
        return value;
      }
    }
  }
  return 0;
}

// References the analysis must not follow: what only the runtime or the probe
// holds, and what Java holds weakly.
bool SkippedField(const std::string& className, const std::string& field) {
  return (field == "referent" && className == "java.lang.ref.Reference") ||
         (field == "zombie" && className == "java.lang.ref.FinalizerReference") ||
         (field == "values" && className == "com.tns.ObjectTable$Leaf");
}

void BuildEdges(JavaHeap& heap, uint64_t pinnedArray) {
  heap.indexOf.reserve(heap.objects.size());
  for (uint32_t i = 0; i < heap.objects.size(); i++) {
    heap.indexOf.emplace(heap.objects[i].id, i);
  }
  uint32_t elementLabel = heap.Label("[]");
  heap.edgeStart.assign(heap.objects.size() + 1, 0);
  std::unordered_map<uint64_t, std::string> classNames;
  auto nameOf = [&](uint64_t classId) -> const std::string& {
    auto it = classNames.find(classId);
    if (it == classNames.end()) {
      it = classNames.emplace(classId, heap.ClassName(classId)).first;
    }
    return it->second;
  };
  for (uint32_t i = 0; i < heap.objects.size(); i++) {
    heap.edgeStart[i] = static_cast<uint32_t>(heap.edgeTo.size());
    const JavaObject& object = heap.objects[i];
    auto add = [&](uint64_t target, uint32_t label) {
      uint32_t to = heap.IndexOf(target);
      if (to != kNone) {
        heap.edgeTo.push_back(to);
        heap.edgeLabel.push_back(label);
      }
    };
    if (object.kind == 1) {
      if (object.id == pinnedArray) {
        continue;
      }
      Reader elements{object.data, object.data + static_cast<size_t>(object.length) * heap.idSize,
                      heap.idSize};
      for (uint32_t e = 0; e < object.length; e++) {
        uint64_t target = elements.Id();
        if (target != 0) {
          add(target, elementLabel);
        }
      }
    } else if (object.kind == 2) {
      auto it = heap.classes.find(object.id);
      if (it == heap.classes.end()) {
        continue;
      }
      const std::string& className = nameOf(object.id);
      for (const auto& [name, value] : it->second.statics) {
        const std::string& field = heap.String(name);
        if (className == "com.tns.LeakProbe" && field == "pinned") {
          continue;
        }
        add(value, heap.Label(className + "." + field));
      }
    } else {
      Reader fields{object.data, object.data + object.length, heap.idSize};
      for (uint64_t classId = object.classId; classId != 0 && fields.ok;) {
        auto it = heap.classes.find(classId);
        if (it == heap.classes.end()) {
          break;
        }
        const std::string& className = nameOf(classId);
        for (const auto& [name, type] : it->second.fields) {
          if (type != 2) {
            fields.Skip(TypeSize(type, heap.idSize));
            continue;
          }
          uint64_t target = fields.Id();
          if (target == 0) {
            continue;
          }
          const std::string& field = heap.String(name);
          if (!SkippedField(className, field)) {
            add(target, heap.Label(className + "." + field));
          }
        }
        classId = it->second.super;
      }
    }
  }
  heap.edgeStart[heap.objects.size()] = static_cast<uint32_t>(heap.edgeTo.size());
}

// Maps an HPROF dump read-only for the parse; the parsed objects point into it.
struct MappedFile {
  void* data = MAP_FAILED;
  size_t size = 0;
  ~MappedFile() {
    if (data != MAP_FAILED) {
      munmap(data, size);
    }
  }
  bool Open(const std::string& path) {
    int fd = open(path.c_str(), O_RDONLY | O_CLOEXEC);
    if (fd < 0) {
      return false;
    }
    struct stat st;
    if (fstat(fd, &st) == 0 && st.st_size > 0) {
      size = static_cast<size_t>(st.st_size);
      data = mmap(nullptr, size, PROT_READ, MAP_PRIVATE, fd, 0);
    }
    close(fd);
    return data != MAP_FAILED;
  }
};

bool ParseHprof(const MappedFile& file, JavaHeap& heap, bool primitiveArrays, std::string& error) {
  auto begin = static_cast<const uint8_t*>(file.data);
  Reader in{begin, begin + file.size};
  const uint8_t* nul = static_cast<const uint8_t*>(memchr(begin, 0, std::min<size_t>(file.size, 64)));
  if (nul == nullptr) {
    error = "not an HPROF file";
    return false;
  }
  in.p = nul + 1;
  heap.idSize = in.U4();
  in.idSize = heap.idSize;
  in.Read(8);  // timestamp
  if (!in.ok || (heap.idSize != 4 && heap.idSize != 8)) {
    error = "unsupported HPROF header";
    return false;
  }
  return ParseRecords(in, heap, primitiveArrays, error);
}

struct ProbeMethods {
  jclass clazz = nullptr;
  jmethodID collectGarbage = nullptr;
  jmethodID dump = nullptr;
};

// Null methods in a runtime without com.tns.LeakProbe.
const ProbeMethods& Methods() {
  static const ProbeMethods methods = [] {
    JEnv env;
    JNIEnv* raw = env;
    ProbeMethods found;
    found.clazz = env.FindClass("com/tns/LeakProbe");
    if (found.clazz != nullptr) {
      found.collectGarbage = raw->GetStaticMethodID(found.clazz, "collectGarbage", "()V");
      found.dump = raw->GetStaticMethodID(found.clazz, "dump",
                                          "([Ljava/lang/Object;)Ljava/lang/String;");
    }
    raw->ExceptionClear();
    return found;
  }();
  return methods;
}

// V8 collects, then the runtime settles the wrappers that died: a wrapper a
// snapshot's own collection finds dead would still read as holding its Java
// object.
void Settle(Isolate* isolate, ObjectManager* objectManager) {
  isolate->LowMemoryNotification();
  objectManager->FlushFinalizedBatchIfPending();
}

// Before the dump: objects only weak entries hold would otherwise read as held.
bool CollectJavaGarbage(std::string& error) {
  const ProbeMethods& methods = Methods();
  if (methods.collectGarbage == nullptr || methods.dump == nullptr) {
    error = "this runtime has no com.tns.LeakProbe";
    return false;
  }
  JEnv env;
  JNIEnv* raw = env;
  raw->CallStaticVoidMethod(methods.clazz, methods.collectGarbage);
  if (raw->ExceptionCheck()) {
    raw->ExceptionClear();
    error = "the Java collection failed";
    return false;
  }
  return true;
}

struct JavaDump {
  JavaHeap heap;
  // Per entry, its Java object's index in heap, or kNone.
  std::vector<uint32_t> javaOf;
  size_t bytes = 0;
};

// The Java heap, with the entries' objects pinned in order: dumped, parsed
// with its edges built, and the dump deleted. CollectJavaGarbage succeeded.
bool DumpJavaHeap(ObjectManager* objectManager,
                  const std::vector<ObjectManager::LeakProbeEntry>& entries, bool primitiveArrays,
                  JavaDump& dump, std::string& error) {
  const ProbeMethods& methods = Methods();
  JEnv env;
  JNIEnv* raw = env;
  JniLocalRef objects(objectManager->LeakProbeObjects(entries));
  if (objects.IsNull()) {
    error = "out of memory";
    return false;
  }
  JniLocalRef pathRef(
      raw->CallStaticObjectMethod(methods.clazz, methods.dump, (jobjectArray) objects));
  if (raw->ExceptionCheck()) {
    raw->ExceptionClear();
    error = "the Java heap dump failed";
    return false;
  }
  if (pathRef.IsNull()) {
    error = "the Java heap dump failed; see the log";
    return false;
  }
  std::string path = ArgConverter::jstringToString((jstring) pathRef);
  struct RemoveFile {
    std::string path;
    ~RemoveFile() { unlink(path.c_str()); }
  } removeFile{path};

  MappedFile file;
  if (!file.Open(path)) {
    error = "could not read the Java heap dump";
    return false;
  }
  JavaHeap& java = dump.heap;
  if (!ParseHprof(file, java, primitiveArrays, error)) {
    return false;
  }
  uint64_t pinnedArray = FindPinnedArray(java);
  BuildEdges(java, pinnedArray);

  // The pinned array's elements, in the entries' order.
  dump.javaOf.assign(entries.size(), kNone);
  uint32_t pinnedIndex = java.IndexOf(pinnedArray);
  if (pinnedIndex == kNone) {
    error = "the heap dump has no LeakProbe.pinned array";
    return false;
  }
  const JavaObject& pinned = java.objects[pinnedIndex];
  Reader elements{pinned.data, pinned.data + static_cast<size_t>(pinned.length) * java.idSize,
                  java.idSize};
  for (uint32_t i = 0; i < pinned.length && i < entries.size(); i++) {
    uint64_t id = elements.Id();
    dump.javaOf[i] = id != 0 ? java.IndexOf(id) : kNone;
  }
  for (JavaObject& object : java.objects) {
    object.data = nullptr;
  }
  dump.bytes = file.size;
  return true;
}

// The Java objects a single Java collector would keep: those its GC roots
// reach, minus what BuildEdges does not follow (the runtime's object table,
// the probe's pinned array, Reference referents).
std::vector<uint8_t> ReachFromJavaRoots(const JavaHeap& java) {
  std::vector<uint8_t> reached(java.objects.size(), 0);
  std::vector<uint32_t> stack;
  for (uint64_t root : java.roots) {
    uint32_t index = java.IndexOf(root);
    if (index != kNone && !reached[index]) {
      reached[index] = 1;
      stack.push_back(index);
    }
  }
  while (!stack.empty()) {
    uint32_t index = stack.back();
    stack.pop_back();
    for (uint32_t e = java.edgeStart[index]; e < java.edgeStart[index + 1]; e++) {
      uint32_t to = java.edgeTo[e];
      if (!reached[to]) {
        reached[to] = 1;
        stack.push_back(to);
      }
    }
  }
  return reached;
}

// --- The joined graph -------------------------------------------------------

std::string ToUtf8(Isolate* isolate, Local<Value> value) {
  if (value.IsEmpty()) {
    return std::string();
  }
  if (value->IsString()) {
    return ArgConverter::ConvertToString(value.As<v8::String>());
  }
  if (value->IsNumber()) {
    return "[" + std::to_string(static_cast<int64_t>(value.As<Number>()->Value())) + "]";
  }
  return std::string();
}

// V8 gives a WeakMap value two edges with the same name, one from its key and
// one from the map's table ("<n> / part of key (...) -> value (...) pair in
// WeakMap (table @<id>)"). Only the key keeps the value alive, so the table's
// is not followed.
constexpr char kEphemeronEdgePrefix[] = "/ part of key (";
constexpr char kEphemeronTableMarker[] = "(table @";

bool IsEphemeronEdge(const HeapGraphEdge* edge, std::string* name) {
  if (edge->GetType() != HeapGraphEdge::kInternal) {
    return false;
  }
  // GetName makes a handle per call, and the walks call it once per internal edge.
  HandleScope handles(Isolate::GetCurrent());
  Local<Value> value = edge->GetName();
  if (value.IsEmpty() || !value->IsString()) {
    return false;
  }
  *name = ArgConverter::ConvertToString(value.As<v8::String>());
  return name->find(kEphemeronEdgePrefix) != std::string::npos;
}

bool IsEphemeronTableEdge(const HeapGraphNode* from, const HeapGraphEdge* edge) {
  std::string name;
  if (!IsEphemeronEdge(edge, &name)) {
    return false;
  }
  size_t marker = name.rfind(kEphemeronTableMarker);
  if (marker == std::string::npos) {
    return false;
  }
  return strtoull(name.c_str() + marker + sizeof(kEphemeronTableMarker) - 1, nullptr, 10) ==
         from->GetId();
}

// One followed edge: a JS edge, a Java field or element (label index), or a
// cross-heap edge of the runtime (neither).
struct EdgeRef {
  const HeapGraphEdge* js = nullptr;
  uint32_t javaLabel = kNone;
};

struct Graph {
  Isolate* isolate;
  const HeapSnapshot* snapshot;
  JavaHeap& java;
  uint32_t jsCount = 0;
  std::unordered_map<const HeapGraphNode*, uint32_t> jsIndex;
  std::vector<const HeapGraphNode*> jsNodes;
  // "(Global handles)": its edges to runtimeHandleTargets are the runtime's handles
  // to canary records and resurrected wrappers, not real roots.
  uint32_t globalHandles = kNone;
  std::unordered_set<uint32_t> runtimeHandleTargets;
  // Cross-heap edges.
  std::unordered_map<uint32_t, std::vector<uint32_t>> wrapperToJava;
  std::unordered_map<uint32_t, std::vector<uint32_t>> javaToJs;

  uint32_t JavaNode(uint32_t index) const { return jsCount + index; }
  bool IsJava(uint32_t node) const { return node >= jsCount; }

  // Calls visit(target, labelText) for each followed edge of node.
  template <typename F>
  void ForEachEdge(uint32_t node, bool fromRoots, F&& visit) const {
    if (!IsJava(node)) {
      const HeapGraphNode* js = jsNodes[node];
      for (int i = 0; i < js->GetChildrenCount(); i++) {
        const HeapGraphEdge* edge = js->GetChild(i);
        if (edge->GetType() == HeapGraphEdge::kWeak || edge->GetType() == HeapGraphEdge::kShortcut) {
          continue;
        }
        auto it = jsIndex.find(edge->GetToNode());
        if (it == jsIndex.end()) {
          continue;
        }
        if (fromRoots && node == globalHandles && runtimeHandleTargets.count(it->second) != 0) {
          continue;
        }
        if (IsEphemeronTableEdge(js, edge)) {
          continue;
        }
        visit(it->second, EdgeRef{edge, kNone});
      }
      auto cross = wrapperToJava.find(node);
      if (cross != wrapperToJava.end()) {
        for (uint32_t target : cross->second) {
          visit(target, EdgeRef{});
        }
      }
      return;
    }
    uint32_t index = node - jsCount;
    for (uint32_t e = java.edgeStart[index]; e < java.edgeStart[index + 1]; e++) {
      visit(JavaNode(java.edgeTo[e]), EdgeRef{nullptr, java.edgeLabel[e]});
    }
    auto cross = javaToJs.find(node);
    if (cross != javaToJs.end()) {
      for (uint32_t target : cross->second) {
        visit(target, EdgeRef{});
      }
    }
  }

  std::string NodeLabel(uint32_t node) const {
    if (IsJava(node)) {
      return java.ObjectLabel(node - jsCount);
    }
    std::string name = ToUtf8(isolate, jsNodes[node]->GetName());
    // V8 names some nodes with their snapshot id ("system / Context / scope @123").
    size_t at = name.rfind(" @");
    if (at != std::string::npos &&
        name.find_first_not_of("0123456789", at + 2) == std::string::npos) {
      name.resize(at);
    }
    return "JS " + (name.empty() ? std::string("(anonymous)") : name);
  }

  std::string EdgeLabel(uint32_t from, const EdgeRef& edge) const {
    if (edge.js != nullptr) {
      std::string name;
      if (IsEphemeronEdge(edge.js, &name)) {
        return "WeakMap value";
      }
      return ToUtf8(isolate, edge.js->GetName());
    }
    if (edge.javaLabel != kNone) {
      return java.labels[edge.javaLabel];
    }
    return IsJava(from) ? "ns:kept" : "ns:wrapper";
  }
};

std::vector<uint8_t> Reach(const Graph& graph, uint32_t jsRoot,
                           const std::vector<uint32_t>& javaRoots) {
  std::vector<uint8_t> reached(graph.jsCount + graph.java.objects.size(), 0);
  std::deque<uint32_t> queue;
  auto push = [&](uint32_t node) {
    if (!reached[node]) {
      reached[node] = 1;
      queue.push_back(node);
    }
  };
  push(jsRoot);
  for (uint32_t root : javaRoots) {
    push(root);
  }
  while (!queue.empty()) {
    uint32_t node = queue.front();
    queue.pop_front();
    graph.ForEachEdge(node, true, [&](uint32_t target, const EdgeRef&) { push(target); });
  }
  return reached;
}

// A shortest path from `from` to `to` through unreached nodes, closed by the
// runtime's edge from `to` (a wrapper) back to `from` (its Java object), as
// alternating node and edge labels; empty when there is none, or none within the
// limit, which sets *limited.
std::vector<uint32_t> FindCycle(const Graph& graph, const std::vector<uint8_t>& reached,
                                uint32_t from, uint32_t to, std::vector<std::string>* path,
                                std::vector<std::string>* nodeLabels, bool* limited) {
  constexpr size_t kVisitLimit = 2'000'000;
  std::unordered_map<uint32_t, std::pair<uint32_t, EdgeRef>> parent;
  std::deque<uint32_t> queue;
  queue.push_back(from);
  parent.emplace(from, std::make_pair(kNone, EdgeRef{}));
  bool found = false;
  while (!queue.empty() && !found && parent.size() < kVisitLimit) {
    uint32_t node = queue.front();
    queue.pop_front();
    graph.ForEachEdge(node, false, [&](uint32_t target, const EdgeRef& edge) {
      if (found || reached[target] || !parent.emplace(target, std::make_pair(node, edge)).second) {
        return;
      }
      if (target == to) {
        found = true;
        return;
      }
      queue.push_back(target);
    });
  }
  if (!found) {
    if (!queue.empty()) {
      *limited = true;
    }
    return {};
  }
  std::vector<std::pair<uint32_t, EdgeRef>> steps;  // node, edge out of it
  steps.emplace_back(to, EdgeRef{});
  for (uint32_t node = to; node != from;) {
    auto [previous, edge] = parent.at(node);
    steps.emplace_back(previous, edge);
    node = previous;
  }
  std::reverse(steps.begin(), steps.end());
  std::vector<uint32_t> nodes;
  for (const auto& [node, edge] : steps) {
    nodes.push_back(node);
    nodeLabels->push_back(graph.NodeLabel(node));
    path->push_back(graph.NodeLabel(node));
    path->push_back("--" + graph.EdgeLabel(node, edge) + "-->");
  }
  path->push_back(graph.NodeLabel(from));
  return nodes;
}

// The cycle's node labels from its lexicographically smallest rotation, so the
// same shape reads the same whichever member the search started from.
std::string Signature(const std::vector<std::string>& labels) {
  auto rotation = [&](size_t start) {
    std::string text;
    for (size_t i = 0; i < labels.size(); i++) {
      text += labels[(start + i) % labels.size()];
      text += " -> ";
    }
    return text;
  };
  std::string bestText = rotation(0);
  for (size_t i = 1; i < labels.size(); i++) {
    std::string text = rotation(i);
    if (text < bestText) {
      bestText = std::move(text);
    }
  }
  return bestText + "(back)";
}

void Set(Isolate* isolate, Local<Context> context, Local<Object> target, const char* name,
         Local<Value> value) {
  (void) target->CreateDataProperty(context, ArgConverter::ConvertToV8String(isolate, name), value);
}

Local<Array> ToArray(Isolate* isolate, Local<Context> context,
                     const std::vector<std::string>& items) {
  Local<Array> array = Array::New(isolate, static_cast<int>(items.size()));
  for (uint32_t i = 0; i < items.size(); i++) {
    (void) array->CreateDataProperty(context, i, ArgConverter::ConvertToV8String(isolate, items[i]));
  }
  return array;
}

// --- The embedder graph -----------------------------------------------------

// Java heap reachable from the wrapped objects, kept from prepareHeapSnapshot()
// for the next heap snapshot. Plain data: no V8 handle, no snapshot id.
struct PreparedHeap {
  // Nodes, the wrapped objects first.
  std::vector<uint32_t> name;  // into names
  std::vector<uint32_t> size;
  std::vector<uint8_t> root;  // IsRootNode
  std::vector<int> id;  // the runtime's id of a wrapped object, or -1
  std::vector<uint32_t> edgeStart;
  std::vector<uint32_t> edgeTo;
  std::vector<uint32_t> edgeLabel;  // into labels
  std::vector<std::string> names;   // "Java <class>"
  std::vector<std::string> labels;  // as findLeakCycles names Java edges
  std::unordered_map<int, uint32_t> nodeOfId;
  // Nodes Java's GC roots reach, and the fewest of them marked root that let
  // the snapshot reach all of them through its own edges.
  size_t rooted = 0;
  size_t roots = 0;
};

constexpr uint32_t kMaxPreparedDepth = 8;
constexpr uint32_t kMaxPreparedObjects = 200'000;

std::unique_ptr<PreparedHeap> Prepare(JavaDump& dump,
                                      const std::vector<ObjectManager::LeakProbeEntry>& entries) {
  const JavaHeap& java = dump.heap;
  std::vector<uint8_t> rooted = ReachFromJavaRoots(java);
  auto prepared = std::make_unique<PreparedHeap>();
  std::unordered_map<uint32_t, uint32_t> nodeOf;  // java index -> node
  std::vector<uint32_t> javaIndex;
  std::vector<uint32_t> depth;
  std::unordered_map<std::string, uint32_t> nameIndex;
  auto add = [&](uint32_t index, uint32_t atDepth) -> uint32_t {
    auto [it, added] = nodeOf.emplace(index, static_cast<uint32_t>(javaIndex.size()));
    if (!added) {
      return it->second;
    }
    javaIndex.push_back(index);
    depth.push_back(atDepth);
    std::string name = "Java " + java.ObjectLabel(index);
    auto named = nameIndex.emplace(std::move(name), static_cast<uint32_t>(prepared->names.size()));
    if (named.second) {
      prepared->names.push_back(named.first->first);
    }
    prepared->name.push_back(named.first->second);
    prepared->size.push_back(java.ShallowSize(index));
    prepared->root.push_back(0);
    prepared->rooted += rooted[index];
    prepared->id.push_back(-1);
    return it->second;
  };
  for (size_t i = 0; i < entries.size() && javaIndex.size() < kMaxPreparedObjects; i++) {
    if (dump.javaOf[i] != kNone) {
      uint32_t node = add(dump.javaOf[i], 0);
      prepared->id[node] = entries[i].id;
      prepared->nodeOfId.emplace(entries[i].id, node);
    }
  }
  // Breadth first, so the limits cut the farthest objects.
  for (uint32_t node = 0; node < javaIndex.size(); node++) {
    if (depth[node] == kMaxPreparedDepth) {
      continue;
    }
    uint32_t index = javaIndex[node];
    for (uint32_t e = java.edgeStart[index];
         e < java.edgeStart[index + 1] && javaIndex.size() < kMaxPreparedObjects; e++) {
      add(java.edgeTo[e], depth[node] + 1);
    }
  }
  prepared->edgeStart.reserve(javaIndex.size() + 1);
  for (uint32_t node = 0; node < javaIndex.size(); node++) {
    prepared->edgeStart.push_back(static_cast<uint32_t>(prepared->edgeTo.size()));
    uint32_t index = javaIndex[node];
    for (uint32_t e = java.edgeStart[index]; e < java.edgeStart[index + 1]; e++) {
      auto target = nodeOf.find(java.edgeTo[e]);
      if (target != nodeOf.end()) {
        prepared->edgeTo.push_back(target->second);
        prepared->edgeLabel.push_back(java.edgeLabel[e]);
      }
    }
  }
  prepared->edgeStart.push_back(static_cast<uint32_t>(prepared->edgeTo.size()));

  // Roots: the wrapped objects Java's roots keep, then, nearest them first,
  // each node Java's roots keep that no root yet reaches through the subset's
  // edges. V8 types roots synthetic, which DevTools does not group by class,
  // so the rest are left to be reached through those edges; each wrapped one
  // a root keeps its retained size to itself.
  std::vector<uint32_t> stack;
  std::vector<uint8_t> shown(javaIndex.size(), 0);
  auto show = [&](uint32_t from) {
    stack.push_back(from);
    shown[from] = 1;
    while (!stack.empty()) {
      uint32_t node = stack.back();
      stack.pop_back();
      for (uint32_t e = prepared->edgeStart[node]; e < prepared->edgeStart[node + 1]; e++) {
        uint32_t to = prepared->edgeTo[e];
        if (!shown[to]) {
          shown[to] = 1;
          stack.push_back(to);
        }
      }
    }
  };
  for (uint32_t node = 0; node < javaIndex.size(); node++) {
    if (rooted[javaIndex[node]] && (prepared->id[node] != -1 || !shown[node])) {
      prepared->root[node] = 1;
      show(node);
    }
  }
  for (uint8_t root : prepared->root) {
    prepared->roots += root;
  }
  prepared->labels = std::move(dump.heap.labels);
  return prepared;
}

// Per runtime; touched only under the isolate's Locker.
struct ProbeState {
  // Consumed by the next snapshot's embedder graph, unless past deadline.
  std::shared_ptr<const PreparedHeap> armed;
  std::chrono::steady_clock::time_point deadline;
  // Moves on every arm and disarm, so a timeout only disarms its own arming.
  uint64_t generation = 0;
  // findLeakCycles' own snapshot: no embedder graph, and the arming is kept.
  bool suppressed = false;

  void Disarm() {
    armed.reset();
    generation++;
  }
};

struct SuppressEmbedderGraph {
  ProbeState* state;
  explicit SuppressEmbedderGraph(Isolate* isolate)
      : state(RuntimeState::For<ProbeState>(isolate)) {
    if (state != nullptr) {
      state->suppressed = true;
    }
  }
  ~SuppressEmbedderGraph() {
    if (state != nullptr) {
      state->suppressed = false;
    }
  }
};

// Outlives the callback: V8 reads node names, and copies edge names, after it
// returns, until it frees the graph and with it the nodes holding this.
struct GraphStrings {
  std::shared_ptr<const PreparedHeap> prepared;
  std::deque<std::string> names;
};

class JavaObjectNode final : public EmbedderGraph::Node {
 public:
  JavaObjectNode(std::shared_ptr<const GraphStrings> strings, const char* name, size_t size,
                 const void* address, bool root)
      : strings_(std::move(strings)), name_(name), size_(size), address_(address), root_(root) {}
  const char* Name() override { return name_; }
  size_t SizeInBytes() override { return size_; }
  const void* GetAddress() override { return address_; }
  bool IsRootNode() override { return root_; }

 private:
  std::shared_ptr<const GraphStrings> strings_;
  const char* name_;
  size_t size_;
  const void* address_;
  bool root_;
};

// Stable across snapshots as the runtime's ids are never reused. Never a V8
// heap object's address, which is 4-aligned; never null.
const void* AddressOfId(int id) {
  return reinterpret_cast<const void*>((static_cast<uintptr_t>(static_cast<uint32_t>(id)) << 2) | 2);
}

// Class.getName() through raw JNI: it cannot call into the runtime, and a
// failure must not throw. Nothing is called while an exception is pending.
std::string DottedClassName(JNIEnv* env, jclass clazz) {
  static jmethodID getName = [env] {
    jclass classClass = env->FindClass("java/lang/Class");
    jmethodID method =
        classClass != nullptr ? env->GetMethodID(classClass, "getName", "()Ljava/lang/String;")
                              : nullptr;
    if (env->ExceptionCheck()) {
      env->ExceptionClear();
    }
    if (classClass != nullptr) {
      env->DeleteLocalRef(classClass);
    }
    return method;
  }();
  if (clazz == nullptr || getName == nullptr || env->ExceptionCheck()) {
    return "<unknown>";
  }
  auto name = static_cast<jstring>(env->CallObjectMethod(clazz, getName));
  if (env->ExceptionCheck()) {
    env->ExceptionClear();
    return "<unknown>";
  }
  std::string result = "<unknown>";
  if (name != nullptr) {
    if (const char* chars = env->GetStringUTFChars(name, nullptr)) {
      result = chars;
      env->ReleaseStringUTFChars(name, chars);
    }
    env->DeleteLocalRef(name);
  }
  return result;
}

// Runs inside the snapshot, under DisallowGarbageCollection: no JS, nothing
// allocated on the V8 heap, no JNI call that can reach the runtime, and no
// C++ exception may leave it.
void BuildGraph(Isolate* isolate, EmbedderGraph* graph) {
  Runtime* runtime = Runtime::TryGetRuntime(isolate);
  ProbeState* state = runtime != nullptr ? RuntimeState::For<ProbeState>(runtime) : nullptr;
  ObjectManager* objectManager = runtime != nullptr ? runtime->GetObjectManager() : nullptr;
  if (state == nullptr || state->suppressed || objectManager == nullptr) {
    return;
  }
  auto strings = std::make_shared<GraphStrings>();
  if (state->armed != nullptr && std::chrono::steady_clock::now() < state->deadline) {
    strings->prepared = state->armed;
  }
  if (state->armed != nullptr) {
    state->Disarm();
  }
  const PreparedHeap* prepared = strings->prepared.get();

  std::vector<ObjectManager::LeakProbeEntry> entries = objectManager->GetLeakProbeEntries(false);
  JEnv env;
  JNIEnv* raw = env;
  std::unordered_map<jclass, const char*> classNames;
  auto nameOf = [&](jclass clazz) {
    auto it = classNames.find(clazz);
    if (it == classNames.end()) {
      strings->names.push_back("Java " + DottedClassName(raw, clazz));
      it = classNames.emplace(clazz, strings->names.back().c_str()).first;
    }
    return it->second;
  };

  std::vector<EmbedderGraph::Node*> preparedNodes;
  if (prepared != nullptr) {
    preparedNodes.reserve(prepared->name.size());
    for (size_t node = 0; node < prepared->name.size(); node++) {
      int id = prepared->id[node];
      preparedNodes.push_back(graph->AddNode(std::make_unique<JavaObjectNode>(
          strings, prepared->names[prepared->name[node]].c_str(), prepared->size[node],
          id != -1 ? AddressOfId(id) : nullptr, prepared->root[node] != 0)));
    }
  }

  for (const ObjectManager::LeakProbeEntry& entry : entries) {
    EmbedderGraph::Node* java = nullptr;
    if (prepared != nullptr) {
      auto it = prepared->nodeOfId.find(entry.id);
      if (it != prepared->nodeOfId.end()) {
        java = preparedNodes[it->second];
      }
    }
    if (java == nullptr) {
      java = graph->AddNode(std::make_unique<JavaObjectNode>(strings, nameOf(entry.clazz), 0,
                                                             AddressOfId(entry.id), false));
    }
    if (!entry.wrapper.IsEmpty()) {
      EmbedderGraph::Node* wrapper = graph->V8Node(entry.wrapper.As<Value>());
      if (entry.wrapperHoldsJava) {
        graph->AddEdge(wrapper, java, "ns:retain");
      }
      if (entry.javaKeepsWrapper) {
        graph->AddEdge(java, wrapper, "ns:kept");
      }
    }
    for (size_t i = 0; i < entry.recordValues.size(); i++) {
      graph->AddEdge(java, graph->V8Node(entry.recordValues[i]), entry.recordLabels[i]);
    }
  }

  if (prepared != nullptr) {
    for (size_t node = 0; node < preparedNodes.size(); node++) {
      for (uint32_t e = prepared->edgeStart[node]; e < prepared->edgeStart[node + 1]; e++) {
        graph->AddEdge(preparedNodes[node], preparedNodes[prepared->edgeTo[e]],
                       prepared->labels[prepared->edgeLabel[e]].c_str());
      }
    }
  }
}

void BuildEmbedderGraph(Isolate* isolate, EmbedderGraph* graph, void*) {
  try {
    BuildGraph(isolate, graph);
  } catch (...) {
  }
}

}  // namespace

MaybeLocal<Object> LeakProbe::FindLeakCycles(Isolate* isolate) {
  auto started = std::chrono::steady_clock::now();
  EscapableHandleScope scope(isolate);
  Local<Context> context = isolate->GetCurrentContext();
  ObjectManager* objectManager = Runtime::GetObjectManager(isolate);
  auto fail = [&](const std::string& message) -> MaybeLocal<Object> {
    isolate->ThrowException(Exception::Error(ArgConverter::ConvertToV8String(
        isolate, "findLeakCycles: " + message)));
    return MaybeLocal<Object>();
  };

  // Resurrection breaks these cycles: nothing to look for.
  if (GetWrapperLifetimeMode() != WrapperLifetimeMode::kCanary) {
    Local<Object> report = Object::New(isolate);
    Set(isolate, context, report, "mode",
        ArgConverter::ConvertToV8String(isolate, WrapperLifetimeModeName(GetWrapperLifetimeMode())));
    Set(isolate, context, report, "cycles", Array::New(isolate));
    Set(isolate, context, report, "leaked", Number::New(isolate, 0));
    Set(isolate, context, report, "leakedOutsideCycles", Number::New(isolate, 0));
    return scope.Escape(report);
  }

  // The snapshot first, before this call holds a handle to any wrapper or state:
  // a handle would root it.
  Settle(isolate, objectManager);
  HeapProfiler* profiler = isolate->GetHeapProfiler();
  // A snapshot leaves V8 tracking object moves, at a cost on every scavenge,
  // until its object ids are cleared. DevTools relies on those ids, and while it
  // records allocations on the map behind them, so they are kept while it is
  // connected.
  bool clearIds = profiler->GetSnapshotCount() == 0 && !JsV8InspectorClient::IsConnected();
  const HeapSnapshot* snapshot;
  {
    SuppressEmbedderGraph suppress(isolate);
    snapshot = profiler->TakeHeapSnapshot();
  }
  if (snapshot == nullptr) {
    return fail("could not take a heap snapshot");
  }
  struct DeleteSnapshot {
    HeapProfiler* profiler;
    const HeapSnapshot* snapshot;
    bool clearIds;
    ~DeleteSnapshot() {
      const_cast<HeapSnapshot*>(snapshot)->Delete();
      if (clearIds) {
        profiler->ClearObjectIds();
      }
    }
  } deleteSnapshot{profiler, snapshot, clearIds};

  std::vector<ObjectManager::LeakProbeEntry> entries = objectManager->GetLeakProbeEntries();

  std::string error;
  JavaDump dump;
  if (!CollectJavaGarbage(error) || !DumpJavaHeap(objectManager, entries, false, dump, error)) {
    return fail(error);
  }
  JavaHeap& java = dump.heap;
  const std::vector<uint32_t>& javaOf = dump.javaOf;

  Graph graph{isolate, snapshot, java};
  graph.jsCount = static_cast<uint32_t>(snapshot->GetNodesCount());
  graph.jsNodes.reserve(graph.jsCount);
  graph.jsIndex.reserve(graph.jsCount);
  for (uint32_t i = 0; i < graph.jsCount; i++) {
    const HeapGraphNode* node = snapshot->GetNode(static_cast<int>(i));
    graph.jsNodes.push_back(node);
    graph.jsIndex.emplace(node, i);
    if (graph.globalHandles == kNone && node->GetType() == HeapGraphNode::kSynthetic) {
      HandleScope handles(isolate);
      if (ToUtf8(isolate, node->GetName()) == "(Global handles)") {
        graph.globalHandles = i;
      }
    }
  }
  auto jsNodeOf = [&](Local<Value> value) -> uint32_t {
    if (value.IsEmpty() || !value->IsObject()) {
      return kNone;
    }
    const HeapGraphNode* node = snapshot->GetNodeById(profiler->GetObjectId(value));
    auto it = graph.jsIndex.find(node);
    return it != graph.jsIndex.end() ? it->second : kNone;
  };

  for (size_t i = 0; i < entries.size(); i++) {
    const auto& entry = entries[i];
    // The runtime's handles are never roots, even to what an object the probe's own
    // Java collection let go of kept: the next flush lets go of it too.
    std::vector<uint32_t> kept;
    for (Local<Value> value : entry.recordValues) {
      uint32_t node = jsNodeOf(value);
      if (node != kNone) {
        kept.push_back(node);
      }
    }
    uint32_t wrapperNode = entry.wrapper.IsEmpty() ? kNone : jsNodeOf(entry.wrapper);
    if (wrapperNode != kNone && entry.javaKeepsWrapper) {
      kept.push_back(wrapperNode);
    }
    graph.runtimeHandleTargets.insert(kept.begin(), kept.end());
    if (javaOf[i] == kNone) {
      continue;
    }
    uint32_t javaNode = graph.JavaNode(javaOf[i]);
    if (wrapperNode != kNone && entry.wrapperHoldsJava) {
      graph.wrapperToJava[wrapperNode].push_back(javaNode);
    }
    if (!kept.empty()) {
      auto& edges = graph.javaToJs[javaNode];
      edges.insert(edges.end(), kept.begin(), kept.end());
    }
  }

  std::vector<uint32_t> javaRoots;
  javaRoots.reserve(java.roots.size());
  for (uint64_t root : java.roots) {
    uint32_t index = java.IndexOf(root);
    if (index != kNone) {
      javaRoots.push_back(graph.JavaNode(index));
    }
  }
  auto rootIt = graph.jsIndex.find(snapshot->GetRoot());
  if (rootIt == graph.jsIndex.end()) {
    return fail("the heap snapshot has no root");
  }
  std::vector<uint8_t> reached = Reach(graph, rootIt->second, javaRoots);

  // The runtime keeps a Java object only through a live wrapper; one nothing
  // else reaches would be collected by a single collector. A canary record's
  // state alone keeps nothing: once its canary died, Java holds the object
  // weakly and collects it normally. Resurrection breaks these cycles, so only
  // canary mode reports them.
  std::unordered_map<uint32_t, size_t> entryOfJavaNode;
  std::vector<size_t> leaked;
  std::unordered_set<size_t> leakedSet;
  std::vector<uint32_t> wrapperOf(entries.size(), kNone);
  for (size_t i = 0; i < entries.size(); i++) {
    if (javaOf[i] == kNone) {
      continue;
    }
    uint32_t javaNode = graph.JavaNode(javaOf[i]);
    entryOfJavaNode.emplace(javaNode, i);
    if (!entries[i].wrapper.IsEmpty() && entries[i].wrapperHoldsJava) {
      wrapperOf[i] = jsNodeOf(entries[i].wrapper);
    }
    if (!reached[javaNode] && wrapperOf[i] != kNone) {
      leaked.push_back(i);
      leakedSet.insert(i);
    }
  }

  // Each search can visit most of both heaps; past this many, leaked objects are
  // counted but not explained.
  constexpr uint32_t kMaxCycleSearches = 256;
  uint32_t searches = 0;
  bool truncated = false;
  Local<Array> cycles = Array::New(isolate);
  std::unordered_set<size_t> covered;
  uint32_t cycleCount = 0;
  for (size_t i : leaked) {
    if (covered.count(i) != 0) {
      continue;
    }
    if (searches++ == kMaxCycleSearches) {
      truncated = true;
      break;
    }
    std::vector<std::string> pathLabels;
    std::vector<std::string> nodeLabels;
    bool limited = false;
    std::vector<uint32_t> nodes = FindCycle(graph, reached, graph.JavaNode(javaOf[i]),
                                            wrapperOf[i], &pathLabels, &nodeLabels, &limited);
    truncated = truncated || limited;
    if (nodes.empty()) {
      continue;
    }
    std::vector<std::string> members;
    for (uint32_t node : nodes) {
      auto it = entryOfJavaNode.find(node);
      if (it != entryOfJavaNode.end() && leakedSet.count(it->second) != 0) {
        covered.insert(it->second);
        members.push_back(entries[it->second].className);
      }
    }
    std::string signature = Signature(nodeLabels);
    Local<Object> cycle = Object::New(isolate);
    Set(isolate, context, cycle, "signature", ArgConverter::ConvertToV8String(isolate, signature));
    Set(isolate, context, cycle, "path", ToArray(isolate, context, pathLabels));
    Set(isolate, context, cycle, "members", ToArray(isolate, context, members));
    (void) cycles->CreateDataProperty(context, cycleCount++, cycle);
  }

  auto elapsed = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started);
  Local<Object> report = Object::New(isolate);
  Set(isolate, context, report, "mode",
      ArgConverter::ConvertToV8String(isolate, WrapperLifetimeModeName(GetWrapperLifetimeMode())));
  Set(isolate, context, report, "cycles", cycles);
  Set(isolate, context, report, "leaked", Number::New(isolate, static_cast<double>(leaked.size())));
  Set(isolate, context, report, "leakedOutsideCycles",
      Number::New(isolate, static_cast<double>(leaked.size() - covered.size())));
  Set(isolate, context, report, "truncated", v8::Boolean::New(isolate, truncated));
  Set(isolate, context, report, "probed", Number::New(isolate, static_cast<double>(entries.size())));
  Set(isolate, context, report, "jsNodes", Number::New(isolate, graph.jsCount));
  Set(isolate, context, report, "javaObjects",
      Number::New(isolate, static_cast<double>(java.objects.size())));
  Set(isolate, context, report, "dumpBytes", Number::New(isolate, static_cast<double>(dump.bytes)));
  Set(isolate, context, report, "durationMs", Number::New(isolate, elapsed.count()));
  return scope.Escape(report);
}

MaybeLocal<Object> LeakProbe::PrepareHeapSnapshot(Isolate* isolate, double timeoutMs) {
  auto started = std::chrono::steady_clock::now();
  EscapableHandleScope scope(isolate);
  Local<Context> context = isolate->GetCurrentContext();
  Runtime* runtime = Runtime::GetRuntime(isolate);
  ObjectManager* objectManager = runtime->GetObjectManager();
  auto fail = [&](const std::string& message) -> MaybeLocal<Object> {
    isolate->ThrowException(Exception::Error(ArgConverter::ConvertToV8String(
        isolate, "prepareHeapSnapshot: " + message)));
    return MaybeLocal<Object>();
  };
  ProbeState* state = RuntimeState::For<ProbeState>(runtime);
  if (state == nullptr) {
    return fail("the runtime is shutting down");
  }
  state->Disarm();

  Settle(isolate, objectManager);
  std::string error;
  if (!CollectJavaGarbage(error)) {
    return fail(error);
  }
  std::unique_ptr<PreparedHeap> prepared;
  size_t javaObjects = 0;
  size_t dumpBytes = 0;
  {
    HandleScope handles(isolate);
    std::vector<ObjectManager::LeakProbeEntry> entries = objectManager->GetLeakProbeEntries(false);
    JavaDump dump;
    if (!DumpJavaHeap(objectManager, entries, true, dump, error)) {
      return fail(error);
    }
    javaObjects = dump.heap.objects.size();
    dumpBytes = dump.bytes;
    prepared = Prepare(dump, entries);
  }
  size_t nodes = prepared->name.size();
  size_t wrapped = prepared->nodeOfId.size();
  size_t rooted = prepared->rooted;
  size_t roots = prepared->roots;

  // As setTimeout's: a longer delay would overflow the deadline.
  timeoutMs = std::min(timeoutMs, 2147483647.0);
  state->armed = std::move(prepared);
  state->deadline = std::chrono::steady_clock::now() +
                    std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                        std::chrono::duration<double, std::milli>(timeoutMs));
  uint64_t generation = ++state->generation;
  // Frees the arming at its deadline; the callback checks the deadline too, for
  // a runtime with no event loop or a task that runs late.
  if (auto eventLoop = runtime->GetEventLoop()) {
    int runtimeId = runtime->GetId();
    eventLoop->PostInternalDelayed(
        [runtimeId, generation]() {
          Runtime* current = Runtime::GetCurrentRuntime();
          if (current == nullptr || current->GetId() != runtimeId) {
            return;
          }
          v8::Locker locker(current->GetIsolate());
          ProbeState* state = RuntimeState::For<ProbeState>(current);
          if (state != nullptr && state->generation == generation) {
            state->Disarm();
          }
        },
        timeoutMs);
  }

  auto elapsed = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started);
  Local<Object> result = Object::New(isolate);
  Set(isolate, context, result, "armed", v8::True(isolate));
  Set(isolate, context, result, "javaNodes", Number::New(isolate, static_cast<double>(nodes)));
  Set(isolate, context, result, "wrapped", Number::New(isolate, static_cast<double>(wrapped)));
  Set(isolate, context, result, "rooted", Number::New(isolate, static_cast<double>(rooted)));
  Set(isolate, context, result, "roots", Number::New(isolate, static_cast<double>(roots)));
  Set(isolate, context, result, "javaObjects", Number::New(isolate, static_cast<double>(javaObjects)));
  Set(isolate, context, result, "dumpBytes", Number::New(isolate, static_cast<double>(dumpBytes)));
  Set(isolate, context, result, "durationMs", Number::New(isolate, elapsed.count()));
  return scope.Escape(result);
}

void LeakProbe::Attach(Isolate* isolate) {
  isolate->GetHeapProfiler()->AddBuildEmbedderGraphCallback(BuildEmbedderGraph, nullptr);
}

}  // namespace tns
