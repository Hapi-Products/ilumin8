function validate(selection, screens, operatorId) {
  const routes = Number.isSafeInteger(selection) ? [{ id: selection, role: 'audience' }] : selection;
  if (!Array.isArray(routes) || routes.length > screens.length) throw new Error('Choose available presentation displays.');
  const ids = new Set();
  const singleRoles = new Set();
  return routes.map(route => {
    if (!route || !Number.isSafeInteger(route.id) || !['audience', 'stream', 'stage'].includes(route.role)) throw new Error('Choose a role for each display.');
    const display = screens.find(candidate => candidate.id === route.id);
    if (!display) throw new Error('One of the selected displays has disconnected.');
    if (route.id === operatorId) throw new Error('Ilumin8 is open on a selected display. Choose an extended display.');
    if (ids.has(route.id)) throw new Error('Choose each display only once.');
    if (route.role !== 'audience') {
      if (singleRoles.has(route.role)) throw new Error('Choose only one ' + route.role + ' display.');
      singleRoles.add(route.role);
    }
    if (route.layout !== undefined && !['full', 'lower-third', 'stacked'].includes(route.layout)) {
      throw new Error('Choose a valid presentation layout.');
    }
    ids.add(route.id);
    return { id: route.id, role: route.role, ...(route.layout ? { layout: route.layout } : {}) };
  });
}

class OutputWindows {
  constructor({ BrowserWindow, screen, operatorDisplay, secure, notify, snapshot, page, preload }) {
    Object.assign(this, { BrowserWindow, screen, operatorDisplay, secure, notify, snapshot, page, preload });
    this.records = new Map();
    this.queue = Promise.resolve();
    this.generation = 0;
  }

  get size() { return [...this.records.values()].filter(record => record.ready).length; }
  get pending() { return this.records.size > this.size; }

  validate(selection) { return validate(selection, this.screen.getAllDisplays(), this.operatorDisplay()); }

  role(id) {
    return [...this.records.values()].find(record => record.id === id && record.ready)?.role;
  }

  sender(event) {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) return undefined;
    return this.records.get(event.sender);
  }

  broadcast(onlyRole) {
    for (const record of this.records.values()) {
      if (record.ready && (!onlyRole || onlyRole === record.role)) {
        record.window.webContents.send('audience-event', this.snapshot(record.role, record.layout));
      }
    }
  }

  closeAll() {
    this.generation++;
    this.closeIdentification();
    for (const record of this.records.values()) record.window.destroy();
  }

  closeIdentification() {
    this.identification?.window.destroy();
  }

  async identify(id, label) {
    if (this.records.size) throw new Error('Stop presentation displays before identifying a screen.');
    const display = this.screen.getAllDisplays().find(entry => entry.id === id);
    if (!display || id === this.operatorDisplay()) throw new Error('Choose a connected extended display.');
    this.closeIdentification();
    const window = new this.BrowserWindow({
      ...display.bounds, show: false, frame: false, focusable: false, fullscreenable: false,
      movable: false, resizable: false, skipTaskbar: true, hasShadow: false, roundedCorners: false,
      backgroundColor: '#172445',
      webPreferences: { sandbox: true, contextIsolation: true }
    });
    this.identification = { id, window };
    let timeout;
    window.once('closed', () => {
      clearTimeout(timeout);
      if (this.identification?.window === window) this.identification = undefined;
    });
    try {
      this.secure(window);
      window.setAlwaysOnTop(true, 'pop-up-menu');
      if (process.platform === 'darwin') window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      await window.loadFile(this.page, { hash: 'identify-display', query: label });
      if (window.isDestroyed()) return;
      this.syncBounds();
      if (window.isDestroyed()) return;
      window.showInactive();
      timeout = setTimeout(() => window.destroy(), 3500);
      timeout.unref();
    } catch (error) {
      if (window.isDestroyed()) return;
      window.destroy();
      throw error;
    }
  }

  syncBounds() {
    const displays = new Map(this.screen.getAllDisplays().map(display => [display.id, display.bounds]));
    const operator = this.operatorDisplay();
    if (this.identification) {
      const { id, window } = this.identification;
      const bounds = displays.get(id);
      if (!bounds || id === operator) window.destroy();
      else window.setBounds(bounds);
    }
    for (const record of this.records.values()) {
      const bounds = displays.get(record.id);
      if (!bounds || record.id === operator) record.window.destroy();
      else record.window.setBounds(bounds);
    }
  }

  selectAudioWindow() {
    const ready = [...this.records.values()].filter(record => record.ready);
    const audible = ready.find(record => record.role === 'audience') ?? ready.find(record => record.role === 'stream');
    for (const record of this.records.values()) record.window.webContents.setAudioMuted(record !== audible);
  }

  prepare({ id, role, layout }, bounds) {
    const window = new this.BrowserWindow({
      ...bounds, show: false, frame: false, backgroundColor: '#000000',
      fullscreenable: false, movable: false, resizable: false, minimizable: false,
      maximizable: false, hasShadow: false, roundedCorners: false, skipTaskbar: true,
      webPreferences: {
        preload: this.preload, sandbox: true, contextIsolation: true,
        backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required'
      }
    });
    const contents = window.webContents;
    const record = { id, role, layout, window, ready: false };
    this.records.set(contents, record);
    window.on('closed', () => {
      this.records.delete(contents);
      if (record.ready) {
        this.selectAudioWindow();
        this.notify();
      }
    });
    try {
      this.secure(window);
      window.setAlwaysOnTop(true, 'pop-up-menu');
      if (process.platform === 'darwin') window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      contents.setAudioMuted(true);
      contents.on('before-input-event', (event, input) => {
        if (input.key !== 'Escape' || input.type !== 'keyDown') return;
        event.preventDefault();
        this.closeAll();
      });
      contents.on('render-process-gone', () => { if (!window.isDestroyed()) window.destroy(); });
      return record;
    } catch (error) {
      window.destroy();
      throw error;
    }
  }

  apply(selection) {
    const generation = this.generation;
    const operation = this.queue.then(async () => {
      if (generation !== this.generation) throw new Error('Display setup was cancelled.');
      const screens = this.screen.getAllDisplays();
      const routes = validate(selection, screens, this.operatorDisplay());
      this.closeIdentification();
      const previous = [...this.records.values()];
      const additions = [];
      try {
        const selected = routes.map(route => {
          const existing = previous.find(record => record.id === route.id && record.role === route.role);
          if (existing) return existing;
          const next = this.prepare(route, screens.find(display => display.id === route.id).bounds);
          additions.push(next);
          return next;
        });
        await Promise.all(additions.map(record => record.window.loadFile(this.page, { hash: record.role })));
        if (generation !== this.generation) throw new Error('Display setup was cancelled.');
        const current = this.screen.getAllDisplays();
        validate(routes, current, this.operatorDisplay());
        if (selected.some(record => record.window.isDestroyed())) throw new Error('One of the display windows closed while opening.');
        selected.forEach((record, index) => { record.layout = routes[index].layout; });
        for (const record of additions) {
          record.window.setBounds(current.find(display => display.id === record.id).bounds);
          record.window.showInactive();
          record.ready = true;
        }
        const retained = new Set(selected);
        for (const record of previous) {
          if (!retained.has(record) && !record.window.isDestroyed()) record.window.destroy();
        }
        this.selectAudioWindow();
        this.broadcast();
        this.notify();
        return routes;
      } catch (error) {
        for (const record of additions) {
          if (!record.window.isDestroyed()) record.window.destroy();
        }
        throw error;
      }
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
}

module.exports = { OutputWindows };
