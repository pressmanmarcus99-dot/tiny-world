// Lucky Strike's tables from the player's chair: you sit down, the camera looks over your shoulder at the felt, and you play with the keys.
// Cards, chips, the wheel and the ball are 3D meshes on the table; card faces and amounts are labels pinned to them. The state of every
// table comes from the server (server/casino.ts), so everybody in the room sees the same hands and the same spin.
import type { Game } from '../game/game';
import type { GpuMesh } from '../engine/renderer';
import { MeshBuilder, hex } from '../engine/mesh';
import { mat4Multiply, mat4RotationZ, mat4Translation, type Mat4 } from '../engine/mat4';
import { projectPoint } from './avatars';
import type { WorldClient } from '../net/worldClient';
import type { Wallet } from './save';
import { RANKS, SUITS, colourOf, type Card, type RouletteBet } from './casino';
import { TABLES, dealerPos, money, seatPos, stakeText, tableById, tableTop, type TableDef } from './casinoTables';

type Msg = Record<string, any>;
const Z = 0.9; // the top of the felt
export const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const CHIP_COLOR: Array<[number, number]> = [[5, 0xc8312a], [25, 0x2f9a4a], [100, 0x1c1c22], [500, 0x7a3aa8], [1000, 0xe0b020], [5000, 0xe07a20], [25000, 0x2aa8a0], [100000, 0xf0f0e8]];
/** Break an amount into chips (largest first), at most `max` of them. */
export function chipsFor(amount: number, denoms: number[], max = 14): number[] {
  const d = [...denoms].sort((a, b) => b - a);
  const out: number[] = [];
  let left = Math.floor(amount);
  for (const v of d) while (left >= v && out.length < max) { out.push(v); left -= v; }
  if (left > 0 && out.length < max) out.push(d[d.length - 1]);
  return out;
}

export interface RlCell { id: string; u: number; v: number; w: number; h: number; bet: { t: RouletteBet['t']; n?: number }; label: string; fill: number }
export const RL_CELLS: RlCell[] = (() => {
  const cells: RlCell[] = [{ id: 'num0', u: -2.75, v: 0.08, w: 0.3, h: 0.84, bet: { t: 'num', n: 0 }, label: '0', fill: 0x1f7a3a }];
  for (let c = 0; c < 12; c++) for (let r = 0; r < 3; r++) {
    const n = 3 * c + r + 1;
    cells.push({ id: `num${n}`, u: -2.4 + c * 0.27 + 0.135, v: -0.2 + r * 0.28, w: 0.25, h: 0.26, bet: { t: 'num', n }, label: String(n), fill: colourOf(n) === 'red' ? 0xb02424 : 0x16161a });
  }
  for (let r = 0; r < 3; r++) cells.push({ id: `col${r + 1}`, u: 1.0, v: -0.2 + r * 0.28, w: 0.3, h: 0.26, bet: { t: 'col', n: r + 1 }, label: '2:1', fill: 0x24663a });
  for (let j = 0; j < 3; j++) cells.push({ id: `dozen${j + 1}`, u: -2.4 + (j * 4 + 2) * 0.27, v: -0.5, w: 1.06, h: 0.26, bet: { t: 'dozen', n: j + 1 }, label: ['1st 12', '2nd 12', '3rd 12'][j], fill: 0x24663a });
  const outs: Array<[RouletteBet['t'], string, number]> = [['low', '1-18', 0x24663a], ['even', 'EVEN', 0x24663a], ['red', 'RED', 0xb02424], ['black', 'BLACK', 0x16161a], ['odd', 'ODD', 0x24663a], ['high', '19-36', 0x24663a]];
  outs.forEach(([t, label, fill], i) => cells.push({ id: t, u: -2.4 + (i * 2 + 1) * 0.27 * 1.0 * 1.0 + 0, v: -0.78, w: 0.52, h: 0.26, bet: { t }, label, fill }));
  return cells;
})();
const cellOf = (id: string): RlCell | undefined => RL_CELLS.find((c) => c.id === id);
const betCellId = (b: Msg): string => (b.t === 'num' || b.t === 'dozen' || b.t === 'col' ? `${b.t}${b.n}` : b.t);

interface Item { x: number; y: number; z: number; text: string; kind: 'card' | 'pill' | 'num'; red?: boolean; hot?: boolean }
export interface CasinoCtx {
  game: Game;
  net: WorldClient;
  wallet: Wallet;
  toast: (t: string, ms?: number) => void;
  sit: (x: number, y: number, yaw: number) => void;
  stand: () => void;
  bot: (id: number, x: number, y: number, yaw: number) => void;
}
interface Seated { t: TableDef; k: number }

export class CasinoClient {
  seated: Seated | null = null;
  private buy: { t: TableDef; k: number; amt: number } | null = null;
  private waiting = false;
  private bet = 0;
  private chip = 0;
  private cursor = 'red';
  private raise = 0;
  private hud: HTMLDivElement;
  private layer: HTMLDivElement;
  private pokerBar: HTMLDivElement;
  private pool: HTMLDivElement[] = [];
  private meshes: { card: GpuMesh; back: GpuMesh; chips: Map<number, GpuMesh>; wheel: GpuMesh; ball: GpuMesh; layout: GpuMesh; frame: GpuMesh; ring: GpuMesh; puck: GpuMesh; button: GpuMesh } | null = null;
  private spin = new Map<string, { at: number; n: number }>();
  private lastText = '';

  constructor(private readonly c: CasinoCtx) {
    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:30;background:rgba(10,12,20,.86);color:#fff;border-radius:12px;padding:10px 16px;font:600 14px system-ui,sans-serif;text-align:center;pointer-events:none;display:none;max-width:92vw;line-height:1.45;white-space:pre-line';
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;z-index:4;pointer-events:none;overflow:hidden;display:none';
    this.pokerBar = document.createElement('div');
    this.pokerBar.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:85;width:min(920px,calc(100vw - 24px));display:none;padding:12px 16px;border-radius:12px;background:rgba(255,221,91,.97);color:#20242a;border:1px solid #d5ad31;box-shadow:0 5px 24px rgba(0,0,0,.32);font:600 13px/1.4 system-ui,sans-serif;pointer-events:none';
    document.body.append(this.hud, this.layer, this.pokerBar);
  }
  get active(): boolean { return !!this.seated || !!this.buy; }
  /** Walk up to a seat and press E. */
  trySit(tid: string, k: number): void {
    const t = tableById(tid);
    if (!t) return;
    const snap = this.c.net.casinoSnap.get(tid);
    const there = snap?.seats?.[k];
    if (there) return this.c.toast(there.id === this.c.net.you.id ? 'That is you.' : `${there.name} is sitting there.`, 1800);
    this.buy = { t, k, amt: Math.min(t.buyMax, Math.max(t.buyMin, Math.min(t.buyMin * 2, Math.floor(this.c.wallet.money / t.chips[0]) * t.chips[0]))) };
  }
  /** Leave the room: stand up first. */
  leave(): void {
    if (this.seated) {
      this.c.net.sendCasino({ a: 'stand', t: this.seated.t.id });
      this.awaitCash = true;
    }
    this.seated = null;
    this.buy = null;
    this.hud.style.display = 'none';
    this.layer.style.display = 'none';
    this.pokerBar.style.display = 'none';
  }

  private snap(): Msg | undefined { return this.seated ? this.c.net.casinoSnap.get(this.seated.t.id) : undefined; }
  private me(): Msg | null { return this.snap()?.seats?.[this.seated!.k] ?? null; }
  private step(): number { const t = this.seated?.t ?? this.buy!.t; return t.game === 'hold' ? t.blinds![0] : t.chips[this.chip] ?? t.chips[0]; }

  onKey(code: string): boolean {
    if (this.buy) {
      const b = this.buy;
      const st = Math.max(b.t.chips[0], Math.round(b.t.buyMin / 10 / b.t.chips[0]) * b.t.chips[0]);
      if (code === 'ArrowUp') b.amt = Math.min(b.t.buyMax, b.amt + st);
      else if (code === 'ArrowDown') b.amt = Math.max(b.t.buyMin, b.amt - st);
      else if (code === 'ArrowRight') b.amt = Math.min(b.t.buyMax, b.amt + st * 5);
      else if (code === 'ArrowLeft') b.amt = Math.max(b.t.buyMin, b.amt - st * 5);
      else if (code === 'Escape' || code === 'KeyF') this.buy = null;
      else if (code === 'Enter' || code === 'Space' || code === 'KeyE') {
        if (this.c.wallet.money < b.amt) this.c.toast(`You need ${money(b.amt)} to sit here.`, 2400);
        else {
          this.c.wallet.add(-b.amt);
          this.c.wallet.data.tableChips = b.amt;
          this.c.net.sendCasino({ a: 'sit', t: b.t.id, s: b.k, buy: b.amt });
          this.waiting = true;
          this.pendingSeat = { t: b.t, k: b.k };
          this.pendingBuy = b.amt;
          this.buy = null;
        }
      } else return false;
      return true;
    }
    const s = this.seated;
    if (!s) return false;
    const net = this.c.net;
    const id = s.t.id;
    if (code === 'KeyF' || code === 'Escape') {
      net.sendCasino({ a: 'stand', t: id });
      this.c.stand();
      this.standing = true;
      this.awaitCash = true;
      this.c.toast('You get up from the table. Your chips are cashed in when the hand is over.', 2600);
      return true;
    }
    if (code === 'KeyT') {
      const add = s.t.game === 'hold' ? s.t.buyMin : s.t.chips[this.chip];
      if (this.c.wallet.money < add) this.c.toast(`You need ${money(add)}.`, 1800);
      else if (this.c.wallet.add(-add)) { this.c.wallet.data.tableChips += add; net.sendCasino({ a: 'top', t: id, add }); this.pendingTop = add; }
      return true;
    }
    if (code === 'BracketLeft') { this.chip = Math.max(0, this.chip - 1); return true; }
    if (code === 'BracketRight') { this.chip = Math.min(s.t.chips.length - 1, this.chip + 1); return true; }
    const g = s.t.game;
    if (g === 'bj') {
      const snap = this.snap();
      if (code === 'ArrowUp') this.bet = Math.min(s.t.max, Math.max(s.t.min, this.bet + s.t.chips[this.chip]));
      else if (code === 'ArrowDown') this.bet = Math.max(s.t.min, this.bet - s.t.chips[this.chip]);
      else if (code === 'KeyR') net.sendCasino({ a: 'bet', t: id, amt: this.me()?.last || s.t.min });
      else if (code === 'Enter' || code === 'Space') net.sendCasino({ a: 'bet', t: id, amt: snap?.seats?.[s.k]?.bet ? 0 : this.bet || s.t.min });
      else if (code === 'KeyH') net.sendCasino({ a: 'act', t: id, m: 'hit' });
      else if (code === 'KeyS') net.sendCasino({ a: 'act', t: id, m: 'stand' });
      else if (code === 'KeyD') net.sendCasino({ a: 'act', t: id, m: 'double' });
      else return false;
      return true;
    }
    if (g === 'rl') {
      if (code.startsWith('Arrow')) { this.cursor = this.moveCursor(code); return true; }
      if (code === 'Space' || code === 'Enter') {
        const cell = cellOf(this.cursor)!;
        net.sendCasino({ a: 'rbet', t: id, b: { ...cell.bet, chip: s.t.chips[this.chip] } });
        return true;
      }
      if (code === 'KeyC') { net.sendCasino({ a: 'rclear', t: id }); return true; }
      return false;
    }
    // hold'em
    const snap = this.snap();
    const L = snap?.legal;
    const mine = snap?.toAct === s.k ? L : null;
    if (code === 'ArrowUp' || code === 'ArrowDown') {
      this.raise = Math.max(mine?.minTo ?? 0, Math.min(mine?.maxTo ?? 0, (this.raise || mine?.minTo || 0) + (code === 'ArrowUp' ? 1 : -1) * this.step() * (s.t.blinds![1] / s.t.blinds![0])));
      return true;
    }
    if (code === 'ArrowLeft' && mine) { this.raise = mine.minTo; return true; }
    if (code === 'ArrowRight' && mine) { this.raise = Math.min(mine.maxTo, Math.max(mine.minTo, (snap?.cur ?? 0) + (snap?.pot ?? 0))); return true; }
    if (!mine) return code === 'KeyZ' || code === 'KeyX' || code === 'KeyC' || code === 'KeyV';
    if (code === 'KeyZ') net.sendCasino({ a: 'h', t: id, m: 'fold' });
    else if (code === 'KeyX') net.sendCasino({ a: 'h', t: id, m: mine.canCheck ? 'check' : 'call' });
    else if (code === 'KeyC' && mine.canRaise) net.sendCasino({ a: 'h', t: id, m: 'raise', to: Math.max(mine.minTo, this.raise || mine.minTo) });
    else if (code === 'KeyV') net.sendCasino({ a: 'h', t: id, m: 'allin' });
    else return false;
    this.raise = 0;
    return true;
  }
  private pendingSeat: Seated | null = null;
  private pendingBuy = 0;
  private pendingTop = 0;
  private standing = false;
  /** You stood up and the server has not paid your chips out yet (it does that when the hand ends). */
  private awaitCash = false;

  private moveCursor(code: string): string {
    const cur = cellOf(this.cursor)!;
    const dx = code === 'ArrowRight' ? 1 : code === 'ArrowLeft' ? -1 : 0;
    const dy = code === 'ArrowUp' ? 1 : code === 'ArrowDown' ? -1 : 0;
    let best = cur;
    let bd = 1e9;
    for (const c of RL_CELLS) {
      if (c === cur) continue;
      const du = c.u - cur.u;
      const dv = c.v - cur.v;
      const along = du * dx + dv * dy;
      if (along < 0.05) continue;
      const across = Math.abs(du * dy) + Math.abs(dv * dx);
      const d = along + across * 2.5;
      if (d < bd) { bd = d; best = c; }
    }
    return best.id;
  }

  /** Server events: seated, stack, cash, errors, table talk. */
  private events(): void {
    const net = this.c.net;
    for (const m of net.casinoEvents.splice(0)) {
      if (m.k === 'seated' && this.pendingSeat && m.t === this.pendingSeat.t.id) {
        this.waiting = false;
        this.seated = this.pendingSeat;
        this.pendingSeat = null;
        this.standing = false;
        this.bet = this.seated.t.game === 'bj' ? this.seated.t.min : 0;
        this.chip = 0;
        this.raise = 0;
        const p = seatPos(this.seated.t, this.seated.k);
        this.c.sit(p.x, p.y, p.yaw);
      } else if (m.k === 'stack') this.c.wallet.data.tableChips = m.stack;
      else if (m.k === 'cash') {
        if (m.amount > 0) this.c.wallet.add(m.amount);
        this.c.wallet.data.tableChips = 0;
        if (m.amount > 0) this.c.toast(`You cash in ${money(m.amount)} in chips.`, 2600);
        if (this.seated && this.seated.t.id === m.t) { this.seated = null; this.hud.style.display = 'none'; this.c.stand(); }
        this.standing = false;
        this.awaitCash = false;
      } else if (m.k === 'err') {
        if (m.a === 'sit' && this.pendingBuy) { this.c.wallet.add(this.pendingBuy); this.c.wallet.data.tableChips = 0; this.pendingBuy = 0; this.pendingSeat = null; this.waiting = false; }
        else if (m.a === 'top' && this.pendingTop) { this.c.wallet.add(this.pendingTop); this.c.wallet.data.tableChips -= this.pendingTop; this.pendingTop = 0; }
        this.c.toast(String(m.text), 2600);
      } else if (m.k === 'log' && this.seated && m.t === this.seated.t.id) {
        const message = String(m.text);
        this.lines.push(message);

      }
    }
    if (this.lines.length > 4) this.lines.splice(0, this.lines.length - 4);
  }
  private lines: string[] = [];

  // ------------------------------------------------------------------ text
  private text(): string {
    if (this.buy) {
      const b = this.buy;
      return `${b.t.name} · ${stakeText(b.t)}\nBUY IN  ${money(b.amt)}   (you have ${money(this.c.wallet.money)})\n↑ ↓ change   ← → bigger steps   Enter sit down   Esc cancel`;
    }
    const s = this.seated;
    if (!s) return this.waiting ? 'Sitting down…' : '';
    const snap = this.snap();
    const me = this.me();
    const t = s.t;
    const stack = me ? `Chips ${money(me.stack)}` : '';
    const top = `${t.name} · ${stakeText(t)} · ${stack}`;
    const keys = 'F stand up · T add chips · [ ] chip ' + money(t.chips[this.chip]);
    if (t.game === 'bj') {
      const ph = snap?.ph;
      const turn = snap?.turn === s.k;
      const act = ph === 'bet' ? `Bet ${money(me?.bet || this.bet || t.min)}   ↑ ↓ change · Space ${me?.bet ? 'take back' : 'place'} · R repeat last (${money(me?.last || 0)})${snap?.left != null ? ` · dealing in ${snap.left}s` : ''}` : ph === 'play' ? (turn ? `YOUR TURN  H hit · S stand · D double down  (${snap.left}s)` : 'Waiting for the others…') : ph === 'dealer' ? 'Dealer plays…' : me?.res ? ({ blackjack: 'BLACKJACK!', win: `You win ${money(me.pay - me.bet)}`, push: 'Push', lose: `You lose ${money(me.bet)}`, bust: `Bust. You lose ${money(me.bet)}` } as Record<string, string>)[me.res] : '';
      return `${top}\n${act}\n${keys}`;
    }
    if (t.game === 'rl') {
      const ph = snap?.ph;
      const mine = (me?.bets ?? []).reduce((a: number, b: Msg) => a + b.chip, 0);
      const c = cellOf(this.cursor)!;
      const act = ph === 'bet' ? `Cursor on ${c.label}   arrows move · Space ${money(t.chips[this.chip])} chip · C clear${snap?.left != null ? ` · spinning in ${snap.left}s` : ''}` : ph === 'spin' ? 'No more bets… the wheel is spinning' : `${snap?.n} ${colourOf(snap?.n)}${me?.back ? ` · you win ${money(me.back)}` : me?.bets?.length ? ' · no win' : ''}`;
      return `${top}\nOn the table ${money(mine)}\n${act}\n${keys}`;
    }
    const mine = snap?.toAct === s.k ? snap.legal : null;
    const pokerKeys = 'Z fold · X call/check · C raise · V all-in';
    const act = !snap || snap.ph === 'wait' ? 'Waiting for players…' : mine ? `YOUR TURN (${snap.left}s)  Z fold · X ${mine.canCheck ? 'check' : `call ${money(mine.call)}`}${mine.canRaise ? ` · C raise to ${money(this.raise || mine.minTo)} (↑ ↓ ← min → pot)` : ''} · V all in` : snap.ph === 'show' ? 'Showdown' : `Waiting for ${snap.seats?.[snap.toAct]?.name ?? 'the dealer'}…`;
    return `${top}\n${act}\n${pokerKeys} · ↑/↓ adjust raise\n${keys}`;
  }

  // ------------------------------------------------------------------ camera and frame
  camera(): { eye: [number, number, number]; target: [number, number, number] } | null {
    const s = this.seated;
    if (!s) return null;
    const p = seatPos(s.t, s.k);
    const dx = Math.cos(p.yaw), dy = Math.sin(p.yaw);
    const tx = s.t.game === 'rl' ? this.world(s.t, 0.1, 0.0) : { x: s.t.x, y: s.t.y };
    return { eye: [p.x - dx * 1.15, p.y - dy * 1.15, 2.7], target: [tx.x, tx.y, Z] };
  }
  /** Table coordinates (u to the right, v away from the players) to the room. */
  private world(t: TableDef, u: number, v: number): { x: number; y: number } {
    return { x: t.x - t.face * u, y: t.y - t.face * v };
  }
  /** Every frame, in or out of the room: take server events (a cash-in can arrive after you left) and hide the table text outside. */
  tick(inRoom: boolean): void {
    this.update();
    if (!inRoom) {
      if (this.seated || this.buy) this.leave();
      this.hud.style.display = 'none';
      this.layer.style.display = 'none';
      this.pokerBar.style.display = 'none';
      this.lastText = '';
      if (!this.waiting && !this.awaitCash && !this.seated && this.c.wallet.data.tableChips > 0 && this.c.net.casinoEvents.length === 0) {
        this.c.wallet.add(this.c.wallet.data.tableChips);
        this.c.wallet.data.tableChips = 0;
        this.c.toast('Your chips from the table are back in your wallet.', 2600);
      }
    }
  }
  private updatePokerBar(): void {
    const s = this.seated;
    const snap = this.snap();
    if (!s || s.t.game !== 'hold' || !snap) { this.pokerBar.style.display = 'none'; return; }
    const seats = (snap.seats ?? []) as Array<Msg | null>;
    const stacks = seats.map((q) => q ? `${q.name}: ${money(q.stack)}${q.folded ? ' (folded)' : q.allIn ? ' (all-in)' : ''}` : '').filter(Boolean).join('  ·  ');
    const recent = this.lines.slice(-5).join('  →  ');
    const mine = snap.toAct === s.k ? snap.legal : null;
    let prompt = snap.ph === 'wait' ? 'Waiting for players…' : mine
      ? (mine.canCheck ? 'Your turn: Check, raise, or fold?' : `Your turn: ${mine.call ? `Call ${money(mine.call)}, raise, or fold?` : 'Raise or fold?'}`)
      : snap.ph === 'show' ? 'Showdown' : `Waiting for ${snap.seats?.[snap.toAct]?.name ?? 'the next player'}…`;
    const board = (snap.board ?? []) as Card[];
    const boardText = board.length ? `Board: ${board.map((c) => `${RANKS[c.r]}${SUITS[c.s]}`).join('  ')}` : 'Waiting for the first cards…';
    this.pokerBar.innerHTML = `<div style="font-weight:800;font-size:14px;margin-bottom:4px">POKER TABLE · POT ${money(snap.pot ?? 0)}</div><div style="margin-bottom:5px">${stacks || 'No players seated'}</div><div style="margin-bottom:5px">${recent || 'The hand is about to begin.'}</div><div style="font-weight:800;margin-bottom:4px">${prompt}</div><div style="font-size:11px">${boardText} · Z Fold · X Call/Check · C Raise · V All-in</div>`;
    this.pokerBar.style.display = 'block';
  }

  update(): void {
    this.events();
    if (this.seated && !this.me() && this.c.net.casinoSnap.has(this.seated.t.id) && !this.standing) {
      // the server no longer has us (it stood us up)
      this.seated = null;
      this.c.stand();
    }
    this.updatePokerBar();
    const txt = this.text();
    if (txt !== this.lastText) {
      this.lastText = txt;
      this.hud.textContent = txt;
      this.hud.style.display = txt ? 'block' : 'none';
    }
  }

  private build(r: Game['renderer']): NonNullable<CasinoClient['meshes']> {
    const white = hex(0xf6f4ee);
    const card = new MeshBuilder().box(0, 0, 0, 0.34, 0.48, 0.012, white);
    const back = new MeshBuilder().box(0, 0, 0, 0.34, 0.48, 0.012, hex(0x24408a)).box(0, 0, 0.007, 0.26, 0.4, 0.004, hex(0x8a2438));
    const chips = new Map<number, GpuMesh>();
    for (const [v, c] of CHIP_COLOR) chips.set(v, r.createMesh(new MeshBuilder().cylinderZ(0, 0, 0, 0.14, 0.035, 14, hex(c)).cylinderZ(0, 0, 0.036, 0.09, 0.004, 14, hex(0xf0f0f0)).build()));
    const wheel = new MeshBuilder().cylinderZ(0, 0, 0, 0.95, 0.12, 28, hex(0x4a2a12)).cylinderZ(0, 0, 0.12, 0.8, 0.02, 28, hex(0x2a1608));
    for (let i = 0; i < 37; i++) {
      const a = (i / 37) * Math.PI * 2;
      const n = WHEEL_ORDER[i];
      wheel.setTransform(mat4Multiply(mat4RotationZ(a), mat4Translation(0, 0, 0)));
      wheel.box(0.62, 0, 0.145, 0.24, 0.13, 0.02, hex(n === 0 ? 0x1f7a3a : colourOf(n) === 'red' ? 0xb02424 : 0x16161a));
    }
    wheel.setTransform(null);
    wheel.cylinderZ(0, 0, 0.12, 0.28, 0.07, 16, hex(0xd8b04a)).cylinderZ(0, 0, 0.19, 0.06, 0.12, 8, hex(0xf0e0a0));
    const ball = new MeshBuilder().ellipsoid([0, 0, 0], 0.045, 0.045, 0.045, 8, 6, () => hex(0xffffff));
    const layout = new MeshBuilder();
    layout.box(0, 0, 0.002, 6.0, 1.9, 0.004, hex(0x155a30));
    for (const c of RL_CELLS) {
      layout.box(c.u, c.v, 0.008, c.w, c.h, 0.012, hex(c.fill));
      layout.box(c.u, c.v + c.h / 2, 0.013, c.w, 0.012, 0.004, hex(0xe8e4d0));
    }
    const frame = new MeshBuilder();
    for (const [dx, dy, sx, sy] of [[0, 0.15, 0.32, 0.03], [0, -0.15, 0.32, 0.03], [0.17, 0, 0.03, 0.3], [-0.17, 0, 0.03, 0.3]] as const) frame.box(dx, dy, 0, sx, sy, 0.03, hex(0xffe14a));
    const ring = new MeshBuilder().cylinderZ(0, 0, 0, 0.3, 0.012, 20, hex(0xffe14a));
    const puck = new MeshBuilder().cylinderZ(0, 0, 0, 0.1, 0.06, 12, hex(0x44ff88));
    const button = new MeshBuilder().cylinderZ(0, 0, 0, 0.11, 0.03, 12, hex(0xf8f8f0));
    return { card: r.createMesh(card.build()), back: r.createMesh(back.build()), chips, wheel: r.createMesh(wheel.build()), ball: r.createMesh(ball.build()), layout: r.createMesh(layout.build()), frame: r.createMesh(frame.build()), ring: r.createMesh(ring.build()), puck: r.createMesh(puck.build()), button: r.createMesh(button.build()) };
  }

  render(fz: number, eye: [number, number, number]): void {
    const g = this.c.game;
    const r = g.renderer;
    if (!this.meshes) this.meshes = this.build(r);
    const M = this.meshes;
    const items: Item[] = [];
    const at = (x: number, y: number, z: number, yaw = 0): Mat4 => mat4Multiply(mat4Translation(x, y, fz + z), mat4RotationZ(yaw));
    const card = (x: number, y: number, z: number, c: Card | null, hot = false): void => {
      r.draw(c ? M.card : M.back, at(x, y, z), { spec: 0.05 });
      if (c) items.push({ x, y, z: z + 0.01, text: RANKS[c.r] + SUITS[c.s], kind: 'card', red: c.s === 1 || c.s === 2, hot });
    };
    const pile = (x: number, y: number, amount: number, t: TableDef): void => {
      if (amount <= 0) return;
      const cs = chipsFor(amount, t.chips);
      const cols = new Map<number, number>();
      cs.forEach((v) => cols.set(v, (cols.get(v) ?? 0) + 1));
      let i = 0;
      for (const [v, n] of cols) {
        for (let k = 0; k < n; k++) r.draw(M.chips.get(v) ?? M.chips.get(5)!, at(x + (i - (cols.size - 1) / 2) * 0.3, y, Z + 0.036 * k), { spec: 0.2 });
        i++;
      }
      items.push({ x, y, z: Z + 0.036 * Math.max(...cols.values()) + 0.12, text: money(amount), kind: 'pill' });
    };
    const now = performance.now() / 1000;
    for (const t of TABLES) {
      if (Math.hypot(t.x - eye[0], t.y - eye[1]) > 16) continue;
      const snap = this.c.net.casinoSnap.get(t.id);
      if (!snap) continue;
      const mine = this.seated?.t.id === t.id ? this.seated.k : -1;
      if (t.game === 'bj') {
        const dealer: Array<Card | null> = snap.dealer ?? [];
        dealer.forEach((c, i) => { const p = this.world(t, (i - (dealer.length - 1) / 2) * 0.42, 0.55); card(p.x, p.y, Z + 0.01 + i * 0.002, c); });
        if (dealer.length) { const p = this.world(t, 0, 0.1); items.push({ x: p.x, y: p.y, z: Z + 0.25, text: `Dealer ${snap.dv}`, kind: 'pill' }); }
        snap.seats.forEach((s: Msg | null, k: number) => {
          if (!s) return;
          const sp = seatPos(t, k);
          const dx = Math.cos(sp.yaw), dy = Math.sin(sp.yaw);
          const px = -dy, py = dx;
          (s.cards as Card[]).forEach((c, i) => card(sp.x + dx * 1.5 + px * (i - (s.cards.length - 1) / 2) * 0.27, sp.y + dy * 1.5 + py * (i - (s.cards.length - 1) / 2) * 0.27, Z + 0.01 + i * 0.003, c, snap.turn === k));
          pile(sp.x + dx * 1.1, sp.y + dy * 1.1, s.bet, t);
          if (s.cards.length) items.push({ x: sp.x + dx * 1.75, y: sp.y + dy * 1.75, z: Z + 0.3, text: `${s.v}${s.res ? ' · ' + ({ blackjack: 'BLACKJACK', win: 'WIN', push: 'PUSH', lose: 'LOSE', bust: 'BUST' } as Record<string, string>)[s.res] : ''}`, kind: 'pill', hot: snap.turn === k });
          items.push({ x: sp.x, y: sp.y, z: 1.65, text: s.id === this.c.net.you.id ? money(s.stack) : `${s.name} ${money(s.stack)}`, kind: 'pill' });
        });
      } else if (t.game === 'rl') {
        const lp = this.world(t, 0, 0);
        const lay = mat4Multiply(mat4Translation(lp.x, lp.y, fz + Z), mat4RotationZ(t.face > 0 ? Math.PI : 0));
        r.draw(M.layout, lay, { spec: 0.05 });
        const wc = this.world(t, 2.35, 0.05);
        const key = t.id;
        const sp = this.spin.get(key);
        if (snap.ph === 'spin' && (!sp || sp.n !== snap.n || now - sp.at > 20)) this.spin.set(key, { at: now, n: snap.n });
        const wheelRate = 0.9;
        const T = 7;
        const st = this.spin.get(key);
        const wa = now * wheelRate;
        r.draw(M.wheel, at(wc.x, wc.y, Z, wa), { spec: 0.3 });
        const idx = WHEEL_ORDER.indexOf(snap.n);
        const pocket = (idx / 37) * Math.PI * 2;
        let ballOn = false;
        let ba = 0;
        let br = 0.68;
        if (snap.n >= 0 && st && snap.ph === 'spin') {
          const p = Math.min(1, (now - st.at) / T);
          const e = 1 - (1 - p) ** 3;
          ba = wa + pocket + (1 - e) * Math.PI * 2 * 7;
          br = 0.8 - 0.18 * e;
          ballOn = true;
        } else if (snap.n >= 0) {
          ba = wa + pocket;
          ballOn = true;
        }
        if (ballOn) r.draw(M.ball, at(wc.x + Math.cos(ba) * br, wc.y + Math.sin(ba) * br, Z + 0.17), { spec: 0.6 });
        snap.seats.forEach((s: Msg | null, k: number) => {
          if (!s) return;
          for (const b of s.bets as Msg[]) {
            const c = cellOf(betCellId(b));
            if (!c) continue;
            const p = this.world(t, c.u + (k - 2) * 0.03, c.v + (k - 2) * 0.02);
            r.draw(M.chips.get(b.chip) ?? M.chips.get(5)!, at(p.x, p.y, Z + 0.012 + k * 0.004), { spec: 0.2 });
          }
          const sp2 = seatPos(t, k);
          items.push({ x: sp2.x, y: sp2.y, z: 1.65, text: s.id === this.c.net.you.id ? money(s.stack) : `${s.name} ${money(s.stack)}`, kind: 'pill' });
        });
        if (snap.ph === 'pay' && snap.n >= 0) { const c = cellOf(`num${snap.n}`); if (c) { const p = this.world(t, c.u, c.v); r.draw(M.puck, at(p.x, p.y, Z + 0.02)); } }
        if (mine >= 0 && snap.ph === 'bet') { const c = cellOf(this.cursor)!; const p = this.world(t, c.u, c.v); r.draw(M.frame, at(p.x, p.y, Z + 0.03)); }
        if (Math.hypot(lp.x - eye[0], lp.y - eye[1]) < 9) for (const c of RL_CELLS) { const p = this.world(t, c.u, c.v); items.push({ x: p.x, y: p.y, z: Z + 0.03, text: c.label, kind: 'num', red: c.fill === 0xb02424 }); }
        if (snap.hist?.length) { const p = this.world(t, 2.35, -0.95); items.push({ x: p.x, y: p.y, z: Z + 0.1, text: snap.hist.slice(0, 6).join(' '), kind: 'pill' }); }
      } else {
        const board: Card[] = snap.board ?? [];
        board.forEach((c, i) => card(t.x + (i - 2) * 0.46, t.y, Z + 0.01, c));
        if (snap.pot > 0) { pile(t.x - 1.9, t.y, snap.pot, t); }
        snap.seats.forEach((s: Msg | null, k: number) => {
          if (!s) return;
          const sp = seatPos(t, k);
          const dx = Math.cos(sp.yaw), dy = Math.sin(sp.yaw);
          const px = -dy, py = dx;
          if (s.bot) this.c.bot(s.id, sp.x, sp.y, sp.yaw);
          if (s.in && !s.folded) {
            const hole = (s.id === this.c.net.you.id ? (this.c.net.casinoHole.get(t.id) as Card[] | undefined) : null) ?? s.cards;
            for (let i = 0; i < 2; i++) card(sp.x + dx * 1.1 + px * (i - 0.5) * 0.4, sp.y + dy * 1.1 + py * (i - 0.5) * 0.4, Z + 0.01, hole ? hole[i] : null, snap.toAct === k);
          }
          pile(sp.x + dx * 1.55, sp.y + dy * 1.55, s.bet, t);
          const tag = s.in && s.folded ? ' · folded' : s.allIn ? ' · all in' : '';
          items.push({ x: sp.x, y: sp.y, z: 1.75, text: `${s.id === this.c.net.you.id ? '' : s.name + ' '}${money(s.stack)}${tag}${s.hand ? ' · ' + s.hand : ''}${snap.result?.payouts?.[k] ? ' · +' + money(snap.result.payouts[k]) : ''}`, kind: 'pill', hot: snap.toAct === k });
          if (snap.button === k && snap.street) r.draw(M.button, at(sp.x + dx * 0.95 + px * 0.55, sp.y + dy * 0.95 + py * 0.55, Z + 0.01));
          if (snap.toAct === k) r.draw(M.ring, at(sp.x + dx * 1.1, sp.y + dy * 1.1, Z + 0.004));
        });
        if (snap.pot > 0) items.push({ x: t.x - 1.9, y: t.y, z: Z + 0.5, text: `Pot ${money(snap.pot)}`, kind: 'pill' });
      }
    }
    this.pin(items, g);
    void dealerPos; void tableTop;
  }

  /** Put the labels on screen at the 3D points they belong to. */
  private pin(items: Item[], g: Game): void {
    const lv = g.lastView;
    const cv = g.renderer.canvas;
    if (!lv || !cv || !items.length) { this.layer.style.display = 'none'; return; }
    this.layer.style.display = 'block';
    const w = cv.clientWidth, h = cv.clientHeight;
    const focal = h / (2 * Math.tan((62 * Math.PI) / 360));
    let used = 0;
    for (const it of items) {
      const pt = projectPoint(lv.view, lv.proj, [it.x, it.y, it.z], w, h);
      if (!pt || pt.depth > 22) continue;
      let el = this.pool[used];
      if (!el) { el = document.createElement('div'); el.style.cssText = 'position:absolute;transform:translate(-50%,-50%);white-space:nowrap;font-family:system-ui,sans-serif;font-weight:700'; this.layer.append(el); this.pool.push(el); }
      used++;
      el.style.display = 'block';
      if (it.kind === 'card') {
        const px = (0.34 * focal) / pt.depth;
        el.style.cssText = `position:absolute;left:${pt.x}px;top:${pt.y}px;transform:translate(-50%,-50%);width:${px}px;height:${px * 1.4}px;display:flex;align-items:center;justify-content:center;font:800 ${Math.max(8, px * 0.46)}px system-ui,sans-serif;color:${it.red ? '#c21d2c' : '#16161a'};${it.hot ? 'box-shadow:0 0 0 2px #ffe14a;' : ''}`;
      } else if (it.kind === 'num') {
        const px = (0.25 * focal) / pt.depth;
        el.style.cssText = `position:absolute;left:${pt.x}px;top:${pt.y}px;transform:translate(-50%,-50%);font:800 ${Math.max(6, px * (it.text.length > 3 ? 0.34 : 0.55))}px system-ui,sans-serif;color:#fff;`;
      } else {
        const px = Math.max(10, Math.min(15, 90 / pt.depth + 6));
        el.style.cssText = `position:absolute;left:${pt.x}px;top:${pt.y}px;transform:translate(-50%,-50%);font:700 ${px}px system-ui,sans-serif;color:#fff;background:${it.hot ? 'rgba(180,120,0,.9)' : 'rgba(10,12,20,.72)'};padding:2px 8px;border-radius:9px;`;
      }
      el.textContent = it.text;
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].style.display = 'none';
  }
}
