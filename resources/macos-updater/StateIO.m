#import "StateIO.h"
#import <CommonCrypto/CommonDigest.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

extern int VapiVerifyArchive(int descriptor, const char *key, const char *signature);

void VapiRequire(BOOL condition) {
    if (!condition) @throw [NSException exceptionWithName:@"UnsafeUpdate" reason:@"Update refused" userInfo:nil];
}

NSString *VapiCanonical(NSString *filename) {
    VapiRequire([filename isKindOfClass:NSString.class] && filename.length > 0);
    char *resolved = realpath(filename.fileSystemRepresentation, NULL);
    VapiRequire(resolved != NULL);
    NSString *result = [NSFileManager.defaultManager stringWithFileSystemRepresentation:resolved length:strlen(resolved)];
    free(resolved);
    VapiRequire([result isEqual:filename]);
    return result;
}

static BOOL sameFile(struct stat before, struct stat after) {
    return S_ISREG(after.st_mode) && after.st_nlink == 1 && before.st_dev == after.st_dev &&
        before.st_ino == after.st_ino && before.st_size == after.st_size &&
        before.st_mtimespec.tv_sec == after.st_mtimespec.tv_sec && before.st_mtimespec.tv_nsec == after.st_mtimespec.tv_nsec &&
        before.st_ctimespec.tv_sec == after.st_ctimespec.tv_sec && before.st_ctimespec.tv_nsec == after.st_ctimespec.tv_nsec;
}

NSDictionary *VapiFile(NSString *filename) {
    VapiCanonical(filename);
    int descriptor = open(filename.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
    VapiRequire(descriptor >= 0);
    @try {
        struct stat before, after, named;
        VapiRequire(fstat(descriptor, &before) == 0 && sameFile(before, before) && before.st_size >= 0 && before.st_size <= 0xfffffffe);
        CC_SHA256_CTX context;
        CC_SHA256_Init(&context);
        unsigned char buffer[65536];
        off_t count = 0;
        ssize_t received;
        while ((received = read(descriptor, buffer, sizeof(buffer))) > 0) {
            count += received;
            VapiRequire(count <= before.st_size);
            CC_SHA256_Update(&context, buffer, (CC_LONG)received);
        }
        VapiRequire(received == 0 && count == before.st_size && fstat(descriptor, &after) == 0 && lstat(filename.fileSystemRepresentation, &named) == 0 && sameFile(before, after) && sameFile(before, named));
        unsigned char digest[CC_SHA256_DIGEST_LENGTH];
        CC_SHA256_Final(digest, &context);
        NSMutableString *hex = [NSMutableString string];
        for (NSUInteger index = 0; index < sizeof(digest); index++) [hex appendFormat:@"%02x", digest[index]];
        return @{@"size": @(count), @"sha256": hex};
    } @finally { close(descriptor); }
}

NSDictionary *VapiReadJSON(NSString *filename) {
    NSDictionary *before = VapiFile(filename);
    VapiRequire([before[@"size"] unsignedLongLongValue] <= 262144);
    NSData *data = [NSData dataWithContentsOfFile:filename];
    VapiRequire([before isEqual:VapiFile(filename)]);
    NSDictionary *value = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
    VapiRequire([value isKindOfClass:NSDictionary.class]);
    return value;
}

void VapiWriteJSON(NSString *directory, NSString *name, NSDictionary *value) {
    VapiCanonical(directory);
    VapiRequire([name.lastPathComponent isEqual:name]);
    NSData *data = [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
    VapiRequire(data && data.length <= 262144);
    int parent = open(directory.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    VapiRequire(parent >= 0);
    @try {
        int descriptor = openat(parent, name.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
        VapiRequire(descriptor >= 0);
        @try {
            NSUInteger offset = 0;
            while (offset < data.length) {
                ssize_t written = write(descriptor, (const char *)data.bytes + offset, data.length - offset);
                VapiRequire(written > 0);
                offset += (NSUInteger)written;
            }
            VapiRequire(fsync(descriptor) == 0);
        } @finally { close(descriptor); }
        VapiRequire(fsync(parent) == 0 || errno == EINVAL || errno == ENOTSUP);
    } @finally { close(parent); }
}

void VapiReply(NSString *token, NSString *phase) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:@{@"token": token, @"phase": phase} options:0 error:nil];
    fwrite(data.bytes, 1, data.length, stdout);
    fputc('\n', stdout);
    fflush(stdout);
}

NSString *VapiReadLine(void) {
    NSMutableData *data = [NSMutableData data];
    unsigned char character;
    while (data.length <= 262144 && read(STDIN_FILENO, &character, 1) == 1) {
        if (character == '\n') return [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        [data appendBytes:&character length:1];
    }
    return nil;
}

BOOL VapiVerifyCandidate(NSDictionary *plan) {
    NSString *filename = [plan[@"workspace"] stringByAppendingPathComponent:@"candidate.dmg"];
    NSDictionary *expected = @{@"size": plan[@"artifact"][@"size"], @"sha256": plan[@"artifact"][@"sha256"]};
    VapiRequire([VapiFile(filename) isEqual:expected]);
    int descriptor = open(filename.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
    VapiRequire(descriptor >= 0);
    BOOL valid;
    @try { valid = VapiVerifyArchive(descriptor, [plan[@"publicKey"] UTF8String], [plan[@"signature"] UTF8String]) == 1; }
    @finally { close(descriptor); }
    return valid && [VapiFile(filename) isEqual:expected];
}

NSArray *VapiBundleFiles(NSString *program) {
    NSMutableArray *files = [NSMutableArray array];
    for (NSString *name in @[@"Contents/Info.plist", @"Contents/MacOS/VapiCore", @"Contents/Resources/app.asar", @"Contents/Resources/vapicore-update-release.json"]) {
        NSMutableDictionary *file = [VapiFile([program stringByAppendingPathComponent:name]) mutableCopy];
        file[@"name"] = name;
        [files addObject:file];
    }
    return files;
}
