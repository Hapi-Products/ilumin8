#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
static const void *LibraryToolbarKey = &LibraryToolbarKey;
static NSString *const LibraryToolsItem = @"com.ciani01.ilumin8.library-tools";

API_AVAILABLE(macos(26.0))
@interface Ilumin8LibraryToolbar : NSObject <NSToolbarDelegate>
- (instancetype)initWithTab:(NSString *)tab operatorToolbar:(Ilumin8Toolbar *)operatorToolbar;
- (void)useRomanian:(BOOL)romanian;
#ifdef ILUMIN8_NATIVE_TEST
- (NSString *)testClick:(NSString *)action;
#endif
@end

@implementation Ilumin8LibraryToolbar {
    NSString *_tab;
    __weak Ilumin8Toolbar *_operatorToolbar;
    Ilumin8ToolbarButton *_dock;
    Ilumin8ToolbarButton *_newItem;
}

- (instancetype)initWithTab:(NSString *)tab operatorToolbar:(Ilumin8Toolbar *)operatorToolbar {
    self = [super init];
    if (!self) return nil;
    _tab = tab;
    _operatorToolbar = operatorToolbar;
    _dock = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"xmark" target:self action:@selector(dock:) toggle:NO];
    if (![_tab isEqualToString:@"bible"]) {
        _newItem = [[Ilumin8ToolbarButton alloc] initWithSymbol:@"plus" target:self action:@selector(createItem:) toggle:NO];
    }
    return self;
}

- (void)dock:(NSButton *)sender { [sender.window performClose:sender]; }

- (void)createItem:(NSButton *)sender {
    [_operatorToolbar dispatch:[_tab isEqualToString:@"songs"] ? "new-library-song" : "new-library-item"];
}

- (void)useRomanian:(BOOL)romanian {
    _dock.button.accessibilityLabel = _dock.button.toolTip = romanian ? @"Atașează biblioteca" : @"Dock Library";
    NSButton *create = _newItem.button;
    if ([_tab isEqualToString:@"songs"]) {
        create.accessibilityLabel = create.toolTip = romanian ? @"Cântare nouă" : @"New song";
    } else {
        create.accessibilityLabel = create.toolTip = romanian ? @"Element nou" : @"New item";
    }
}

- (NSArray<NSToolbarItemIdentifier> *)toolbarAllowedItemIdentifiers:(NSToolbar *)toolbar {
    return @[NSToolbarFlexibleSpaceItemIdentifier, LibraryToolsItem];
}

- (NSArray<NSToolbarItemIdentifier> *)toolbarDefaultItemIdentifiers:(NSToolbar *)toolbar {
    return [self toolbarAllowedItemIdentifiers:toolbar];
}

- (NSToolbarItem *)toolbar:(NSToolbar *)toolbar itemForItemIdentifier:(NSToolbarItemIdentifier)identifier
     willBeInsertedIntoToolbar:(BOOL)inserted {
    if (![identifier isEqualToString:LibraryToolsItem]) return nil;
    NSToolbarItem *item = [[NSToolbarItem alloc] initWithItemIdentifier:identifier];
    item.style = NSToolbarItemStylePlain;
    item.bordered = NO;
    item.view = [[Ilumin8ToolbarGlassGroup alloc] initWithViews:_newItem ? @[_newItem, _dock] : @[_dock]];
    return item;
}

#ifdef ILUMIN8_NATIVE_TEST
- (NSString *)testClick:(NSString *)action {
    NSButton *button = [action isEqualToString:@"dock"] ? _dock.button : _newItem.button;
    if (!button.window) return nil;
    NSString *label = button.accessibilityLabel;
    [button performClick:nil];
    return label;
}
#endif
@end
#endif

static napi_value AttachLibraryToolbar(napi_env env, napi_callback_info info) {
    BOOL attached = NO;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        size_t count = 4;
        napi_value args[4];
        bool romanian;
        if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 4 &&
            napi_get_value_bool(env, args[3], &romanian) == napi_ok) {
            NSWindow *window = WindowFromHandle(env, args[0]);
            NSWindow *parent = WindowFromHandle(env, args[1]);
            NSString *tab = ScheduleSheetString(env, args[2]);
            Ilumin8Toolbar *operatorToolbar = parent ? objc_getAssociatedObject(parent, ToolbarKey) : nil;
            if (window && operatorToolbar && tab) {
                Ilumin8LibraryToolbar *delegate = objc_getAssociatedObject(window, LibraryToolbarKey);
                if (!delegate && !window.toolbar) {
                    delegate = [[Ilumin8LibraryToolbar alloc] initWithTab:tab operatorToolbar:operatorToolbar];
                    [delegate useRomanian:romanian];
                    NSToolbar *toolbar = [[NSToolbar alloc] initWithIdentifier:@"com.ciani01.ilumin8.library"];
                    toolbar.delegate = delegate;
                    toolbar.displayMode = NSToolbarDisplayModeIconOnly;
                    toolbar.allowsUserCustomization = NO;
                    window.toolbarStyle = NSWindowToolbarStyleUnified;
                    window.toolbar = toolbar;
                    for (NSToolbarItem *item in toolbar.items) {
                        if ([item.itemIdentifier isEqualToString:LibraryToolsItem] && item.view) attached = YES;
                    }
                    if (attached) objc_setAssociatedObject(window, LibraryToolbarKey, delegate, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
                    else window.toolbar = nil;
                } else if (delegate) {
                    [delegate useRomanian:romanian];
                    attached = YES;
                }
            }
        }
    }
#endif
    napi_value result;
    napi_get_boolean(env, attached, &result);
    return result;
}

static napi_value LibraryPointerDown(napi_env env, napi_callback_info info) {
    napi_value result;
    napi_get_boolean(env, (NSEvent.pressedMouseButtons & 1) != 0, &result);
    return result;
}

#if defined(ILUMIN8_NATIVE_TEST) && __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
static napi_value TestLibraryToolbar(napi_env env, napi_callback_info info) {
    if (@available(macOS 26.0, *)) {
        size_t count = 2;
        napi_value args[2], result;
        if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2) {
            NSWindow *window = WindowFromHandle(env, args[0]);
            Ilumin8LibraryToolbar *toolbar = window ? objc_getAssociatedObject(window, LibraryToolbarKey) : nil;
            NSString *label = [toolbar testClick:ScheduleSheetString(env, args[1])];
            if (label && napi_create_string_utf8(env, label.UTF8String, NAPI_AUTO_LENGTH, &result) == napi_ok) return result;
        }
    }
    return NULL;
}
#endif
