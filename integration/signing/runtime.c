#include <stdio.h>

// Only the implementation changes between releases, not the entry point.
int pippi_probe_v1(const char *app_id) {
    return printf("%s runtime=%d\n", app_id, RELEASE) < 0;
}
