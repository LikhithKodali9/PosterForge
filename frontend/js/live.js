/*
 * live.js - Real-time collaboration ("live mode").
 *
 * Two people editing the same poster see each other's changes and cursors.
 *
 * Transport depends on the mode:
 *   - Server mode: a WebSocket to FastAPI (/ws/posters/{id}). The server
 *     relays every message to everyone else in the same "room".
 *   - Demo mode:   BroadcastChannel, a browser API that lets tabs of the same
 *     site talk to each other. Open the same poster in two tabs to try it!
 *
 * Messages are small JSON objects:
 *   { type: 'hello' | 'here' | 'bye', peer }
 *   { type: 'doc', peer, doc, rev }          full document after a change
 *   { type: 'cursor', peer, x, y }           pointer position (poster coords)
 *   { type: 'presence', peers: [...] }       (server mode) who is in the room
 *
 * Conflict strategy: "last write wins" on the whole document. Simple and
 * predictable for a poster; a production app could use CRDTs (e.g. Yjs).
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});

  const COLORS = ['#ff5c8a', '#5ce1ff', '#ffc85c', '#7cff9b', '#b18cff', '#ff9b5c'];

  class LiveSession {
    /**
     * @param {string} posterId
     * @param {{id:string,name:string}} user
     * @param {(msg:object)=>void} onMessage
     */
    constructor(posterId, user, onMessage) {
      this.posterId = posterId;
      this.onMessage = onMessage;
      const sessionId = Math.random().toString(36).slice(2, 8);
      this.peer = {
        id: (user ? user.id : 'guest') + ':' + sessionId,
        name: user ? user.name : 'Guest',
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
      };
      this.peers = new Map(); // id -> { peer, lastSeen }
      this.status = 'connecting';
      this.lastCursorSent = 0;
      this.connect();
    }

    connect() {
      if (PF.api.mode === 'server' && 'WebSocket' in window) this.connectWebSocket();
      else this.connectBroadcast();
    }

    connectBroadcast() {
      if (!('BroadcastChannel' in window)) { this.setStatus('offline'); return; }
      this.channel = new BroadcastChannel('posterforge-live-' + this.posterId);
      this.channel.onmessage = (e) => this.receive(e.data);
      this.sendRaw({ type: 'hello', peer: this.peer });
      // Heartbeat so tabs that close without saying "bye" disappear.
      this.heartbeat = setInterval(() => {
        this.sendRaw({ type: 'here', peer: this.peer });
        const cutoff = Date.now() - 12000;
        let changed = false;
        this.peers.forEach((v, k) => { if (v.lastSeen < cutoff) { this.peers.delete(k); changed = true; } });
        if (changed) this.emitPresence();
      }, 4000);
      this.setStatus('live');
    }

    connectWebSocket(attempt = 0) {
      const url = PF.api.wsUrl(this.posterId) + '&name=' + encodeURIComponent(this.peer.name) +
        '&peer=' + encodeURIComponent(this.peer.id) + '&color=' + encodeURIComponent(this.peer.color);
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => { this.wsOpened = true; this.setStatus('live'); };
      ws.onmessage = (e) => { try { this.receive(JSON.parse(e.data)); } catch { /* ignore bad frames */ } };
      ws.onclose = () => {
        if (this.closed) return;
        // Server without WebSocket support (e.g. AWS Lambda behind API Gateway HTTP API):
        // fall back to same-browser live mode instead of retrying forever.
        if (!this.wsOpened && attempt >= 1) { this.ws = null; this.connectBroadcast(); return; }
        this.setStatus('reconnecting');
        // Exponential backoff: 1s, 2s, 4s ... max 15s.
        const wait = Math.min(15000, 1000 * 2 ** attempt);
        this.retry = setTimeout(() => this.connectWebSocket(attempt + 1), wait);
      };
    }

    setStatus(s) { this.status = s; this.onMessage({ type: 'status', status: s }); }

    sendRaw(msg) {
      if (this.channel) this.channel.postMessage(msg);
      else if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
    }

    receive(msg) {
      if (!msg || (msg.peer && msg.peer.id === this.peer.id)) return;
      if (msg.type === 'presence') { // server tells us who is here
        this.peers = new Map(msg.peers.filter((p) => p.id !== this.peer.id).map((p) => [p.id, { peer: p, lastSeen: Date.now() }]));
        this.emitPresence();
        return;
      }
      if (msg.peer) {
        const isNew = !this.peers.has(msg.peer.id);
        this.peers.set(msg.peer.id, { peer: msg.peer, lastSeen: Date.now() });
        if (msg.type === 'hello') this.sendRaw({ type: 'here', peer: this.peer }); // introduce ourselves back
        if (isNew) this.emitPresence();
      }
      if (msg.type === 'bye' && msg.peer) { this.peers.delete(msg.peer.id); this.emitPresence(); return; }
      if (msg.type === 'doc' || msg.type === 'cursor') this.onMessage(msg);
    }

    emitPresence() {
      this.onMessage({ type: 'peers', peers: [...this.peers.values()].map((v) => v.peer) });
    }

    sendDoc(doc, title) { this.sendRaw({ type: 'doc', peer: this.peer, doc, title, at: Date.now() }); }

    /** Cursor updates are throttled to ~20 per second. */
    sendCursor(x, y) {
      const t = Date.now();
      if (t - this.lastCursorSent < 50) return;
      this.lastCursorSent = t;
      this.sendRaw({ type: 'cursor', peer: this.peer, x: Math.round(x), y: Math.round(y) });
    }

    close() {
      this.closed = true;
      this.sendRaw({ type: 'bye', peer: this.peer });
      clearInterval(this.heartbeat);
      clearTimeout(this.retry);
      if (this.channel) this.channel.close();
      if (this.ws) this.ws.close();
    }
  }

  PF.LiveSession = LiveSession;
})(typeof self !== 'undefined' ? self : this);
