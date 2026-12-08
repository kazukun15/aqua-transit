const LABELS = [
  [34.265,133.147,"岩城島"],[34.269,133.175,"生名島"],[34.246,133.180,"佐島"],
  [34.267,133.210,"弓削島"],[34.300,133.198,"因島"],[34.305,133.118,"生口島"],
  [34.386,133.073,"三原"],[34.208,133.089,"伯方島"],[34.174,133.038,"大島"],
  [34.065,133.000,"今治"],[34.179,133.334,"魚島"],[34.195,133.281,"高井神島"],
  [34.228,133.254,"豊島"],[34.335,133.107,"佐木島"],
  [34.496,133.362,"福山"],[34.418,133.195,"尾道"],[33.828,132.765,"松山"],
];
const names = new Set(["yuge","iwagi","okogi","nagasaki","habu","tateishi","kamiyuge","karouto","mihara","imabari","uoshima","sune","b-fukuyama","b-onomichi","b-imabari-station","b-matsuyamashi"]);
export const mapBounds = { south:33.81, north:34.52, west:132.73, east:133.42 };
const regionBounds = {south:32.59,north:36.44,west:130.70,east:134.95};
const kamijimaCenter = [34.269,133.175];
const regionCenter = [(regionBounds.south+regionBounds.north)/2,(regionBounds.west+regionBounds.east)/2];
const regionFill = {chugoku:"#e3edd9",shikoku:"#e9efd9",context:"#e4e9e5"};
const detailScale = 460;
const lonRatio = .828;
const pinStyle = {
  port:{fill:"#08738d",mark:"港"},
  bus:{fill:"#6445a0",mark:"バ"},
  poi:{fill:"#397247",mark:""},
};
const toDeg = arr => arr.map(p => p.map(v => v / 1e5));

function feature(pts, type) {
  let n = -Infinity, s = Infinity, e = -Infinity, w = Infinity;
  for (const [lat,lon] of pts) { n=Math.max(n,lat); s=Math.min(s,lat); e=Math.max(e,lon); w=Math.min(w,lon); }
  return { pts, type, n, s, e, w };
}

export class IslandMap {
  constructor(canvas, scale, data, scheduledStops, onSelect) {
    this.canvas = canvas;
    this.scale = scale;
    this.ctx = canvas.getContext("2d");
    this.onSelect = onSelect;
    this.scheduledStops = scheduledStops;
    this.layer = "all";
    this.center = [...kamijimaCenter];
    this.zoom = 1;
    this.places = Object.values(data.places).filter(p=>pinStyle[p.kind] && p.coord)
      .sort((a,b)=>Number(scheduledStops.has(b.id))-Number(scheduledStops.has(a.id)));
    this.features = [
      ...data.rings.map(pts => feature(toDeg(pts), "island")),
      ...data.coast.map(pts => feature(toDeg(pts), "coast")),
      ...data.roads.map(([classId,pts]) => feature(toDeg(pts), classId ? "street" : "main")),
    ];
    this.route = [];
    this.routeStops = [];
    this.endpoints = [];
    this.pointers = new Map();
    this.markers = [];
    this.pending = false;
    this.picking = false;
    new ResizeObserver(() => this.fullRegion ? this.showRegion() : this.draw()).observe(canvas);
    canvas.addEventListener("pointerdown", e => this.#begin(e));
    canvas.addEventListener("pointermove", e => this.#move(e));
    canvas.addEventListener("pointerup", e => this.#end(e));
    canvas.addEventListener("pointercancel", e => this.pointers.delete(e.pointerId));
    canvas.addEventListener("wheel", e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      this.adjust(Math.exp(-Math.sign(e.deltaY) * .18),this.#local(e));
    },{passive:false});
    canvas.addEventListener("keydown", e => this.#key(e));
  }
  #local(e) {
    const rect = this.canvas.getBoundingClientRect();
    return [e.clientX - rect.x, e.clientY - rect.y];
  }
  #baseFactor() {
    const {clientWidth:w,clientHeight:h}=this.canvas;
    return Math.min(w / .145,h / .112);
  }
  #minimumZoom() {
    if (!this.region || !this.#baseFactor()) return .18;
    const {clientWidth:w,clientHeight:h}=this.canvas;
    const factor=Math.min(Math.max(w-38,1)/((regionBounds.east-regionBounds.west)*lonRatio),
      Math.max(h-61,1)/(regionBounds.north-regionBounds.south));
    return factor/this.#baseFactor();
  }
  #factor() { return this.#baseFactor()*this.zoom; }
  hasDetailedAreaInView() {
    if (this.#factor()<detailScale) return false;
    const [n,w]=this.#inverse([0,0]);
    const [s,e]=this.#inverse([this.canvas.clientWidth,this.canvas.clientHeight]);
    return n>=mapBounds.south && s<=mapBounds.north && w<=mapBounds.east && e>=mapBounds.west;
  }
  #forward([lat,lon]) {
    const f=this.#factor();
    return [this.canvas.clientWidth/2 + (lon-this.center[1])*f*lonRatio, this.canvas.clientHeight/2 - (lat-this.center[0])*f];
  }
  #inverse([x,y]) {
    const f=this.#factor();
    return [this.center[0] - (y-this.canvas.clientHeight/2)/f, this.center[1]+(x-this.canvas.clientWidth/2)/f/lonRatio];
  }
  #pan(dx,dy) {
    const f=this.#factor();
    this.fullRegion=false;
    this.#centerWithin(this.center[0]+dy/f,this.center[1]-dx/(f*lonRatio));
    this.draw();
  }
  #centerWithin(lat,lon) {
    const bounds=this.region ? regionBounds : mapBounds;
    this.center = [
      Math.max(bounds.south,Math.min(bounds.north,lat)),
      Math.max(bounds.west,Math.min(bounds.east,lon)),
    ];
  }
  #begin(e) {
    if (e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId,this.#local(e));
    this.start = this.pointers.size === 1 ? this.#local(e) : null;
  }
  #move(e) {
    const previous = this.pointers.get(e.pointerId);
    if (!previous) return;
    const local = this.#local(e);
    const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
    this.pointers.set(e.pointerId,local);
    if (other) {
      const a=Math.hypot(other[0]-previous[0],other[1]-previous[1]);
      const b=Math.hypot(other[0]-local[0],other[1]-local[1]);
      if (a>10 && b>10) this.adjust(b/a,[(other[0]+local[0])/2,(other[1]+local[1])/2]);
      return;
    }
    if (this.start && Math.hypot(local[0]-this.start[0],local[1]-this.start[1]) <= 5) return;
    this.start = null;
    this.#pan(local[0]-previous[0],local[1]-previous[1]);
  }
  #end(e) {
    this.pointers.delete(e.pointerId);
    if (!this.start) return;
    this.start = null;
    this.#select(this.#local(e));
  }
  #select([x,y]) {
    if (!this.picking && !this.hasDetailedAreaInView()) return;
    let best = null;
    for (const item of this.markers) {
      const distance = Math.hypot(item.x-x,item.y-y);
      const box = item.label;
      const label = box && x>=box[0] && x<=box[2] && y>=box[1] && y<=box[3];
      const glyph = distance<=15;
      if (glyph && (!best || !best.glyph || distance<best.distance) || label && !best) {
        best = {place:item.place,distance,glyph};
      }
    }
    this.onSelect(this.#inverse([x,y]),best?.place || null);
  }
  #key(e) {
    const values = {ArrowUp:[0,55],ArrowDown:[0,-55],ArrowLeft:[55,0],ArrowRight:[-55,0]};
    if (values[e.key]) { e.preventDefault(); this.#pan(...values[e.key]); }
    if (["+", "=", "-"].includes(e.key)) { e.preventDefault(); this.adjust(e.key==="-" ? .8 : 1.25); }
    if (e.key==="Enter") {
      e.preventDefault();
      this.#select([this.canvas.clientWidth/2,this.canvas.clientHeight/2]);
    }
  }
  pick(active) {
    this.picking = active;
    this.canvas.classList.toggle("picking",active);
    this.draw();
  }
  adjust(factor, anchor = [this.canvas.clientWidth/2,this.canvas.clientHeight/2]) {
    const zoom=this.zoom*factor;
    const minimum=this.#minimumZoom();
    if (this.region && zoom<=minimum) {
      this.showRegion();
      return;
    }
    this.fullRegion=false;
    const at = this.#inverse(anchor);
    this.zoom = Math.max(minimum,Math.min(17,zoom));
    const after = this.#inverse(anchor);
    this.#centerWithin(this.center[0]+at[0]-after[0],this.center[1]+at[1]-after[1]);
    this.draw();
  }
  setLayer(layer) { this.layer=layer; this.draw(); }
  focusPlace(place) {
    if (!place.coord) return;
    this.fullRegion=false;
    this.center=[...place.coord];
    this.zoom=Math.max(3.2,this.zoom);
    this.draw();
  }
  showPosition(place) { this.position=place; this.draw(); }
  setRegion(data, marker) {
    this.region = data;
    this.regionMarker = marker;
    this.regionalLand = data.prefectures.flatMap(({rings,group})=>rings.map(ring=>feature(ring,group)));
    this.draw();
  }
  showRegion() {
    if (!this.region) return;
    this.fullRegion=true;
    this.center=[...regionCenter];
    this.zoom=this.#minimumZoom();
    this.draw();
  }
  reset() { this.fullRegion=false; this.center=[...kamijimaCenter]; this.zoom=1; this.draw(); }
  show(result, places, fit = true) {
    this.route = [];
    this.routeStops = [];
    this.endpoints = places.filter(p => p?.coord);
    for (const leg of result?.legs || []) {
      if (!leg.geometry?.length) continue;
      if (leg.type === "road") this.route.push({ pts:leg.geometry, type:leg.type });
      else for (const part of leg.geometry) this.route.push({ pts:part.points, type:leg.type, schematic:part.schematic });
      if (leg.type === "ferry" || leg.type === "bus") this.routeStops.push(leg.from,leg.to);
    }
    if (fit) this.#fit();
    this.draw();
  }
  #fit() {
    const pts = [...this.route.flatMap(l => l.pts), ...this.endpoints.map(p => p.coord)];
    if (!pts.length) return this.reset();
    const b=feature(pts);
    const height = this.canvas.clientHeight, width = this.canvas.clientWidth;
    this.fullRegion=false;
    this.center = [(b.n+b.s)/2,(b.e+b.w)/2];
    const current=this.zoom;
    this.zoom = 1;
    const f=this.#factor();
    const target=Math.min((height-85)/Math.max(.006,b.n-b.s),(width-105)/Math.max(.006,(b.e-b.w)*lonRatio));
    this.zoom = Math.max(this.#minimumZoom(),Math.min(8,f ? target/f : current));
  }
  draw() {
    if (this.pending) return;
    this.pending=true;
    requestAnimationFrame(() => { this.pending=false; this.#render(); });
  }
  #render() {
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    if (!w || !h) return;
    const dpr=Math.min(devicePixelRatio||1,2);
    const c=this.ctx, canvas=this.canvas;
    if (canvas.width!==Math.round(w*dpr) || canvas.height!==Math.round(h*dpr)) {
      canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    }
    c.setTransform(dpr,0,0,dpr,0,0);
    const factor=this.#factor(), [lat,lon]=this.center, lonFactor=factor*lonRatio;
    const p = ([a,b]) => [w/2+(b-lon)*lonFactor,h/2-(a-lat)*factor];
    const nw=this.#inverse([-12,-12]),se=this.#inverse([w+12,h+12]);
    const visible=f => f.n>=se[0] && f.s<=nw[0] && f.e>=nw[1] && f.w<=se[1];
    const trace = pts => {
      c.beginPath();
      for (let i=0;i<pts.length;i++) {
        const xy=p(pts[i]);
        if (i) c.lineTo(...xy);
        else c.moveTo(...xy);
      }
    };
    const gradient=c.createLinearGradient(0,0,w,h);
    gradient.addColorStop(0,"#d4eff5"); gradient.addColorStop(.65,"#d9edf6"); gradient.addColorStop(1,"#cbe6f3");
    c.fillStyle=gradient;c.fillRect(0,0,w,h);
    c.lineJoin="round";c.lineCap="round";c.setLineDash([]);
    const perPixel=111200/factor;
    const metres=[100,200,500,1000,2000,5000,10000,20000,50000,100000,200000]
      .filter(v=>v/perPixel<102).at(-1)||100;
    this.scale.style.width=(metres/perPixel)+"px";
    this.scale.textContent=metres>=1000?metres/1000+" km":metres+" m";
    const detailed=this.hasDetailedAreaInView();
    if (this.region) this.#renderRegion(c,p,trace,visible,w,h,detailed,factor);
    const shown=detailed ? this.features.filter(visible) : [];
    for (const f of shown.filter(f=>f.type==="island")) {
      trace(f.pts); c.closePath(); c.fillStyle="#f2f6e9"; c.fill(); c.strokeStyle="#b8d5c7";c.lineWidth=1.15;c.stroke();
    }
    for (const f of shown.filter(f=>f.type==="coast")) {
      trace(f.pts);c.strokeStyle="#a8cbd0";c.lineWidth=1.4;c.stroke();
    }
    for (const f of shown.filter(f=>f.type==="street" || f.type==="main")) {
      if (this.zoom<.7 && f.type==="street") continue;
      trace(f.pts);
      c.strokeStyle=f.type==="main"?"#d9c9ab": this.zoom>2?"#c8d3c9":"#ccd9ce";
      c.lineWidth=f.type==="main"?(this.zoom>2?2.55:1.45):(this.zoom>2?1.1:.67);
      c.stroke();
    }
    c.textAlign="center"; c.textBaseline="middle";
    c.font="700 13px 'Yu Gothic UI', Meiryo, sans-serif";
    for (const [a,b,label] of detailed ? LABELS : []) {
      const [x,y]=p([a,b]);
      if (x<10||x>w-10||y<10||y>h-10) continue;
      c.strokeStyle="#f5faf4"; c.lineWidth=3.1; c.strokeText(label,x,y); c.fillStyle="#4d6a5d"; c.fillText(label,x,y);
    }
    if (detailed && this.zoom<2) {
      const [x,y]=p([34.228,133.193]);
      if (x>80 && x<w-45 && y>20 && y<h-25) {
        c.font="650 13px 'Yu Gothic UI', Meiryo, sans-serif"; c.fillStyle="#5088a0"; c.fillText("瀬 戸 内 海",x,y);
      }
    }
    for (const leg of this.route) {
      trace(leg.pts);
      const land=leg.type==="road";
      c.lineWidth=land?7:5.7;c.strokeStyle="#ffffffdb";c.stroke();
      c.lineWidth=land?4.4:3.3;c.strokeStyle=land?"#0878bd":leg.type==="ferry"?"#00829b":"#8158ad";
      c.setLineDash(land?[]:leg.schematic?[4,5]:[9,5]);c.stroke();c.setLineDash([]);
    }
    this.markers=[];
    c.font="700 11px 'Yu Gothic UI', Meiryo, sans-serif";
    const labelBoxes=[];
    const cells=new Set();
    const routeStops=new Set(this.routeStops);
    const places=(detailed ? this.places.slice() : []).sort((a,b)=>
      Number(routeStops.has(b.id))-Number(routeStops.has(a.id)) ||
      Number(b.kind==="port")-Number(a.kind==="port"));
    for (const place of places) {
      const highlight=routeStops.has(place.id);
      const scheduled=this.scheduledStops.has(place.id);
      if (!highlight && this.layer!=="all" && place.kind!==this.layer) continue;
      if (!highlight && this.layer==="all" && !this.picking) {
        if (place.kind==="poi" && this.zoom<2.0) continue;
        if (place.kind==="bus" && this.zoom<1.5 && !scheduled) continue;
      }
      const [x,y]=p(place.coord);
      if (x<4||y<4||x>w-4||y>h-4) continue;
      const cell = Math.floor(x/18)+"/"+Math.floor(y/18);
      if (cells.has(cell) && !highlight && place.kind!=="port") continue;
      cells.add(cell);
      const marker={x,y,place};
      this.markers.push(marker);
      const style=pinStyle[place.kind];
      const major=highlight || place.kind==="port" || this.layer!=="all";
      const r=major?6.7:4.2;
      c.beginPath();
      if (place.kind==="bus") c.rect(x-r,y-r,r*2,r*2);
      else c.arc(x,y,r,0,Math.PI*2);
      c.fillStyle=style.fill;c.fill();
      c.strokeStyle="#fff";c.lineWidth=1.55;c.stroke();
      if (major && style.mark) {
        c.textAlign="center";c.fillStyle="#fff";c.font="700 8px 'Yu Gothic UI', sans-serif";
        c.fillText(style.mark,x,y+.3);
        c.font="700 11px 'Yu Gothic UI', Meiryo, sans-serif";
      }
      if (!(highlight || names.has(place.id) || this.layer!=="all" && this.zoom>1.25 ||
          this.zoom>2.45 && (scheduled || place.kind==="poi"))) continue;
      const label=place.name.replace("土生港・","").replace("（バス）","");
      const wide=c.measureText(label).width;
      for (const [xx,yy] of [[x+9,y-6],[x+9,y+12],[x-wide-9,y-7]]) {
        const box=[xx-2,yy-8,xx+wide+3,yy+8];
        if (xx<5 || xx+wide>w-6 || yy<12 || yy>h-13 ||
            labelBoxes.some(b=>box[0]<b[2]&&box[2]>b[0]&&box[1]<b[3]&&box[3]>b[1])) continue;
        c.textAlign="left";c.lineWidth=3;c.strokeStyle="#f8fdff";c.strokeText(label,xx,yy);
        c.fillStyle="#244b65";c.fillText(label,xx,yy);labelBoxes.push(box);marker.label=box;break;
      }
    }
    if (this.position?.coord) {
      const [x,y]=p(this.position.coord);
      const radius=Math.min(150,Math.max(12,(this.position.accuracy ?? 0)*factor/111195));
      c.beginPath();c.arc(x,y,radius,0,Math.PI*2);c.fillStyle="#0088c623";c.fill();
      c.strokeStyle="#0b76a9a0";c.lineWidth=1;c.stroke();
      c.beginPath();c.arc(x,y,5.5,0,Math.PI*2);c.fillStyle="#087fb7";c.fill();
      c.strokeStyle="#fff";c.lineWidth=1.7;c.stroke();
    }
    for (const [idx,place] of this.endpoints.entries()) {
      const [x,y]=p(place.coord);
      c.beginPath();c.arc(x,y,9,0,Math.PI*2);c.fillStyle=idx?"#123b60":"#0781bd";c.fill();
      c.lineWidth=2.5;c.strokeStyle="white";c.stroke();
      c.textAlign="center";c.fillStyle="white";c.font="800 10px sans-serif";c.fillText(idx?"B":"A",x,y);
    }
    if (this.picking) {
      c.beginPath();c.moveTo(w/2-9,h/2);c.lineTo(w/2+9,h/2);c.moveTo(w/2,h/2-9);c.lineTo(w/2,h/2+9);
      c.strokeStyle="#124c70";c.lineWidth=2;c.stroke();
    }
  }
  #renderRegion(c, project, trace, visible, w, h, detailed, factor) {
    for (const f of this.regionalLand) {
      if (!visible(f)) continue;
      trace(f.pts);
      c.closePath();
      c.fillStyle=regionFill[f.type];
      c.fill();
      if (!detailed) {
        c.strokeStyle=f.type==="context" ? "#b8c8c8" : "#96ae9e";
        c.lineWidth=.85;
        c.stroke();
      }
    }

    const [kx,ky]=project(kamijimaCenter);
    const marker=this.regionMarker;
    marker.hidden=detailed || kx<18 || kx>w-18 || ky<24 || ky>h-30;
    marker.style.left=kx+"px";
    marker.style.top=ky+"px";
    marker.classList.toggle("align-left",kx>w-107);
    if (detailed) return;

    const boxes=[[w-70,0,w,112],[0,h-28,w,h]];
    if (!marker.hidden) {
      const markerWidth=marker.offsetWidth;
      const left=kx>w-107 ? kx-markerWidth+18 : kx-18;
      boxes.push([left,ky-23,left+markerWidth,ky+23]);
    }
    c.textBaseline="middle";
    function label(text,x,y,{font,ink,halo,align="center"}) {
      c.textAlign=align;
      c.font=font;
      const width=c.measureText(text).width;
      const left=align==="center" ? x-width/2 : align==="right" ? x-width : x;
      const box=[left-3,y-9,left+width+3,y+9];
      if (box[0]<3 || box[2]>w-3 || box[1]<5 || box[3]>h-5 ||
          boxes.some(b=>box[0]<b[2] && box[2]>b[0] && box[1]<b[3] && box[3]>b[1])) return false;
      c.strokeStyle=halo;
      c.lineWidth=3.2;
      c.strokeText(text,x,y);
      c.fillStyle=ink;
      c.fillText(text,x,y);
      boxes.push(box);
      return true;
    }
    for (const area of this.region.prefectures) {
      if (area.group==="context") continue;
      const [x,y]=project(area.label);
      const style={font:"750 12px 'Yu Gothic UI', Meiryo, sans-serif",ink:"#385c50",halo:"#f7fbeb"};
      if (x<0 || x>w || y<0 || y>h) continue;
      [[0,0],[0,-15],[23,0],[-23,0],[0,15]].some(([dx,dy])=>label(area.name,x+dx,y+dy,style));
    }
    for (const city of this.region.cities) {
      const [x,y]=project(city.coord);
      if (x<6 || x>w-6 || y<7 || y>h-24 || Math.hypot(x-kx,y-ky)<12) continue;
      if (city.nearby && factor<155) continue;
      c.beginPath();c.arc(x,y,2.45,0,2*Math.PI);
      c.fillStyle="#48798a";c.fill();
      c.strokeStyle="#fff";c.lineWidth=1;c.stroke();
      const text={font:"650 11px 'Yu Gothic UI', Meiryo, sans-serif",ink:"#294f65",halo:"#fbfeff",align:"left"};
      if (!label(city.name,x+5,y-6,text)) label(city.name,x-5,y-6,{...text,align:"right"});
    }
    for (const [lat,lon,name] of [[35.83,132.17,"日本海"],[34.12,133.69,"瀬戸内海"],[32.98,134.23,"太平洋"]]) {
      label(name,...project([lat,lon]),{font:"650 12px 'Yu Gothic UI', Meiryo, sans-serif",ink:"#47778d",halo:"#e4f5f9"});
    }
  }
}
