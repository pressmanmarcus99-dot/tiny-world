import type { Wallet } from './save';
import type { WorldClient } from '../net/worldClient';

type Instrument = 'Drums' | 'Guitar' | 'Trumpet' | 'Trombone' | 'Flute';
type Sheet = { id: string; title: string; parts: Partial<Record<Instrument, number[]>>; bpm: number; giftable: boolean };
type MusicSave = { owned: Instrument[]; condition: Record<Instrument, number>; stand: boolean; sheets: Sheet[] };
const INSTRUMENTS: Array<{ name: Instrument; price: number; tune: number; tone: number }> = [
  { name: 'Drums', price: 1000, tune: 160, tone: 0 },
  { name: 'Flute', price: 8500, tune: 280, tone: 1 },
  { name: 'Trombone', price: 18000, tune: 420, tone: 2 },
  { name: 'Trumpet', price: 32000, tune: 560, tone: 3 },
  { name: 'Guitar', price: 100000, tune: 900, tone: 4 },
];
const displayInstrument = (name: Instrument): string => 'Electric ' + name;
const SONGS: Sheet[] = [
  { id: 'twinkle-star', title: 'Twinkle, Twinkle, Little Star', bpm: 108, giftable: true, parts: {
    Flute: [0,0,4,4,5,5,4,3,3,2,2,1,1,0], Trumpet: [0,0,4,4,5,5,4,3,3,2,2,1,1,0],
    Guitar: [0,4,7,4,0,4,7,4,3,6,8,6,3,6,8,6], Trombone: [0,4,0,4,5,0,5,0,3,2,1,0], Drums: [0,4,0,4,0,4,0,4,0,4,0,4,0,4],
  } },
  { id: 'mary-lamb', title: 'Mary Had a Little Lamb', bpm: 116, giftable: true, parts: {
    Flute: [2,1,0,1,2,2,2,1,1,1,2,4,4,2,1,0,1,2,2,2,2,1,1,2,1,0],
    Trumpet: [2,1,0,1,2,2,2,1,1,1,2,4,4,2,1,0,1,2,2,2,2,1,1,2,1,0],
    Guitar: [0,4,7,4,0,4,7,4,2,5,8,5,2,5,8,5], Trombone: [0,0,2,0,1,0,2,0,0,0,4,0], Drums: [0,4,0,4,0,4,0,4,0,4,0,4],
  } },
  { id: 'london-bridge', title: 'London Bridge Is Falling Down', bpm: 120, giftable: true, parts: {
    Flute: [4,3,2,3,4,4,4,3,3,3,4,5,5,4,3,2,3,4,4,4],
    Trumpet: [4,3,2,3,4,4,4,3,3,3,4,5,5,4,3,2,3,4,4,4],
    Guitar: [0,3,7,3,0,3,7,3,2,5,8,5,2,5,8,5], Trombone: [0,0,4,0,3,0,2,0,0,0,4,0], Drums: [0,4,0,4,0,4,0,4,0,4,0,4],
  } },
];
const FREQ = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 587.33];
const KEY_NOTE: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8 };
const starter: Sheet = { id: 'ode-joy', title: 'Ode to Joy (public domain)', bpm: 112, giftable: true, parts: {
  Trumpet: [3,3,4,5,5,4,3,2,1,1,2,3,3,2,2],
  Trombone: [0,0,1,2,2,1,0,0,1,1,2,0,0,0],
  Flute: [7,7,8,8,7,6,5,5,6,7,7,6,6],
  Guitar: [0,4,7,4,0,4,7,4,2,5,9,5,2,5,9,5],
  Drums: [0,4,0,4,0,4,0,4,0,4,0,4,0,4,0,4],
} };
const emptySave = (): MusicSave => ({ owned: [], condition: { Drums: 100, Guitar: 100, Trumpet: 100, Trombone: 100, Flute: 100 }, stand: false, sheets: [{ ...starter, parts: { ...starter.parts } }] });
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', value = ''): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag); if (cls) n.className = cls; if (value) n.textContent = value; return n;
};
export class MusicSystem {
  private data: MusicSave;
  private root: HTMLDivElement;
  private open = false;
  private mode: 'instruments' | 'store' | 'stand' | 'jam' | 'compose' = 'instruments';
  private active: Instrument | null = null;
  private jamId = '';
  private jamTitle = 'Open jam';
  private seq: number[] = [];
  private audio: AudioContext | null = null;
  private sampleBuffers = new Map<Instrument, AudioBuffer>();
  private sampleLoads = new Map<Instrument, Promise<AudioBuffer | null>>();
  private nextNote = 0;
  private listeners: Array<{ id: string; name: string; instrument: string }> = [];
  private lastTip = 0;

  constructor(private wallet: Wallet, private world: WorldClient) {
    try {
      const raw = localStorage.getItem('livescape.music.v1');
      this.data = raw ? { ...emptySave(), ...JSON.parse(raw) } : emptySave();
    } catch { this.data = emptySave(); }
    this.root = el('div', 'livescape-music');
    this.root.style.cssText = 'position:fixed;inset:6% 8%;z-index:10020;display:none;overflow:auto;background:rgba(13,20,31,.97);color:#f6f7fb;border:1px solid #8294a8;border-radius:16px;padding:22px;font:15px system-ui;box-shadow:0 20px 80px #000b';
    document.body.append(this.root);
    this.render();
  }
  private save(): void { try { localStorage.setItem('livescape.music.v1', JSON.stringify(this.data)); } catch {} }
  private button(label: string, fn: () => void): HTMLButtonElement {
    const b = el('button', '', label); b.style.cssText = 'margin:5px;padding:10px 14px;border:1px solid #718096;border-radius:8px;background:#26364b;color:white;cursor:pointer'; b.onclick = fn; return b;
  }
  private openPanel(mode: typeof this.mode): void { this.mode = mode; this.open = true; this.render(); this.root.style.display = 'block'; }
  close(): void { this.open = false; this.root.style.display = 'none'; }
  private header(title: string): void {
    const h = el('div'); h.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px';
    h.append(el('h2', '', title), this.button('CLOSE  Esc', () => this.close())); this.root.append(h);
  }
  private render(): void {
    this.root.replaceChildren();
    this.header('LIVESCAPE MUSIC');
    const nav = el('div'); nav.append(
      this.button('Instrument Store', () => this.openPanel('store')),
      this.button('My Instruments', () => this.openPanel('instruments')),
      this.button('Music Stand', () => this.openPanel('stand')),
      this.button('Jam Session  J', () => this.openPanel('jam')),
      this.button('Compose', () => this.openPanel('compose')),
    ); this.root.append(nav);
    if (this.mode === 'store') this.store();
    else if (this.mode === 'instruments') this.instruments();
    else if (this.mode === 'stand') this.stand();
    else if (this.mode === 'jam') this.jam();
    else this.compose();
  }
  private store(): void {
    this.root.append(el('h3', '', 'Instrument Store'));
    this.root.append(el('p', '', 'Professional instruments cost more but hold their tuning longer.'));
    for (const item of INSTRUMENTS) {
      const row = el('div'); row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px;border-bottom:1px solid #405064';
      row.append(el('span', '', displayInstrument(item.name) + ' ·  + ' · tune-up $' + item.tune.toLocaleString()));
      row.append(this.button(this.data.owned.includes(item.name) ? 'OWNED' : 'BUY', () => {
        if (this.data.owned.includes(item.name)) return;
        if (!this.wallet.spend(item.price)) return alert('You need $' + item.price.toLocaleString() + ' to buy this instrument.');
        this.data.owned.push(item.name); this.data.condition[item.name] = 100; this.save(); this.render();
      })); this.root.append(row);
    }
    this.root.append(el('h3', '', 'Electric Song Store'));
    this.root.append(el('p', '', 'Purchase traditional melodies as sheet music and keep them in your music bag.'));
    for (const song of SONGS) {
      const owned = this.data.sheets.some(s => s.id === song.id);
      const price = song.id === 'twinkle-star' ? 350 : song.id === 'mary-lamb' ? 500 : 650;
      const row = el('div'); row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px;border-bottom:1px solid #405064';
      row.append(el('span', '', song.title + ' · 
    row.append(this.button(this.data.stand ? 'STAND OWNED' : 'BUY MUSIC STAND', () => {
      if (this.data.stand) return;
      if (!this.wallet.spend(2500)) return alert('You need $2,500.');
      this.data.stand = true; this.save(); this.render();
    })); this.root.append(row);
  }
  private instruments(): void {
    this.root.append(el('h3', '', 'Your Instruments'));
    if (!this.data.owned.length) this.root.append(el('p', '', 'Buy an instrument to start playing.'));
    for (const name of this.data.owned) {
      const condition = this.data.condition[name] ?? 100;
      const row = el('div'); row.style.cssText = 'padding:10px;border-bottom:1px solid #405064';
      row.append(el('b', '', displayInstrument(name) + ' · Tuning ' + condition + '%'));
      row.append(this.button(this.active === name ? 'SELECTED' : 'SELECT', () => { this.active = name; this.close(); }));
      if (condition < 100) row.append(this.button('TUNE UP', () => {
        const item = INSTRUMENTS.find(x => x.name === name)!;
        if (!this.wallet.spend(item.tune)) return alert('Not enough money for a tune-up.');
        this.data.condition[name] = 100; this.save(); this.render();
      }));
      this.root.append(row);
    }
    this.root.append(el('p', '', 'Press I to play. Use 1–9 for notes; hold Shift for the next octave.'));
  }
  private stand(): void {
    this.root.append(el('h3', '', 'Music Stand'));
    if (!this.data.stand) { this.root.append(el('p', '', 'Buy a music stand in the Instrument Store first.')); return; }
    this.root.append(el('p', '', 'Place your stand inside your home, then choose a sheet to perform.'));
    for (const sheet of this.data.sheets) this.root.append(this.button('PLAY · ' + sheet.title, () => this.playSheet(sheet)));
    this.root.append(this.button('Jam without sheet music', () => this.openPanel('jam')));
  }
  private jam(): void {
    this.root.append(el('h3', '', 'Multiplayer Jam Sessions'));
    this.root.append(el('p', '', 'Open a session for players anywhere in Harborview and beyond. Everyone hears the notes as they are played.'));
    this.root.append(this.button(this.jamId ? 'SESSION OPEN · ' + this.jamTitle : 'START OPEN JAM', () => {
      this.jamId = this.jamId || 'jam-' + Math.random().toString(36).slice(2, 9);
      this.world.send({ type: 'music', action: 'jam', jamId: this.jamId, title: this.jamTitle, instrument: this.active ?? 'none' });
      this.render();
    }));
    this.root.append(this.button('Join / refresh open jams', () => this.world.send({ type: 'music', action: 'list' })));
    for (const p of this.listeners) this.root.append(this.button('JOIN ' + p.name + ' · ' + p.instrument, () => {
      this.jamId = p.id; this.world.send({ type: 'music', action: 'join', jamId: p.id }); this.render();
    }));
    if (this.jamId) this.root.append(this.button('LEAVE SESSION', () => {
      this.world.send({ type: 'music', action: 'leave', jamId: this.jamId }); this.jamId = ''; this.render();
    }));
  }
  private compose(): void {
    this.root.append(el('h3', '', 'Compose a Song'));
    this.root.append(el('p', '', 'Write note patterns for your electric instruments. Save compositions as sheet music, then perform them from the Music Stand.'));
    const title = el('input'); title.placeholder = 'Song title'; title.style.cssText = 'padding:10px;width:65%;margin:6px';
    const notes = el('textarea'); notes.placeholder = 'Enter notes 1–9 separated by spaces, e.g. 1 3 5 3 2 4'; notes.rows = 3; notes.style.cssText = 'display:block;width:95%;padding:10px;margin:6px';
    const instrument = el('select'); for (const n of this.data.owned) { const o = el('option', '', displayInstrument(n)); o.value = n; instrument.append(o); }
    const save = this.button('SAVE SHEET MUSIC TO BAG', () => {
      if (!title.value.trim() || !notes.value.trim() || !instrument.value) return alert('Choose an instrument, title and notes.');
      const ns = notes.value.trim().split(/[ ,]+/).map(x => Number(x) - 1).filter(x => Number.isInteger(x) && x >= 0 && x < 9);
      if (!ns.length) return alert('Enter notes 1–9.');
      const sheet: Sheet = { id: 'custom-' + Date.now(), title: title.value.trim().slice(0, 48), bpm: 100, giftable: true, parts: { [instrument.value as Instrument]: ns } };
      this.data.sheets.push(sheet); this.save(); this.render();
    });
    this.root.append(title, instrument, notes, save);
    this.root.append(el('p', '', 'Your original compositions are saved in your music bag.'));
  }
  private playSheet(sheet: Sheet): void {
    if (!this.data.owned.length) return alert('You need an instrument.');
    const instrument = this.active && sheet.parts[this.active] ? this.active : (this.data.owned.find(n => sheet.parts[n]) ?? this.data.owned[0]);
    const part = sheet.parts[instrument] ?? [];
    if (!part.length) return alert('There is no part for your instrument in this sheet.');
    this.active = instrument; this.seq = [...part]; this.nextNote = 0;
    this.close();
    this.world.send({ type: 'music', action: 'scoreStart', jamId: this.jamId || 'score-' + Date.now(), title: sheet.title, instrument });
    this.showScore(sheet.title, part, sheet.bpm);
  }
  private showScore(title: string, notes: number[], bpm: number): void {
    const bar = el('div'); bar.style.cssText = 'position:fixed;left:5%;right:5%;bottom:5%;z-index:10030;background:#fffdf5;color:#17202a;padding:16px 20px;border:2px solid #17202a;border-radius:10px;font:16px Georgia;box-shadow:0 12px 40px #0008';
    const head = el('div', '', title + ' · ' + (this.active ? displayInstrument(this.active) : 'Electric instrument') + ' · Sheet music'); head.style.cssText='font-weight:bold;margin-bottom:10px';
    const staff = document.createElementNS('http://www.w3.org/2000/svg','svg'); staff.setAttribute('viewBox',`0 0 ${Math.max(760, notes.length*42+40)} 150`); staff.setAttribute('width','100%'); staff.setAttribute('height','150'); staff.style.display='block';
    const ns='http://www.w3.org/2000/svg'; const make=(tag:string,attrs:Record<string,string>)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
    for(let j=0;j<5;j++) staff.append(make('line',{x1:'18',x2:String(Math.max(740,notes.length*42+20)),y1:String(42+j*12),y2:String(42+j*12),stroke:'#202020','stroke-width':'1.4'}));
    const clef=make('text',{x:'20',y:'98','font-size':'58','font-family':'serif',fill:'#111'}); clef.textContent='𝄞'; staff.append(clef);
    const heads:SVGElement[]=[];
    notes.forEach((n,i)=>{const x=76+i*42,y=90-(n%9)*6;const stem=make('line',{x1:String(x+7),x2:String(x+7),y1:String(y),y2:String(y-34),stroke:'#111','stroke-width':'1.7'});const note=make('ellipse',{cx:String(x),cy:String(y),rx:'7',ry:'5',fill:'#111',transform:`rotate(-18 ${x} ${y})`});staff.append(stem,note);heads.push(note);});
    const playhead=make('line',{x1:'76',x2:'76',y1:'30',y2:'112',stroke:'#e11d48','stroke-width':'2'});staff.append(playhead);
    const hint=el('small','','Use 1–9 in time. Shift+number plays one octave higher.');hint.style.cssText='display:block;margin-top:6px;color:#475569';
    bar.append(head,staff,hint);document.body.append(bar);
    let i=0;const step=60000/bpm;
    const timer=window.setInterval(()=>{if(i>=heads.length){window.clearInterval(timer);bar.remove();return;}const x=76+i*42;playhead.setAttribute('x1',String(x));playhead.setAttribute('x2',String(x));heads[i].setAttribute('fill','#e11d48');i++;},step);
    this.nextNote=performance.now();
  }
  handleKey(e: KeyboardEvent): boolean {
    if (this.open) { if (e.code === 'Escape') this.close(); return true; }
    if (e.code === 'KeyI') { this.openPanel('instruments'); return true; }
    if (e.code === 'KeyJ') { this.openPanel('jam'); return true; }
    const n = KEY_NOTE[e.code];
    if (n === undefined || !this.active) return false;
    if (!this.data.owned.includes(this.active)) return false;
    const condition = this.data.condition[this.active] ?? 100;
    if (condition < 12) { alert(`${this.active} needs a tune-up. Open I → My Instruments → Tune Up.`); return true; }
    if (condition < 100 && Math.random() < 0.0015 * (101-condition)) { this.data.condition[this.active] = Math.max(0, condition - 1); this.save(); }
    const octave = e.shiftKey ? 2 : 1;
    this.sound(this.active, n, octave);
    this.world.send({ type: 'music', action: 'note', jamId: this.jamId, instrument: this.active, note: n, octave, player: this.world.you.name });
    const now=performance.now();
    if (this.seq.length && now-this.nextNote < 650) this.nextNote += 60000/112;
    if (now-this.lastTip > 45000 && this.jamId) { this.lastTip=now; if (Math.random()<0.08) { this.wallet.add(20); this.wallet.save(); } }
    e.preventDefault(); return true;
  }
  receive(m: Record<string, any>): void {
    if (m.action === 'list') this.listeners = Array.isArray(m.sessions) ? m.sessions : [];
    else if (m.action === 'note' && m.from !== this.world.you.id) this.sound(m.instrument as Instrument, Number(m.note), Number(m.octave));
    if (this.open && this.mode === 'jam') this.render();
  }
  private async loadInstrumentSample(instrument: Instrument): Promise<AudioBuffer | null> {
    const paths: Partial<Record<Instrument, string>> = {
      Trumpet: '/music-samples/trumpet-bank.ogg',
      Flute: '/music-samples/flute-bank.ogg',
      Trombone: '/music-samples/trombone-bank.ogg',
    };
    const path = paths[instrument];
    if (!path || !this.audio) return null;
    const cached = this.sampleBuffers.get(instrument);
    if (cached) return cached;
    const pending = this.sampleLoads.get(instrument);
    if (pending) return pending;
    const task = fetch(path).then(async response => {
      if (!response.ok) throw new Error('Instrument sample unavailable');
      const buffer = await response.arrayBuffer();
      const decoded = await this.audio!.decodeAudioData(buffer);
      this.sampleBuffers.set(instrument, decoded);
      return decoded;
    }).catch(() => null);
    this.sampleLoads.set(instrument, task);
    return task;
  }
  private sound(instrument: Instrument, note: number, octave: number): void {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const ctx = this.audio, t = ctx.currentTime, f = FREQ[note % 9] * octave;
      const samplePathExists = instrument === 'Trumpet' || instrument === 'Flute' || instrument === 'Trombone'; // Use the separate recorded note bank for each wind instrument.
      if (samplePathExists) {
        void this.loadInstrumentSample(instrument).then(buffer => {
          if (!buffer || !this.audio) return;
          const source = this.audio.createBufferSource();
          const gain = this.audio.createGain();
          const index = Math.max(0, Math.min(8, note % 9));
          // Each key uses its own real note, cut from the user's recording.
          // The bank has 420 ms samples separated by 60 ms of silence.
          const offset = index * 0.48;
          const duration = 0.42;
          source.buffer = buffer;
          source.playbackRate.value = octave;
          gain.gain.setValueAtTime(0.0001, this.audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.85, this.audio.currentTime + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, this.audio.currentTime + duration);
          source.connect(gain); gain.connect(this.audio.destination);
          source.start(this.audio.currentTime, offset, duration);
          source.stop(this.audio.currentTime + duration + 0.02);
        });
        return;
      }
      if (instrument === 'Drums') {
        const hit = note % 3;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(hit === 0 ? 0.48 : 0.22, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (hit === 0 ? 0.24 : hit === 1 ? 0.19 : 0.075));
        if (hit === 0) {
          const kick = ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(145, t);
          kick.frequency.exponentialRampToValueAtTime(42, t + 0.18);
          kick.connect(gain); gain.connect(ctx.destination);
          kick.start(t); kick.stop(t + 0.25);
        } else {
          const length = Math.ceil(ctx.sampleRate * 0.22);
          const noise = ctx.createBuffer(1, length, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
          const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
          source.buffer = noise;
          filter.type = hit === 1 ? 'bandpass' : 'highpass';
          filter.frequency.value = hit === 1 ? 1900 : 7800;
          filter.Q.value = hit === 1 ? 0.8 : 0.6;
          source.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
          source.start(t); source.stop(t + (hit === 1 ? 0.2 : 0.08));
        }
        return;
      }
      // Electric guitar: bright picked harmonics, amp saturation and a short echo.
      const osc = ctx.createOscillator(), sub = ctx.createOscillator();
      const amp = ctx.createGain(), subGain = ctx.createGain(), drive = ctx.createWaveShaper();
      const filter = ctx.createBiquadFilter(), delay = ctx.createDelay(0.3), echo = ctx.createGain();
      const curve = new Float32Array(256);
      for (let i = 0; i < curve.length; i++) { const x = (i * 2) / (curve.length - 1) - 1; curve[i] = Math.tanh(x * 2.8); }
      drive.curve = curve; drive.oversample = '4x';
      osc.type = 'sawtooth'; osc.frequency.setValueAtTime(f, t);
      sub.type = 'triangle'; sub.frequency.setValueAtTime(f * 2.01, t); subGain.gain.value = 0.16;
      filter.type = 'lowpass'; filter.frequency.setValueAtTime(4200, t); filter.frequency.exponentialRampToValueAtTime(1100, t + 0.32);
      amp.gain.setValueAtTime(0.0001, t); amp.gain.exponentialRampToValueAtTime(0.34, t + 0.008);
      amp.gain.exponentialRampToValueAtTime(0.13, t + 0.12); amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      delay.delayTime.value = 0.105; echo.gain.value = 0.13;
      osc.connect(drive); sub.connect(subGain); subGain.connect(drive); drive.connect(filter);
      filter.connect(amp); amp.connect(ctx.destination); amp.connect(delay); delay.connect(echo); echo.connect(ctx.destination);
      osc.start(t); sub.start(t); osc.stop(t + 0.78); sub.stop(t + 0.78);
    } catch {}
  }
}
 + item.price.toLocaleString() + ' · tune-up $' + item.tune.toLocaleString()));
      row.append(this.button(this.data.owned.includes(item.name) ? 'OWNED' : 'BUY', () => {
        if (this.data.owned.includes(item.name)) return;
        if (!this.wallet.spend(item.price)) return alert('You need $' + item.price.toLocaleString() + ' to buy this instrument.');
        this.data.owned.push(item.name); this.data.condition[item.name] = 100; this.save(); this.render();
      })); this.root.append(row);
    }
    const row = el('div'); row.append(el('p', '', 'Music stand for your home · $2,500'));
    row.append(this.button(this.data.stand ? 'STAND OWNED' : 'BUY MUSIC STAND', () => {
      if (this.data.stand) return;
      if (!this.wallet.spend(2500)) return alert('You need $2,500.');
      this.data.stand = true; this.save(); this.render();
    })); this.root.append(row);
  }
  private instruments(): void {
    this.root.append(el('h3', '', 'Your Instruments'));
    if (!this.data.owned.length) this.root.append(el('p', '', 'Buy an instrument to start playing.'));
    for (const name of this.data.owned) {
      const condition = this.data.condition[name] ?? 100;
      const row = el('div'); row.style.cssText = 'padding:10px;border-bottom:1px solid #405064';
      row.append(el('b', '', name + ' · Tuning ' + condition + '%'));
      row.append(this.button(this.active === name ? 'SELECTED' : 'SELECT', () => { this.active = name; this.close(); }));
      if (condition < 100) row.append(this.button('TUNE UP', () => {
        const item = INSTRUMENTS.find(x => x.name === name)!;
        if (!this.wallet.spend(item.tune)) return alert('Not enough money for a tune-up.');
        this.data.condition[name] = 100; this.save(); this.render();
      }));
      this.root.append(row);
    }
    this.root.append(el('p', '', 'Press I to play. Use 1–9 for notes; hold Shift for the next octave.'));
  }
  private stand(): void {
    this.root.append(el('h3', '', 'Music Stand'));
    if (!this.data.stand) { this.root.append(el('p', '', 'Buy a music stand in the Instrument Store first.')); return; }
    this.root.append(el('p', '', 'Place your stand inside your home, then choose a sheet to perform.'));
    for (const sheet of this.data.sheets) this.root.append(this.button('PLAY · ' + sheet.title, () => this.playSheet(sheet)));
    this.root.append(this.button('Jam without sheet music', () => this.openPanel('jam')));
  }
  private jam(): void {
    this.root.append(el('h3', '', 'Multiplayer Jam Sessions'));
    this.root.append(el('p', '', 'Open a session for players anywhere in Harborview and beyond. Everyone hears the notes as they are played.'));
    this.root.append(this.button(this.jamId ? 'SESSION OPEN · ' + this.jamTitle : 'START OPEN JAM', () => {
      this.jamId = this.jamId || 'jam-' + Math.random().toString(36).slice(2, 9);
      this.world.send({ type: 'music', action: 'jam', jamId: this.jamId, title: this.jamTitle, instrument: this.active ?? 'none' });
      this.render();
    }));
    this.root.append(this.button('Join / refresh open jams', () => this.world.send({ type: 'music', action: 'list' })));
    for (const p of this.listeners) this.root.append(this.button('JOIN ' + p.name + ' · ' + p.instrument, () => {
      this.jamId = p.id; this.world.send({ type: 'music', action: 'join', jamId: p.id }); this.render();
    }));
    if (this.jamId) this.root.append(this.button('LEAVE SESSION', () => {
      this.world.send({ type: 'music', action: 'leave', jamId: this.jamId }); this.jamId = ''; this.render();
    }));
  }
  private compose(): void {
    this.root.append(el('h3', '', 'Compose a Song'));
    this.root.append(el('p', '', 'Create note patterns for each instrument. Your composition is sheet music; players perform it live.'));
    const title = el('input'); title.placeholder = 'Song title'; title.style.cssText = 'padding:10px;width:65%;margin:6px';
    const notes = el('textarea'); notes.placeholder = 'Enter notes 1–9 separated by spaces, e.g. 1 3 5 3 2 4'; notes.rows = 3; notes.style.cssText = 'display:block;width:95%;padding:10px;margin:6px';
    const instrument = el('select'); for (const n of this.data.owned) { const o = el('option', '', n); o.value = n; instrument.append(o); }
    const save = this.button('SAVE SHEET MUSIC TO BAG', () => {
      if (!title.value.trim() || !notes.value.trim() || !instrument.value) return alert('Choose an instrument, title and notes.');
      const ns = notes.value.trim().split(/[ ,]+/).map(x => Number(x) - 1).filter(x => Number.isInteger(x) && x >= 0 && x < 9);
      if (!ns.length) return alert('Enter notes 1–9.');
      const sheet: Sheet = { id: 'custom-' + Date.now(), title: title.value.trim().slice(0, 48), bpm: 100, giftable: true, parts: { [instrument.value as Instrument]: ns } };
      this.data.sheets.push(sheet); this.save(); this.render();
    });
    this.root.append(title, instrument, notes, save);
    this.root.append(el('p', '', 'Saved sheets appear in your bag and can be gifted in a future social inventory update.'));
  }
  private playSheet(sheet: Sheet): void {
    if (!this.data.owned.length) return alert('You need an instrument.');
    const instrument = this.active && sheet.parts[this.active] ? this.active : (this.data.owned.find(n => sheet.parts[n]) ?? this.data.owned[0]);
    const part = sheet.parts[instrument] ?? [];
    if (!part.length) return alert('There is no part for your instrument in this sheet.');
    this.active = instrument; this.seq = [...part]; this.nextNote = 0;
    this.close();
    this.world.send({ type: 'music', action: 'scoreStart', jamId: this.jamId || 'score-' + Date.now(), title: sheet.title, instrument });
    this.showScore(sheet.title, part, sheet.bpm);
  }
  private showScore(title: string, notes: number[], bpm: number): void {
    const bar = el('div'); bar.style.cssText = 'position:fixed;left:5%;right:5%;bottom:5%;z-index:10030;background:#fffdf5;color:#17202a;padding:16px 20px;border:2px solid #17202a;border-radius:10px;font:16px Georgia;box-shadow:0 12px 40px #0008';
    const head = el('div', '', title + ' · ' + this.active + ' · Sheet music'); head.style.cssText='font-weight:bold;margin-bottom:10px';
    const staff = document.createElementNS('http://www.w3.org/2000/svg','svg'); staff.setAttribute('viewBox',`0 0 ${Math.max(760, notes.length*42+40)} 150`); staff.setAttribute('width','100%'); staff.setAttribute('height','150'); staff.style.display='block';
    const ns='http://www.w3.org/2000/svg'; const make=(tag:string,attrs:Record<string,string>)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
    for(let j=0;j<5;j++) staff.append(make('line',{x1:'18',x2:String(Math.max(740,notes.length*42+20)),y1:String(42+j*12),y2:String(42+j*12),stroke:'#202020','stroke-width':'1.4'}));
    const clef=make('text',{x:'20',y:'98','font-size':'58','font-family':'serif',fill:'#111'}); clef.textContent='𝄞'; staff.append(clef);
    const heads:SVGElement[]=[];
    notes.forEach((n,i)=>{const x=76+i*42,y=90-(n%9)*6;const stem=make('line',{x1:String(x+7),x2:String(x+7),y1:String(y),y2:String(y-34),stroke:'#111','stroke-width':'1.7'});const note=make('ellipse',{cx:String(x),cy:String(y),rx:'7',ry:'5',fill:'#111',transform:`rotate(-18 ${x} ${y})`});staff.append(stem,note);heads.push(note);});
    const playhead=make('line',{x1:'76',x2:'76',y1:'30',y2:'112',stroke:'#e11d48','stroke-width':'2'});staff.append(playhead);
    const hint=el('small','','Use 1–9 in time. Shift+number plays one octave higher.');hint.style.cssText='display:block;margin-top:6px;color:#475569';
    bar.append(head,staff,hint);document.body.append(bar);
    let i=0;const step=60000/bpm;
    const timer=window.setInterval(()=>{if(i>=heads.length){window.clearInterval(timer);bar.remove();return;}const x=76+i*42;playhead.setAttribute('x1',String(x));playhead.setAttribute('x2',String(x));heads[i].setAttribute('fill','#e11d48');i++;},step);
    this.nextNote=performance.now();
  }
  handleKey(e: KeyboardEvent): boolean {
    if (this.open) { if (e.code === 'Escape') this.close(); return true; }
    if (e.code === 'KeyI') { this.openPanel('instruments'); return true; }
    if (e.code === 'KeyJ') { this.openPanel('jam'); return true; }
    const n = KEY_NOTE[e.code];
    if (n === undefined || !this.active) return false;
    if (!this.data.owned.includes(this.active)) return false;
    const condition = this.data.condition[this.active] ?? 100;
    if (condition < 12) { alert(`${this.active} needs a tune-up. Open I → My Instruments → Tune Up.`); return true; }
    if (condition < 100 && Math.random() < 0.0015 * (101-condition)) { this.data.condition[this.active] = Math.max(0, condition - 1); this.save(); }
    const octave = e.shiftKey ? 2 : 1;
    this.sound(this.active, n, octave);
    this.world.send({ type: 'music', action: 'note', jamId: this.jamId, instrument: this.active, note: n, octave, player: this.world.you.name });
    const now=performance.now();
    if (this.seq.length && now-this.nextNote < 650) this.nextNote += 60000/112;
    if (now-this.lastTip > 45000 && this.jamId) { this.lastTip=now; if (Math.random()<0.08) { this.wallet.add(20); this.wallet.save(); } }
    e.preventDefault(); return true;
  }
  receive(m: Record<string, any>): void {
    if (m.action === 'list') this.listeners = Array.isArray(m.sessions) ? m.sessions : [];
    else if (m.action === 'note' && m.from !== this.world.you.id) this.sound(m.instrument as Instrument, Number(m.note), Number(m.octave));
    if (this.open && this.mode === 'jam') this.render();
  }
  private async loadInstrumentSample(instrument: Instrument): Promise<AudioBuffer | null> {
    const paths: Partial<Record<Instrument, string>> = {
      Trumpet: '/music-samples/trumpet-bank.ogg',
      Flute: '/music-samples/flute-bank.ogg',
      Trombone: '/music-samples/trombone-bank.ogg',
    };
    const path = paths[instrument];
    if (!path || !this.audio) return null;
    const cached = this.sampleBuffers.get(instrument);
    if (cached) return cached;
    const pending = this.sampleLoads.get(instrument);
    if (pending) return pending;
    const task = fetch(path).then(async response => {
      if (!response.ok) throw new Error('Instrument sample unavailable');
      const buffer = await response.arrayBuffer();
      const decoded = await this.audio!.decodeAudioData(buffer);
      this.sampleBuffers.set(instrument, decoded);
      return decoded;
    }).catch(() => null);
    this.sampleLoads.set(instrument, task);
    return task;
  }
  private sound(instrument: Instrument, note: number, octave: number): void {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const ctx = this.audio, t = ctx.currentTime, f = FREQ[note % 9] * octave;
      const samplePathExists = instrument === 'Trumpet' || instrument === 'Flute' || instrument === 'Trombone'; // Use the separate recorded note bank for each wind instrument.
      if (samplePathExists) {
        void this.loadInstrumentSample(instrument).then(buffer => {
          if (!buffer || !this.audio) return;
          const source = this.audio.createBufferSource();
          const gain = this.audio.createGain();
          const index = Math.max(0, Math.min(8, note % 9));
          // Each key uses its own real note, cut from the user's recording.
          // The bank has 420 ms samples separated by 60 ms of silence.
          const offset = index * 0.48;
          const duration = 0.42;
          source.buffer = buffer;
          source.playbackRate.value = octave;
          gain.gain.setValueAtTime(0.0001, this.audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.85, this.audio.currentTime + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, this.audio.currentTime + duration);
          source.connect(gain); gain.connect(this.audio.destination);
          source.start(this.audio.currentTime, offset, duration);
          source.stop(this.audio.currentTime + duration + 0.02);
        });
        return;
      }
      if (instrument === 'Drums') {
        const hit = note % 3;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(hit === 0 ? 0.48 : 0.22, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (hit === 0 ? 0.24 : hit === 1 ? 0.19 : 0.075));
        if (hit === 0) {
          const kick = ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(145, t);
          kick.frequency.exponentialRampToValueAtTime(42, t + 0.18);
          kick.connect(gain); gain.connect(ctx.destination);
          kick.start(t); kick.stop(t + 0.25);
        } else {
          const length = Math.ceil(ctx.sampleRate * 0.22);
          const noise = ctx.createBuffer(1, length, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
          const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
          source.buffer = noise;
          filter.type = hit === 1 ? 'bandpass' : 'highpass';
          filter.frequency.value = hit === 1 ? 1900 : 7800;
          filter.Q.value = hit === 1 ? 0.8 : 0.6;
          source.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
          source.start(t); source.stop(t + (hit === 1 ? 0.2 : 0.08));
        }
        return;
      }
      // Guitar: a short broadband pick transient excites a resonant string-like filter.
      const length = Math.ceil(ctx.sampleRate * 0.32);
      const noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      const pick = ctx.createBufferSource(), stringFilter = ctx.createBiquadFilter(), guitarGain = ctx.createGain();
      pick.buffer = noise;
      stringFilter.type = 'bandpass';
      stringFilter.frequency.value = f;
      stringFilter.Q.value = 7;
      guitarGain.gain.setValueAtTime(0.0001, t);
      guitarGain.gain.exponentialRampToValueAtTime(0.32, t + 0.003);
      guitarGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      pick.connect(stringFilter); stringFilter.connect(guitarGain); guitarGain.connect(ctx.destination);
      pick.start(t); pick.stop(t + 0.32);
    } catch {}
  }
}
 + price.toLocaleString()));
      row.append(this.button(owned ? 'OWNED' : 'BUY SHEET', () => {
        if (owned) return;
        if (!this.wallet.spend(price)) return alert('You need 
    row.append(this.button(this.data.stand ? 'STAND OWNED' : 'BUY MUSIC STAND', () => {
      if (this.data.stand) return;
      if (!this.wallet.spend(2500)) return alert('You need $2,500.');
      this.data.stand = true; this.save(); this.render();
    })); this.root.append(row);
  }
  private instruments(): void {
    this.root.append(el('h3', '', 'Your Instruments'));
    if (!this.data.owned.length) this.root.append(el('p', '', 'Buy an instrument to start playing.'));
    for (const name of this.data.owned) {
      const condition = this.data.condition[name] ?? 100;
      const row = el('div'); row.style.cssText = 'padding:10px;border-bottom:1px solid #405064';
      row.append(el('b', '', name + ' · Tuning ' + condition + '%'));
      row.append(this.button(this.active === name ? 'SELECTED' : 'SELECT', () => { this.active = name; this.close(); }));
      if (condition < 100) row.append(this.button('TUNE UP', () => {
        const item = INSTRUMENTS.find(x => x.name === name)!;
        if (!this.wallet.spend(item.tune)) return alert('Not enough money for a tune-up.');
        this.data.condition[name] = 100; this.save(); this.render();
      }));
      this.root.append(row);
    }
    this.root.append(el('p', '', 'Press I to play. Use 1–9 for notes; hold Shift for the next octave.'));
  }
  private stand(): void {
    this.root.append(el('h3', '', 'Music Stand'));
    if (!this.data.stand) { this.root.append(el('p', '', 'Buy a music stand in the Instrument Store first.')); return; }
    this.root.append(el('p', '', 'Place your stand inside your home, then choose a sheet to perform.'));
    for (const sheet of this.data.sheets) this.root.append(this.button('PLAY · ' + sheet.title, () => this.playSheet(sheet)));
    this.root.append(this.button('Jam without sheet music', () => this.openPanel('jam')));
  }
  private jam(): void {
    this.root.append(el('h3', '', 'Multiplayer Jam Sessions'));
    this.root.append(el('p', '', 'Open a session for players anywhere in Harborview and beyond. Everyone hears the notes as they are played.'));
    this.root.append(this.button(this.jamId ? 'SESSION OPEN · ' + this.jamTitle : 'START OPEN JAM', () => {
      this.jamId = this.jamId || 'jam-' + Math.random().toString(36).slice(2, 9);
      this.world.send({ type: 'music', action: 'jam', jamId: this.jamId, title: this.jamTitle, instrument: this.active ?? 'none' });
      this.render();
    }));
    this.root.append(this.button('Join / refresh open jams', () => this.world.send({ type: 'music', action: 'list' })));
    for (const p of this.listeners) this.root.append(this.button('JOIN ' + p.name + ' · ' + p.instrument, () => {
      this.jamId = p.id; this.world.send({ type: 'music', action: 'join', jamId: p.id }); this.render();
    }));
    if (this.jamId) this.root.append(this.button('LEAVE SESSION', () => {
      this.world.send({ type: 'music', action: 'leave', jamId: this.jamId }); this.jamId = ''; this.render();
    }));
  }
  private compose(): void {
    this.root.append(el('h3', '', 'Compose a Song'));
    this.root.append(el('p', '', 'Create note patterns for each instrument. Your composition is sheet music; players perform it live.'));
    const title = el('input'); title.placeholder = 'Song title'; title.style.cssText = 'padding:10px;width:65%;margin:6px';
    const notes = el('textarea'); notes.placeholder = 'Enter notes 1–9 separated by spaces, e.g. 1 3 5 3 2 4'; notes.rows = 3; notes.style.cssText = 'display:block;width:95%;padding:10px;margin:6px';
    const instrument = el('select'); for (const n of this.data.owned) { const o = el('option', '', n); o.value = n; instrument.append(o); }
    const save = this.button('SAVE SHEET MUSIC TO BAG', () => {
      if (!title.value.trim() || !notes.value.trim() || !instrument.value) return alert('Choose an instrument, title and notes.');
      const ns = notes.value.trim().split(/[ ,]+/).map(x => Number(x) - 1).filter(x => Number.isInteger(x) && x >= 0 && x < 9);
      if (!ns.length) return alert('Enter notes 1–9.');
      const sheet: Sheet = { id: 'custom-' + Date.now(), title: title.value.trim().slice(0, 48), bpm: 100, giftable: true, parts: { [instrument.value as Instrument]: ns } };
      this.data.sheets.push(sheet); this.save(); this.render();
    });
    this.root.append(title, instrument, notes, save);
    this.root.append(el('p', '', 'Saved sheets appear in your bag and can be gifted in a future social inventory update.'));
  }
  private playSheet(sheet: Sheet): void {
    if (!this.data.owned.length) return alert('You need an instrument.');
    const instrument = this.active && sheet.parts[this.active] ? this.active : (this.data.owned.find(n => sheet.parts[n]) ?? this.data.owned[0]);
    const part = sheet.parts[instrument] ?? [];
    if (!part.length) return alert('There is no part for your instrument in this sheet.');
    this.active = instrument; this.seq = [...part]; this.nextNote = 0;
    this.close();
    this.world.send({ type: 'music', action: 'scoreStart', jamId: this.jamId || 'score-' + Date.now(), title: sheet.title, instrument });
    this.showScore(sheet.title, part, sheet.bpm);
  }
  private showScore(title: string, notes: number[], bpm: number): void {
    const bar = el('div'); bar.style.cssText = 'position:fixed;left:5%;right:5%;bottom:5%;z-index:10030;background:#fffdf5;color:#17202a;padding:16px 20px;border:2px solid #17202a;border-radius:10px;font:16px Georgia;box-shadow:0 12px 40px #0008';
    const head = el('div', '', title + ' · ' + this.active + ' · Sheet music'); head.style.cssText='font-weight:bold;margin-bottom:10px';
    const staff = document.createElementNS('http://www.w3.org/2000/svg','svg'); staff.setAttribute('viewBox',`0 0 ${Math.max(760, notes.length*42+40)} 150`); staff.setAttribute('width','100%'); staff.setAttribute('height','150'); staff.style.display='block';
    const ns='http://www.w3.org/2000/svg'; const make=(tag:string,attrs:Record<string,string>)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
    for(let j=0;j<5;j++) staff.append(make('line',{x1:'18',x2:String(Math.max(740,notes.length*42+20)),y1:String(42+j*12),y2:String(42+j*12),stroke:'#202020','stroke-width':'1.4'}));
    const clef=make('text',{x:'20',y:'98','font-size':'58','font-family':'serif',fill:'#111'}); clef.textContent='𝄞'; staff.append(clef);
    const heads:SVGElement[]=[];
    notes.forEach((n,i)=>{const x=76+i*42,y=90-(n%9)*6;const stem=make('line',{x1:String(x+7),x2:String(x+7),y1:String(y),y2:String(y-34),stroke:'#111','stroke-width':'1.7'});const note=make('ellipse',{cx:String(x),cy:String(y),rx:'7',ry:'5',fill:'#111',transform:`rotate(-18 ${x} ${y})`});staff.append(stem,note);heads.push(note);});
    const playhead=make('line',{x1:'76',x2:'76',y1:'30',y2:'112',stroke:'#e11d48','stroke-width':'2'});staff.append(playhead);
    const hint=el('small','','Use 1–9 in time. Shift+number plays one octave higher.');hint.style.cssText='display:block;margin-top:6px;color:#475569';
    bar.append(head,staff,hint);document.body.append(bar);
    let i=0;const step=60000/bpm;
    const timer=window.setInterval(()=>{if(i>=heads.length){window.clearInterval(timer);bar.remove();return;}const x=76+i*42;playhead.setAttribute('x1',String(x));playhead.setAttribute('x2',String(x));heads[i].setAttribute('fill','#e11d48');i++;},step);
    this.nextNote=performance.now();
  }
  handleKey(e: KeyboardEvent): boolean {
    if (this.open) { if (e.code === 'Escape') this.close(); return true; }
    if (e.code === 'KeyI') { this.openPanel('instruments'); return true; }
    if (e.code === 'KeyJ') { this.openPanel('jam'); return true; }
    const n = KEY_NOTE[e.code];
    if (n === undefined || !this.active) return false;
    if (!this.data.owned.includes(this.active)) return false;
    const condition = this.data.condition[this.active] ?? 100;
    if (condition < 12) { alert(`${this.active} needs a tune-up. Open I → My Instruments → Tune Up.`); return true; }
    if (condition < 100 && Math.random() < 0.0015 * (101-condition)) { this.data.condition[this.active] = Math.max(0, condition - 1); this.save(); }
    const octave = e.shiftKey ? 2 : 1;
    this.sound(this.active, n, octave);
    this.world.send({ type: 'music', action: 'note', jamId: this.jamId, instrument: this.active, note: n, octave, player: this.world.you.name });
    const now=performance.now();
    if (this.seq.length && now-this.nextNote < 650) this.nextNote += 60000/112;
    if (now-this.lastTip > 45000 && this.jamId) { this.lastTip=now; if (Math.random()<0.08) { this.wallet.add(20); this.wallet.save(); } }
    e.preventDefault(); return true;
  }
  receive(m: Record<string, any>): void {
    if (m.action === 'list') this.listeners = Array.isArray(m.sessions) ? m.sessions : [];
    else if (m.action === 'note' && m.from !== this.world.you.id) this.sound(m.instrument as Instrument, Number(m.note), Number(m.octave));
    if (this.open && this.mode === 'jam') this.render();
  }
  private async loadInstrumentSample(instrument: Instrument): Promise<AudioBuffer | null> {
    const paths: Partial<Record<Instrument, string>> = {
      Trumpet: '/music-samples/trumpet-bank.ogg',
      Flute: '/music-samples/flute-bank.ogg',
      Trombone: '/music-samples/trombone-bank.ogg',
    };
    const path = paths[instrument];
    if (!path || !this.audio) return null;
    const cached = this.sampleBuffers.get(instrument);
    if (cached) return cached;
    const pending = this.sampleLoads.get(instrument);
    if (pending) return pending;
    const task = fetch(path).then(async response => {
      if (!response.ok) throw new Error('Instrument sample unavailable');
      const buffer = await response.arrayBuffer();
      const decoded = await this.audio!.decodeAudioData(buffer);
      this.sampleBuffers.set(instrument, decoded);
      return decoded;
    }).catch(() => null);
    this.sampleLoads.set(instrument, task);
    return task;
  }
  private sound(instrument: Instrument, note: number, octave: number): void {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const ctx = this.audio, t = ctx.currentTime, f = FREQ[note % 9] * octave;
      const samplePathExists = instrument === 'Trumpet' || instrument === 'Flute' || instrument === 'Trombone'; // Use the separate recorded note bank for each wind instrument.
      if (samplePathExists) {
        void this.loadInstrumentSample(instrument).then(buffer => {
          if (!buffer || !this.audio) return;
          const source = this.audio.createBufferSource();
          const gain = this.audio.createGain();
          const index = Math.max(0, Math.min(8, note % 9));
          // Each key uses its own real note, cut from the user's recording.
          // The bank has 420 ms samples separated by 60 ms of silence.
          const offset = index * 0.48;
          const duration = 0.42;
          source.buffer = buffer;
          source.playbackRate.value = octave;
          gain.gain.setValueAtTime(0.0001, this.audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.85, this.audio.currentTime + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, this.audio.currentTime + duration);
          source.connect(gain); gain.connect(this.audio.destination);
          source.start(this.audio.currentTime, offset, duration);
          source.stop(this.audio.currentTime + duration + 0.02);
        });
        return;
      }
      if (instrument === 'Drums') {
        const hit = note % 3;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(hit === 0 ? 0.48 : 0.22, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (hit === 0 ? 0.24 : hit === 1 ? 0.19 : 0.075));
        if (hit === 0) {
          const kick = ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(145, t);
          kick.frequency.exponentialRampToValueAtTime(42, t + 0.18);
          kick.connect(gain); gain.connect(ctx.destination);
          kick.start(t); kick.stop(t + 0.25);
        } else {
          const length = Math.ceil(ctx.sampleRate * 0.22);
          const noise = ctx.createBuffer(1, length, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
          const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
          source.buffer = noise;
          filter.type = hit === 1 ? 'bandpass' : 'highpass';
          filter.frequency.value = hit === 1 ? 1900 : 7800;
          filter.Q.value = hit === 1 ? 0.8 : 0.6;
          source.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
          source.start(t); source.stop(t + (hit === 1 ? 0.2 : 0.08));
        }
        return;
      }
      // Guitar: a short broadband pick transient excites a resonant string-like filter.
      const length = Math.ceil(ctx.sampleRate * 0.32);
      const noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      const pick = ctx.createBufferSource(), stringFilter = ctx.createBiquadFilter(), guitarGain = ctx.createGain();
      pick.buffer = noise;
      stringFilter.type = 'bandpass';
      stringFilter.frequency.value = f;
      stringFilter.Q.value = 7;
      guitarGain.gain.setValueAtTime(0.0001, t);
      guitarGain.gain.exponentialRampToValueAtTime(0.32, t + 0.003);
      guitarGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      pick.connect(stringFilter); stringFilter.connect(guitarGain); guitarGain.connect(ctx.destination);
      pick.start(t); pick.stop(t + 0.32);
    } catch {}
  }
}
 + item.price.toLocaleString() + ' · tune-up $' + item.tune.toLocaleString()));
      row.append(this.button(this.data.owned.includes(item.name) ? 'OWNED' : 'BUY', () => {
        if (this.data.owned.includes(item.name)) return;
        if (!this.wallet.spend(item.price)) return alert('You need $' + item.price.toLocaleString() + ' to buy this instrument.');
        this.data.owned.push(item.name); this.data.condition[item.name] = 100; this.save(); this.render();
      })); this.root.append(row);
    }
    const row = el('div'); row.append(el('p', '', 'Music stand for your home · $2,500'));
    row.append(this.button(this.data.stand ? 'STAND OWNED' : 'BUY MUSIC STAND', () => {
      if (this.data.stand) return;
      if (!this.wallet.spend(2500)) return alert('You need $2,500.');
      this.data.stand = true; this.save(); this.render();
    })); this.root.append(row);
  }
  private instruments(): void {
    this.root.append(el('h3', '', 'Your Instruments'));
    if (!this.data.owned.length) this.root.append(el('p', '', 'Buy an instrument to start playing.'));
    for (const name of this.data.owned) {
      const condition = this.data.condition[name] ?? 100;
      const row = el('div'); row.style.cssText = 'padding:10px;border-bottom:1px solid #405064';
      row.append(el('b', '', name + ' · Tuning ' + condition + '%'));
      row.append(this.button(this.active === name ? 'SELECTED' : 'SELECT', () => { this.active = name; this.close(); }));
      if (condition < 100) row.append(this.button('TUNE UP', () => {
        const item = INSTRUMENTS.find(x => x.name === name)!;
        if (!this.wallet.spend(item.tune)) return alert('Not enough money for a tune-up.');
        this.data.condition[name] = 100; this.save(); this.render();
      }));
      this.root.append(row);
    }
    this.root.append(el('p', '', 'Press I to play. Use 1–9 for notes; hold Shift for the next octave.'));
  }
  private stand(): void {
    this.root.append(el('h3', '', 'Music Stand'));
    if (!this.data.stand) { this.root.append(el('p', '', 'Buy a music stand in the Instrument Store first.')); return; }
    this.root.append(el('p', '', 'Place your stand inside your home, then choose a sheet to perform.'));
    for (const sheet of this.data.sheets) this.root.append(this.button('PLAY · ' + sheet.title, () => this.playSheet(sheet)));
    this.root.append(this.button('Jam without sheet music', () => this.openPanel('jam')));
  }
  private jam(): void {
    this.root.append(el('h3', '', 'Multiplayer Jam Sessions'));
    this.root.append(el('p', '', 'Open a session for players anywhere in Harborview and beyond. Everyone hears the notes as they are played.'));
    this.root.append(this.button(this.jamId ? 'SESSION OPEN · ' + this.jamTitle : 'START OPEN JAM', () => {
      this.jamId = this.jamId || 'jam-' + Math.random().toString(36).slice(2, 9);
      this.world.send({ type: 'music', action: 'jam', jamId: this.jamId, title: this.jamTitle, instrument: this.active ?? 'none' });
      this.render();
    }));
    this.root.append(this.button('Join / refresh open jams', () => this.world.send({ type: 'music', action: 'list' })));
    for (const p of this.listeners) this.root.append(this.button('JOIN ' + p.name + ' · ' + p.instrument, () => {
      this.jamId = p.id; this.world.send({ type: 'music', action: 'join', jamId: p.id }); this.render();
    }));
    if (this.jamId) this.root.append(this.button('LEAVE SESSION', () => {
      this.world.send({ type: 'music', action: 'leave', jamId: this.jamId }); this.jamId = ''; this.render();
    }));
  }
  private compose(): void {
    this.root.append(el('h3', '', 'Compose a Song'));
    this.root.append(el('p', '', 'Create note patterns for each instrument. Your composition is sheet music; players perform it live.'));
    const title = el('input'); title.placeholder = 'Song title'; title.style.cssText = 'padding:10px;width:65%;margin:6px';
    const notes = el('textarea'); notes.placeholder = 'Enter notes 1–9 separated by spaces, e.g. 1 3 5 3 2 4'; notes.rows = 3; notes.style.cssText = 'display:block;width:95%;padding:10px;margin:6px';
    const instrument = el('select'); for (const n of this.data.owned) { const o = el('option', '', n); o.value = n; instrument.append(o); }
    const save = this.button('SAVE SHEET MUSIC TO BAG', () => {
      if (!title.value.trim() || !notes.value.trim() || !instrument.value) return alert('Choose an instrument, title and notes.');
      const ns = notes.value.trim().split(/[ ,]+/).map(x => Number(x) - 1).filter(x => Number.isInteger(x) && x >= 0 && x < 9);
      if (!ns.length) return alert('Enter notes 1–9.');
      const sheet: Sheet = { id: 'custom-' + Date.now(), title: title.value.trim().slice(0, 48), bpm: 100, giftable: true, parts: { [instrument.value as Instrument]: ns } };
      this.data.sheets.push(sheet); this.save(); this.render();
    });
    this.root.append(title, instrument, notes, save);
    this.root.append(el('p', '', 'Saved sheets appear in your bag and can be gifted in a future social inventory update.'));
  }
  private playSheet(sheet: Sheet): void {
    if (!this.data.owned.length) return alert('You need an instrument.');
    const instrument = this.active && sheet.parts[this.active] ? this.active : (this.data.owned.find(n => sheet.parts[n]) ?? this.data.owned[0]);
    const part = sheet.parts[instrument] ?? [];
    if (!part.length) return alert('There is no part for your instrument in this sheet.');
    this.active = instrument; this.seq = [...part]; this.nextNote = 0;
    this.close();
    this.world.send({ type: 'music', action: 'scoreStart', jamId: this.jamId || 'score-' + Date.now(), title: sheet.title, instrument });
    this.showScore(sheet.title, part, sheet.bpm);
  }
  private showScore(title: string, notes: number[], bpm: number): void {
    const bar = el('div'); bar.style.cssText = 'position:fixed;left:5%;right:5%;bottom:5%;z-index:10030;background:#fffdf5;color:#17202a;padding:16px 20px;border:2px solid #17202a;border-radius:10px;font:16px Georgia;box-shadow:0 12px 40px #0008';
    const head = el('div', '', title + ' · ' + this.active + ' · Sheet music'); head.style.cssText='font-weight:bold;margin-bottom:10px';
    const staff = document.createElementNS('http://www.w3.org/2000/svg','svg'); staff.setAttribute('viewBox',`0 0 ${Math.max(760, notes.length*42+40)} 150`); staff.setAttribute('width','100%'); staff.setAttribute('height','150'); staff.style.display='block';
    const ns='http://www.w3.org/2000/svg'; const make=(tag:string,attrs:Record<string,string>)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
    for(let j=0;j<5;j++) staff.append(make('line',{x1:'18',x2:String(Math.max(740,notes.length*42+20)),y1:String(42+j*12),y2:String(42+j*12),stroke:'#202020','stroke-width':'1.4'}));
    const clef=make('text',{x:'20',y:'98','font-size':'58','font-family':'serif',fill:'#111'}); clef.textContent='𝄞'; staff.append(clef);
    const heads:SVGElement[]=[];
    notes.forEach((n,i)=>{const x=76+i*42,y=90-(n%9)*6;const stem=make('line',{x1:String(x+7),x2:String(x+7),y1:String(y),y2:String(y-34),stroke:'#111','stroke-width':'1.7'});const note=make('ellipse',{cx:String(x),cy:String(y),rx:'7',ry:'5',fill:'#111',transform:`rotate(-18 ${x} ${y})`});staff.append(stem,note);heads.push(note);});
    const playhead=make('line',{x1:'76',x2:'76',y1:'30',y2:'112',stroke:'#e11d48','stroke-width':'2'});staff.append(playhead);
    const hint=el('small','','Use 1–9 in time. Shift+number plays one octave higher.');hint.style.cssText='display:block;margin-top:6px;color:#475569';
    bar.append(head,staff,hint);document.body.append(bar);
    let i=0;const step=60000/bpm;
    const timer=window.setInterval(()=>{if(i>=heads.length){window.clearInterval(timer);bar.remove();return;}const x=76+i*42;playhead.setAttribute('x1',String(x));playhead.setAttribute('x2',String(x));heads[i].setAttribute('fill','#e11d48');i++;},step);
    this.nextNote=performance.now();
  }
  handleKey(e: KeyboardEvent): boolean {
    if (this.open) { if (e.code === 'Escape') this.close(); return true; }
    if (e.code === 'KeyI') { this.openPanel('instruments'); return true; }
    if (e.code === 'KeyJ') { this.openPanel('jam'); return true; }
    const n = KEY_NOTE[e.code];
    if (n === undefined || !this.active) return false;
    if (!this.data.owned.includes(this.active)) return false;
    const condition = this.data.condition[this.active] ?? 100;
    if (condition < 12) { alert(`${this.active} needs a tune-up. Open I → My Instruments → Tune Up.`); return true; }
    if (condition < 100 && Math.random() < 0.0015 * (101-condition)) { this.data.condition[this.active] = Math.max(0, condition - 1); this.save(); }
    const octave = e.shiftKey ? 2 : 1;
    this.sound(this.active, n, octave);
    this.world.send({ type: 'music', action: 'note', jamId: this.jamId, instrument: this.active, note: n, octave, player: this.world.you.name });
    const now=performance.now();
    if (this.seq.length && now-this.nextNote < 650) this.nextNote += 60000/112;
    if (now-this.lastTip > 45000 && this.jamId) { this.lastTip=now; if (Math.random()<0.08) { this.wallet.add(20); this.wallet.save(); } }
    e.preventDefault(); return true;
  }
  receive(m: Record<string, any>): void {
    if (m.action === 'list') this.listeners = Array.isArray(m.sessions) ? m.sessions : [];
    else if (m.action === 'note' && m.from !== this.world.you.id) this.sound(m.instrument as Instrument, Number(m.note), Number(m.octave));
    if (this.open && this.mode === 'jam') this.render();
  }
  private async loadInstrumentSample(instrument: Instrument): Promise<AudioBuffer | null> {
    const paths: Partial<Record<Instrument, string>> = {
      Trumpet: '/music-samples/trumpet-bank.ogg',
      Flute: '/music-samples/flute-bank.ogg',
      Trombone: '/music-samples/trombone-bank.ogg',
    };
    const path = paths[instrument];
    if (!path || !this.audio) return null;
    const cached = this.sampleBuffers.get(instrument);
    if (cached) return cached;
    const pending = this.sampleLoads.get(instrument);
    if (pending) return pending;
    const task = fetch(path).then(async response => {
      if (!response.ok) throw new Error('Instrument sample unavailable');
      const buffer = await response.arrayBuffer();
      const decoded = await this.audio!.decodeAudioData(buffer);
      this.sampleBuffers.set(instrument, decoded);
      return decoded;
    }).catch(() => null);
    this.sampleLoads.set(instrument, task);
    return task;
  }
  private sound(instrument: Instrument, note: number, octave: number): void {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const ctx = this.audio, t = ctx.currentTime, f = FREQ[note % 9] * octave;
      const samplePathExists = instrument === 'Trumpet' || instrument === 'Flute' || instrument === 'Trombone'; // Use the separate recorded note bank for each wind instrument.
      if (samplePathExists) {
        void this.loadInstrumentSample(instrument).then(buffer => {
          if (!buffer || !this.audio) return;
          const source = this.audio.createBufferSource();
          const gain = this.audio.createGain();
          const index = Math.max(0, Math.min(8, note % 9));
          // Each key uses its own real note, cut from the user's recording.
          // The bank has 420 ms samples separated by 60 ms of silence.
          const offset = index * 0.48;
          const duration = 0.42;
          source.buffer = buffer;
          source.playbackRate.value = octave;
          gain.gain.setValueAtTime(0.0001, this.audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.85, this.audio.currentTime + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, this.audio.currentTime + duration);
          source.connect(gain); gain.connect(this.audio.destination);
          source.start(this.audio.currentTime, offset, duration);
          source.stop(this.audio.currentTime + duration + 0.02);
        });
        return;
      }
      if (instrument === 'Drums') {
        const hit = note % 3;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(hit === 0 ? 0.48 : 0.22, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (hit === 0 ? 0.24 : hit === 1 ? 0.19 : 0.075));
        if (hit === 0) {
          const kick = ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(145, t);
          kick.frequency.exponentialRampToValueAtTime(42, t + 0.18);
          kick.connect(gain); gain.connect(ctx.destination);
          kick.start(t); kick.stop(t + 0.25);
        } else {
          const length = Math.ceil(ctx.sampleRate * 0.22);
          const noise = ctx.createBuffer(1, length, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
          const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
          source.buffer = noise;
          filter.type = hit === 1 ? 'bandpass' : 'highpass';
          filter.frequency.value = hit === 1 ? 1900 : 7800;
          filter.Q.value = hit === 1 ? 0.8 : 0.6;
          source.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
          source.start(t); source.stop(t + (hit === 1 ? 0.2 : 0.08));
        }
        return;
      }
      // Guitar: a short broadband pick transient excites a resonant string-like filter.
      const length = Math.ceil(ctx.sampleRate * 0.32);
      const noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      const pick = ctx.createBufferSource(), stringFilter = ctx.createBiquadFilter(), guitarGain = ctx.createGain();
      pick.buffer = noise;
      stringFilter.type = 'bandpass';
      stringFilter.frequency.value = f;
      stringFilter.Q.value = 7;
      guitarGain.gain.setValueAtTime(0.0001, t);
      guitarGain.gain.exponentialRampToValueAtTime(0.32, t + 0.003);
      guitarGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      pick.connect(stringFilter); stringFilter.connect(guitarGain); guitarGain.connect(ctx.destination);
      pick.start(t); pick.stop(t + 0.32);
    } catch {}
  }
}
 + price.toLocaleString() + ' to buy this sheet.');
        this.data.sheets.push({ ...song, parts: { ...song.parts } }); this.save(); this.render();
      }));
      this.root.append(row);
    }
    const row = el('div'); row.append(el('p', '', 'Music stand for your home · $2,500'));
    row.append(this.button(this.data.stand ? 'STAND OWNED' : 'BUY MUSIC STAND', () => {
      if (this.data.stand) return;
      if (!this.wallet.spend(2500)) return alert('You need $2,500.');
      this.data.stand = true; this.save(); this.render();
    })); this.root.append(row);
  }
  private instruments(): void {
    this.root.append(el('h3', '', 'Your Instruments'));
    if (!this.data.owned.length) this.root.append(el('p', '', 'Buy an instrument to start playing.'));
    for (const name of this.data.owned) {
      const condition = this.data.condition[name] ?? 100;
      const row = el('div'); row.style.cssText = 'padding:10px;border-bottom:1px solid #405064';
      row.append(el('b', '', name + ' · Tuning ' + condition + '%'));
      row.append(this.button(this.active === name ? 'SELECTED' : 'SELECT', () => { this.active = name; this.close(); }));
      if (condition < 100) row.append(this.button('TUNE UP', () => {
        const item = INSTRUMENTS.find(x => x.name === name)!;
        if (!this.wallet.spend(item.tune)) return alert('Not enough money for a tune-up.');
        this.data.condition[name] = 100; this.save(); this.render();
      }));
      this.root.append(row);
    }
    this.root.append(el('p', '', 'Press I to play. Use 1–9 for notes; hold Shift for the next octave.'));
  }
  private stand(): void {
    this.root.append(el('h3', '', 'Music Stand'));
    if (!this.data.stand) { this.root.append(el('p', '', 'Buy a music stand in the Instrument Store first.')); return; }
    this.root.append(el('p', '', 'Place your stand inside your home, then choose a sheet to perform.'));
    for (const sheet of this.data.sheets) this.root.append(this.button('PLAY · ' + sheet.title, () => this.playSheet(sheet)));
    this.root.append(this.button('Jam without sheet music', () => this.openPanel('jam')));
  }
  private jam(): void {
    this.root.append(el('h3', '', 'Multiplayer Jam Sessions'));
    this.root.append(el('p', '', 'Open a session for players anywhere in Harborview and beyond. Everyone hears the notes as they are played.'));
    this.root.append(this.button(this.jamId ? 'SESSION OPEN · ' + this.jamTitle : 'START OPEN JAM', () => {
      this.jamId = this.jamId || 'jam-' + Math.random().toString(36).slice(2, 9);
      this.world.send({ type: 'music', action: 'jam', jamId: this.jamId, title: this.jamTitle, instrument: this.active ?? 'none' });
      this.render();
    }));
    this.root.append(this.button('Join / refresh open jams', () => this.world.send({ type: 'music', action: 'list' })));
    for (const p of this.listeners) this.root.append(this.button('JOIN ' + p.name + ' · ' + p.instrument, () => {
      this.jamId = p.id; this.world.send({ type: 'music', action: 'join', jamId: p.id }); this.render();
    }));
    if (this.jamId) this.root.append(this.button('LEAVE SESSION', () => {
      this.world.send({ type: 'music', action: 'leave', jamId: this.jamId }); this.jamId = ''; this.render();
    }));
  }
  private compose(): void {
    this.root.append(el('h3', '', 'Compose a Song'));
    this.root.append(el('p', '', 'Create note patterns for each instrument. Your composition is sheet music; players perform it live.'));
    const title = el('input'); title.placeholder = 'Song title'; title.style.cssText = 'padding:10px;width:65%;margin:6px';
    const notes = el('textarea'); notes.placeholder = 'Enter notes 1–9 separated by spaces, e.g. 1 3 5 3 2 4'; notes.rows = 3; notes.style.cssText = 'display:block;width:95%;padding:10px;margin:6px';
    const instrument = el('select'); for (const n of this.data.owned) { const o = el('option', '', n); o.value = n; instrument.append(o); }
    const save = this.button('SAVE SHEET MUSIC TO BAG', () => {
      if (!title.value.trim() || !notes.value.trim() || !instrument.value) return alert('Choose an instrument, title and notes.');
      const ns = notes.value.trim().split(/[ ,]+/).map(x => Number(x) - 1).filter(x => Number.isInteger(x) && x >= 0 && x < 9);
      if (!ns.length) return alert('Enter notes 1–9.');
      const sheet: Sheet = { id: 'custom-' + Date.now(), title: title.value.trim().slice(0, 48), bpm: 100, giftable: true, parts: { [instrument.value as Instrument]: ns } };
      this.data.sheets.push(sheet); this.save(); this.render();
    });
    this.root.append(title, instrument, notes, save);
    this.root.append(el('p', '', 'Saved sheets appear in your bag and can be gifted in a future social inventory update.'));
  }
  private playSheet(sheet: Sheet): void {
    if (!this.data.owned.length) return alert('You need an instrument.');
    const instrument = this.active && sheet.parts[this.active] ? this.active : (this.data.owned.find(n => sheet.parts[n]) ?? this.data.owned[0]);
    const part = sheet.parts[instrument] ?? [];
    if (!part.length) return alert('There is no part for your instrument in this sheet.');
    this.active = instrument; this.seq = [...part]; this.nextNote = 0;
    this.close();
    this.world.send({ type: 'music', action: 'scoreStart', jamId: this.jamId || 'score-' + Date.now(), title: sheet.title, instrument });
    this.showScore(sheet.title, part, sheet.bpm);
  }
  private showScore(title: string, notes: number[], bpm: number): void {
    const bar = el('div'); bar.style.cssText = 'position:fixed;left:5%;right:5%;bottom:5%;z-index:10030;background:#fffdf5;color:#17202a;padding:16px 20px;border:2px solid #17202a;border-radius:10px;font:16px Georgia;box-shadow:0 12px 40px #0008';
    const head = el('div', '', title + ' · ' + this.active + ' · Sheet music'); head.style.cssText='font-weight:bold;margin-bottom:10px';
    const staff = document.createElementNS('http://www.w3.org/2000/svg','svg'); staff.setAttribute('viewBox',`0 0 ${Math.max(760, notes.length*42+40)} 150`); staff.setAttribute('width','100%'); staff.setAttribute('height','150'); staff.style.display='block';
    const ns='http://www.w3.org/2000/svg'; const make=(tag:string,attrs:Record<string,string>)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
    for(let j=0;j<5;j++) staff.append(make('line',{x1:'18',x2:String(Math.max(740,notes.length*42+20)),y1:String(42+j*12),y2:String(42+j*12),stroke:'#202020','stroke-width':'1.4'}));
    const clef=make('text',{x:'20',y:'98','font-size':'58','font-family':'serif',fill:'#111'}); clef.textContent='𝄞'; staff.append(clef);
    const heads:SVGElement[]=[];
    notes.forEach((n,i)=>{const x=76+i*42,y=90-(n%9)*6;const stem=make('line',{x1:String(x+7),x2:String(x+7),y1:String(y),y2:String(y-34),stroke:'#111','stroke-width':'1.7'});const note=make('ellipse',{cx:String(x),cy:String(y),rx:'7',ry:'5',fill:'#111',transform:`rotate(-18 ${x} ${y})`});staff.append(stem,note);heads.push(note);});
    const playhead=make('line',{x1:'76',x2:'76',y1:'30',y2:'112',stroke:'#e11d48','stroke-width':'2'});staff.append(playhead);
    const hint=el('small','','Use 1–9 in time. Shift+number plays one octave higher.');hint.style.cssText='display:block;margin-top:6px;color:#475569';
    bar.append(head,staff,hint);document.body.append(bar);
    let i=0;const step=60000/bpm;
    const timer=window.setInterval(()=>{if(i>=heads.length){window.clearInterval(timer);bar.remove();return;}const x=76+i*42;playhead.setAttribute('x1',String(x));playhead.setAttribute('x2',String(x));heads[i].setAttribute('fill','#e11d48');i++;},step);
    this.nextNote=performance.now();
  }
  handleKey(e: KeyboardEvent): boolean {
    if (this.open) { if (e.code === 'Escape') this.close(); return true; }
    if (e.code === 'KeyI') { this.openPanel('instruments'); return true; }
    if (e.code === 'KeyJ') { this.openPanel('jam'); return true; }
    const n = KEY_NOTE[e.code];
    if (n === undefined || !this.active) return false;
    if (!this.data.owned.includes(this.active)) return false;
    const condition = this.data.condition[this.active] ?? 100;
    if (condition < 12) { alert(`${this.active} needs a tune-up. Open I → My Instruments → Tune Up.`); return true; }
    if (condition < 100 && Math.random() < 0.0015 * (101-condition)) { this.data.condition[this.active] = Math.max(0, condition - 1); this.save(); }
    const octave = e.shiftKey ? 2 : 1;
    this.sound(this.active, n, octave);
    this.world.send({ type: 'music', action: 'note', jamId: this.jamId, instrument: this.active, note: n, octave, player: this.world.you.name });
    const now=performance.now();
    if (this.seq.length && now-this.nextNote < 650) this.nextNote += 60000/112;
    if (now-this.lastTip > 45000 && this.jamId) { this.lastTip=now; if (Math.random()<0.08) { this.wallet.add(20); this.wallet.save(); } }
    e.preventDefault(); return true;
  }
  receive(m: Record<string, any>): void {
    if (m.action === 'list') this.listeners = Array.isArray(m.sessions) ? m.sessions : [];
    else if (m.action === 'note' && m.from !== this.world.you.id) this.sound(m.instrument as Instrument, Number(m.note), Number(m.octave));
    if (this.open && this.mode === 'jam') this.render();
  }
  private async loadInstrumentSample(instrument: Instrument): Promise<AudioBuffer | null> {
    const paths: Partial<Record<Instrument, string>> = {
      Trumpet: '/music-samples/trumpet-bank.ogg',
      Flute: '/music-samples/flute-bank.ogg',
      Trombone: '/music-samples/trombone-bank.ogg',
    };
    const path = paths[instrument];
    if (!path || !this.audio) return null;
    const cached = this.sampleBuffers.get(instrument);
    if (cached) return cached;
    const pending = this.sampleLoads.get(instrument);
    if (pending) return pending;
    const task = fetch(path).then(async response => {
      if (!response.ok) throw new Error('Instrument sample unavailable');
      const buffer = await response.arrayBuffer();
      const decoded = await this.audio!.decodeAudioData(buffer);
      this.sampleBuffers.set(instrument, decoded);
      return decoded;
    }).catch(() => null);
    this.sampleLoads.set(instrument, task);
    return task;
  }
  private sound(instrument: Instrument, note: number, octave: number): void {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const ctx = this.audio, t = ctx.currentTime, f = FREQ[note % 9] * octave;
      const samplePathExists = instrument === 'Trumpet' || instrument === 'Flute' || instrument === 'Trombone'; // Use the separate recorded note bank for each wind instrument.
      if (samplePathExists) {
        void this.loadInstrumentSample(instrument).then(buffer => {
          if (!buffer || !this.audio) return;
          const source = this.audio.createBufferSource();
          const gain = this.audio.createGain();
          const index = Math.max(0, Math.min(8, note % 9));
          // Each key uses its own real note, cut from the user's recording.
          // The bank has 420 ms samples separated by 60 ms of silence.
          const offset = index * 0.48;
          const duration = 0.42;
          source.buffer = buffer;
          source.playbackRate.value = octave;
          gain.gain.setValueAtTime(0.0001, this.audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.85, this.audio.currentTime + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, this.audio.currentTime + duration);
          source.connect(gain); gain.connect(this.audio.destination);
          source.start(this.audio.currentTime, offset, duration);
          source.stop(this.audio.currentTime + duration + 0.02);
        });
        return;
      }
      if (instrument === 'Drums') {
        const hit = note % 3;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(hit === 0 ? 0.48 : 0.22, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (hit === 0 ? 0.24 : hit === 1 ? 0.19 : 0.075));
        if (hit === 0) {
          const kick = ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(145, t);
          kick.frequency.exponentialRampToValueAtTime(42, t + 0.18);
          kick.connect(gain); gain.connect(ctx.destination);
          kick.start(t); kick.stop(t + 0.25);
        } else {
          const length = Math.ceil(ctx.sampleRate * 0.22);
          const noise = ctx.createBuffer(1, length, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
          const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
          source.buffer = noise;
          filter.type = hit === 1 ? 'bandpass' : 'highpass';
          filter.frequency.value = hit === 1 ? 1900 : 7800;
          filter.Q.value = hit === 1 ? 0.8 : 0.6;
          source.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
          source.start(t); source.stop(t + (hit === 1 ? 0.2 : 0.08));
        }
        return;
      }
      // Guitar: a short broadband pick transient excites a resonant string-like filter.
      const length = Math.ceil(ctx.sampleRate * 0.32);
      const noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      const pick = ctx.createBufferSource(), stringFilter = ctx.createBiquadFilter(), guitarGain = ctx.createGain();
      pick.buffer = noise;
      stringFilter.type = 'bandpass';
      stringFilter.frequency.value = f;
      stringFilter.Q.value = 7;
      guitarGain.gain.setValueAtTime(0.0001, t);
      guitarGain.gain.exponentialRampToValueAtTime(0.32, t + 0.003);
      guitarGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      pick.connect(stringFilter); stringFilter.connect(guitarGain); guitarGain.connect(ctx.destination);
      pick.start(t); pick.stop(t + 0.32);
    } catch {}
  }
}
 + item.price.toLocaleString() + ' · tune-up $' + item.tune.toLocaleString()));
      row.append(this.button(this.data.owned.includes(item.name) ? 'OWNED' : 'BUY', () => {
        if (this.data.owned.includes(item.name)) return;
        if (!this.wallet.spend(item.price)) return alert('You need $' + item.price.toLocaleString() + ' to buy this instrument.');
        this.data.owned.push(item.name); this.data.condition[item.name] = 100; this.save(); this.render();
      })); this.root.append(row);
    }
    const row = el('div'); row.append(el('p', '', 'Music stand for your home · $2,500'));
    row.append(this.button(this.data.stand ? 'STAND OWNED' : 'BUY MUSIC STAND', () => {
      if (this.data.stand) return;
      if (!this.wallet.spend(2500)) return alert('You need $2,500.');
      this.data.stand = true; this.save(); this.render();
    })); this.root.append(row);
  }
  private instruments(): void {
    this.root.append(el('h3', '', 'Your Instruments'));
    if (!this.data.owned.length) this.root.append(el('p', '', 'Buy an instrument to start playing.'));
    for (const name of this.data.owned) {
      const condition = this.data.condition[name] ?? 100;
      const row = el('div'); row.style.cssText = 'padding:10px;border-bottom:1px solid #405064';
      row.append(el('b', '', name + ' · Tuning ' + condition + '%'));
      row.append(this.button(this.active === name ? 'SELECTED' : 'SELECT', () => { this.active = name; this.close(); }));
      if (condition < 100) row.append(this.button('TUNE UP', () => {
        const item = INSTRUMENTS.find(x => x.name === name)!;
        if (!this.wallet.spend(item.tune)) return alert('Not enough money for a tune-up.');
        this.data.condition[name] = 100; this.save(); this.render();
      }));
      this.root.append(row);
    }
    this.root.append(el('p', '', 'Press I to play. Use 1–9 for notes; hold Shift for the next octave.'));
  }
  private stand(): void {
    this.root.append(el('h3', '', 'Music Stand'));
    if (!this.data.stand) { this.root.append(el('p', '', 'Buy a music stand in the Instrument Store first.')); return; }
    this.root.append(el('p', '', 'Place your stand inside your home, then choose a sheet to perform.'));
    for (const sheet of this.data.sheets) this.root.append(this.button('PLAY · ' + sheet.title, () => this.playSheet(sheet)));
    this.root.append(this.button('Jam without sheet music', () => this.openPanel('jam')));
  }
  private jam(): void {
    this.root.append(el('h3', '', 'Multiplayer Jam Sessions'));
    this.root.append(el('p', '', 'Open a session for players anywhere in Harborview and beyond. Everyone hears the notes as they are played.'));
    this.root.append(this.button(this.jamId ? 'SESSION OPEN · ' + this.jamTitle : 'START OPEN JAM', () => {
      this.jamId = this.jamId || 'jam-' + Math.random().toString(36).slice(2, 9);
      this.world.send({ type: 'music', action: 'jam', jamId: this.jamId, title: this.jamTitle, instrument: this.active ?? 'none' });
      this.render();
    }));
    this.root.append(this.button('Join / refresh open jams', () => this.world.send({ type: 'music', action: 'list' })));
    for (const p of this.listeners) this.root.append(this.button('JOIN ' + p.name + ' · ' + p.instrument, () => {
      this.jamId = p.id; this.world.send({ type: 'music', action: 'join', jamId: p.id }); this.render();
    }));
    if (this.jamId) this.root.append(this.button('LEAVE SESSION', () => {
      this.world.send({ type: 'music', action: 'leave', jamId: this.jamId }); this.jamId = ''; this.render();
    }));
  }
  private compose(): void {
    this.root.append(el('h3', '', 'Compose a Song'));
    this.root.append(el('p', '', 'Create note patterns for each instrument. Your composition is sheet music; players perform it live.'));
    const title = el('input'); title.placeholder = 'Song title'; title.style.cssText = 'padding:10px;width:65%;margin:6px';
    const notes = el('textarea'); notes.placeholder = 'Enter notes 1–9 separated by spaces, e.g. 1 3 5 3 2 4'; notes.rows = 3; notes.style.cssText = 'display:block;width:95%;padding:10px;margin:6px';
    const instrument = el('select'); for (const n of this.data.owned) { const o = el('option', '', n); o.value = n; instrument.append(o); }
    const save = this.button('SAVE SHEET MUSIC TO BAG', () => {
      if (!title.value.trim() || !notes.value.trim() || !instrument.value) return alert('Choose an instrument, title and notes.');
      const ns = notes.value.trim().split(/[ ,]+/).map(x => Number(x) - 1).filter(x => Number.isInteger(x) && x >= 0 && x < 9);
      if (!ns.length) return alert('Enter notes 1–9.');
      const sheet: Sheet = { id: 'custom-' + Date.now(), title: title.value.trim().slice(0, 48), bpm: 100, giftable: true, parts: { [instrument.value as Instrument]: ns } };
      this.data.sheets.push(sheet); this.save(); this.render();
    });
    this.root.append(title, instrument, notes, save);
    this.root.append(el('p', '', 'Saved sheets appear in your bag and can be gifted in a future social inventory update.'));
  }
  private playSheet(sheet: Sheet): void {
    if (!this.data.owned.length) return alert('You need an instrument.');
    const instrument = this.active && sheet.parts[this.active] ? this.active : (this.data.owned.find(n => sheet.parts[n]) ?? this.data.owned[0]);
    const part = sheet.parts[instrument] ?? [];
    if (!part.length) return alert('There is no part for your instrument in this sheet.');
    this.active = instrument; this.seq = [...part]; this.nextNote = 0;
    this.close();
    this.world.send({ type: 'music', action: 'scoreStart', jamId: this.jamId || 'score-' + Date.now(), title: sheet.title, instrument });
    this.showScore(sheet.title, part, sheet.bpm);
  }
  private showScore(title: string, notes: number[], bpm: number): void {
    const bar = el('div'); bar.style.cssText = 'position:fixed;left:5%;right:5%;bottom:5%;z-index:10030;background:#fffdf5;color:#17202a;padding:16px 20px;border:2px solid #17202a;border-radius:10px;font:16px Georgia;box-shadow:0 12px 40px #0008';
    const head = el('div', '', title + ' · ' + this.active + ' · Sheet music'); head.style.cssText='font-weight:bold;margin-bottom:10px';
    const staff = document.createElementNS('http://www.w3.org/2000/svg','svg'); staff.setAttribute('viewBox',`0 0 ${Math.max(760, notes.length*42+40)} 150`); staff.setAttribute('width','100%'); staff.setAttribute('height','150'); staff.style.display='block';
    const ns='http://www.w3.org/2000/svg'; const make=(tag:string,attrs:Record<string,string>)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
    for(let j=0;j<5;j++) staff.append(make('line',{x1:'18',x2:String(Math.max(740,notes.length*42+20)),y1:String(42+j*12),y2:String(42+j*12),stroke:'#202020','stroke-width':'1.4'}));
    const clef=make('text',{x:'20',y:'98','font-size':'58','font-family':'serif',fill:'#111'}); clef.textContent='𝄞'; staff.append(clef);
    const heads:SVGElement[]=[];
    notes.forEach((n,i)=>{const x=76+i*42,y=90-(n%9)*6;const stem=make('line',{x1:String(x+7),x2:String(x+7),y1:String(y),y2:String(y-34),stroke:'#111','stroke-width':'1.7'});const note=make('ellipse',{cx:String(x),cy:String(y),rx:'7',ry:'5',fill:'#111',transform:`rotate(-18 ${x} ${y})`});staff.append(stem,note);heads.push(note);});
    const playhead=make('line',{x1:'76',x2:'76',y1:'30',y2:'112',stroke:'#e11d48','stroke-width':'2'});staff.append(playhead);
    const hint=el('small','','Use 1–9 in time. Shift+number plays one octave higher.');hint.style.cssText='display:block;margin-top:6px;color:#475569';
    bar.append(head,staff,hint);document.body.append(bar);
    let i=0;const step=60000/bpm;
    const timer=window.setInterval(()=>{if(i>=heads.length){window.clearInterval(timer);bar.remove();return;}const x=76+i*42;playhead.setAttribute('x1',String(x));playhead.setAttribute('x2',String(x));heads[i].setAttribute('fill','#e11d48');i++;},step);
    this.nextNote=performance.now();
  }
  handleKey(e: KeyboardEvent): boolean {
    if (this.open) { if (e.code === 'Escape') this.close(); return true; }
    if (e.code === 'KeyI') { this.openPanel('instruments'); return true; }
    if (e.code === 'KeyJ') { this.openPanel('jam'); return true; }
    const n = KEY_NOTE[e.code];
    if (n === undefined || !this.active) return false;
    if (!this.data.owned.includes(this.active)) return false;
    const condition = this.data.condition[this.active] ?? 100;
    if (condition < 12) { alert(`${this.active} needs a tune-up. Open I → My Instruments → Tune Up.`); return true; }
    if (condition < 100 && Math.random() < 0.0015 * (101-condition)) { this.data.condition[this.active] = Math.max(0, condition - 1); this.save(); }
    const octave = e.shiftKey ? 2 : 1;
    this.sound(this.active, n, octave);
    this.world.send({ type: 'music', action: 'note', jamId: this.jamId, instrument: this.active, note: n, octave, player: this.world.you.name });
    const now=performance.now();
    if (this.seq.length && now-this.nextNote < 650) this.nextNote += 60000/112;
    if (now-this.lastTip > 45000 && this.jamId) { this.lastTip=now; if (Math.random()<0.08) { this.wallet.add(20); this.wallet.save(); } }
    e.preventDefault(); return true;
  }
  receive(m: Record<string, any>): void {
    if (m.action === 'list') this.listeners = Array.isArray(m.sessions) ? m.sessions : [];
    else if (m.action === 'note' && m.from !== this.world.you.id) this.sound(m.instrument as Instrument, Number(m.note), Number(m.octave));
    if (this.open && this.mode === 'jam') this.render();
  }
  private async loadInstrumentSample(instrument: Instrument): Promise<AudioBuffer | null> {
    const paths: Partial<Record<Instrument, string>> = {
      Trumpet: '/music-samples/trumpet-bank.ogg',
      Flute: '/music-samples/flute-bank.ogg',
      Trombone: '/music-samples/trombone-bank.ogg',
    };
    const path = paths[instrument];
    if (!path || !this.audio) return null;
    const cached = this.sampleBuffers.get(instrument);
    if (cached) return cached;
    const pending = this.sampleLoads.get(instrument);
    if (pending) return pending;
    const task = fetch(path).then(async response => {
      if (!response.ok) throw new Error('Instrument sample unavailable');
      const buffer = await response.arrayBuffer();
      const decoded = await this.audio!.decodeAudioData(buffer);
      this.sampleBuffers.set(instrument, decoded);
      return decoded;
    }).catch(() => null);
    this.sampleLoads.set(instrument, task);
    return task;
  }
  private sound(instrument: Instrument, note: number, octave: number): void {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === 'suspended') void this.audio.resume();
      const ctx = this.audio, t = ctx.currentTime, f = FREQ[note % 9] * octave;
      const samplePathExists = instrument === 'Trumpet' || instrument === 'Flute' || instrument === 'Trombone'; // Use the separate recorded note bank for each wind instrument.
      if (samplePathExists) {
        void this.loadInstrumentSample(instrument).then(buffer => {
          if (!buffer || !this.audio) return;
          const source = this.audio.createBufferSource();
          const gain = this.audio.createGain();
          const index = Math.max(0, Math.min(8, note % 9));
          // Each key uses its own real note, cut from the user's recording.
          // The bank has 420 ms samples separated by 60 ms of silence.
          const offset = index * 0.48;
          const duration = 0.42;
          source.buffer = buffer;
          source.playbackRate.value = octave;
          gain.gain.setValueAtTime(0.0001, this.audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.85, this.audio.currentTime + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, this.audio.currentTime + duration);
          source.connect(gain); gain.connect(this.audio.destination);
          source.start(this.audio.currentTime, offset, duration);
          source.stop(this.audio.currentTime + duration + 0.02);
        });
        return;
      }
      if (instrument === 'Drums') {
        const hit = note % 3;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(hit === 0 ? 0.48 : 0.22, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (hit === 0 ? 0.24 : hit === 1 ? 0.19 : 0.075));
        if (hit === 0) {
          const kick = ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(145, t);
          kick.frequency.exponentialRampToValueAtTime(42, t + 0.18);
          kick.connect(gain); gain.connect(ctx.destination);
          kick.start(t); kick.stop(t + 0.25);
        } else {
          const length = Math.ceil(ctx.sampleRate * 0.22);
          const noise = ctx.createBuffer(1, length, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
          const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
          source.buffer = noise;
          filter.type = hit === 1 ? 'bandpass' : 'highpass';
          filter.frequency.value = hit === 1 ? 1900 : 7800;
          filter.Q.value = hit === 1 ? 0.8 : 0.6;
          source.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
          source.start(t); source.stop(t + (hit === 1 ? 0.2 : 0.08));
        }
        return;
      }
      // Guitar: a short broadband pick transient excites a resonant string-like filter.
      const length = Math.ceil(ctx.sampleRate * 0.32);
      const noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      const pick = ctx.createBufferSource(), stringFilter = ctx.createBiquadFilter(), guitarGain = ctx.createGain();
      pick.buffer = noise;
      stringFilter.type = 'bandpass';
      stringFilter.frequency.value = f;
      stringFilter.Q.value = 7;
      guitarGain.gain.setValueAtTime(0.0001, t);
      guitarGain.gain.exponentialRampToValueAtTime(0.32, t + 0.003);
      guitarGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      pick.connect(stringFilter); stringFilter.connect(guitarGain); guitarGain.connect(ctx.destination);
      pick.start(t); pick.stop(t + 0.32);
    } catch {}
  }
}
