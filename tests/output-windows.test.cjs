const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { OutputWindows } = require('../app/output-windows.cjs');

function fixture() {
  let displays = [1, 2, 3, 4].map(id => ({ id, bounds: { x: id * 1200, y: 0, width: 1200, height: 800 } }));
  const windows = [];
  let failLoadAt;
  class Window extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.webContents = new EventEmitter();
      this.webContents.mainFrame = {};
      this.webContents.setAudioMuted = muted => { this.muted = muted; };
      this.webContents.send = (...message) => { this.lastMessage = message; };
      windows.push(this);
    }
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    loadFile(_file, { hash, query }) { this.hash = hash; this.query = query; return this.options.x === failLoadAt ? Promise.reject(new Error('Renderer failed')) : Promise.resolve(); }
    showInactive() { this.visible = true; }
    setBounds(bounds) { this.bounds = bounds; }
    isDestroyed() { return this.destroyed === true; }
    close() { this.destroy(); }
    destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed'); } }
  }
  let primary = 1, notifications = 0;
  const output = new OutputWindows({
    BrowserWindow: Window, screen: { getAllDisplays: () => displays }, operatorDisplay: () => primary,
    secure: () => {}, notify: () => { notifications++; },
    snapshot: role => ({ mode: 'slide', role }), page: 'index.html', preload: 'output-preload.cjs'
  });
  return {
    output, windows, notifications: () => notifications, setOperatorDisplay: id => { primary = id; }, failLoad: id => { failLoadAt = id * 1200; },
    changeDisplays: next => { displays = next; output.syncBounds(); }, displays: () => displays
  };
}

const route = (id, role = 'audience') => ({ id, role });

test('routes multiple audience screens and a stage screen with one audible audience window', async () => {
  const { output, windows, failLoad } = fixture();
  const routes = [route(2), route(3), route(4, 'stage')];
  failLoad(4);
  await assert.rejects(output.apply(routes), /Renderer failed/);
  assert.equal(output.size, 0);
  assert(windows.every(window => window.destroyed && !window.visible));

  failLoad(0);
  await output.apply(routes);
  const [audience, secondary, stage] = windows.slice(-3);
  assert.equal(output.role(2), 'audience');
  assert.equal(output.role(3), 'audience');
  assert.equal(output.role(4), 'stage');
  assert.equal(audience.muted, false);
  assert.equal(secondary.muted, true);
  assert.equal(stage.muted, true);
  assert.equal(stage.hash, 'stage');
  assert.equal(output.sender({ sender: stage.webContents, senderFrame: {} }), undefined);
  assert.equal(output.sender({ sender: stage.webContents, senderFrame: stage.webContents.mainFrame }).role, 'stage');
  output.broadcast();
  assert.deepEqual(audience.lastMessage, ['audience-event', { mode: 'slide', role: 'audience' }]);
  assert.deepEqual(stage.lastMessage, ['audience-event', { mode: 'slide', role: 'stage' }]);
});

test('keeps existing outputs through route changes, unplugging, and fullscreen bounds changes', async () => {
  const { output, windows, displays, changeDisplays } = fixture();
  await output.apply([route(2)]);
  const [first] = windows;
  await output.apply([route(2), route(3)]);
  const [, second] = windows;
  assert.equal(first.destroyed, undefined);
  assert.equal(first.muted, false);
  assert.equal(second.muted, true);
  const changed = { id: 3, bounds: { x: 2400, y: 0, width: 1400, height: 950 } };
  changeDisplays([displays()[0], changed]);
  assert.equal(first.destroyed, true);
  assert.equal(second.muted, false);
  assert.deepEqual(second.bounds, changed.bounds);
  assert.equal(output.role(3), 'audience');
  await output.apply([]);
  assert.equal(output.size, 0);
});

test('blocks the operator display and duplicate screen assignments', async () => {
  const { output, setOperatorDisplay } = fixture();
  await assert.rejects(output.apply([route(1)]), /Ilumin8 is open/);
  await assert.rejects(output.apply([route(2), route(2, 'stage')]), /once/);
  await assert.rejects(output.apply([route(2, 'stage'), route(3, 'stage')]), /one stage/);
  await output.apply(2);
  setOperatorDisplay(2);
  output.syncBounds();
  assert.equal(output.size, 0);
});

test('routes Stream independently, preserves its layout, and Escape closes every output', async () => {
  const { output, windows } = fixture();
  const stream = { id: 3, role: 'stream', layout: 'lower-third' };
  const routes = [route(2), stream, route(4, 'stage')];
  assert.deepEqual(await output.apply(routes), routes);
  assert.equal(windows[1].hash, 'stream');
  assert.equal(windows[1].muted, true);
  await assert.rejects(output.apply([stream, { id: 4, role: 'stream' }]), /one stream/);
  windows[1].webContents.emit('before-input-event', { preventDefault() {} }, { key: 'Escape', type: 'keyDown' });
  assert.equal(output.size, 0);
});

test('identification is confined to the chosen display and closes during output setup', async () => {
  const { output, windows, displays, changeDisplays } = fixture();
  const identify = id => output.identify(id, { name: 'Projector', role: 'Audience' });
  await assert.rejects(identify(1), /extended display/);
  await identify(2);
  const [first] = windows;
  assert.equal(first.hash, 'identify-display');
  assert.equal(first.query.role, 'Audience');
  assert.deepEqual(first.bounds, displays()[1].bounds);
  assert.equal(first.visible, true);
  assert.equal(output.size, 0);
  await identify(3);
  assert.equal(first.destroyed, true);
  changeDisplays(displays().filter(display => display.id !== 3));
  assert.equal(windows[1].destroyed, true);
  await identify(2);
  await output.apply([route(2)]);
  assert.equal(windows[2].destroyed, true);
  await assert.rejects(identify(2), /Stop presentation displays/);
  assert.equal(output.size, 1);
});
