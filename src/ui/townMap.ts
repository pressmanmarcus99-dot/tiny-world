import { BUILDINGS, LOTS, PARK_RECT, ROADS, TOWN_BOUNDS, TREES } from '../watch/city';

/** A live Harborview minimap with a full-screen, labelled town map. */
export class TownMap {
  private root: HTMLDivElement;
  private mini: HTMLCanvasElement;
  private full: HTMLDivElement;
  private fullCanvas: HTMLCanvasElement;
  private tooltip: HTMLDivElement;
  private x = 0;
  private y = 0;
  private yaw = 0;
  private visible = false;
  private expanded = false;
  private minimapEnabled = true;
  private ownedBuildingIds: string[] = [];

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'harborview-map-ui';
    this.root.innerHTML = `
      <style>
        #harborview-map-ui { position:fixed; inset:0; z-index:80; pointer-events:none; font-family:inherit; }
        #harborview-minimap-wrap { position:absolute; right:18px; top:18px; width:224px; padding:8px; border:1px solid rgba(255,255,255,.38); border-radius:10px; background:rgba(8,13,20,.82); box-shadow:0 8px 30px #0008; pointer-events:auto; }
        #harborview-minimap { display:block; width:100%; height:164px; border-radius:5px; }
        #harborview-map-head { display:flex; justify-content:space-between; align-items:center; padding:0 2px 6px; font-size:10px; font-weight:800; letter-spacing:.18em; color:#f6d18b; }
        #harborview-map-open, #harborview-map-hide { border:1px solid #ffffff55; border-radius:4px; padding:5px 8px; background:#ffffff12; color:#fff; font:inherit; font-size:9px; letter-spacing:.12em; cursor:pointer; }
        #harborview-map-actions { display:flex; gap:5px; align-items:center; }
        #harborview-map-hint { padding:6px 2px 0; color:#ffffffa8; font-size:9px; letter-spacing:.08em; }
        #harborview-full-map { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:rgba(3,7,12,.94); pointer-events:auto; padding:24px; box-sizing:border-box; }
        #harborview-full-map.open { display:flex; }
        #harborview-map-panel { width:min(1100px,96vw); height:min(850px,94vh); display:flex; flex-direction:column; border:1px solid #ffffff40; border-radius:14px; background:#101923; box-shadow:0 20px 80px #000b; overflow:hidden; }
        #harborview-map-toolbar { display:flex; align-items:center; justify-content:space-between; padding:14px 18px; color:#fff; }
        #harborview-map-toolbar strong { color:#f6d18b; letter-spacing:.22em; font-size:13px; }
        #harborview-map-toolbar span { color:#ffffff9c; font-size:11px; }
        #harborview-map-close { border:1px solid #ffffff55; background:#ffffff12; color:#fff; padding:8px 14px; border-radius:6px; cursor:pointer; }
        #harborview-full-canvas { flex:1; min-height:0; width:100%; }
        #harborview-map-legend { display:flex; gap:18px; flex-wrap:wrap; padding:10px 18px 14px; color:#ffffffbd; font-size:10px; }
        #harborview-map-legend i { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:5px; }
        @media(max-width:600px) { #harborview-minimap-wrap { width:154px; right:8px; top:8px; padding:5px; } #harborview-minimap { height:112px; } #harborview-map-hint { display:none; } }
      </style>
      <div id="harborview-minimap-wrap">
        <div id="harborview-map-head"><span>HARBORVIEW</span><div id="harborview-map-actions"><button id="harborview-map-open" type="button">FULL MAP · N</button><button id="harborview-map-hide" type="button">HIDE · M</button></div></div>
        <canvas id="harborview-minimap" width="448" height="328"></canvas>
        <div id="harborview-map-hint">N OR CLICK TO OPEN CITY MAP</div>
      </div>
      <div id="harborview-full-map" role="dialog" aria-label="Harborview city map">
        <div id="harborview-map-panel">
          <div id="harborview-map-toolbar"><div><strong>HARBORVIEW</strong><br><span>City map · Live player location</span></div><button id="harborview-map-close" type="button">CLOSE · N / ESC</button></div>
          <canvas id="harborview-full-canvas" width="1400" height="1000"></canvas>
          <div id="harborview-map-legend"><span><i style="background:#ffcb59"></i>You are here</span><span><i style="background:#62c8ff"></i>Shops & services</span><span><i style="background:#b8a4ff"></i>Sports & entertainment</span><span><i style="background:#74c98a"></i>Homes & apartments</span><span>Roads · Buildings · Waterfront</span></div>
        </div>
      </div>`;
    document.body.append(this.root);
    this.mini = this.root.querySelector('#harborview-minimap') as HTMLCanvasElement;
    this.full = this.root.querySelector('#harborview-full-map') as HTMLDivElement;
    this.fullCanvas = this.root.querySelector('#harborview-full-canvas') as HTMLCanvasElement;
    this.tooltip = document.createElement('div');
    this.tooltip.style.cssText = 'display:none;position:absolute;z-index:6;pointer-events:none;padding:6px 9px;background:#fff;color:#111;border:1px solid #111;border-radius:3px;font:700 12px/1.2 sans-serif;box-shadow:0 2px 8px #0005;white-space:nowrap;';
    this.full.append(this.tooltip);
    this.fullCanvas.addEventListener('pointermove', (event) => this.showHoverLabel(event));
    this.fullCanvas.addEventListener('pointerleave', () => { this.tooltip.style.display = 'none'; });
    this.root.querySelector('#harborview-map-open')?.addEventListener('click', () => this.toggleFull());
    this.root.querySelector('#harborview-map-hide')?.addEventListener('click', () => this.toggleMinimap(false));
    this.root.querySelector('#harborview-map-close')?.addEventListener('click', () => this.toggleFull(false));
    window.addEventListener('keydown', (event) => {
      if (event.key.toLowerCase() === 'm' && !this.isTypingTarget(event.target)) {
        event.preventDefault();
        this.toggleMinimap();
      } else if (event.key.toLowerCase() === 'n' && !this.isTypingTarget(event.target)) {
        event.preventDefault();
        if (this.visible) this.toggleFull();
      } else if (event.key === 'Escape' && this.expanded) this.toggleFull(false);
    });
    this.draw();
  }

  private isTypingTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.isContentEditable || ['INPUT','TEXTAREA','SELECT'].includes(target.tagName));
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.style.display = visible && this.minimapEnabled ? 'block' : 'none';
    if (!visible && this.expanded) this.toggleFull(false);
  }

  private toggleMinimap(force?: boolean): void {
    this.minimapEnabled = force ?? !this.minimapEnabled;
    this.root.style.display = this.visible && this.minimapEnabled ? 'block' : 'none';
    if (!this.minimapEnabled && this.expanded) this.toggleFull(false);
  }

  update(x: number, y: number, yaw: number, ownedBuildingIds: string[] = []): void {
    this.x = x; this.y = y; this.yaw = yaw;
    this.ownedBuildingIds = ownedBuildingIds;
    if (this.visible) this.draw();
  }

  private showHoverLabel(event: PointerEvent): void {
    if (!this.expanded) return;
    const rect = this.fullCanvas.getBoundingClientRect();
    const b = TOWN_BOUNDS;
    const w = this.fullCanvas.width, h = this.fullCanvas.height, pad = 44;
    const scale = Math.min((w - pad * 2) / (b.x1 - b.x0), (h - pad * 2) / (b.y1 - b.y0));
    const ox = (w - (b.x1 - b.x0) * scale) / 2 - b.x0 * scale;
    const oy = (h - (b.y1 - b.y0) * scale) / 2 + b.y1 * scale;
    const px = (event.clientX - rect.left) * (w / rect.width);
    const py = (event.clientY - rect.top) * (h / rect.height);
    const worldX = (px - ox) / scale;
    const worldY = (oy - py) / scale;
    const building = [...BUILDINGS].reverse().find(q => worldX >= q.x0 && worldX <= q.x1 && worldY >= q.y0 && worldY <= q.y1);
    let label = building?.label;
    if (!label) {
      for (const road of ROADS) {
        for (let i = 1; i < road.line.length; i++) {
          const [ax, ay] = road.line[i - 1], [bx, by] = road.line[i];
          const dx = bx - ax, dy = by - ay;
          const t = Math.max(0, Math.min(1, ((worldX - ax) * dx + (worldY - ay) * dy) / (dx * dx + dy * dy || 1)));
          const distance = Math.hypot(worldX - (ax + t * dx), worldY - (ay + t * dy));
          if (distance <= Math.max(road.w * 0.55, 5)) { label = road.name; break; }
        }
        if (label) break;
      }
    }
    if (!label) { this.tooltip.style.display = 'none'; return; }
    this.tooltip.textContent = label;
    this.tooltip.style.left = `${event.clientX + 14}px`;
    this.tooltip.style.top = `${event.clientY + 14}px`;
    this.tooltip.style.display = 'block';
  }

  private toggleFull(force?: boolean): void {
    this.expanded = force ?? !this.expanded;
    this.full.classList.toggle('open', this.expanded);
    if (this.expanded) this.draw();
  }

  private paint(canvas: HTMLCanvasElement, detailed: boolean): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#263b3d'; ctx.fillRect(0, 0, w, h);
    const b = TOWN_BOUNDS;
    const pad = detailed ? 44 : 12;
    const scale = Math.min((w - pad * 2) / (b.x1 - b.x0), (h - pad * 2) / (b.y1 - b.y0));
    const ox = (w - (b.x1 - b.x0) * scale) / 2 - b.x0 * scale;
    const oy = (h - (b.y1 - b.y0) * scale) / 2 + b.y1 * scale;
    const pt = (x: number, y: number) => [ox + x * scale, oy - y * scale] as const;
    // Land and a subtle waterfront edge.
    ctx.fillStyle = '#526b58';
    const tl = pt(b.x0, b.y1), br = pt(b.x1, b.y0);
    ctx.fillRect(tl[0], tl[1], br[0] - tl[0], br[1] - tl[1]);
    ctx.strokeStyle = '#91a9a0'; ctx.lineWidth = detailed ? 3 : 2;
    ctx.strokeRect(tl[0], tl[1], br[0] - tl[0], br[1] - tl[1]);
    // Roads follow the actual curved road splines used by the 3D town.
    for (const road of ROADS) {
      ctx.beginPath();
      road.line.forEach(([x,y], i) => { const p = pt(x,y); if (i===0) ctx.moveTo(p[0],p[1]); else ctx.lineTo(p[0],p[1]); });
      ctx.strokeStyle = '#b9b9aa'; ctx.lineWidth = Math.max(detailed ? 10 : 5, road.w * scale);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.beginPath();
      road.line.forEach(([x,y], i) => { const p = pt(x,y); if (i===0) ctx.moveTo(p[0],p[1]); else ctx.lineTo(p[0],p[1]); });
      ctx.strokeStyle = '#4b5357'; ctx.lineWidth = Math.max(detailed ? 6 : 3, road.w * scale * .62); ctx.stroke();
    }
    // Waterfront/bay silhouette and piers, based on the harbour area.
    ctx.fillStyle = '#28677d';
    ctx.beginPath();
    const shore = [[-370,-225],[-250,-222],[-180,-215],[-120,-228],[-45,-219],[30,-229],[110,-218],[190,-226],[280,-214],[370,-220]];
    shore.forEach(([x,y],i)=>{const p=pt(x,y); if(i===0)ctx.moveTo(p[0],p[1]);else ctx.lineTo(p[0],p[1]);});
    const edgeR = pt(370,-235), edgeL = pt(-370,-235);
    ctx.lineTo(edgeR[0],edgeR[1]);ctx.lineTo(edgeL[0],edgeL[1]);ctx.closePath();ctx.fill();
    // Building footprints from the live city layout.
    for (const q of BUILDINGS) {
      const a=pt(q.x0,q.y0), c=pt(q.x1,q.y1);
      const color = q.kind === 'stadium' || q.kind === 'venue' || q.kind === 'arena' || q.kind === 'sports' ? '#8b79bb' : q.kind === 'apartments' ? '#77a981' : '#5e9fb4';
      ctx.fillStyle = color; ctx.globalAlpha = .9;
      ctx.fillRect(a[0],a[1],c[0]-a[0],c[1]-a[1]); ctx.globalAlpha=1;
      if (detailed) {
        ctx.strokeStyle='#e7e5d8';ctx.lineWidth=1;ctx.strokeRect(a[0],a[1],c[0]-a[0],c[1]-a[1]);
      }
    }
    // Residential lots and trees.
    for (const l of LOTS) {
      const a=pt(l.x0,l.y0), c=pt(l.x1,l.y1);
      ctx.fillStyle='#78a16c';ctx.globalAlpha=.65;ctx.fillRect(a[0],a[1],c[0]-a[0],c[1]-a[1]);ctx.globalAlpha=1;
    }
    { // Riverside Park, in the open: a green block with a label
      const a=pt(PARK_RECT.x0,PARK_RECT.y0), c=pt(PARK_RECT.x1,PARK_RECT.y1);
      ctx.fillStyle='#3f9a52';ctx.globalAlpha=.8;ctx.fillRect(Math.min(a[0],c[0]),Math.min(a[1],c[1]),Math.abs(c[0]-a[0]),Math.abs(c[1]-a[1]));ctx.globalAlpha=1;
      ctx.fillStyle='#e8ffe8';ctx.font='bold 10px sans-serif';ctx.fillText('RIVERSIDE PARK',Math.min(a[0],c[0])+4,(a[1]+c[1])/2);
    }
    ctx.fillStyle='#285b38';
    for (const t of TREES) { const p=pt(t.x,t.y);ctx.beginPath();ctx.arc(p[0],p[1],detailed?3:1.6,0,Math.PI*2);ctx.fill(); }
    // Highlight businesses owned by this player at their real building footprints.
    for (const id of this.ownedBuildingIds) {
      const q = BUILDINGS.find(item => item.id === id);
      if (!q) continue;
      const center = pt((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2);
      const radius = detailed ? 7 : 5;
      ctx.beginPath(); ctx.arc(center[0], center[1], radius, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd45c'; ctx.fill(); ctx.strokeStyle = '#18212a'; ctx.lineWidth = 1.5; ctx.stroke();
      if (detailed) {
        ctx.fillStyle = '#fff0b0'; ctx.font = 'bold 11px sans-serif';
        ctx.fillText('OWNED', center[0] + 9, center[1] - 7);
      }
    }
    // Player marker follows the same yaw convention as the third-person camera: yaw 0 = east, positive yaw = north.
    const p=pt(this.x,this.y), r=detailed?12:9;
    ctx.save();ctx.translate(p[0],p[1]);ctx.rotate(Math.PI - this.yaw - Math.PI / 2);
    ctx.fillStyle='#ffcb59';ctx.strokeStyle='#fff';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(0,-r*1.5);ctx.lineTo(r*.8,r);ctx.lineTo(0,r*.55);ctx.lineTo(-r*.8,r);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
    if (detailed) {
      ctx.fillStyle='#fff';ctx.font='bold 13px sans-serif';ctx.fillText('YOU',p[0]+15,p[1]-12);
      ctx.fillStyle='#dce8e4';ctx.font='12px sans-serif';ctx.fillText('N',w-30,30);
      ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(w-25,45);ctx.lineTo(w-25,75);ctx.stroke();
      ctx.beginPath();ctx.moveTo(w-25,45);ctx.lineTo(w-32,55);ctx.lineTo(w-18,55);ctx.closePath();ctx.fillStyle='#fff';ctx.fill();
    }
  }

  private draw(): void {
    this.paint(this.mini, false);
    if (this.expanded) this.paint(this.fullCanvas, true);
  }
}
