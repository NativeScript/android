#include "HeapGrowth.h"
#include "HeapGrowthPolicy.h"
#include "NapiTestSupport.h"

// Sizes cross in MB as doubles: exact up to 2^53 and readable in the specs.
static constexpr double kMB = 1024.0 * 1024.0;

static size_t MegabytesToBytes(double megabytes) {
  return megabytes > 0 ? static_cast<size_t>(megabytes * kMB) : 0;
}

// nextLimit(currentMb, footprintMb, availableMb, physicalMb, reserveFraction, ceilingMb)
static napi_value NextLimit(napi_env env, napi_callback_info info) {
  size_t argc = 6;
  napi_value args[6];
  NAPI_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  if (argc != 6) {
    napi_throw_type_error(env, NULL, "nextLimit takes six numbers");
    return NULL;
  }
  double values[6];
  for (size_t i = 0; i < 6; i++) {
    NAPI_CALL(env, napi_get_value_double(env, args[i], &values[i]));
  }

  size_t next = tns::heap_growth::NextHeapLimit({
      MegabytesToBytes(values[0]),
      MegabytesToBytes(values[1]),
      MegabytesToBytes(values[2]),
      MegabytesToBytes(values[3]),
      values[4],
      MegabytesToBytes(values[5]),
  });

  napi_value result = NULL;
  NAPI_CALL(env, napi_create_double(env, static_cast<double>(next) / kMB, &result));
  return result;
}

static napi_value SetMegabytes(napi_env env, napi_value object, const char* name, size_t bytes) {
  napi_value value = NULL;
  NAPI_CALL(env, napi_create_double(env, static_cast<double>(bytes) / kMB, &value));
  NAPI_CALL(env, napi_set_named_property(env, object, name, value));
  return object;
}

// The signals the near-heap-limit callback reads, read the same way; null when
// /proc/meminfo is unreadable from the app's process.
static napi_value ReadMemory(napi_env env, napi_callback_info info) {
  (void)info;
  tns::heap_growth::SystemMemory memory;
  if (!tns::heap_growth::ReadSystemMemory(memory)) {
    napi_value null = NULL;
    NAPI_CALL(env, napi_get_null(env, &null));
    return null;
  }
  napi_value result = NULL;
  NAPI_CALL(env, napi_create_object(env, &result));
  if (SetMegabytes(env, result, "totalMb", memory.total) == NULL ||
      SetMegabytes(env, result, "availableMb", memory.available) == NULL ||
      SetMegabytes(env, result, "residentMb", tns::heap_growth::ReadResidentBytes()) == NULL) {
    return NULL;
  }
  return result;
}

static napi_value InitHeapGrowthTestModule(napi_env env, napi_value exports) {
  napi_property_descriptor properties[] = {
      NAPI_METHOD("nextLimit", NextLimit),
      NAPI_METHOD("readMemory", ReadMemory),
  };
  NAPI_CALL(env, napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]),
                                        properties));
  return exports;
}

static napi_module sHeapGrowthTestModule = {
    NAPI_MODULE_VERSION, 0, __FILE__, InitHeapGrowthTestModule, "heapgrowthtestmodule", NULL, {0},
};

__attribute__((constructor)) static void RegisterHeapGrowthTestModule(void) {
  napi_module_register(&sHeapGrowthTestModule);
}
