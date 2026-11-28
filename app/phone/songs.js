'use strict';

function createPhoneSongs(request, changed) {
  const get = id => document.getElementById(id);
  const tabs = get('phone-tabs');
  const section = get('phone-songs');
  const form = get('song-edit');
  const library = get('song-library');
  const search = get('song-search');
  const results = get('song-results');
  const notice = get('song-notice');
  const add = get('new-song');
  const save = get('save-song');
  const title = get('song-title');
  const lyrics = get('song-lyrics');
  const camera = get('song-camera');
  const video = get('song-video');
  const hint = get('camera-hint');
  const shutter = get('take-photo');
  const auto = get('auto-capture');
  const photo = get('song-photo');
  let available = false;
  let tab = 'slides';
  let schedule;
  let itemId;
  let queryVersion = 0;
  let draftVersion = 0;
  let searchTimer;
  let busy = false;
  let cameraVersion = 0;
  let cameraTimer;
  let stream;
  let autoFrames = 0;
  let previousFrame;
  const sample = document.createElement('canvas');
  sample.width = 160;
  sample.height = 210;
  const sampleContext = sample.getContext('2d', { willReadFrequently: true });

  function message(value = '') {
    notice.textContent = value;
    notice.hidden = !value;
  }

  function requireSuccess(result) {
    if (result.status >= 200 && result.status < 300) return result.body;
    throw new Error(result.body?.error ?? 'Couldn’t reach Ilumin8. Try again.');
  }

  function setBusy(active) {
    busy = active;
    form.setAttribute('aria-busy', String(active));
    for (const control of [add, save, title, lyrics, get('open-camera'), get('choose-photo')]) control.disabled = active;
    for (const button of results.querySelectorAll('button')) button.disabled = active;
  }

  function stopCamera() {
    cameraVersion++;
    clearInterval(cameraTimer);
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    video.srcObject = null;
    camera.hidden = true;
    camera.removeAttribute('data-ready');
    autoFrames = 0;
    previousFrame = undefined;
  }

  function render() {
    tabs.hidden = !available;
    section.hidden = !available || tab !== 'songs';
    get('show-slides').setAttribute('aria-pressed', String(tab === 'slides'));
    get('show-songs').setAttribute('aria-pressed', String(tab === 'songs'));
  }

  function setAvailable(value) {
    if (value === available) return;
    available = value;
    if (!value) {
      stopCamera();
      queryVersion++;
    } else if (tab === 'songs' && form.hidden) void list();
    render();
  }

  function chooseTab(value) {
    if (value === tab) return;
    tab = value;
    if (tab === 'slides') stopCamera();
    else if (form.hidden) void list();
    render();
    changed();
  }

  async function list() {
    const version = ++queryVersion;
    try {
      const data = requireSuccess(await request('/remote/songs?q=' + encodeURIComponent(search.value)));
      if (version !== queryVersion) return;
      schedule = data.schedule;
      get('song-schedule').textContent = schedule?.name ?? 'Schedule';
      results.replaceChildren(...data.songs.map(song => {
        const row = document.createElement('li');
        const label = document.createElement('span');
        label.dir = 'auto';
        label.textContent = song.title;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'song-action';
        button.textContent = 'Add';
        button.setAttribute('aria-label', 'Add ' + song.title);
        button.disabled = !schedule || busy;
        button.addEventListener('click', () => void addSong(song.id));
        row.append(label, button);
        return row;
      }));
      if (!data.songs.length) {
        const empty = document.createElement('li');
        empty.textContent = 'No matching songs.';
        results.append(empty);
      }
      add.disabled = !schedule || busy;
      if (!schedule) message('Open a schedule on the Ilumin8 computer first.');
    } catch (error) {
      if (version === queryVersion) message(error.message);
    }
  }

  function closeDraft() {
    draftVersion++;
    stopCamera();
    form.hidden = true;
    library.hidden = false;
    add.hidden = false;
    itemId = undefined;
    title.value = lyrics.value = '';
  }

  async function addSong(id, song) {
    if (busy || !schedule) return;
    const version = draftVersion;
    setBusy(true);
    message('');
    try {
      const result = await request('/remote/songs/add', { data: { scheduleId: schedule.id, itemId: id, song } });
      if (result.status === 409) await list();
      const value = requireSuccess(result);
      if (version !== draftVersion) return;
      if (song) closeDraft();
      message(value.added ? 'Added to ' + value.title + '.' : 'Already in ' + value.title + '.');
    } catch (error) {
      if (version === draftVersion) message(error.message);
    } finally {
      setBusy(false);
      add.disabled = !schedule;
    }
  }

  function region(width, height) {
    // Match the centered 3:4 viewfinder and its 8% inset on the phone.
    const cropWidth = Math.min(width, height * 0.75);
    const cropHeight = Math.min(height, width / 0.75);
    return [(width - cropWidth * 0.84) / 2, (height - cropHeight * 0.84) / 2, cropWidth * 0.84, cropHeight * 0.84];
  }

  function measureFrame() {
    if (video.readyState < 2 || !sampleContext) return;
    sampleContext.drawImage(video, ...region(video.videoWidth, video.videoHeight), 0, 0, sample.width, sample.height);
    const rgba = sampleContext.getImageData(0, 0, sample.width, sample.height).data;
    const luma = new Uint8Array(sample.width * sample.height);
    for (let index = 0; index < luma.length; index++) {
      const source = index * 4;
      luma[index] = (rgba[source] * 54 + rgba[source + 1] * 183 + rgba[source + 2] * 19) >> 8;
    }
    let squaredEdges = 0;
    let difference = 0;
    let samples = 0;
    for (let y = 1; y < sample.height - 1; y++) {
      for (let x = 1; x < sample.width - 1; x++) {
        const i = y * sample.width + x;
        const edge = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - sample.width] - luma[i + sample.width];
        squaredEdges += edge * edge;
        if (previousFrame) difference += Math.abs(luma[i] - previousFrame[i]);
        samples++;
      }
    }
    const sharp = squaredEdges / samples > 115;
    const steady = !!previousFrame && difference / samples < 6;
    previousFrame = luma;
    autoFrames = sharp && steady ? autoFrames + 1 : 0;
    const ready = autoFrames >= 4;
    camera.toggleAttribute('data-ready', ready);
    const feedback = !sharp ? 'Move closer or add light so the lyrics are sharp.' : !steady ? 'Hold the phone steady.' : 'Keep the lyrics inside the guide.';
    if (hint.textContent !== feedback) hint.textContent = feedback;
    if (ready && auto.checked) void capture();
  }

  async function startCamera() {
    if (busy || stream) return;
    message('');
    const version = ++cameraVersion;
    let next;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error();
      next = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 }
      } });
      if (version !== cameraVersion || section.hidden || form.hidden) {
        next.getTracks().forEach(track => track.stop());
        return;
      }
      stream = next;
      const track = stream.getVideoTracks()[0];
      const capabilities = track.getCapabilities?.();
      if (capabilities?.focusMode?.includes('continuous')) {
        void track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
      if (capabilities?.imageStabilization === true) {
        void track.applyConstraints({ advanced: [{ imageStabilization: true }] }).catch(() => {});
      }
      camera.hidden = false;
      shutter.disabled = true;
      video.srcObject = stream;
      await video.play();
      if (version !== cameraVersion) return;
      shutter.disabled = false;
      cameraTimer = setInterval(measureFrame, 230);
    } catch {
      if (version !== cameraVersion) return;
      stopCamera();
      message('Camera access is unavailable. Take a photo with your camera app, then choose it here.');
    }
  }

  async function scan(read) {
    if (busy || !available) return;
    const version = draftVersion;
    setBusy(true);
    message('Reading lyrics on this phone…');
    try {
      const result = await read();
      if (version !== draftVersion) return;
      lyrics.value = [lyrics.value.trim(), result.text].filter(Boolean).join('\n\n').slice(0, 18000);
      message(result.needsReview ? 'Some words were unclear. Check the text or try a sharper photo.' : 'Lyrics scanned. Check the text before adding the song.');
    } catch (error) {
      if (version === draftVersion) message(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function capture() {
    if (video.readyState < 2 || busy) return;
    const picture = songScanCanvas(video, region(video.videoWidth, video.videoHeight));
    stopCamera();
    await scan(() => recognizeSongPages([picture]));
  }

  get('show-slides').addEventListener('click', () => chooseTab('slides'));
  get('show-songs').addEventListener('click', () => chooseTab('songs'));
  search.addEventListener('input', () => {
    queryVersion++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void list(), 200);
  });
  add.addEventListener('click', () => {
    if (!form.hidden || !schedule) return;
    draftVersion++;
    itemId = crypto.randomUUID();
    message('');
    library.hidden = true;
    form.hidden = false;
    add.hidden = true;
    title.value = search.value.trim().slice(0, 200);
    title.focus();
  });
  get('cancel-song').addEventListener('click', () => { closeDraft(); message(''); });
  get('open-camera').addEventListener('click', () => void startCamera());
  get('close-camera').addEventListener('click', stopCamera);
  get('choose-photo').addEventListener('click', () => photo.click());
  shutter.addEventListener('click', () => void capture());
  photo.addEventListener('change', () => {
    const file = photo.files?.[0];
    photo.value = '';
    if (!file) return;
    stopCamera();
    void scan(() => readSongScan(file));
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (itemId) void addSong(itemId, { title: title.value, lyrics: lyrics.value });
  });
  window.addEventListener('pagehide', stopCamera);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });
  return { setAvailable, selected: () => available && tab === 'songs' };
}
