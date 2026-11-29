/**
 * Laufraster für Bots: welche Stellen begehbar sind (keine Wände, kein Wasser, Türen und Brücken frei)
 * und Wegsuche (A*) mit geglätteten Wegen, damit Bots um Häuser, Zäune und Felsen herumlaufen.
 */
export class Nav {
  readonly C: number;
  readonly N: number;
  readonly free: Uint8Array;
  // Arbeitsspeicher der Suche (wiederverwendet, Generationen statt Löschen)
  private g: Float32Array;
  private from: Int32Array;
  private gen: Uint32Array;
  private closed: Uint32Array;
  private stamp = 0;
  private heap: Int32Array;
  private hf: Float32Array;

  constructor(world: number, cell: number, isFree: (x: number, y: number) => boolean) {
    this.C = cell;
    this.N = Math.ceil(world / cell);
    const n = this.N * this.N;
    this.free = new Uint8Array(n);
    for (let j = 0; j < this.N; j++) for (let i = 0; i < this.N; i++) this.free[j * this.N + i] = isFree(i * cell + cell / 2, j * cell + cell / 2) ? 1 : 0;
    this.g = new Float32Array(n);
    this.from = new Int32Array(n);
    this.gen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n);
    this.hf = new Float32Array(n);
  }

  private cellOf(x: number, y: number) {
    const i = Math.min(this.N - 1, Math.max(0, Math.floor(x / this.C)));
    const j = Math.min(this.N - 1, Math.max(0, Math.floor(y / this.C)));
    return j * this.N + i;
  }

  isFreeAt(x: number, y: number) {
    return this.free[this.cellOf(x, y)] === 1;
  }

  /** nächste freie Zelle (falls Start oder Ziel direkt an einer Wand liegt) */
  private nearestFree(c: number, rad = 4) {
    if (this.free[c]) return c;
    const N = this.N, i0 = c % N, j0 = (c - i0) / N;
    let best = -1, bd = Infinity;
    for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= N || j >= N || !this.free[j * N + i]) continue;
      const d = di * di + dj * dj;
      if (d < bd) { bd = d; best = j * N + i; }
    }
    return best;
  }

  /** gerade Linie begehbar? (Abtastung im halben Zellabstand) */
  clear(x0: number, y0: number, x1: number, y1: number) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len / (this.C * 0.5)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (!this.free[this.cellOf(x0 + dx * t, y0 + dy * t)]) return false;
    }
    return true;
  }

  /**
   * Weg von (sx,sy) nach (tx,ty) als Liste von Wegpunkten (ohne Start).
   * maxNodes begrenzt die Rechenzeit; reicht sie nicht, wird ein Teilweg zum besten Punkt geliefert.
   */
  find(sx: number, sy: number, tx: number, ty: number, maxNodes = 6000): { x: number; y: number }[] | null {
    const N = this.N, C = this.C;
    const s = this.nearestFree(this.cellOf(sx, sy));
    const t = this.nearestFree(this.cellOf(tx, ty), 6);
    if (s < 0 || t < 0) return null;
    if (s === t) return [{ x: tx, y: ty }];
    const st = ++this.stamp;
    const ti = t % N, tj = (t - ti) / N;
    const h = (c: number) => {
      const i = c % N, j = (c - i) / N, dx = Math.abs(i - ti), dy = Math.abs(j - tj);
      return (dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)) * 1.02;
    };
    let size = 0;
    const push = (c: number, f: number) => {
      let k = size++;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (this.hf[p] <= f) break;
        this.heap[k] = this.heap[p]; this.hf[k] = this.hf[p]; k = p;
      }
      this.heap[k] = c; this.hf[k] = f;
    };
    const pop = () => {
      const top = this.heap[0];
      const lc = this.heap[--size], lf = this.hf[size];
      let k = 0;
      for (;;) {
        let m = 2 * k + 1;
        if (m >= size) break;
        if (m + 1 < size && this.hf[m + 1] < this.hf[m]) m++;
        if (this.hf[m] >= lf) break;
        this.heap[k] = this.heap[m]; this.hf[k] = this.hf[m]; k = m;
      }
      this.heap[k] = lc; this.hf[k] = lf;
      return top;
    };
    this.gen[s] = st; this.g[s] = 0; this.from[s] = -1;
    push(s, h(s));
    let best = s, bestH = h(s), expanded = 0, found = false;
    while (size > 0) {
      const c = pop();
      if (this.closed[c] === st) continue;
      this.closed[c] = st;
      if (c === t) { found = true; best = t; break; }
      const hc = h(c);
      if (hc < bestH) { bestH = hc; best = c; }
      if (++expanded > maxNodes) break;
      const i = c % N, j = (c - i) / N, gc = this.g[c];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const k = nj * N + ni;
        if (!this.free[k] || this.closed[k] === st) continue;
        // diagonal nur, wenn beide Nachbarn frei sind (nicht über Ecken schneiden)
        if (di && dj && (!this.free[j * N + ni] || !this.free[nj * N + i])) continue;
        const ng = gc + (di && dj ? Math.SQRT2 : 1);
        if (this.gen[k] !== st || ng < this.g[k]) {
          this.gen[k] = st; this.g[k] = ng; this.from[k] = c;
          push(k, ng + h(k));
        }
      }
    }
    // Zellen zurückverfolgen
    const cells: number[] = [];
    for (let c = best; c !== -1 && c !== s; c = this.from[c]) cells.push(c);
    cells.reverse();
    if (!cells.length) return null;
    const pts = cells.map((c) => { const i = c % N; return { x: i * C + C / 2, y: ((c - i) / N) * C + C / 2 }; });
    if (found) pts[pts.length - 1] = this.free[this.cellOf(tx, ty)] ? { x: tx, y: ty } : pts[pts.length - 1];
    // glätten: von jedem Punkt aus so weit wie möglich geradeaus
    const out: { x: number; y: number }[] = [];
    let ax = sx, ay = sy, k = 0;
    while (k < pts.length) {
      let far = k;
      for (let m = Math.min(pts.length - 1, k + 40); m > k; m--) {
        if (this.clear(ax, ay, pts[m].x, pts[m].y)) { far = m; break; }
      }
      out.push(pts[far]);
      ax = pts[far].x; ay = pts[far].y;
      k = far + 1;
    }
    return out;
  }
}
