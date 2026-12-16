#import <Foundation/Foundation.h>

NSString *VapiCanonical(NSString *filename);
NSDictionary *VapiFile(NSString *filename);
NSDictionary *VapiReadJSON(NSString *filename);
void VapiWriteJSON(NSString *directory, NSString *name, NSDictionary *value);
void VapiReply(NSString *token, NSString *phase);
NSString *VapiReadLine(void);
void VapiRequire(BOOL condition);
BOOL VapiVerifyCandidate(NSDictionary *plan);
NSArray *VapiBundleFiles(NSString *program);
