static const void *BibleColorSheetKey = &BibleColorSheetKey;

static NSColor *ReadBibleColor(NSString *value) {
    if (value.length != 7 || ![value hasPrefix:@"#"]) return nil;
    unsigned int hex = 0;
    NSScanner *scanner = [NSScanner scannerWithString:[value substringFromIndex:1]];
    if (![scanner scanHexInt:&hex] || !scanner.isAtEnd) return nil;
    return [NSColor colorWithSRGBRed:((hex >> 16) & 255) / 255.0
                              green:((hex >> 8) & 255) / 255.0 blue:(hex & 255) / 255.0 alpha:1];
}

static napi_value ShowBibleColorSheet(napi_env env, napi_callback_info info) {
    size_t count = 5;
    napi_value args[5];
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 5) return NULL;
    NSWindow *window = WindowFromHandle(env, args[0]);
    if (!window || window.attachedSheet) return NULL;
    NSColor *initial = ReadBibleColor(ScheduleSheetString(env, args[1]));
    NSString *title = ScheduleSheetString(env, args[2]);
    NSString *confirm = ScheduleSheetString(env, args[3]);
    NSString *cancel = ScheduleSheetString(env, args[4]);
    if (!initial || !title || !confirm || !cancel) return NULL;

    napi_value promise, resource;
    napi_deferred deferred;
    napi_threadsafe_function dispatcher;
    if (napi_create_promise(env, &deferred, &promise) != napi_ok ||
        napi_create_string_utf8(env, "Ilumin8 Bible color sheet", NAPI_AUTO_LENGTH, &resource) != napi_ok ||
        napi_create_threadsafe_function(env, NULL, NULL, resource, 1, 1, NULL, NULL,
            deferred, CompleteNativeTextDialog, &dispatcher) != napi_ok) return NULL;
    napi_unref_threadsafe_function(env, dispatcher);

    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = title;
    [alert addButtonWithTitle:confirm];
    [alert addButtonWithTitle:cancel].keyEquivalent = @"\e";
    NSColorWell *well = [[NSColorWell alloc] initWithFrame:NSMakeRect(0, 0, 180, 32)];
    well.color = initial;
    well.accessibilityLabel = title;
    if (@available(macOS 13.0, *)) well.colorWellStyle = NSColorWellStyleExpanded;
    alert.accessoryView = well;
    objc_setAssociatedObject(window, BibleColorSheetKey, alert, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    [alert beginSheetModalForWindow:window completionHandler:^(NSModalResponse response) {
        [well deactivate];
        NSColor *color = response == NSAlertFirstButtonReturn ? [well.color colorUsingColorSpace:NSColorSpace.sRGBColorSpace] : nil;
        NSString *hex = color ? [NSString stringWithFormat:@"#%02x%02x%02x", (unsigned int)lrint(color.redComponent * 255),
            (unsigned int)lrint(color.greenComponent * 255), (unsigned int)lrint(color.blueComponent * 255)] : nil;
        void *result = hex ? (__bridge_retained void *)hex : NULL;
        if (napi_call_threadsafe_function(dispatcher, result, napi_tsfn_nonblocking) != napi_ok) {
            NSString *discarded = (__bridge_transfer NSString *)result;
            (void)discarded;
        }
        napi_release_threadsafe_function(dispatcher, napi_tsfn_release);
        objc_setAssociatedObject(window, BibleColorSheetKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }];
    return promise;
}

#ifdef ILUMIN8_NATIVE_TEST
static napi_value TestBibleColorSheet(napi_env env, napi_callback_info info) {
    size_t count = 2;
    napi_value args[2], result;
    BOOL submitted = NO;
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) == napi_ok && count == 2) {
        NSWindow *window = WindowFromHandle(env, args[0]);
        NSAlert *alert = objc_getAssociatedObject(window, BibleColorSheetKey);
        NSColor *color = ReadBibleColor(ScheduleSheetString(env, args[1]));
        if (alert && window.attachedSheet == alert.window && color) {
            ((NSColorWell *)alert.accessoryView).color = color;
            [window endSheet:alert.window returnCode:NSAlertFirstButtonReturn];
            submitted = YES;
        }
    }
    napi_get_boolean(env, submitted, &result);
    return result;
}
#endif
