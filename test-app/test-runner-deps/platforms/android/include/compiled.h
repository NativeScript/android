#pragma once

#ifndef COMPILED_ANSWER
#error "native-libraries.json defines COMPILED_ANSWER"
#endif

typedef struct compiled_info {
  int answer;
#ifdef COMPILED_WITH_NAME
  const char *name;
#endif
  double root;
} compiled_info;

compiled_info compiled_describe(double cube);
const char *compiled_file(void);
int compiled_log(const char *message);
int compiled_twice(int value);
