// duo <device id> <degrees>|portrait|pud|landscape-left|landscape-right: folds or turns a running pretend iPhone Duo, which simctl can't.
// The same message Xcode's Device Hub sends. How it goes was worked out by github.com/tosbaha/duo-fold-control (MIT) and foldhunt.com. Private, so only ever in a test.
// The names are for the phone when it's shut: open, "portrait" lies on its side with the fold running down, and "landscape-left" stands up.
#import <Foundation/Foundation.h>
#import <xpc/xpc.h>
#import <dlfcn.h>
#import <objc/message.h>
#define HUB "com.apple.coredevice.feature.remote.hid.vendordefined"
extern xpc_endpoint_t xpc_endpoint_create_mach_port_4sim(mach_port_t);
extern xpc_connection_t xpc_connection_create_from_endpoint(xpc_endpoint_t);
extern void xpc_connection_enable_sim2host_4sim(xpc_connection_t);

static NSMutableData *d;
static void u32(uint32_t v) { [d appendBytes:&v length:4]; }
static void raw(const void *p, size_t n) { [d appendBytes:p length:n]; while (d.length % 4) [d appendBytes:"" length:1]; }
static void key(const char *k) { u32(0x08000000u | (uint32_t)(strlen(k) + 1)); raw(k, strlen(k) + 1); }
static void word(const char *s, uint32_t last) { u32(0x09000000u | (uint32_t)strlen(s) | last); raw(s, strlen(s)); }

int main(int argc, const char **argv) { @autoreleasepool {
  if (argc < 3) return 2;
  char *rest; double angle = strtod(argv[2], &rest); BOOL fold = rest != argv[2] && !*rest;
  dlopen("/Library/Developer/PrivateFrameworks/CoreSimulator.framework/CoreSimulator", RTLD_NOW);
  NSError *e = nil; NSString *xcode = NSProcessInfo.processInfo.environment[@"DEVELOPER_DIR"];
  id all = ((id (*)(id, SEL, id, NSError **))objc_msgSend)(NSClassFromString(@"SimServiceContext"), NSSelectorFromString(@"sharedServiceContextForDeveloperDir:error:"), xcode, &e);
  id set = ((id (*)(id, SEL, NSError **))objc_msgSend)(all, NSSelectorFromString(@"defaultDeviceSetWithError:"), &e), phone = nil;
  for (id x in [set valueForKey:@"devices"]) if ([[[x valueForKey:@"UDID"] UUIDString] isEqualToString:@(argv[1])]) phone = x;
  if (!phone) { fprintf(stderr, "no such phone: %s\n", e.description.UTF8String); return 1; }
  mach_port_t port = ((mach_port_t (*)(id, SEL, NSString *, NSError **))objc_msgSend)(phone, NSSelectorFromString(@"lookup:error:"), @HUB, &e);
  if (!port) { fprintf(stderr, "it isn't listening: %s\n", e.description.UTF8String); return 1; }
  xpc_connection_t to = xpc_connection_create_from_endpoint(xpc_endpoint_create_mach_port_4sim(port));
  xpc_connection_enable_sim2host_4sim(to);
  xpc_connection_set_event_handler(to, ^(xpc_object_t x) {});
  xpc_connection_resume(to);

  d = [NSMutableData data]; u32(0xd3); u32(0x81000004u);
  key("type"); word(fold ? "range" : "enum", 0);
  key("value"); if (fold) { u32(0x0400003fu); raw(&angle, 8); } else word(argv[2], 0);
  key("source"); word(fold ? "hinge-slider-control" : "orientation-picker-control", 0);
  key("provider"); word("com.apple.Virtualization.VirtualMachines", 0x80000000u);
  xpc_object_t what = xpc_dictionary_create(NULL, NULL, 0), say = xpc_dictionary_create(NULL, NULL, 0), done = xpc_dictionary_create(NULL, NULL, 0);
  xpc_dictionary_set_uint64(what, "usagePage", 0xFF61); xpc_dictionary_set_uint64(what, "usage", 0x5B); xpc_dictionary_set_uint64(what, "version", 0);
  xpc_dictionary_set_data(what, "data", d.bytes, d.length);
  xpc_dictionary_set_string(say, "messageType", "IndigoVendorDefinedEvent"); xpc_dictionary_set_string(say, "featureIdentifier", HUB); xpc_dictionary_set_value(say, "payload", what);
  xpc_connection_send_message(to, say);
  xpc_dictionary_set_bool(done, "isBarrier", true);
  xpc_object_t heard = xpc_connection_send_message_with_reply_sync(to, done);
  if (xpc_get_type(heard) == XPC_TYPE_ERROR) { fprintf(stderr, "%s\n", xpc_dictionary_get_string(heard, XPC_ERROR_KEY_DESCRIPTION)); return 1; }
  usleep(1000000);
  return 0;
} }
