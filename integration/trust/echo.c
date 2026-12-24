#include <unistd.h>

int main(void) {
    char byte;
    while (read(3, &byte, 1) == 1) {
        if (write(3, &byte, 1) != 1) return 1;
    }
    return 0;
}
