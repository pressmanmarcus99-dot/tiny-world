// The phone's Bag app: what you bought and have not used yet. Eat or use the consumables, admire the keepsakes, throw things away.
export interface BagRow {
  key: string;
  name: string;
  qty: number;
  kind: 'use' | 'keep';
  effect: string;
  shop: string;
  sell?: number;
  /** Can be given to another player. */
  giftable?: boolean;
}
export interface GiftWaiting {
  id: number;
  from: string;
  name: string;
  note?: string;
}
export interface KeepRow {
  name: string;
  from: string;
  t: number;
  note?: string;
}
export interface FriendRow {
  phone: string;
  name: string;
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
export class BagApp {
  readonly root = el('div', 'p-page');
  onUse: (key: string) => string = () => '';
  onDrop: (key: string) => void = () => undefined;
  onSell: (key: string) => string = () => '';
  /** Give one to the player with this phone number; returns a message. */
  onGift: (key: string, phone: string, note: string) => string = () => '';
  /** Send money to this phone number (after the player confirmed); returns a message. */
  onSendMoney: (phone: string, amt: number, note: string) => string = () => '';
  private friends: FriendRow[] = [];
  private keeps: KeepRow[] = [];
  private moneyOpen = false;
  private moneyReview: { phone: string; name: string; amt: number; note: string } | null = null;
  private cash = 0;
  setFriends(f: FriendRow[]): void {
    if (JSON.stringify(f) === JSON.stringify(this.friends)) return;
    this.friends = f;
    this.refresh();
  }
  setKeeps(k: KeepRow[]): void {
    if (JSON.stringify(k) === JSON.stringify(this.keeps)) return;
    this.keeps = [...k];
    this.refresh();
  }
  setCash(n: number): void {
    this.cash = n;
  }
  private refresh(): void {
    this.key = '';
    this.setRows(this.rows, this.capacity);
  }
  /** A picker: your friends by name, or a number typed in. Returns the element and a getter for the chosen phone number. */
  private picker(tag: string): { box: HTMLElement; phone: () => string } {
    const box = el('span');
    const sel = el('select');
    sel.dataset.bag = `${tag}Friend`;
    for (const f of this.friends) {
      const o = el('option', '', f.name);
      o.value = f.phone;
      sel.append(o);
    }
    const other = el('option', '', 'Another number…');
    other.value = '';
    sel.append(other);
    const inp = el('input');
    inp.placeholder = 'Phone number';
    inp.dataset.bag = `${tag}To`;
    inp.style.display = sel.value ? 'none' : '';
    sel.onchange = () => (inp.style.display = sel.value ? 'none' : '');
    box.append(sel, inp);
    return { box, phone: () => (sel.value || inp.value).trim() };
  }
  onAccept: (id: number) => void = () => undefined;
  private waiting: GiftWaiting[] = [];
  private giftFor = '';
  private capacity = 60;
  setGifts(g: GiftWaiting[]): void {
    this.waiting = g;
    this.key = '';
    this.setRows(this.rows, this.capacity);
  }
  note(msg: string): void {
    this.msg = msg;
    this.key = '';
    this.setRows(this.rows, this.capacity);
  }
  private msg = '';
  private rows: BagRow[] = [];
  private key = '';

  setRows(rows: BagRow[], capacity: number): void {
    this.rows = rows;
    this.capacity = capacity;
    const key = JSON.stringify([rows, this.msg, capacity, this.waiting, this.giftFor, this.friends, this.keeps, this.moneyOpen, this.moneyReview]);
    if (key === this.key) return;
    this.key = key;
    const r = this.root;
    r.replaceChildren();
    const n = rows.reduce((s, x) => s + x.qty, 0);
    r.append(el('div', 'p-empty', n ? `${n} of ${capacity} items` : 'Your bag is empty. Things you buy in shops end up here.'));
    if (this.msg) r.append(el('div', 'p-empty', this.msg));
    if (this.waiting.length) {
      r.append(el('b', '', 'Presents waiting'));
      for (const g of this.waiting) {
        const row = el('div', 'row');
        row.append(el('span', '', `${g.name}  ·  from ${g.from}${g.note ? `  ·  "${g.note}"` : ''}`));
        const ab = el('button', '', 'Accept');
        ab.dataset.bag = `accept:${g.id}`;
        ab.onclick = () => this.onAccept(g.id);
        row.append(ab);
        r.append(row);
      }
    }
    r.append(el('b', '', 'Send money to a friend'));
    const mrow = el('div', 'row');
    if (this.moneyReview) {
      const rv = this.moneyReview;
      mrow.append(el('span', '', `Send $${rv.amt.toLocaleString('en-US')} to ${rv.name}?${rv.note ? `  "${rv.note}"` : ''}`));
      const yes = el('button', '', 'Confirm');
      yes.dataset.bag = 'moneyConfirm';
      yes.onclick = () => {
        this.moneyReview = null;
        this.moneyOpen = false;
        this.msg = this.onSendMoney(rv.phone, rv.amt, rv.note);
        this.refresh();
      };
      const no = el('button', '', 'Cancel');
      no.dataset.bag = 'moneyCancel';
      no.onclick = () => {
        this.moneyReview = null;
        this.refresh();
      };
      mrow.append(yes, no);
    } else if (!this.moneyOpen) {
      const open = el('button', '', `Send money (you have $${Math.floor(this.cash).toLocaleString('en-US')})`);
      open.dataset.bag = 'moneyOpen';
      open.onclick = () => {
        this.moneyOpen = true;
        this.refresh();
      };
      mrow.append(open);
    } else {
      const pk = this.picker('money');
      const amt = el('input');
      amt.type = 'number';
      amt.min = '1';
      amt.step = '1';
      amt.placeholder = 'Amount $';
      amt.dataset.bag = 'moneyAmt';
      const note = el('input');
      note.placeholder = 'Note (optional)';
      note.maxLength = 80;
      note.dataset.bag = 'moneyNote';
      const go = el('button', '', 'Review');
      go.dataset.bag = 'moneyReview';
      go.onclick = () => {
        const n = Number(amt.value);
        const phone = pk.phone();
        const bad = !phone ? 'Pick a friend or type a number.' : !Number.isInteger(n) || n < 1 ? 'Enter a whole number of dollars.' : n > this.cash ? `You only have $${Math.floor(this.cash).toLocaleString('en-US')}.` : '';
        if (bad) {
          this.msg = bad;
          return this.refresh();
        }
        this.moneyReview = { phone, name: this.friends.find((f) => f.phone === phone)?.name ?? phone, amt: n, note: note.value.trim() };
        this.msg = '';
        this.refresh();
      };
      const cancel = el('button', '', 'Cancel');
      cancel.onclick = () => {
        this.moneyOpen = false;
        this.refresh();
      };
      mrow.append(pk.box, amt, note, go, cancel);
    }
    r.append(mrow);
    if (this.keeps.length) {
      r.append(el('b', '', `Keepsakes from friends (${this.keeps.length})`));
      for (const k of [...this.keeps].reverse().slice(0, 30)) {
        const row = el('div', 'row');
        row.dataset.bag = 'keepRow';
        row.append(el('span', '', `${k.name}  ·  from ${k.from}  ·  ${new Date(k.t).toLocaleDateString()}${k.note ? `  ·  "${k.note}"` : ''}`));
        r.append(row);
      }
    }
    for (const group of [['use', 'Use or eat'], ['keep', 'Keepsakes']] as const) {
      const list = rows.filter((x) => x.kind === group[0]);
      if (!list.length) continue;
      r.append(el('b', '', group[1]));
      for (const it of list) {
        const row = el('div', 'row');
        row.append(el('span', '', `${it.name}${it.qty > 1 ? ` ×${it.qty}` : ''}  ·  ${it.effect}  ·  from ${it.shop}`));
        if (it.kind === 'use') {
          const b = el('button', '', 'Use');
          b.dataset.bag = `use:${it.key}`;
          b.onclick = () => {
            this.msg = this.onUse(it.key);
            this.key = '';
            this.setRows(this.rows, capacity);
          };
          row.append(b);
        }
        if (it.sell) {
          const sb = el('button', '', `Sell $${it.sell}`);
          sb.dataset.bag = `sell:${it.key}`;
          sb.onclick = () => {
            this.msg = this.onSell(it.key);
            this.key = '';
            this.setRows(this.rows, capacity);
          };
          row.append(sb);
        }
        if (it.giftable) {
          const gb = el('button', '', 'Gift');
          gb.dataset.bag = `gift:${it.key}`;
          gb.onclick = () => {
            this.giftFor = this.giftFor === it.key ? '' : it.key;
            this.key = '';
            this.setRows(this.rows, capacity);
          };
          row.append(gb);
        }
        const d = el('button', '', 'Drop');
        d.dataset.bag = `drop:${it.key}`;
        d.onclick = () => {
          this.onDrop(it.key);
          this.msg = `Dropped ${it.name}.`;
        };
        row.append(d);
        r.append(row);
        if (this.giftFor === it.key) {
          const g = el('div', 'row');
          const pk = this.picker('gift');
          const inp = el('input');
          inp.placeholder = 'Note (optional)';
          inp.maxLength = 80;
          inp.dataset.bag = 'giftNote';
          const send = el('button', '', 'Send gift');
          send.dataset.bag = `send:${it.key}`;
          send.onclick = () => {
            this.msg = this.onGift(it.key, pk.phone(), inp.value.trim());
            this.giftFor = '';
            this.key = '';
            this.setRows(this.rows, capacity);
          };
          g.append(pk.box, inp, send);
          r.append(g);
        }
      }
    }
  }
}
