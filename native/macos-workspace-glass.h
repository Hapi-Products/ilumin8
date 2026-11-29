#import <QuartzCore/QuartzCore.h>
#include <math.h>

#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
static const void *WorkspaceGlassKey = &WorkspaceGlassKey;
static const uint32_t MaxGlassControls = 80;

API_AVAILABLE(macos(26.0))
@interface Ilumin8GlassControl : NSGlassEffectView
@end

@implementation Ilumin8GlassControl
- (NSView *)hitTest:(NSPoint)point { return nil; }
- (BOOL)isAccessibilityElement { return NO; }
@end

API_AVAILABLE(macos(26.0))
@interface Ilumin8WorkspaceStyle : NSObject
@property(nonatomic, strong) CALayer *matte;
@property(nonatomic, strong) NSMutableDictionary<NSString *, CALayer *> *panels;
@property(nonatomic, strong) NSMutableArray<Ilumin8GlassControl *> *controls;
@end
@implementation Ilumin8WorkspaceStyle
@end

static BOOL ReadNumber(napi_env env, napi_value object, const char *key, double *result) {
    napi_value value;
    return napi_get_named_property(env, object, key, &value) == napi_ok &&
        napi_get_value_double(env, value, result) == napi_ok && isfinite(*result);
}

static NSString *ReadString(napi_env env, napi_value object, const char *key) {
    napi_value value;
    char text[24];
    size_t length;
    if (napi_get_named_property(env, object, key, &value) != napi_ok ||
        napi_get_value_string_utf8(env, value, text, sizeof(text), &length) != napi_ok) return nil;
    return [[NSString alloc] initWithBytes:text length:length encoding:NSUTF8StringEncoding];
}

static NSRect ReadRect(napi_env env, napi_value object, CGFloat width, CGFloat height, NSView *root) {
    double x, y, w, h;
    if (!ReadNumber(env, object, "x", &x) || !ReadNumber(env, object, "y", &y) ||
        !ReadNumber(env, object, "width", &w) || !ReadNumber(env, object, "height", &h) ||
        w <= 0 || h <= 0) return NSZeroRect;
    NSRect rect = NSIntersectionRect(NSMakeRect(x, y, w, h), NSMakeRect(0, 0, width, height));
    const NSRect bounds = root.bounds;
    const CGFloat xScale = NSWidth(bounds) / width;
    const CGFloat yScale = NSHeight(bounds) / height;
    const CGFloat top = root.isFlipped ? NSMinY(rect) : height - NSMaxY(rect);

    return NSMakeRect(NSMinX(bounds) + NSMinX(rect) * xScale, NSMinY(bounds) + top * yScale,
                      NSWidth(rect) * xScale, NSHeight(rect) * yScale);
}

static NSColor *WorkspaceColor(uint32_t rgb, CGFloat alpha) {
    return [NSColor colorWithSRGBRed:((rgb >> 16) & 255) / 255.0
                              green:((rgb >> 8) & 255) / 255.0
                               blue:(rgb & 255) / 255.0 alpha:alpha];
}

static uint32_t PanelColor(NSString *kind, BOOL dark) {
    if ([kind isEqualToString:@"dialog"]) return dark ? 0x2c2c2e : 0xffffff;
    if ([kind isEqualToString:@"live"] || [kind isEqualToString:@"preview"]) return dark ? 0x1d1d1f : 0xffffff;
    return dark ? 0x242426 : 0xf1f1f3;
}
#endif

static napi_value AttachWorkspaceGlass(napi_env env, napi_callback_info info) {
    BOOL enabled = NO;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        size_t count = 1;
        napi_value handle;
        if (napi_get_cb_info(env, info, &count, &handle, NULL, NULL) == napi_ok && count == 1) {
            NSWindow *window = WindowFromHandle(env, handle);
            NSView *root = window.contentView;
            if (root) {
                root.wantsLayer = YES;
                Ilumin8WorkspaceStyle *style = [[Ilumin8WorkspaceStyle alloc] init];
                style.panels = [NSMutableDictionary dictionary];
                style.controls = [NSMutableArray array];
                style.matte = [CALayer layer];
                style.matte.frame = root.bounds;
                style.matte.autoresizingMask = kCALayerWidthSizable | kCALayerHeightSizable;
                style.matte.zPosition = -1;
                style.matte.geometryFlipped = root.isFlipped;
                style.matte.opaque = YES;
                NSAppearanceName appearance = [window.effectiveAppearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameDarkAqua, NSAppearanceNameAqua]];
                BOOL dark = [appearance isEqualToString:NSAppearanceNameDarkAqua];
                NSColor *matte = WorkspaceColor(dark ? 0x242426 : 0xf1f1f3, 1);
                window.backgroundColor = matte;
                style.matte.backgroundColor = matte.CGColor;
                [root.layer insertSublayer:style.matte atIndex:0];
                objc_setAssociatedObject(window, WorkspaceGlassKey, style, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
                enabled = YES;
            }
        }
    }
#endif
    napi_value result;
    napi_get_boolean(env, enabled, &result);
    return result;
}

static napi_value LayoutWorkspaceGlass(napi_env env, napi_callback_info info) {
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        size_t argc = 3;
        napi_value args[3], panels, buttons;
        uint32_t panelCount, buttonCount;
        double width, height;
        bool dark;
        if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 3 ||
            !ReadNumber(env, args[1], "width", &width) || width <= 0 ||
            !ReadNumber(env, args[1], "height", &height) || height <= 0 ||
            napi_get_named_property(env, args[1], "panels", &panels) != napi_ok ||
            napi_get_array_length(env, panels, &panelCount) != napi_ok || panelCount > 6 ||
            napi_get_named_property(env, args[1], "controls", &buttons) != napi_ok ||
            napi_get_array_length(env, buttons, &buttonCount) != napi_ok || buttonCount > MaxGlassControls ||
            napi_get_value_bool(env, args[2], &dark) != napi_ok) return NULL;

        NSWindow *window = WindowFromHandle(env, args[0]);
        NSView *root = window.contentView;
        Ilumin8WorkspaceStyle *style = objc_getAssociatedObject(window, WorkspaceGlassKey);
        if (!root || !style) return NULL;
        NSString *accent = ReadString(env, args[1], "accent");
        unsigned rgb;
        NSColor *tint = NSColor.controlAccentColor;
        if (accent.length == 7 && [accent hasPrefix:@"#"] &&
            [[NSScanner scannerWithString:[accent substringFromIndex:1]] scanHexInt:&rgb]) {
            tint = WorkspaceColor(rgb, 1);
        }

        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        NSColor *matte = WorkspaceColor(dark ? 0x242426 : 0xf1f1f3, 1);
        window.backgroundColor = matte;
        style.matte.frame = root.bounds;
        style.matte.backgroundColor = matte.CGColor;
        if (style.matte.superlayer != root.layer) [root.layer insertSublayer:style.matte atIndex:0];

        NSSet *allowed = [NSSet setWithArray:@[@"schedule", @"library", @"preview", @"live", @"dialog"]];
        NSMutableSet *active = [NSMutableSet setWithCapacity:panelCount];
        for (uint32_t index = 0; index < panelCount; index++) {
            napi_value row;
            if (napi_get_element(env, panels, index, &row) != napi_ok) continue;
            NSString *kind = ReadString(env, row, "kind");
            if (!kind || ![allowed containsObject:kind] || [active containsObject:kind]) continue;
            NSRect rect = ReadRect(env, row, width, height, root);
            if (NSIsEmptyRect(rect)) continue;
            [active addObject:kind];
            CALayer *panel = style.panels[kind];
            if (!panel) {
                panel = [CALayer layer];
                style.panels[kind] = panel;
                [style.matte addSublayer:panel];
            }
            BOOL dialog = [kind isEqualToString:@"dialog"];
            panel.frame = rect;
            panel.zPosition = dialog ? 1 : 0;
            panel.cornerRadius = dialog ? 16 : 0;
            panel.backgroundColor = WorkspaceColor(PanelColor(kind, dark), 1).CGColor;
        }
        for (NSString *kind in style.panels.allKeys) {
            if (![active containsObject:kind]) {
                [style.panels[kind] removeFromSuperlayer];
                [style.panels removeObjectForKey:kind];
            }
        }

        NSUInteger used = 0;
        for (uint32_t index = 0; index < buttonCount; index++) {
            napi_value button;
            if (napi_get_element(env, buttons, index, &button) != napi_ok) continue;
            NSRect rect = ReadRect(env, button, width, height, root);
            if (NSIsEmptyRect(rect)) continue;
            Ilumin8GlassControl *glass;
            if (used < style.controls.count) glass = style.controls[used];
            else {
                glass = [[Ilumin8GlassControl alloc] initWithFrame:NSZeroRect];
                glass.style = NSGlassEffectViewStyleRegular;
                [root addSubview:glass positioned:NSWindowBelow relativeTo:nil];
                [style.controls addObject:glass];
            }
            NSString *appearance = ReadString(env, button, "appearance");
            if ([appearance isEqualToString:@"primary"]) glass.tintColor = [tint colorWithAlphaComponent:0.72];
            else if ([appearance isEqualToString:@"selected"]) glass.tintColor = [tint colorWithAlphaComponent:0.36];
            else glass.tintColor = nil;
            glass.frame = rect;
            glass.cornerRadius = MIN(NSWidth(rect), NSHeight(rect)) / 2;
            used++;
        }
        while (style.controls.count > used) {
            [style.controls.lastObject removeFromSuperview];
            [style.controls removeLastObject];
        }
        [CATransaction commit];
    }
#endif
    return NULL;
}

static napi_value WorkspaceGlassReduced(napi_env env, napi_callback_info info) {
    napi_value result;
    napi_get_boolean(env, NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceTransparency, &result);
    return result;
}

#ifdef ILUMIN8_NATIVE_TEST
static void AddGlassTestName(napi_env env, napi_value array, uint32_t index, NSString *name) {
    napi_value value;
    napi_create_string_utf8(env, name.UTF8String, NAPI_AUTO_LENGTH, &value);
    napi_set_element(env, array, index, value);
}

static napi_value TestWorkspaceGlass(napi_env env, napi_callback_info info) {
    napi_value result;
    napi_create_array(env, &result);
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macos 26.0, *)) {
        size_t count = 1;
        napi_value handle;
        if (napi_get_cb_info(env, info, &count, &handle, NULL, NULL) == napi_ok && count == 1) {
            NSWindow *window = WindowFromHandle(env, handle);
            Ilumin8WorkspaceStyle *style = objc_getAssociatedObject(window, WorkspaceGlassKey);
            uint32_t index = 0;
            if (style.matte.superlayer == window.contentView.layer && style.matte.backgroundColor &&
                CGColorGetAlpha(style.matte.backgroundColor) == 1) AddGlassTestName(env, result, index++, @"backdrop");
            for (NSString *kind in style.panels) {
                CALayer *panel = style.panels[kind];
                if (panel.superlayer == style.matte && panel.backgroundColor && CGColorGetAlpha(panel.backgroundColor) == 1) {
                    AddGlassTestName(env, result, index++, kind);
                }
            }
            NSUInteger button = 0;
            for (Ilumin8GlassControl *glass in style.controls) {
                if (glass.superview == window.contentView && [glass isKindOfClass:NSGlassEffectView.class]) {
                    AddGlassTestName(env, result, index++, [NSString stringWithFormat:@"control:%lu", (unsigned long)button]);
                }
                button++;
            }
        }
    }
#endif
    return result;
}
#endif
