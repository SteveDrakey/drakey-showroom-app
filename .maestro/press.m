// Presses a button by its name from inside the app, on a pretend iPhone Duo that's open: a tap from outside doesn't land there dependably. Only ever in a test (duo.py puts it in).
// The touch is put together the way github.com/kif-framework/KIF does it (Apache 2.0). It goes in at the front, so it says if something else is on top of the button.
#import <UIKit/UIKit.h>
#import <dlfcn.h>
#import <mach/mach_time.h>
#import <objc/message.h>
typedef CFTypeRef Ev;
@interface UITouch (Test)
- (void)setWindow:(UIWindow *)w; - (void)setView:(UIView *)v; - (void)setTapCount:(NSUInteger)n; - (void)setIsTap:(BOOL)y; - (void)setPhase:(UITouchPhase)p; - (void)setTimestamp:(NSTimeInterval)t;
- (void)_setLocationInWindow:(CGPoint)p resetPrevious:(BOOL)y; - (void)_setIsFirstTouchForView:(BOOL)y; - (void)_setHidEvent:(Ev)e;
@end
@interface UIEvent (Test)
- (void)_clearTouches; - (void)_setHIDEvent:(Ev)e; - (void)_addTouch:(UITouch *)t forDelayedDelivery:(BOOL)y;
@end
@interface UIApplication (Test)
- (UIEvent *)_touchesEvent;
@end
#define CAN(o, s) [(o) respondsToSelector:@selector(s)]

static UIView *named(UIView *v, NSString *name) {
  if (v.hidden || v.alpha < 0.01) return nil;
  for (UIView *s in v.subviews.reverseObjectEnumerator) { UIView *got = named(s, name); if (got) return got; }
  return [v.accessibilityLabel hasPrefix:name] || [v.accessibilityIdentifier isEqualToString:name] ? v : nil;
}

static void send(UITouch *t, UITouchPhase phase, CGPoint at) {
  static Ev (*hand)(CFAllocatorRef, uint64_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, double, double, double, double, double, Boolean, Boolean, uint32_t);
  static Ev (*finger)(CFAllocatorRef, uint64_t, uint32_t, uint32_t, uint32_t, double, double, double, double, double, double, double, double, double, double, Boolean, Boolean, uint32_t);
  static void (*add)(Ev, Ev, uint32_t), (*set)(Ev, uint32_t, CFIndex, uint32_t);
  if (!hand) {
    void *io = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_NOW);
    hand = dlsym(io, "IOHIDEventCreateDigitizerEvent"); finger = dlsym(io, "IOHIDEventCreateDigitizerFingerEventWithQuality");
    add = dlsym(io, "IOHIDEventAppendEvent"); set = dlsym(io, "IOHIDEventSetIntegerValueWithOptions");
  }
  [t setPhase:phase]; [t setTimestamp:NSProcessInfo.processInfo.systemUptime];
  UIEvent *e = [UIApplication.sharedApplication _touchesEvent];
  if (CAN(e, _clearTouches)) [e _clearTouches];
  if (hand && finger && add && set) {
    uint64_t now = mach_absolute_time(); Boolean on = phase != UITouchPhaseEnded; uint32_t what = phase == UITouchPhaseMoved ? 4 : 3;
    Ev h = hand(NULL, now, 3, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 1, 0), f = finger(NULL, now, 1, 2, what, at.x, at.y, 0, 0, 0, 5, 5, 1, 1, 1, on, on, 0);
    set(h, 0xb0019, 1, 0xf0000000); set(f, 0xb0019, 1, 0xf0000000); add(h, f, 0);
    if (CAN(e, _setHIDEvent:)) [e _setHIDEvent:h];
    if (CAN(t, _setHidEvent:)) [t _setHidEvent:h];
  }
  [e _addTouch:t forDelayedDelivery:NO];
  [UIApplication.sharedApplication sendEvent:e];
}

// by its name, or a testID. along: how far it's dragged to the right before it's let go; 0 is a tap
__attribute__((visibility("default"))) const char *duoPress(const char *label, double along) {
  NSString *name = @(label), *said = [NSString stringWithFormat:@"PRESS %@: not there", name];
  for (UIWindowScene *scene in UIApplication.sharedApplication.connectedScenes) for (UIWindow *w in scene.windows) {
    UIView *v = named(w, name); if (!v) continue;
    CGRect box = [v convertRect:v.bounds toView:nil]; CGPoint at = CGPointMake(box.origin.x + box.size.width / 2, box.origin.y + box.size.height / 2);
    UIView *hit = [w hitTest:at withEvent:nil]; BOOL clear = [hit isDescendantOfView:v] || [v isDescendantOfView:hit];
    said = [NSString stringWithFormat:@"PRESS %@: at %@, %@ (%@)", name, NSStringFromCGRect(box), clear ? @"clear" : @"COVERED", hit.class];
    UITouch *t = [UITouch new];
    [t setWindow:w]; [t setTapCount:1]; [t _setLocationInWindow:at resetPrevious:YES]; [t setView:hit];
    if (CAN(t, _setIsFirstTouchForView:)) [t _setIsFirstTouchForView:YES];
    if (CAN(t, setIsTap:)) [t setIsTap:YES];
    dispatch_async(dispatch_get_main_queue(), ^{ @try { send(t, UITouchPhaseBegan, at); } @catch (NSException *x) { NSLog(@"PRESS %@", x); } });
    int steps = along ? 20 : 0; CGPoint to = CGPointMake(at.x + along, at.y);
    for (int i = 1; i <= steps; i++) dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 10 + i * NSEC_PER_SEC / 30), dispatch_get_main_queue(), ^{
      CGPoint now = CGPointMake(at.x + along * i / steps, at.y);
      @try { [t _setLocationInWindow:now resetPrevious:NO]; send(t, UITouchPhaseMoved, now); } @catch (NSException *x) { NSLog(@"PRESS %@", x); }
    });
    // held still for a moment first, so it isn't a flick
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 10 + (steps ? steps + 12 : 0) * NSEC_PER_SEC / 30), dispatch_get_main_queue(), ^{ @try { send(t, UITouchPhaseEnded, to); } @catch (NSException *x) { NSLog(@"PRESS %@", x); } });
    break;
  }
  return strdup(said.UTF8String);
}
