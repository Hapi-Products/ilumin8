#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/runtime.h>
#include <node_api.h>
#include <string.h>

#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
static const void *ToolbarKey = &ToolbarKey;
static NSString *const BrandItem = @"com.ciani01.ilumin8.operator-brand";
static NSString *const LiveBlink = @"song-live-blink";
static NSString *const ShelfItem = @"com.ciani01.ilumin8.operator-tools";

API_AVAILABLE(macos(26.0))
@interface Ilumin8GlassShelf : NSGlassEffectView
@end

static const CGFloat ShelfWidth = 152;
static const CGFloat ShelfHeight = 40;

@implementation Ilumin8GlassShelf
- (NSSize)intrinsicContentSize { return NSMakeSize(ShelfWidth, ShelfHeight); }
@end

API_AVAILABLE(macos(26.0))
@interface Ilumin8Toolbar : NSObject <NSToolbarDelegate>
- (instancetype)initWithEnvironment:(napi_env)env callback:(napi_value)callback;
- (void)useRomanian:(BOOL)romanian;
- (void)showOutputState:(BOOL)enabled songLive:(BOOL)songLive;
- (void)invalidate;
#ifdef ILUMIN8_NATIVE_TEST
- (void)testClickDisplays:(BOOL)displays;
- (void)testClickToolbarItem:(NSString *)name;
- (int)testSongLive;
#endif
@end

static void NotifyJavaScript(napi_env env, napi_value callback, void *context, void *panel) {
    if (!env || !callback) return;
    napi_value receiver, argument;
    if (napi_get_global(env, &receiver) == napi_ok &&
        napi_create_string_utf8(env, panel, NAPI_AUTO_LENGTH, &argument) == napi_ok) {
        napi_call_function(env, receiver, callback, 1, &argument, NULL);
    }
}

static void InvalidateToolbar(void *data) {
    if (@available(macOS 26.0, *)) [(__bridge Ilumin8Toolbar *)data invalidate];
}

@implementation Ilumin8Toolbar {
    napi_env _env;
    napi_threadsafe_function _dispatcher;
    BOOL _romanian;
    BOOL _songLive;
    NSView *_liveIndicator;
    id _motionObserver;
    NSButton *_wallpaper;
    NSButton *_displays;
    NSButton *_output;
    BOOL _enabled;
    NSButton *_settings;
}
- (instancetype)initWithEnvironment:(napi_env)env callback:(napi_value)callback {
    self = [super init];
    if (!self) return nil;
    napi_value name;
    if (napi_create_string_utf8(env, "Ilumin8 AppKit toolbar", NAPI_AUTO_LENGTH, &name) != napi_ok ||
        napi_create_threadsafe_function(env, callback, NULL, name, 8, 1, NULL, NULL, NULL, NotifyJavaScript, &_dispatcher) != napi_ok) {
        return nil;
    }
    if (napi_unref_threadsafe_function(env, _dispatcher) != napi_ok ||
        napi_add_env_cleanup_hook(env, InvalidateToolbar, (__bridge void *)self) != napi_ok) {
        [self invalidate];
        return nil;
    }
    _env = env;
    __weak Ilumin8Toolbar *weakSelf = self;
    _motionObserver = [NSWorkspace.sharedWorkspace.notificationCenter
        addObserverForName:NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification object:nil
        queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *notification) {
            [weakSelf updateLiveIndicator];
        }];
    return self;
}

- (void)invalidate {
    if (_dispatcher) napi_release_threadsafe_function(_dispatcher, napi_tsfn_abort);
    _env = NULL;
    _dispatcher = NULL;
}

- (void)dealloc {
    if (_motionObserver) [NSWorkspace.sharedWorkspace.notificationCenter removeObserver:_motionObserver];
    if (_env) {
        napi_remove_env_cleanup_hook(_env, InvalidateToolbar, (__bridge void *)self);
        [self invalidate];
    }
}

- (void)dispatch:(const char *)panel {
    if (_dispatcher) napi_call_threadsafe_function(_dispatcher, (void *)panel, napi_tsfn_nonblocking);
}

- (void)showWallpaper:(id)sender { [self dispatch:"wallpapers"]; }
- (void)showDisplays:(id)sender { [self dispatch:"displays"]; }
- (void)showSettings:(id)sender { [self dispatch:"settings"]; }
- (void)toggleOutput:(id)sender { [self dispatch:"toggle-output"]; }

- (void)updateLiveIndicator {
    _liveIndicator.hidden = !_songLive;
    CALayer *layer = _liveIndicator.layer;
    if (!_songLive || NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion) {
        [layer removeAnimationForKey:LiveBlink];
    } else if (![layer animationForKey:LiveBlink]) {
        CAKeyframeAnimation *animation = [CAKeyframeAnimation animationWithKeyPath:@"opacity"];
        animation.values = @[@1, @0, @1];
        animation.keyTimes = @[@0, @0.5, @1];
        animation.calculationMode = kCAAnimationDiscrete;
        animation.duration = 2;
        animation.repeatCount = HUGE_VALF;
        [layer addAnimation:animation forKey:LiveBlink];
    }
}

- (void)showOutputState:(BOOL)enabled songLive:(BOOL)songLive {
    _enabled = enabled;
    _songLive = songLive;
    [self updateLiveIndicator];
    NSImageSymbolConfiguration *configuration = [NSImageSymbolConfiguration configurationWithPointSize:17 weight:NSFontWeightMedium];
    _output.image = [[NSImage imageWithSystemSymbolName:enabled ? @"record.circle.fill" : @"record.circle" accessibilityDescription:nil] imageWithSymbolConfiguration:configuration];
    _output.contentTintColor = enabled ? NSColor.systemRedColor : nil;
    [self useRomanian:_romanian];
}

#ifdef ILUMIN8_NATIVE_TEST
- (void)testClickDisplays:(BOOL)displays {
    NSButton *button = displays ? _displays : _settings;
    [button performClick:nil];
}
- (void)testClickToolbarItem:(NSString *)name {
    if ([name isEqualToString:@"wallpapers"]) [_wallpaper performClick:nil];
}
- (int)testSongLive {
    if (!_liveIndicator.superview) return -1;
    if (_liveIndicator.hidden) return 0;
    return [_liveIndicator.layer animationForKey:LiveBlink] ? 2 : 1;
}
#endif

- (void)useRomanian:(BOOL)romanian {
    _romanian = romanian;
    [_liveIndicator setAccessibilityLabel:romanian ? @"Cântare în direct" : @"Song live"];
    NSString *wallpapers = romanian ? @"Fundaluri" : @"Wallpapers";
    _wallpaper.toolTip = wallpapers;
    [_wallpaper setAccessibilityLabel:wallpapers];
    NSString *displays = romanian ? @"Ecranul publicului" : @"Audience output";
    NSString *settings = romanian ? @"Setări" : @"Settings";
    NSString *live = _enabled ? (romanian ? @"Oprește ecranele" : @"Disable live displays")
                             : (romanian ? @"Pornește ecranele" : @"Enable live displays");
    _output.toolTip = live;
    [_output setAccessibilityLabel:live];
    _displays.toolTip = displays;
    [_displays setAccessibilityLabel:displays];
    _settings.toolTip = settings;
    [_settings setAccessibilityLabel:settings];
}

- (NSArray<NSToolbarItemIdentifier> *)toolbarAllowedItemIdentifiers:(NSToolbar *)toolbar {
    return @[BrandItem, NSToolbarFlexibleSpaceItemIdentifier, ShelfItem];
}

- (NSArray<NSToolbarItemIdentifier> *)toolbarDefaultItemIdentifiers:(NSToolbar *)toolbar {
    return [self toolbarAllowedItemIdentifiers:toolbar];
}

- (NSToolbarItem *)toolbar:(NSToolbar *)toolbar itemForItemIdentifier:(NSToolbarItemIdentifier)identifier willBeInsertedIntoToolbar:(BOOL)inserted {
    if ([identifier isEqualToString:BrandItem]) {
        NSTextField *name = [NSTextField labelWithString:@"Ilumin8"];
        name.font = [NSFont systemFontOfSize:15 weight:NSFontWeightSemibold];
        _liveIndicator = [[NSView alloc] initWithFrame:NSZeroRect];
        _liveIndicator.wantsLayer = YES;
        _liveIndicator.layer.backgroundColor = NSColor.systemRedColor.CGColor;
        _liveIndicator.layer.cornerRadius = 4;
        [_liveIndicator setAccessibilityElement:YES];
        [_liveIndicator setAccessibilityRole:NSAccessibilityImageRole];
        [_liveIndicator.widthAnchor constraintEqualToConstant:8].active = YES;
        [_liveIndicator.heightAnchor constraintEqualToConstant:8].active = YES;
        NSStackView *brand = [NSStackView stackViewWithViews:@[name, _liveIndicator]];
        brand.orientation = NSUserInterfaceLayoutOrientationHorizontal;
        brand.alignment = NSLayoutAttributeCenterY;
        brand.spacing = 8;
        brand.detachesHiddenViews = NO;
        brand.edgeInsets = NSEdgeInsetsMake(0, 6, 0, 4);
        NSToolbarItem *item = [[NSToolbarItem alloc] initWithItemIdentifier:identifier];
        item.label = @"Ilumin8";
        item.style = NSToolbarItemStylePlain;
        item.bordered = NO;
        item.visibilityPriority = NSToolbarItemVisibilityPriorityHigh;
        item.view = brand;
        [self updateLiveIndicator];
        [self useRomanian:_romanian];
        return item;
    }
    if (![identifier isEqualToString:ShelfItem]) return nil;

    NSToolbarItem *item = [[NSToolbarItem alloc] initWithItemIdentifier:identifier];
    item.label = @"Ilumin8";
    item.visibilityPriority = NSToolbarItemVisibilityPriorityHigh;

    Ilumin8GlassShelf *glass = [[Ilumin8GlassShelf alloc] initWithFrame:NSMakeRect(0, 0, ShelfWidth, ShelfHeight)];
    glass.style = NSGlassEffectViewStyleRegular;
    glass.cornerRadius = ShelfHeight / 2;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
    if (@available(macOS 27.0, *)) glass.effectIsInteractive = YES;
#endif
    NSView *content = [[NSView alloc] initWithFrame:glass.bounds];
    NSImageSymbolConfiguration *symbol = [NSImageSymbolConfiguration configurationWithPointSize:17 weight:NSFontWeightMedium];
    NSImage *displayImage = [[NSImage imageWithSystemSymbolName:@"display" accessibilityDescription:nil] imageWithSymbolConfiguration:symbol];
    NSImage *settingsImage = [[NSImage imageWithSystemSymbolName:@"gearshape" accessibilityDescription:nil] imageWithSymbolConfiguration:symbol];
    NSImage *wallpaperImage = [[NSImage imageWithSystemSymbolName:@"photo" accessibilityDescription:nil] imageWithSymbolConfiguration:symbol];
    _wallpaper = [NSButton buttonWithImage:wallpaperImage target:self action:@selector(showWallpaper:)];
    _wallpaper.bordered = NO;
    _wallpaper.imagePosition = NSImageOnly;
    _wallpaper.frame = NSMakeRect(4, 1, 36, 38);
    _displays = [NSButton buttonWithImage:displayImage target:self action:@selector(showDisplays:)];
    _displays.bordered = NO;
    _displays.imagePosition = NSImageOnly;
    _displays.frame = NSMakeRect(40, 1, 36, 38);
    _output = [NSButton buttonWithImage:displayImage target:self action:@selector(toggleOutput:)];
    _output.bordered = NO;
    _output.imagePosition = NSImageOnly;
    _output.frame = NSMakeRect(76, 1, 36, 38);
    _settings = [NSButton buttonWithImage:settingsImage target:self action:@selector(showSettings:)];
    _settings.bordered = NO;
    _settings.imagePosition = NSImageOnly;
    _settings.frame = NSMakeRect(112, 1, 36, 38);
    [content addSubview:_wallpaper];
    [content addSubview:_displays];
    [content addSubview:_output];
    [content addSubview:_settings];
    glass.contentView = content;
    item.view = glass;
    [self showOutputState:NO songLive:NO];
    return item;
}
@end
#endif

static NSWindow *WindowFromHandle(napi_env env, napi_value handle) {
    void *bytes;
    size_t length;
    if (![NSThread isMainThread] || napi_get_buffer_info(env, handle, &bytes, &length) != napi_ok || length != sizeof(void *)) return nil;
    void *pointer;
    memcpy(&pointer, bytes, length);
    NSView *view = (__bridge NSView *)pointer;
    return view.window;
}

static const void *ScheduleSheetKey = &ScheduleSheetKey;

static NSString *ScheduleSheetString(napi_env env, napi_value value) {
    size_t length;
    char bytes[1024];
    if (napi_get_value_string_utf8(env, value, NULL, 0, &length) != napi_ok || length >= sizeof(bytes) ||
        napi_get_value_string_utf8(env, value, bytes, sizeof(bytes), &length) != napi_ok) return nil;
    return [[NSString alloc] initWithBytes:bytes length:length encoding:NSUTF8StringEncoding];
}

static void CompleteScheduleSheet(napi_env env, napi_value callback, void *deferred, void *data) {
    NSString *name = (__bridge_transfer NSString *)data;
    if (!env) return;
    napi_value result;
    if (name) napi_create_string_utf8(env, name.UTF8String, NAPI_AUTO_LENGTH, &result);
    else napi_get_null(env, &result);
    napi_resolve_deferred(env, (napi_deferred)deferred, result);
}

static napi_value ShowScheduleSheet(napi_env env, napi_callback_info info) {
    size_t count = 6;
    napi_value args[6];
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 6) return NULL;
    NSWindow *window = WindowFromHandle(env, args[0]);
    if (!window || window.attachedSheet) return NULL;
    NSString *title = ScheduleSheetString(env, args[1]);
    NSString *fieldLabel = ScheduleSheetString(env, args[2]);
    NSString *confirm = ScheduleSheetString(env, args[3]);
    NSString *cancel = ScheduleSheetString(env, args[4]);
    NSString *initialValue = ScheduleSheetString(env, args[5]);
    if (!title || !fieldLabel || !confirm || !cancel || !initialValue) return NULL;

    napi_value promise, resource;
    napi_deferred deferred;
    napi_threadsafe_function dispatcher;
    if (napi_create_promise(env, &deferred, &promise) != napi_ok ||
        napi_create_string_utf8(env, "Ilumin8 schedule sheet", NAPI_AUTO_LENGTH, &resource) != napi_ok ||
        napi_create_threadsafe_function(env, NULL, NULL, resource, 1, 1, NULL, NULL,
            deferred, CompleteScheduleSheet, &dispatcher) != napi_ok) return NULL;
    napi_unref_threadsafe_function(env, dispatcher);

    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = title;
    NSButton *save = [alert addButtonWithTitle:confirm];
    [alert addButtonWithTitle:cancel].keyEquivalent = @"\e";
    NSTextField *field = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 260, 24)];
    field.placeholderString = fieldLabel;
    field.accessibilityLabel = fieldLabel;
    field.stringValue = initialValue;
    field.lineBreakMode = NSLineBreakByClipping;
    [field.cell setUsesSingleLineMode:YES];
    alert.accessoryView = field;
    NSString *(^readName)(void) = ^{ return [field.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet]; };
    void (^validate)(void) = ^{
        NSString *name = readName();
        save.enabled = name.length > 0 && name.length <= 200;
    };
    validate();
    NSNotificationCenter *notifications = NSNotificationCenter.defaultCenter;
    id observer = [notifications addObserverForName:NSControlTextDidChangeNotification object:field queue:nil usingBlock:^(NSNotification *notification) {
        validate();
    }];
    [alert layout];
    alert.window.initialFirstResponder = field;
    objc_setAssociatedObject(window, ScheduleSheetKey, alert, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    [alert beginSheetModalForWindow:window completionHandler:^(NSModalResponse response) {
        [notifications removeObserver:observer];
        NSString *name = response == NSAlertFirstButtonReturn ? readName() : nil;
        void *result = name.length > 0 && name.length <= 200 ? (__bridge_retained void *)name : NULL;
        if (napi_call_threadsafe_function(dispatcher, result, napi_tsfn_nonblocking) != napi_ok) {
            NSString *discarded = (__bridge_transfer NSString *)result;
            (void)discarded;
        }
        napi_release_threadsafe_function(dispatcher, napi_tsfn_release);
        objc_setAssociatedObject(window, ScheduleSheetKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }];
    [field selectText:nil];
    return promise;
}

#ifdef ILUMIN8_NATIVE_TEST
static napi_value TestScheduleSheet(napi_env env, napi_callback_info info) {
    size_t count = 2;
    napi_value args[2], handled;
    BOOL submitted = NO;
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2) {
        NSWindow *window = WindowFromHandle(env, args[0]);
        NSAlert *alert = objc_getAssociatedObject(window, ScheduleSheetKey);
        NSString *name = ScheduleSheetString(env, args[1]);
        if (alert && window.attachedSheet == alert.window && name) {
            NSTextField *field = (NSTextField *)alert.accessoryView;
            [alert.window makeFirstResponder:nil];
            field.stringValue = name;
            [window endSheet:alert.window returnCode:NSAlertFirstButtonReturn];
            submitted = YES;
        }
    }
    napi_get_boolean(env, submitted, &handled);
    return handled;
}
#endif

static napi_value AttachToolbar(napi_env env, napi_callback_info info) {
    BOOL attached = NO;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        size_t count = 3;
        napi_value args[3];
        napi_valuetype type;
        bool romanian = false;
        if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 3 &&
            napi_typeof(env, args[1], &type) == napi_ok && type == napi_function &&
            napi_get_value_bool(env, args[2], &romanian) == napi_ok) {
            NSWindow *window = WindowFromHandle(env, args[0]);
            if (window && !window.toolbar) {
                Ilumin8Toolbar *delegate = [[Ilumin8Toolbar alloc] initWithEnvironment:env callback:args[1]];
                if (delegate) {
                    NSToolbar *toolbar = [[NSToolbar alloc] initWithIdentifier:@"com.ciani01.ilumin8.operator"];
                    [delegate useRomanian:romanian];
                    toolbar.delegate = delegate;
                    toolbar.displayMode = NSToolbarDisplayModeIconOnly;
                    toolbar.allowsUserCustomization = NO;
                    window.toolbarStyle = NSWindowToolbarStyleUnified;
                    window.toolbar = toolbar;
                    for (NSToolbarItem *item in toolbar.items) {
                        if ([item.view isKindOfClass:[NSGlassEffectView class]]) attached = YES;
                    }
                    if (attached) {
                        window.titleVisibility = NSWindowTitleHidden;
                        objc_setAssociatedObject(window, ToolbarKey, delegate, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
                    } else window.toolbar = nil;
                }
            }
        }
    }
#endif
    napi_value result;
    napi_get_boolean(env, attached, &result);
    return result;
}

static napi_value LocalizeToolbar(napi_env env, napi_callback_info info) {
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        size_t count = 2;
        napi_value args[2];
        bool romanian;
        if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2 &&
            napi_get_value_bool(env, args[1], &romanian) == napi_ok) {
            NSWindow *window = WindowFromHandle(env, args[0]);
            if (window) [objc_getAssociatedObject(window, ToolbarKey) useRomanian:romanian];
        }
    }
#endif
    return NULL;
}

static napi_value UpdateOperatorToolbar(napi_env env, napi_callback_info info) {
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        size_t count = 3;
        napi_value args[3];
        bool enabled, songLive;
        if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 3 &&
            napi_get_value_bool(env, args[1], &enabled) == napi_ok &&
            napi_get_value_bool(env, args[2], &songLive) == napi_ok) {
            NSWindow *window = WindowFromHandle(env, args[0]);
            Ilumin8Toolbar *toolbar = window ? objc_getAssociatedObject(window, ToolbarKey) : nil;
            [toolbar showOutputState:enabled songLive:songLive];
        }
    }
#endif
    return NULL;
}

#if defined(ILUMIN8_NATIVE_TEST) && __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
static napi_value TestClick(napi_env env, napi_callback_info info) {
    if (@available(macOS 26.0, *)) {
        size_t count = 2;
        napi_value args[2];
        if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2) {
            NSWindow *window = WindowFromHandle(env, args[0]);
            Ilumin8Toolbar *toolbar = window ? objc_getAssociatedObject(window, ToolbarKey) : nil;
            bool displays;
            char name[16];
            if (napi_get_value_bool(env, args[1], &displays) == napi_ok) [toolbar testClickDisplays:displays];
            else if (napi_get_value_string_utf8(env, args[1], name, sizeof(name), NULL) == napi_ok) {
                [toolbar testClickToolbarItem:[NSString stringWithUTF8String:name]];
            }
        }
    }
    return NULL;
}
static napi_value TestSongLive(napi_env env, napi_callback_info info) {
    int state = -1;
    if (@available(macOS 26.0, *)) {
        size_t count = 1;
        napi_value handle;
        if (napi_get_cb_info(env, info, &count, &handle, NULL, NULL) == napi_ok && count == 1) {
            NSWindow *window = WindowFromHandle(env, handle);
            Ilumin8Toolbar *toolbar = window ? objc_getAssociatedObject(window, ToolbarKey) : nil;
            if (toolbar) state = [toolbar testSongLive];
        }
    }
    napi_value result;
    napi_create_int32(env, state, &result);
    return result;
}
#endif

static napi_value RenderSymbol(napi_env env, napi_callback_info info) {
    size_t count = 1;
    napi_value argument;
    size_t length;
    char symbol[65];
    if (![NSThread isMainThread] ||
        napi_get_cb_info(env, info, &count, &argument, NULL, NULL) != napi_ok || count != 1 ||
        napi_get_value_string_utf8(env, argument, NULL, 0, &length) != napi_ok || length == 0 || length >= sizeof(symbol) ||
        napi_get_value_string_utf8(env, argument, symbol, sizeof(symbol), NULL) != napi_ok) return NULL;

    @autoreleasepool {
        NSString *name = [[NSString alloc] initWithBytes:symbol length:length encoding:NSUTF8StringEncoding];
        if (!name) return NULL;
        NSImage *image = [NSImage imageWithSystemSymbolName:name accessibilityDescription:nil];
        if (!image) return NULL;
        NSImageSymbolConfiguration *config = [NSImageSymbolConfiguration configurationWithPointSize:60 weight:NSFontWeightRegular];
        image = [image imageWithSymbolConfiguration:config];
        NSSize naturalSize = image.size;
        if (naturalSize.width <= 0 || naturalSize.height <= 0) return NULL;

        const NSInteger canvas = 96;
        const CGFloat scale = 82.0 / MAX(naturalSize.width, naturalSize.height);
        const CGFloat width = naturalSize.width * scale;
        const CGFloat height = naturalSize.height * scale;
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
            pixelsWide:canvas pixelsHigh:canvas bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
            colorSpaceName:NSCalibratedRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
        if (!bitmap) return NULL;
        NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
        if (!context) return NULL;
        memset(bitmap.bitmapData, 0, bitmap.bytesPerRow * canvas);
        [NSGraphicsContext saveGraphicsState];
        NSGraphicsContext.currentContext = context;
        [image drawInRect:NSMakeRect((canvas - width) / 2, (canvas - height) / 2, width, height)
                 fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:1.0];
        [NSGraphicsContext restoreGraphicsState];

        NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        napi_value result;
        return png.length && napi_create_buffer_copy(env, png.length, png.bytes, NULL, &result) == napi_ok ? result : NULL;
    }
}

#include "macos-workspace-glass.h"
#include "macos-settings.h"

NAPI_MODULE_INIT() {
    napi_property_descriptor functions[] = {
        { "attach", NULL, AttachToolbar, NULL, NULL, NULL, napi_default, NULL },
        { "localize", NULL, LocalizeToolbar, NULL, NULL, NULL, napi_default, NULL },
        { "updateToolbar", NULL, UpdateOperatorToolbar, NULL, NULL, NULL, napi_default, NULL },
        { "renderSymbol", NULL, RenderSymbol, NULL, NULL, NULL, napi_default, NULL },
        { "attachWorkspace", NULL, AttachWorkspaceGlass, NULL, NULL, NULL, napi_default, NULL },
        { "layoutWorkspace", NULL, LayoutWorkspaceGlass, NULL, NULL, NULL, napi_default, NULL },
        { "reduceTransparency", NULL, WorkspaceGlassReduced, NULL, NULL, NULL, napi_default, NULL },
        { "showScheduleSheet", NULL, ShowScheduleSheet, NULL, NULL, NULL, napi_default, NULL },
        { "attachSettingsSidebar", NULL, AttachSettingsSidebar, NULL, NULL, NULL, napi_default, NULL },
        { "updateSettingsSidebar", NULL, UpdateSettingsSidebar, NULL, NULL, NULL, napi_default, NULL },
        { "layoutSettingsControls", NULL, LayoutSettingsControls, NULL, NULL, NULL, napi_default, NULL },
        { "fontFamilies", NULL, SystemFontFamilies, NULL, NULL, NULL, napi_default, NULL },
#ifdef ILUMIN8_NATIVE_TEST
        { "testWorkspaceGlass", NULL, TestWorkspaceGlass, NULL, NULL, NULL, napi_default, NULL },
        { "testScheduleSheet", NULL, TestScheduleSheet, NULL, NULL, NULL, napi_default, NULL },
        { "testSelectSettingsSidebar", NULL, TestSelectSettingsSidebar, NULL, NULL, NULL, napi_default, NULL },
#endif
#if defined(ILUMIN8_NATIVE_TEST) && __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
        { "testClick", NULL, TestClick, NULL, NULL, NULL, napi_default, NULL },
        { "testSongLive", NULL, TestSongLive, NULL, NULL, NULL, napi_default, NULL },
#endif
    };
    napi_define_properties(env, exports, sizeof(functions) / sizeof(functions[0]), functions);
    return exports;
}
