#import <Foundation/Foundation.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include "ed25519/src/ed25519.h"

int VapiVerifyArchive(int descriptor, const char *keyText, const char *signatureText) {
    struct stat attributes;
    if (fstat(descriptor, &attributes) != 0 || attributes.st_size <= 0 || attributes.st_size > 0xfffffffe) return 0;
    NSData *key = [[NSData alloc] initWithBase64EncodedString:[NSString stringWithUTF8String:keyText] options:0];
    NSData *signature = [[NSData alloc] initWithBase64EncodedString:[NSString stringWithUTF8String:signatureText] options:0];
    if (key.length != 32 || signature.length != 64) return 0;
    void *address = mmap(NULL, (size_t)attributes.st_size, PROT_READ, MAP_PRIVATE, descriptor, 0);
    if (address == MAP_FAILED) return 0;
    int valid = ed25519_verify(signature.bytes, address, (size_t)attributes.st_size, key.bytes);
    munmap(address, (size_t)attributes.st_size);
    return valid;
}
