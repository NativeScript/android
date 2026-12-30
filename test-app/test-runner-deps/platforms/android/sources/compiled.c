#include <compiled.h>

#include <android/log.h>
#include <math.h>

#include "twice.h"

compiled_info compiled_describe(double cube) {
  compiled_info info = {.answer = COMPILED_ANSWER, .root = cbrt(cube)};
#ifdef COMPILED_WITH_NAME
  info.name = "compiled";
#endif
  return info;
}

const char *compiled_file(void) { return __FILE__; }

int compiled_log(const char *message) {
  return __android_log_write(ANDROID_LOG_INFO, "ns:native", message);
}

int compiled_twice(int value) { return twice(value); }
