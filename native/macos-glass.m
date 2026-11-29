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
@interface Ilumin8ToolbarButton : NSView
@property(nonatomic, readonly) NSButton *button;
- (instancetype)initWithSymbol:(NSString *)symbol target:(id)target action:(SEL)action toggle:(BOOL)toggle;
- (void)setSelectedTint:(NSColor *)tint;
@end

static NSImage *ToolbarSymbol(NSString *name) {
    NSImageSymbolConfiguration *configuration = [NSImageSymbolConfiguration configurationWithPointSize:16 weight:NSFontWeightMedium];
    return [[NSImage imageWithSystemSymbolName:name accessibilityDescription:nil] imageWithSymbolConfiguration:configuration];
}

static double LinearGlassColor(double value) {
    return value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4);
}

@implementation Ilumin8ToolbarButton {
    NSColor *_selectedTint;
}
- (instancetype)initWithSymbol:(NSString *)symbol target:(id)target action:(SEL)action toggle:(BOOL)toggle {
    self = [super initWithFrame:NSMakeRect(0, 0, 34, 34)];
    if (!self) return nil;
    self.wantsLayer = YES;
    self.layer.cornerRadius = 17;
    _button = [NSButton buttonWithImage:ToolbarSymbol(symbol) target:target action:action];
    if (toggle) [_button setButtonType:NSButtonTypePushOnPushOff];
    _button.imagePosition = NSImageOnly;
    _button.bordered = NO;
    _button.contentTintColor = NSColor.labelColor;
    _button.frame = self.bounds;
    _button.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [self addSubview:_button];
    return self;
}
- (NSSize)intrinsicContentSize { return NSMakeSize(34, 34); }

- (void)updateSelectionAppearance {
    [self.effectiveAppearance performAsCurrentDrawingAppearance:^{
        NSColor *rgb = [self->_selectedTint colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
        self.layer.backgroundColor = rgb.CGColor;
        if (!rgb) {
            self->_button.contentTintColor = NSColor.labelColor;
            return;
        }
        double luminance = 0.2126 * LinearGlassColor(rgb.redComponent) + 0.7152 * LinearGlassColor(rgb.greenComponent) +
            0.0722 * LinearGlassColor(rgb.blueComponent);
        self->_button.contentTintColor = luminance > 0.179 ? NSColor.blackColor : NSColor.whiteColor;
    }];
}

- (void)setSelectedTint:(NSColor *)tint {
    if (_selectedTint == tint || [_selectedTint isEqual:tint]) return;
    _selectedTint = tint;
    [self updateSelectionAppearance];
}

- (void)viewDidChangeEffectiveAppearance {
    [super viewDidChangeEffectiveAppearance];
    [self updateSelectionAppearance];
}
@end

API_AVAILABLE(macos(26.0))
@interface Ilumin8ToolbarGlassGroup : NSGlassEffectView
- (instancetype)initWithViews:(NSArray<NSView *> *)views;
@end

@implementation Ilumin8ToolbarGlassGroup
- (instancetype)initWithViews:(NSArray<NSView *> *)views {
    NSStackView *stack = [NSStackView stackViewWithViews:views];
    stack.orientation = NSUserInterfaceLayoutOrientationHorizontal;
    stack.alignment = NSLayoutAttributeCenterY;
    stack.spacing = 2;
    stack.edgeInsets = NSEdgeInsetsMake(2, 3, 2, 3);
    NSSize size = stack.fittingSize;
    self = [super initWithFrame:NSMakeRect(0, 0, size.width, size.height)];
    if (!self) return nil;
    self.style = NSGlassEffectViewStyleRegular;
    self.cornerRadius = size.height / 2;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
    if (@available(macOS 27.0, *)) self.effectIsInteractive = YES;
#endif
    self.contentView = stack;
    return self;
}
- (NSSize)intrinsicContentSize { return self.contentView.fittingSize; }
@end

API_AVAILABLE(macos(26.0))
@interface Ilumin8Toolbar : NSObject <NSToolbarDelegate>
- (instancetype)initWithEnvironment:(napi_env)env callback:(napi_value)callback;
- (void)useRomanian:(BOOL)romanian;
- (void)showOutputState:(BOOL)enabled songLive:(BOOL)songLive;
- (void)showLibrary:(BOOL)library schedule:(BOOL)schedule
   saveLayout:(BOOL)save withPayment:(BOOL)payment paymentLive:(BOOL)paymentLive accent:(NSString *)accent;
- (void)dispatch:(const char *)panel;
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
    Ilumin8ToolbarButton *_library;
    Ilumin8ToolbarButton *_schedule;
    Ilumin8ToolbarButton *_saveLayout;
    Ilumin8ToolbarButton *_payment;
    Ilumin8ToolbarButton *_wallpaper;
    Ilumin8ToolbarButton *_displays;
    Ilumin8ToolbarButton *_output;
    BOOL _enabled;
    Ilumin8ToolbarButton *_settings;
    Ilumin8ToolbarGlassGroup *_tools;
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

- (void)toggleLibrary:(id)sender { [self dispatch:"toggle-library"]; }
- (void)toggleSchedule:(id)sender { [self dispatch:"toggle-schedule"]; }
- (void)saveLayout:(id)sender { [self dispatch:"save-workspace-layout"]; }
- (void)togglePayment:(id)sender { [self dispatch:"toggle-payment"]; }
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
    if (_songLive != songLive) {
        _songLive = songLive;
        [self updateLiveIndicator];
    }
    if (_enabled != enabled) {
        _enabled = enabled;
        _output.button.image = ToolbarSymbol(enabled ? @"record.circle.fill" : @"record.circle");
        _output.button.state = enabled ? NSControlStateValueOn : NSControlStateValueOff;
        [self useRomanian:_romanian];
    }
}

- (void)showLibrary:(BOOL)library schedule:(BOOL)schedule
   saveLayout:(BOOL)save withPayment:(BOOL)payment paymentLive:(BOOL)paymentLive accent:(NSString *)accent {
    unsigned rgba;
    NSColor *tint = NSColor.controlAccentColor;
    if (accent.length == 7 && [accent hasPrefix:@"#"] &&
        [[NSScanner scannerWithString:[accent substringFromIndex:1]] scanHexInt:&rgba]) {
        tint = [NSColor colorWithSRGBRed:((rgba >> 16) & 0xff) / 255.0 green:((rgba >> 8) & 0xff) / 255.0 blue:(rgba & 0xff) / 255.0 alpha:1];
    }
    _library.button.state = library ? NSControlStateValueOn : NSControlStateValueOff;
    _schedule.button.state = schedule ? NSControlStateValueOn : NSControlStateValueOff;
    [_library setSelectedTint:library ? tint : nil];
    [_schedule setSelectedTint:schedule ? tint : nil];
    if (_saveLayout.hidden == save) {
        _saveLayout.hidden = !save;
        [_tools invalidateIntrinsicContentSize];
    }
    _payment.button.enabled = payment;
    _payment.button.state = paymentLive ? NSControlStateValueOn : NSControlStateValueOff;
    [_payment setSelectedTint:paymentLive ? tint : nil];
    [_output setSelectedTint:_enabled ? tint : nil];
}

#ifdef ILUMIN8_NATIVE_TEST
- (void)testClickDisplays:(BOOL)displays {
    NSButton *button = displays ? _displays.button : _settings.button;
    [button performClick:nil];
}
- (void)testClickToolbarItem:(NSString *)name {
    if ([name isEqualToString:@"wallpapers"]) [_wallpaper.button performClick:nil];
    if ([name isEqualToString:@"library"]) [_library.button performClick:nil];
    if ([name isEqualToString:@"schedule"]) [_schedule.button performClick:nil];
    if ([name isEqualToString:@"save-layout"]) [_saveLayout.button performClick:nil];
    if ([name isEqualToString:@"payment"]) [_payment.button performClick:nil];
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
    _library.button.toolTip = romanian ? @"Bibliotecă" : @"Library";
    [_library.button setAccessibilityLabel:_library.button.toolTip];
    _schedule.button.toolTip = romanian ? @"Program" : @"Schedule";
    [_schedule.button setAccessibilityLabel:_schedule.button.toolTip];
    _saveLayout.button.toolTip = romanian ? @"Salvează aspectul spațiului de lucru" : @"Save workspace layout";
    [_saveLayout.button setAccessibilityLabel:_saveLayout.button.toolTip];
    _payment.button.toolTip = romanian ? @"Diapozitiv pentru donații" : @"Payment slide";
    [_payment.button setAccessibilityLabel:_payment.button.toolTip];
    NSString *wallpapers = romanian ? @"Fundaluri" : @"Wallpapers";
    _wallpaper.button.toolTip = wallpapers;
    [_wallpaper.button setAccessibilityLabel:wallpapers];
    NSString *displays = romanian ? @"Ecranul publicului" : @"Audience output";
    NSString *settings = romanian ? @"Setări" : @"Settings";
    NSString *live = _enabled ? (romanian ? @"Oprește ecranele" : @"Disable live displays")
                             : (romanian ? @"Pornește ecranele" : @"Enable live displays");
    _output.button.toolTip = live;
    [_output.button setAccessibilityLabel:live];
    _displays.button.toolTip = displays;
    [_displays.button setAccessibilityLabel:displays];
    _settings.button.toolTip = settings;
    [_settings.button setAccessibilityLabel:settings];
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
        _library = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"sidebar.left" target:self action:@selector(toggleLibrary:) toggle:YES];
        _schedule = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"list.bullet.rectangle" target:self action:@selector(toggleSchedule:) toggle:YES];
        Ilumin8ToolbarGlassGroup *sidebarTools = [[Ilumin8ToolbarGlassGroup alloc] initWithViews:@[_library, _schedule]];
        NSStackView *brand = [NSStackView stackViewWithViews:@[name, _liveIndicator, sidebarTools]];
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
    item.style = NSToolbarItemStylePlain;
    item.bordered = NO;
    item.visibilityPriority = NSToolbarItemVisibilityPriorityHigh;

    _saveLayout = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"checkmark" target:self action:@selector(saveLayout:) toggle:NO];
    _payment = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"gift" target:self action:@selector(togglePayment:) toggle:YES];
    _payment.button.enabled = NO;
    _wallpaper = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"photo" target:self action:@selector(showWallpaper:) toggle:NO];
    _displays = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"display" target:self action:@selector(showDisplays:) toggle:NO];
    _output = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"record.circle" target:self action:@selector(toggleOutput:) toggle:YES];
    _settings = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"gearshape" target:self action:@selector(showSettings:) toggle:NO];
    _tools = [[Ilumin8ToolbarGlassGroup alloc] initWithViews:@[_saveLayout, _payment, _wallpaper, _displays, _output, _settings]];
    item.view = _tools;
    [self useRomanian:_romanian];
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

static void CompleteNativeTextDialog(napi_env env, napi_value callback, void *deferred, void *data) {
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
            deferred, CompleteNativeTextDialog, &dispatcher) != napi_ok) return NULL;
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

#include "macos-color-picker.h"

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
                        if ([item.view isKindOfClass:[Ilumin8ToolbarGlassGroup class]]) attached = YES;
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
        size_t count = 9;
        napi_value args[9];
        bool enabled, songLive, library, schedule, save, payment, paymentLive;
        if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 9 &&
            napi_get_value_bool(env, args[1], &enabled) == napi_ok &&
            napi_get_value_bool(env, args[2], &songLive) == napi_ok &&
            napi_get_value_bool(env, args[3], &library) == napi_ok &&
            napi_get_value_bool(env, args[4], &schedule) == napi_ok &&
            napi_get_value_bool(env, args[5], &save) == napi_ok &&
            napi_get_value_bool(env, args[6], &payment) == napi_ok &&
            napi_get_value_bool(env, args[7], &paymentLive) == napi_ok) {
            NSWindow *window = WindowFromHandle(env, args[0]);
            Ilumin8Toolbar *toolbar = window ? objc_getAssociatedObject(window, ToolbarKey) : nil;
            [toolbar showOutputState:enabled songLive:songLive];
            [toolbar showLibrary:library schedule:schedule saveLayout:save withPayment:payment paymentLive:paymentLive accent:ScheduleSheetString(env, args[8])];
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
#include "macos-library-toolbar.h"

NAPI_MODULE_INIT() {
    napi_property_descriptor functions[] = {
        { "attach", NULL, AttachToolbar, NULL, NULL, NULL, napi_default, NULL },
        { "localize", NULL, LocalizeToolbar, NULL, NULL, NULL, napi_default, NULL },
        { "updateToolbar", NULL, UpdateOperatorToolbar, NULL, NULL, NULL, napi_default, NULL },
        { "attachLibraryToolbar", NULL, AttachLibraryToolbar, NULL, NULL, NULL, napi_default, NULL },
        { "libraryPointerDown", NULL, LibraryPointerDown, NULL, NULL, NULL, napi_default, NULL },
        { "renderSymbol", NULL, RenderSymbol, NULL, NULL, NULL, napi_default, NULL },
        { "attachWorkspace", NULL, AttachWorkspaceGlass, NULL, NULL, NULL, napi_default, NULL },
        { "layoutWorkspace", NULL, LayoutWorkspaceGlass, NULL, NULL, NULL, napi_default, NULL },
        { "reduceTransparency", NULL, WorkspaceGlassReduced, NULL, NULL, NULL, napi_default, NULL },
        { "showBibleColorSheet", NULL, ShowBibleColorSheet, NULL, NULL, NULL, napi_default, NULL },
        { "showScheduleSheet", NULL, ShowScheduleSheet, NULL, NULL, NULL, napi_default, NULL },
        { "attachSettingsSidebar", NULL, AttachSettingsSidebar, NULL, NULL, NULL, napi_default, NULL },
        { "updateSettingsSidebar", NULL, UpdateSettingsSidebar, NULL, NULL, NULL, napi_default, NULL },
        { "layoutSettingsControls", NULL, LayoutSettingsControls, NULL, NULL, NULL, napi_default, NULL },
        { "fontFamilies", NULL, SystemFontFamilies, NULL, NULL, NULL, napi_default, NULL },
#ifdef ILUMIN8_NATIVE_TEST
        { "testWorkspaceGlass", NULL, TestWorkspaceGlass, NULL, NULL, NULL, napi_default, NULL },
        { "testBibleColorSheet", NULL, TestBibleColorSheet, NULL, NULL, NULL, napi_default, NULL },
        { "testScheduleSheet", NULL, TestScheduleSheet, NULL, NULL, NULL, napi_default, NULL },
        { "testSelectSettingsSidebar", NULL, TestSelectSettingsSidebar, NULL, NULL, NULL, napi_default, NULL },
#endif
#if defined(ILUMIN8_NATIVE_TEST) && __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
        { "testClick", NULL, TestClick, NULL, NULL, NULL, napi_default, NULL },
        { "testSongLive", NULL, TestSongLive, NULL, NULL, NULL, napi_default, NULL },
        { "testLibraryToolbar", NULL, TestLibraryToolbar, NULL, NULL, NULL, napi_default, NULL },
#endif
    };
    napi_define_properties(env, exports, sizeof(functions) / sizeof(functions[0]), functions);
    return exports;
}
