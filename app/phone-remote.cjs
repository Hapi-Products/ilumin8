const { lyricParts } = require('./core.cjs');
const { followCues } = require('./song-order.mjs');
const { createHash, randomBytes, randomUUID } = require('node:crypto');

const inviteDuration = 2 * 60 * 1000;
const approvalDuration = 2 * 60 * 1000;
const sessionDuration = 8 * 60 * 60 * 1000;
const sessionLimit = 8;
const onlineFor = 8000;
const serviceModes = ['control', 'view', 'blocked'];
const hash = value => createHash('sha256').update(value).digest('hex');

class PhoneRemoteError extends Error {
  constructor(status, message, state) {
    super(message);
    this.status = status;
    this.state = state;
  }
}

function cue(slide, repeat) {
  if (!slide) return null;
  const { label, text, secondary, heading } = slide;
  return { label, text, secondary, heading, ...(repeat && { repeat }) };
}

class PhoneRemote {
  sessions = new Map();
  attempts = new Map();
  invite = null;
  displayRevision = 0;

  constructor(presentation, now = Date.now, { serviceId = () => '', getAccess, setAccess } = {}) {
    this.serviceId = serviceId;
    this.getAccess = getAccess;
    this.saveAccess = setAccess;
    this.accessByService = new Map();
    this.presentation = presentation;
    this.now = now;
    this.lastLive = presentation.state.live;
    this.lastMode = presentation.state.mode;
    this.lastPart = presentation.state.part;
    this.lastRange = presentation.state.lyricRange;
  }

  rules() {
    const service = this.serviceId();
    let rules = this.accessByService.get(service);
    if (!rules) {
      if (this.accessByService.size >= 50) this.accessByService.delete(this.accessByService.keys().next().value);
      rules = new Map(Object.entries(this.getAccess?.(service) ?? {}));
      this.accessByService.set(service, rules);
    }
    return rules;
  }

  access(session) { return this.rules().get(session.participant.id) ?? 'control'; }

  status() {
    const time = this.now();
    const approvalRequests = [];
    const participants = new Map();
    let paired = 0;
    for (const [key, session] of this.sessions) {
      if (session.expiresAt <= time) this.sessions.delete(key);
      else if (session.request) approvalRequests.push({ ...session.request });
      else {
        paired++;
        const person = session.participant;
        const previous = participants.get(person.id);
        participants.set(person.id, {
          ...person, access: this.access(session),
          online: time - session.lastSeen < onlineFor || previous?.online === true,
          scheduleAccess: session.scheduleAccess || previous?.scheduleAccess === true,
          timerAccess: session.timerAccess || previous?.timerAccess === true,
          slideAccess: session.slideAccess || previous?.slideAccess === true
        });
      }
    }
    if (this.invite?.expiresAt <= time) this.invite = null;
    return { paired, inviteExpiresAt: this.invite?.expiresAt ?? null, approvalRequests, participants: [...participants.values()] };
  }

  setAccess(input) {
    const { id, access } = input ?? {};
    if (!serviceModes.includes(access) || !this.status().participants.some(person => person.id === id)) {
      throw new Error('Choose a person connected to this service and a valid access level.');
    }
    const rules = this.rules();
    if (access === 'control') rules.delete(id);
    else rules.set(id, access);
    this.saveAccess?.(this.serviceId(), Object.fromEntries(rules));
  }

  createInvite(origin, options = {}) {
    this.status();
    if (this.sessions.size >= sessionLimit) throw new Error('Disconnect phones before pairing another device.');
    const { scheduleAccess = false, timerAccess = false, slideAccess = true, stationId } =
      typeof options === 'boolean' ? { scheduleAccess: options } : options;
    const code = randomBytes(24).toString('hex');
    const expiresAt = this.now() + inviteDuration;
    this.invite = { hash: hash(code), expiresAt, scheduleAccess, timerAccess, slideAccess, stationId };
    const url = origin + '/remote' + (stationId ? '?stati=' + encodeURIComponent(stationId) : '') + '#' + code;
    return { url, expiresAt };
  }

  disconnect() {
    this.sessions.clear();
    this.attempts.clear();
    this.invite = null;
  }

  pair(code, address, resolveIdentity) {
    const time = this.now();
    this.status();
    if (!this.invite) throw new PhoneRemoteError(401, 'This pairing code has expired or already been used.');
    for (const [key, attempt] of this.attempts) {
      if (attempt.at + 60000 <= time) this.attempts.delete(key);
    }
    const attempt = this.attempts.get(address) ?? { at: time, count: 0 };
    if (attempt.count >= 12 || (!this.attempts.has(address) && this.attempts.size >= 64)) {
      throw new PhoneRemoteError(429, 'Too many pairing attempts. Try again in a minute.');
    }
    attempt.count++;
    this.attempts.set(address, attempt);
    if (typeof code !== 'string' || !/^[a-f0-9]{48}$/.test(code) || hash(code) !== this.invite.hash) {
      throw new PhoneRemoteError(401, 'This pairing code is invalid or expired.');
    }
    if (this.sessions.size >= sessionLimit) throw new PhoneRemoteError(409, 'All phone slots are in use.');
    const invitation = this.invite;
    if (invitation.checking) throw new PhoneRemoteError(409, 'This pairing code is already being checked.');
    if (!resolveIdentity) {
      if (invitation.stationId) throw new PhoneRemoteError(403, 'Scan this code in the Stați app while signed in.');
      return this.completePair(invitation);
    }
    if (!invitation.stationId) throw new PhoneRemoteError(403, 'This invitation does not support a Stați profile.');
    invitation.checking = true;
    return Promise.resolve().then(() => resolveIdentity(invitation.hash, invitation.stationId))
      .then(identity => this.completePair(invitation, identity)).finally(() => { invitation.checking = false; });
  }

  completePair(invitation, identity) {
    const time = this.now();
    if (this.invite !== invitation || invitation.expiresAt <= time) {
      throw new PhoneRemoteError(401, 'This pairing code has expired or already been used.');
    }
    const { scheduleAccess, timerAccess, slideAccess } = invitation;
    const id = randomUUID();
    const participant = identity ? { ...identity, verified: true } : { id, firstName: 'Phone', verified: false };
    if (this.rules().get(participant.id) === 'blocked') {
      throw new PhoneRemoteError(403, 'Your access to this service is blocked.');
    }
    this.invite = null;
    this.attempts.clear();
    const token = randomBytes(32).toString('base64url');
    this.sessions.set(hash(token), {
      request: { id, requestedAt: time, ...(scheduleAccess ? { scheduleAccess } : {}),
        ...(timerAccess ? { timerAccess } : {}), ...(identity ? { label: identity.firstName } : {}) },
      participant, scheduleAccess, timerAccess, slideAccess,
      expiresAt: time + approvalDuration, windowStart: time, requests: 0
    });
    return { token, pending: true };
  }

  pendingSession(id) {
    this.status();
    for (const entry of this.sessions) {
      if (entry[1].request && entry[1].request.id === id) return entry;
    }
    throw new Error('This phone request is no longer available.');
  }

  approve(id) {
    const [, session] = this.pendingSession(id);
    const time = this.now();
    Object.assign(session, { request: null, expiresAt: time + sessionDuration, windowStart: time, requests: 0, lastSeen: time });
  }

  decline(id) {
    const [key] = this.pendingSession(id);
    this.sessions.delete(key);
  }

  authenticate(header, { charge = true, allowPending = false, permission } = {}) {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? '')?.[1];
    const key = token && hash(token);
    const session = key && this.sessions.get(key);
    const time = this.now();
    if (!session || session.expiresAt <= time) {
      if (key) this.sessions.delete(key);
      throw new PhoneRemoteError(401, 'Pair this phone again to reconnect.');
    }
    if (charge) {
      if (session.windowStart + 1000 <= time) Object.assign(session, { windowStart: time, requests: 0 });
      if (++session.requests > 20) throw new PhoneRemoteError(429, 'Slow down and try again.');
    }
    if (session.request && !allowPending) throw new PhoneRemoteError(403, 'Approve this phone in Ilumin8.');
    const access = this.access(session);
    if (access === 'blocked') throw new PhoneRemoteError(403, 'Your access to this service is blocked.', { access });
    if (permission && (access !== 'control' || !session[permission])) {
      throw new PhoneRemoteError(403, 'This phone does not have permission for that action.', { access });
    }
    if (!session.request) session.lastSeen = time;
    return session;
  }

  snapshot() {
    const { live, mode, part, lyricRange } = this.presentation.state;
    if (live !== this.lastLive || mode !== this.lastMode || part !== this.lastPart || lyricRange !== this.lastRange) {
      this.lastLive = live;
      this.lastMode = mode;
      this.lastPart = part;
      this.lastRange = lyricRange;
      this.displayRevision++;
    }
    const index = live?.index ?? 0;
    const cues = followCues(live);
    return {
      revision: this.displayRevision,
      mode,
      part,
      ...(lyricRange && {
        lyricRange,
        canPrevious: index > 0 || part > 0,
        canNext: index + 1 < live.slides.length || part + 1 < lyricParts(live, index).length
      }),
      title: live?.title ?? null,
      index,
      count: live?.slides.length ?? 0,
      current: cue(cues.current, cues.currentRepeat),
      next: cue(cues.next, cues.nextRepeat)
    };
  }

  step(input) {
    const { direction, revision } = input ?? {};
    if (!['previous', 'next'].includes(direction) || !Number.isSafeInteger(revision) || revision < 0) {
      throw new PhoneRemoteError(400, 'Use Previous or Next from the current cue.');
    }
    const state = this.snapshot();
    if (state.revision !== revision || state.count === 0) {
      throw new PhoneRemoteError(409, 'The live cue changed. Try again.', state);
    }
    this.presentation.command(state.lyricRange ? direction + '-part' : direction);
    return this.snapshot();
  }
}

module.exports = { PhoneRemote, PhoneRemoteError };
