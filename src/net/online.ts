/**
 * Direktverbindung zwischen zwei Spielern per Raum-Code (WebRTC über PeerJS).
 * Ein kostenloser öffentlicher Vermittlungs-Server hilft nur beim Verbinden; danach läuft alles direkt.
 */
import Peer, { DataConnection } from 'peerjs';

const PREFIX = 'zonerush-raum-';
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');

export type OnlineRole = 'host' | 'guest';
export class Online {
  role: OnlineRole | null = null;
  code = '';
  connected = false;
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  onStatus: (text: string, state: 'wait' | 'ok' | 'error' | 'closed') => void = () => {};
  onData: (d: unknown) => void = () => {};

  /** Raum erstellen: wartet auf einen Freund mit dem Code */
  host() {
    this.close();
    this.role = 'host';
    this.code = makeCode();
    this.onStatus('Raum wird erstellt…', 'wait');
    const peer = new Peer(PREFIX + this.code, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => this.onStatus('Warte auf deinen Freund…', 'wait'));
    peer.on('connection', (c) => {
      if (this.conn) { c.close(); return; } // nur ein Gast (Duo)
      this.attach(c);
    });
    peer.on('error', (e) => {
      if ((e as { type?: string }).type === 'unavailable-id') { this.host(); return; } // Code schon vergeben: neuen nehmen
      this.onStatus(errText(e), 'error');
    });
  }

  /** Raum beitreten mit dem Code des Freundes */
  join(code: string) {
    this.close();
    this.role = 'guest';
    this.code = code.trim().toUpperCase();
    this.onStatus('Verbinde…', 'wait');
    const peer = new Peer({ debug: 0 });
    this.peer = peer;
    peer.on('open', () => {
      const c = peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      this.attach(c);
      setTimeout(() => { if (!this.connected && this.peer === peer) this.onStatus('Keine Verbindung. Stimmt der Code? Ist der Raum noch offen?', 'error'); }, 12000);
    });
    peer.on('error', (e) => this.onStatus((e as { type?: string }).type === 'peer-unavailable' ? 'Raum nicht gefunden. Prüfe den Code.' : errText(e), 'error'));
  }

  private attach(c: DataConnection) {
    this.conn = c;
    c.on('open', () => { this.connected = true; this.onStatus('Verbunden!', 'ok'); });
    c.on('data', (d) => this.onData(d));
    c.on('close', () => { this.connected = false; this.conn = null; this.onStatus('Verbindung beendet', 'closed'); });
    c.on('error', (e) => this.onStatus(errText(e), 'error'));
  }

  send(d: unknown) {
    if (this.conn && this.connected) this.conn.send(d);
  }

  close() {
    this.conn?.close();
    this.peer?.destroy();
    this.conn = null; this.peer = null; this.connected = false; this.role = null;
  }
}

function errText(e: unknown) {
  const t = (e as { type?: string }).type ?? '';
  if (t === 'network' || t === 'server-error' || t === 'socket-error') return 'Vermittlungs-Server nicht erreichbar. Internet prüfen.';
  if (t === 'browser-incompatible') return 'Dieser Browser kann keine Direktverbindung.';
  return 'Verbindungsfehler' + (t ? ` (${t})` : '');
}
