#import <AppKit/AppKit.h>
#import <Sparkle/Sparkle.h>
#import "StateIO.h"
#include <fcntl.h>
#include <signal.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>

@interface VapiUpdater : NSObject <SPUUserDriver, SPUUpdaterDelegate>
@property NSDictionary *plan;
@property SPUUpdater *updater;
@property BOOL handedOff;
@property BOOL installed;
@end

@implementation VapiUpdater
- (void)fail {
    @try { VapiWriteJSON(self.plan[@"workspace"], @"failed.json", @{@"schemaVersion": @1, @"token": self.plan[@"token"], @"phase": @"failed"}); } @catch (NSException *exception) {}
    if (!self.handedOff) VapiReply(self.plan[@"token"], @"failed");
    exit(2);
}
- (void)handoff {
    if (!self.handedOff) { VapiReply(self.plan[@"token"], @"committed"); self.handedOff = YES; }
}
- (NSString *)feedURLStringForUpdater:(SPUUpdater *)updater { return self.plan[@"feedUrl"]; }
- (BOOL)updaterShouldRelaunchApplication:(SPUUpdater *)updater { return NO; }
- (BOOL)updater:(SPUUpdater *)updater shouldDownloadReleaseNotesForUpdate:(SUAppcastItem *)item { return NO; }
- (BOOL)updater:(SPUUpdater *)updater shouldProceedWithUpdate:(SUAppcastItem *)item updateCheck:(SPUUpdateCheck)check error:(NSError **)error {
    NSURL *expected = [[NSURL URLWithString:self.plan[@"feedUrl"]].URLByDeletingLastPathComponent URLByAppendingPathComponent:@"candidate.dmg"];
    return check == SPUUpdateCheckUpdates && [item.versionString isEqual:[self.plan[@"buildNumber"] stringValue]] && [item.fileURL isEqual:expected] && [item.installationType isEqual:@"application"] && !item.informationOnlyUpdate;
}
- (void)showUpdatePermissionRequest:(SPUUpdatePermissionRequest *)request reply:(void (^)(SUUpdatePermissionResponse *))reply {
    reply([[SUUpdatePermissionResponse alloc] initWithAutomaticUpdateChecks:NO sendSystemProfile:NO]);
}
- (void)showUserInitiatedUpdateCheckWithCancellation:(void (^)(void))cancellation {}
- (void)showUpdateFoundWithAppcastItem:(SUAppcastItem *)item state:(SPUUserUpdateState *)state reply:(void (^)(SPUUserUpdateChoice))reply {
    if (state.stage != SPUUserUpdateStageNotDownloaded || ![item.versionString isEqual:[self.plan[@"buildNumber"] stringValue]]) [self fail];
    reply(SPUUserUpdateChoiceInstall);
}
- (void)showUpdateReleaseNotesWithDownloadData:(SPUDownloadData *)data {}
- (void)showUpdateReleaseNotesFailedToDownloadWithError:(NSError *)error { [self fail]; }
- (void)showUpdateNotFoundWithError:(NSError *)error acknowledgement:(void (^)(void))acknowledgement { fprintf(stderr, "Sparkle no-update code: %ld reason: %ld\n", (long)error.code, (long)[error.userInfo[SPUNoUpdateFoundReasonKey] integerValue]); [self fail]; }
- (void)showUpdaterError:(NSError *)error acknowledgement:(void (^)(void))acknowledgement { fprintf(stderr, "Sparkle error code: %ld\n", (long)error.code); [self fail]; }
- (void)showDownloadInitiatedWithCancellation:(void (^)(void))cancellation {}
- (void)showDownloadDidReceiveExpectedContentLength:(uint64_t)length {}
- (void)showDownloadDidReceiveDataOfLength:(uint64_t)length {}
- (void)showDownloadDidStartExtractingUpdate {}
- (void)showExtractionReceivedProgress:(double)progress {}
- (void)showReadyToInstallAndRelaunch:(void (^)(SPUUserUpdateChoice))reply {
    // VapiCore quits on handoff. Sparkle installs on that exit and keeps this driver
    // informed. An explicit Install reply would request Sparkle's own relaunch,
    // which our delegate vetoes to preserve the original profile and arguments.
    [self handoff];
}
- (void)showInstallingUpdateWithApplicationTerminated:(BOOL)terminated retryTerminatingApplication:(void (^)(void))retry { [self handoff]; }
- (void)showUpdateInstalledAndRelaunched:(BOOL)relaunched acknowledgement:(void (^)(void))acknowledgement {
    @try {
        NSString *program = VapiCanonical(self.plan[@"program"]);
        NSDictionary *info = [NSDictionary dictionaryWithContentsOfFile:[program stringByAppendingPathComponent:@"Contents/Info.plist"]];
        VapiRequire([info[@"CFBundleIdentifier"] isEqual:@"xyz.vapicore.VapiCore"] && [info[@"CFBundleVersion"] isEqual:[self.plan[@"buildNumber"] stringValue]] && [info[@"CFBundleShortVersionString"] isEqual:self.plan[@"version"]]);
        VapiWriteJSON(self.plan[@"workspace"], @"installed.json", @{@"schemaVersion": @1, @"token": self.plan[@"token"], @"phase": @"installed", @"files": VapiBundleFiles(program)});
        self.installed = YES;
        NSWorkspaceOpenConfiguration *configuration = [NSWorkspaceOpenConfiguration configuration];
        configuration.arguments = self.plan[@"args"];
        configuration.environment = NSProcessInfo.processInfo.environment;
        configuration.createsNewApplicationInstance = YES;
        [NSWorkspace.sharedWorkspace openApplicationAtURL:[NSURL fileURLWithPath:program] configuration:configuration completionHandler:^(NSRunningApplication *app, NSError *error) { acknowledgement(); exit(error ? 3 : 0); }];
    } @catch (NSException *exception) { [self fail]; }
}
- (void)dismissUpdateInstallation {}
@end

int main(void) {
    @autoreleasepool {
        signal(SIGPIPE, SIG_IGN);
        NSString *token = nil;
        int stage = 0;
        @try {
            NSString *line = VapiReadLine();
            VapiRequire(line != nil);
            NSDictionary *plan = [NSJSONSerialization JSONObjectWithData:[line dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
            VapiRequire([plan isKindOfClass:NSDictionary.class] && [plan[@"schemaVersion"] isEqual:@1]);
            token = plan[@"token"];
            VapiRequire([token isKindOfClass:NSString.class] && [[NSUUID alloc] initWithUUIDString:token]);
            BOOL guard = [plan[@"operation"] isEqual:@"guard"];
            VapiRequire(guard || [plan[@"operation"] isEqual:@"install"]);
            NSString *program = NSBundle.mainBundle.bundlePath;
            for (NSUInteger index = 0; index < 3; index++) program = program.stringByDeletingLastPathComponent;
            VapiRequire([VapiCanonical(program) isEqual:plan[@"program"]]);
            int lock = open(program.stringByDeletingLastPathComponent.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
            VapiRequire(lock >= 0 && flock(lock, LOCK_EX | LOCK_NB) == 0);
            struct stat parent;
            VapiRequire(fstat(lock, &parent) == 0 && [plan[@"parentIdentity"][@"dev"] isEqual:[NSString stringWithFormat:@"%llu", (unsigned long long)parent.st_dev]] && [plan[@"parentIdentity"][@"ino"] isEqual:[NSString stringWithFormat:@"%llu", (unsigned long long)parent.st_ino]]);
            if (guard) {
                VapiReply(token, @"ready");
                VapiRequire([VapiReadLine() isEqual:[@"release:" stringByAppendingString:token]]);
                close(lock);
                return 0;
            }
            NSMutableDictionary *saved = [plan mutableCopy];
            [saved removeObjectForKey:@"operation"];
            VapiRequire([VapiReadJSON([plan[@"workspace"] stringByAppendingPathComponent:@"prepared.json"]) isEqual:saved]);
            NSBundle *host = [NSBundle bundleWithPath:program];
            VapiRequire([host.bundleIdentifier isEqual:@"xyz.vapicore.VapiCore"] && [[host objectForInfoDictionaryKey:@"CFBundleVersion"] isEqual:[plan[@"currentBuildNumber"] stringValue]] && [[host objectForInfoDictionaryKey:@"CFBundleShortVersionString"] isEqual:plan[@"target"][@"currentVersion"]] && [plan[@"buildNumber"] unsignedLongLongValue] > [plan[@"currentBuildNumber"] unsignedLongLongValue] && [[host objectForInfoDictionaryKey:@"SUPublicEDKey"] isEqual:plan[@"publicKey"]]);
            NSURL *feed = [NSURL URLWithString:plan[@"feedUrl"]];
            VapiRequire([feed.scheme isEqual:@"http"] && [feed.host isEqual:@"127.0.0.1"] && feed.port && !feed.user && !feed.password && !feed.query && !feed.fragment && [feed.path isEqual:[NSString stringWithFormat:@"/%@/appcast.xml", token]]);
            VapiRequire([VapiBundleFiles(program) isEqual:plan[@"previous"]] && VapiVerifyCandidate(plan));
            VapiReply(token, @"ready");
            NSString *command = VapiReadLine();
            if (!command) return 0;
            stage = 1;
            VapiRequire([command isEqual:[@"commit:" stringByAppendingString:token]] && [VapiBundleFiles(program) isEqual:plan[@"previous"]] && VapiVerifyCandidate(plan));
            VapiWriteJSON(plan[@"workspace"], @"activated.json", @{@"schemaVersion": @1, @"token": token, @"phase": @"activated"});
            stage = 2;
            [NSApplication sharedApplication];
            stage = 3;
            VapiUpdater *driver = [VapiUpdater new];
            driver.plan = plan;
            driver.updater = [[SPUUpdater alloc] initWithHostBundle:host applicationBundle:host userDriver:driver delegate:driver];
            stage = 4;
            driver.updater.userAgentString = @"VapiCore Desktop";
            driver.updater.automaticallyChecksForUpdates = NO;
            driver.updater.automaticallyDownloadsUpdates = NO;
            NSError *error = nil;
            if (![driver.updater startUpdater:&error]) { fprintf(stderr, "Sparkle startup code: %ld\n", (long)error.code); VapiRequire(NO); }
            [driver.updater checkForUpdates];
            stage = 5;
            [NSApp run];
        } @catch (NSException *exception) { fprintf(stderr, "Update helper phase: %d\n", stage); if (token) VapiReply(token, @"failed"); return 2; }
    }
    return 0;
}
