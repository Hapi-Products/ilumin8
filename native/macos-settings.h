#include <dlfcn.h>

typedef void (*Ilumin8SettingsSelection)(void *, const char *);
static struct {
    void *(*create)(const char *, void *, Ilumin8SettingsSelection);
    void *(*view)(void *);
    bool (*update)(void *, const char *);
    void (*release)(void *);
    void *(*createControls)(const char *);
    void *(*controlsView)(void *);
    bool (*updateControls)(void *, const char *);
    void (*releaseControls)(void *);
#ifdef ILUMIN8_NATIVE_TEST
    bool (*select)(void *, const char *);
#endif
} SettingsLibrary;

static BOOL LoadSettingsLibrary(void) {
    static BOOL attempted = NO;
    if (attempted) return SettingsLibrary.create != NULL;
    attempted = YES;

    Dl_info addon;
    if (!dladdr((const void *)&LoadSettingsLibrary, &addon) || !addon.dli_fname) return NO;
    NSString *directory = [@(addon.dli_fname) stringByDeletingLastPathComponent];
    NSString *path = [directory stringByAppendingPathComponent:@"macos-settings.dylib"];
    void *library = dlopen(path.fileSystemRepresentation, RTLD_NOW | RTLD_LOCAL);
    if (!library) return NO;

    SettingsLibrary.create = dlsym(library, "Ilumin8CreateSettingsSidebar");
    SettingsLibrary.view = dlsym(library, "Ilumin8SettingsSidebarView");
    SettingsLibrary.update = dlsym(library, "Ilumin8UpdateSettingsSidebar");
    SettingsLibrary.release = dlsym(library, "Ilumin8ReleaseSettingsSidebar");
    SettingsLibrary.createControls = dlsym(library, "Ilumin8CreateSettingsControls");
    SettingsLibrary.controlsView = dlsym(library, "Ilumin8SettingsControlsView");
    SettingsLibrary.updateControls = dlsym(library, "Ilumin8UpdateSettingsControls");
    SettingsLibrary.releaseControls = dlsym(library, "Ilumin8ReleaseSettingsControls");
#ifdef ILUMIN8_NATIVE_TEST
    SettingsLibrary.select = dlsym(library, "Ilumin8SelectSettingsSidebar");
#endif
    if (!SettingsLibrary.create || !SettingsLibrary.view || !SettingsLibrary.update || !SettingsLibrary.release) {
        SettingsLibrary.create = NULL;
        dlclose(library);
        return NO;
    }
    return YES;
}

static const void *SettingsSidebarKey = &SettingsSidebarKey;
static const CGFloat SettingsSidebarWidth = 232;

@interface Ilumin8SettingsDispatcher : NSObject
- (instancetype)initWithEnvironment:(napi_env)env callback:(napi_value)callback;
- (void)dispatch:(const char *)selection;
- (void)invalidate;
@end

static void NotifySettingsSelection(napi_env env, napi_value callback, void *context, void *data) {
    NSData *selection = (__bridge_transfer NSData *)data;
    if (!env || !callback) return;
    napi_value receiver, argument;
    if (napi_get_global(env, &receiver) == napi_ok &&
        napi_create_string_utf8(env, selection.bytes, selection.length, &argument) == napi_ok) {
        napi_call_function(env, receiver, callback, 1, &argument, NULL);
    }
}

static void InvalidateSettingsDispatcher(void *data) {
    [(__bridge Ilumin8SettingsDispatcher *)data invalidate];
}

@implementation Ilumin8SettingsDispatcher {
    napi_env _env;
    napi_threadsafe_function _dispatcher;
}

- (instancetype)initWithEnvironment:(napi_env)env callback:(napi_value)callback {
    self = [super init];
    if (!self) return nil;
    napi_value name;
    if (napi_create_string_utf8(env, "Ilumin8 SwiftUI Settings", NAPI_AUTO_LENGTH, &name) != napi_ok ||
        napi_create_threadsafe_function(env, callback, NULL, name, 8, 1, NULL, NULL, NULL,
                                        NotifySettingsSelection, &_dispatcher) != napi_ok) {
        return nil;
    }
    if (napi_unref_threadsafe_function(env, _dispatcher) != napi_ok ||
        napi_add_env_cleanup_hook(env, InvalidateSettingsDispatcher, (__bridge void *)self) != napi_ok) {
        [self invalidate];
        return nil;
    }
    _env = env;
    return self;
}

- (void)invalidate {
    if (_dispatcher) napi_release_threadsafe_function(_dispatcher, napi_tsfn_abort);
    _env = NULL;
    _dispatcher = NULL;
}

- (void)dealloc {
    if (_env) napi_remove_env_cleanup_hook(_env, InvalidateSettingsDispatcher, (__bridge void *)self);
    [self invalidate];
}

- (void)dispatch:(const char *)selection {
    if (!_dispatcher || !selection) return;
    NSData *bytes = [NSData dataWithBytes:selection length:strlen(selection)];
    void *data = (__bridge_retained void *)bytes;
    if (napi_call_threadsafe_function(_dispatcher, data, napi_tsfn_nonblocking) != napi_ok) {
        CFRelease(data);
    }
}
@end

@interface Ilumin8SettingsAttachment : NSObject
@property(nonatomic) void *controller;
@property(nonatomic, weak) NSView *view;
- (void)windowWillClose:(NSNotification *)notification;
@end

@implementation Ilumin8SettingsAttachment
- (void)windowWillClose:(NSNotification *)notification {
    [_view removeFromSuperview];
    objc_setAssociatedObject(notification.object, SettingsSidebarKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
}

- (void)dealloc {
    [NSNotificationCenter.defaultCenter removeObserver:self];
    if (_controller) SettingsLibrary.release(_controller);
}
@end

static void DispatchSettingsSelection(void *context, const char *selection) {
    [(__bridge Ilumin8SettingsDispatcher *)context dispatch:selection];
}

static NSData *SettingsText(napi_env env, napi_value value, size_t maximum) {
    size_t length;
    if (napi_get_value_string_utf8(env, value, NULL, 0, &length) != napi_ok ||
        length == 0 || length > maximum) return nil;
    NSMutableData *bytes = [NSMutableData dataWithLength:length + 1];
    if (napi_get_value_string_utf8(env, value, bytes.mutableBytes, bytes.length, NULL) != napi_ok ||
        memchr(bytes.bytes, '\0', length)) return nil;
    return bytes;
}

static napi_value AttachSettingsSidebar(napi_env env, napi_callback_info info) {
    BOOL attached = NO;
    size_t count = 3;
    napi_value args[3];
    napi_valuetype callbackType;
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 3 &&
        napi_typeof(env, args[2], &callbackType) == napi_ok && callbackType == napi_function) {
        NSWindow *window = WindowFromHandle(env, args[0]);
        NSView *content = window.contentView;
        NSData *json = SettingsText(env, args[1], 24 * 1024);
        if (content && json && LoadSettingsLibrary()) {
            Ilumin8SettingsAttachment *attachment = objc_getAssociatedObject(window, SettingsSidebarKey);
            if (attachment) {
                attached = SettingsLibrary.update(attachment.controller, json.bytes);
            } else {
                Ilumin8SettingsDispatcher *dispatcher = [[Ilumin8SettingsDispatcher alloc] initWithEnvironment:env callback:args[2]];
                if (dispatcher) {
                    void *controller = SettingsLibrary.create(json.bytes, (__bridge void *)dispatcher, DispatchSettingsSelection);
                    if (controller) {
                        NSView *view = (__bridge NSView *)SettingsLibrary.view(controller);
                        view.frame = NSMakeRect(NSMinX(content.bounds), NSMinY(content.bounds), SettingsSidebarWidth, NSHeight(content.bounds));
                        [content addSubview:view positioned:NSWindowAbove relativeTo:nil];
                        attachment = [[Ilumin8SettingsAttachment alloc] init];
                        attachment.controller = controller;
                        attachment.view = view;
                        objc_setAssociatedObject(window, SettingsSidebarKey, attachment, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
                        [NSNotificationCenter.defaultCenter addObserver:attachment selector:@selector(windowWillClose:)
                                                                   name:NSWindowWillCloseNotification object:window];
                        attached = YES;
                    }
                }
            }
        }
    }
    napi_value result;
    napi_get_boolean(env, attached, &result);
    return result;
}

static napi_value UpdateSettingsSidebar(napi_env env, napi_callback_info info) {
    BOOL updated = NO;
    size_t count = 2;
    napi_value args[2];
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2) {
        NSWindow *window = WindowFromHandle(env, args[0]);
        Ilumin8SettingsAttachment *attachment = window ? objc_getAssociatedObject(window, SettingsSidebarKey) : nil;
        NSData *json = SettingsText(env, args[1], 24 * 1024);
        if (attachment && json) updated = SettingsLibrary.update(attachment.controller, json.bytes);
    }
    napi_value result;
    napi_get_boolean(env, updated, &result);
    return result;
}

#ifdef ILUMIN8_NATIVE_TEST
static napi_value TestSelectSettingsSidebar(napi_env env, napi_callback_info info) {
    BOOL selected = NO;
    size_t count = 2;
    napi_value args[2];
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2) {
        NSWindow *window = WindowFromHandle(env, args[0]);
        Ilumin8SettingsAttachment *attachment = window ? objc_getAssociatedObject(window, SettingsSidebarKey) : nil;
        NSData *identifier = SettingsText(env, args[1], 64);
        if (attachment && identifier && SettingsLibrary.select) {
            selected = SettingsLibrary.select(attachment.controller, identifier.bytes);
        }
    }
    napi_value result;
    napi_get_boolean(env, selected, &result);
    return result;
}
#endif

static const void *SettingsControlsKey = &SettingsControlsKey;

@interface Ilumin8SettingsControlsAttachment : NSObject
@property(nonatomic) void *controller;
@end

@implementation Ilumin8SettingsControlsAttachment
- (void)dealloc {
    if (_controller) SettingsLibrary.releaseControls(_controller);
}
@end

static napi_value LayoutSettingsControls(napi_env env, napi_callback_info info) {
    BOOL updated = NO;
    size_t count = 2;
    napi_value args[2];
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2 &&
        LoadSettingsLibrary() && SettingsLibrary.createControls && SettingsLibrary.controlsView &&
        SettingsLibrary.updateControls && SettingsLibrary.releaseControls) {
        NSWindow *window = WindowFromHandle(env, args[0]);
        NSView *content = window.contentView;
        NSData *json = SettingsText(env, args[1], 24 * 1024);
        if (content && json) {
            Ilumin8SettingsControlsAttachment *attachment = objc_getAssociatedObject(window, SettingsControlsKey);
            if (attachment) {
                updated = SettingsLibrary.updateControls(attachment.controller, json.bytes);
            } else {
                void *controller = SettingsLibrary.createControls(json.bytes);
                if (controller) {
                    NSView *view = (__bridge NSView *)SettingsLibrary.controlsView(controller);
                    if (view) {
                        view.frame = content.bounds;
                        [content addSubview:view positioned:NSWindowAbove relativeTo:nil];
                        attachment = [[Ilumin8SettingsControlsAttachment alloc] init];
                        attachment.controller = controller;
                        objc_setAssociatedObject(window, SettingsControlsKey, attachment, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
                        updated = YES;
                    } else {
                        SettingsLibrary.releaseControls(controller);
                    }
                }
            }
        }
    }
    napi_value result;
    napi_get_boolean(env, updated, &result);
    return result;
}

static napi_value SystemFontFamilies(napi_env env, napi_callback_info info) {
    napi_value result;
    NSArray<NSString *> *names = [[NSFontManager.sharedFontManager availableFontFamilies]
        sortedArrayUsingSelector:@selector(localizedStandardCompare:)];
    napi_create_array_with_length(env, names.count, &result);
    [names enumerateObjectsUsingBlock:^(NSString *name, NSUInteger index, BOOL *stop) {
        napi_value font;
        if (napi_create_string_utf8(env, name.UTF8String, NAPI_AUTO_LENGTH, &font) == napi_ok) {
            napi_set_element(env, result, (uint32_t)index, font);
        }
    }];
    return result;
}
