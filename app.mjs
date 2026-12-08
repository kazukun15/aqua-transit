import { IslandMap, mapBounds } from "./map.mjs";
import { Transit, dayNumber, dateKey, jstInput, jstNow, parseJst, toMinute, tripClock } from "./transit.mjs";

const icons = {
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.4"/>',
  locate:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  swap:'<path d="M8 3v17m-4-4 4 4 4-4M16 21V4m-4 4 4-4 4 4"/>',
  walk:'<circle cx="13.5" cy="4" r="1.8"/><path d="m7 12 2.5-4L13 7l2.5 4h3M12.7 8l-1.5 6 3.5 2.5 1.2 4.5M11 14l-3 6H5"/>',
  bike:'<circle cx="5.3" cy="16.5" r="3.5"/><circle cx="18.7" cy="16.5" r="3.5"/><path d="M5.3 16.5 9 9h4l5.7 7.5M9 9l3 7.5h-2m3-7.5L15 5h3M7 9h4"/>',
  car:'<path d="m4 11 2-5h12l2 5m-16 0h16a1.5 1.5 0 0 1 1.5 1.5v4H2.5v-4A1.5 1.5 0 0 1 4 11Zm1 5.5V19m14-2.5V19M6 14h1m10 0h1"/>',
  bus:'<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M7 18v3m10-3v3M8 15h.1m7.9 0h.1"/>',
  ferry:'<path d="M2 14l10-4 10 4-4 5H6l-4-5Zm4-2V6h12v6M10 6V3h4v3M3 22l3-3m12 0 3 3M12 10v9"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  route:'<circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h9a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h10"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
  expand:'<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  minus:'<path d="M5 12h14"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  bookmark:'<path d="M6 4h12v16l-6-4-6 4V4Z"/>',
  link:'<path d="m9 14 6-6M8 17l-2 2a3 3 0 0 1-4-4l5-5a3 3 0 0 1 4 0m2 4a3 3 0 0 0 4 0l5-5a3 3 0 0 0-4-4l-2 2"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  chevron:'<path d="m5 9 7 7 7-7"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
};
const byId = id => document.getElementById(id);
const form = byId("route-form");
const STATUS = { search:"検索対応",partial:"一部対応",reservation:"要予約",missing:"検索対象外",closed:"廃止",reference:"参照" };
const MODES = { w:"徒歩", b:"自転車", c:"自動車" };
const bridgeNames = {1:"弓削大橋",2:"生名橋",3:"岩城橋"};
const reasons = {
  invalid:"出発地と目的地に異なる地点を指定してください。",
  expired:"指定日は時刻表の確認範囲外です。運航・データから公式情報をご確認ください。",
  last:"指定時刻以降に成立する当日の経路がありません。",
  "no-route":"指定条件で利用できる経路が見つかりませんでした。未登録の交通・道路や、持ち込みできない車両があります。",
};
const fieldNames = { origin:"出発地", destination:"目的地" };
const formatDay = date => date.replaceAll("-","/");
const dur = n => n>=60 ? Math.floor(n/60)+"時間"+(n%60 ? n%60+"分" : "") : n+"分";
const km = n => n>=1000 ? (n/1000).toFixed(1)+" km" : n+" m";
const yen = n => new Intl.NumberFormat("ja-JP").format(n)+"円";
const selected = name => form.elements.namedItem(name).value;

function elt(tag, attrs = {}, ...kids) {
  const element=document.createElement(tag);
  for (const [name,value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (name === "class") element.className=value;
    else if (name === "onClick") element.addEventListener("click",value);
    else element.setAttribute(name,value === true ? "" : value);
  }
  element.append(...kids.filter(v => v != null));
  return element;
}
function paintIcon(icon,name = icon.dataset.icon) {
  const shape = icons[name] || icons.info;
  icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shape+'</svg>';
  return icon;
}
const icon = name => paintIcon(elt("i",{"data-icon":name,"aria-hidden":true}));
document.querySelectorAll("[data-icon]").forEach(i => paintIcon(i));
const safeLink = (url, label) => {
  if (!/^https:\/\//.test(url || "")) return null;
  return elt("a",{href:url,target:"_blank",rel:"noopener noreferrer"},label);
};
const loaded = {};
const fieldState = { origin:{}, destination:{} };
let engine, map, worker, newest = 0, latestSearch = null, picking, workerPending;
let currentPosition = null, nearbyPending = null, nearbyVersion = 0;
const dialog = byId("panel");
const message = value => { byId("form-message").textContent=value; };
const routeResult = (text) => { byId("live-result").textContent=text; };
const title = place => place?.name || "地点";
const getPlace = id => loaded.map?.places[id];

const placeKind = p => p.category || ({port:"港",bus:"バス停",poi:"施設",pin:"地図の地点"})[p.kind] || "地点";
function placeDescription(p) {
  const values = [placeKind(p),p.area,p.precision];
  if (["port","bus"].includes(p.kind) && !engine?.scheduledStops.has(p.id)) values.push("時刻表未収録");
  if (!p.coord) values.push("座標未確認");
  return [...new Set(values.filter(Boolean))].join(" · ");
}

function normalize(value) {
  return String(value ?? "").normalize("NFKC").replace(/[\u30a1-\u30f6]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
    .replace(/[\s・ー―‐－()（）\-]/g,"").toLowerCase();
}
function landPin(a,b,name, precision = "指定座標・道路接続は概算") {
  const { south, north, west, east } = mapBounds;
  if (![a,b].every(Number.isFinite) || a<south || a>north || b<west || b>east) return null;
  const coord=[Number(a.toFixed(6)),Number(b.toFixed(6))];
  return { id:"pin-"+coord.join(","), name:name || coord.map(v=>v.toFixed(5)).join(", "), coord, kind:"pin", precision };
}
function coordinateFrom(query) {
  const match=query.normalize("NFKC").match(/^\s*(\d{1,2}(?:\.\d+)?)\s*[,、\s]\s*(\d{2,3}(?:\.\d+)?)\s*$/);
  return match && landPin(Number(match[1]),Number(match[2]));
}
function placeSuggestions(query) {
  const coordinate=coordinateFrom(query);
  if (coordinate) return [coordinate];
  const q=normalize(query);
  const choices=Object.values(loaded.map?.places || {});
  if (!q) return ["tateishi","fukuyama-sta","onomichi-sta","imabari-sta","b-matsuyamashi","shin-onomichi-sta","matsuyama-sta","yuge","iwagi","habu","nagasaki","mihara"].map(getPlace).filter(Boolean);
  return choices.map(place => {
    const nn=normalize(place.name);
    const score=nn===q?0:nn.startsWith(q)?1:nn.includes(q)?2:normalize(place.aliases).includes(q)?3:normalize([place.area,place.category].filter(Boolean).join(" ")).includes(q)?4:5;
    return [place,score];
  }).filter(([,score])=>score<5).sort((a,b)=>a[1]-b[1] || Number(engine?.scheduledStops.has(b[0].id))-Number(engine?.scheduledStops.has(a[0].id)) ||
    Number(b[0].kind==="port")-Number(a[0].kind==="port")).slice(0,12).map(([place])=>place);
}
function closeSuggestions(id) {
  byId(id+"-options").hidden=true;
  byId(id).setAttribute("aria-expanded","false");
  byId(id).removeAttribute("aria-activedescendant");
}
function choose(id, place) {
  fieldState[id]={place,list:[],selected:-1};
  byId(id).value=place?.name || "";
  closeSuggestions(id);
  map?.show(null,[fieldState.origin.place,fieldState.destination.place],false);
}
function showSuggestions(id, query) {
  if (!loaded.map) return;
  const state=fieldState[id], list=byId(id+"-options"), input=byId(id);
  state.list=placeSuggestions(query);
  state.selected=-1;
  list.replaceChildren(...state.list.map((p,n)=>elt("div",{class:"option",role:"option",id:id+"-opt-"+n,"aria-selected":"false"},
    p.name,elt("small",{},placeDescription(p)))));
  if (!state.list.length) list.append(elt("div",{class:"no-options"},"登録地点がありません。地図または緯度, 経度で指定できます。"));
  list.hidden=false;
  input.setAttribute("aria-expanded","true");
  list.querySelectorAll(".option").forEach((opt,i) => {
    opt.addEventListener("mousedown",e=>e.preventDefault());
    opt.addEventListener("click",()=>choose(id,state.list[i]));
  });
}
for (const id of Object.keys(fieldNames)) {
  const input=byId(id);
  input.addEventListener("focus",()=>showSuggestions(id,fieldState[id].place ? "" : input.value));
  input.addEventListener("input",()=>{ fieldState[id].place=null;showSuggestions(id,input.value); });
  input.addEventListener("blur",()=>closeSuggestions(id));
  input.addEventListener("keydown",e=>{
    const state=fieldState[id], list=state.list || [];
    if (e.key==="Escape") closeSuggestions(id);
    if (e.key==="ArrowDown" || e.key==="ArrowUp") {
      e.preventDefault();
      if (byId(id+"-options").hidden) showSuggestions(id,input.value);
      const active=state.list || [];
      if (active.length) {
        state.selected=Math.max(0,Math.min(active.length-1,state.selected+(e.key==="ArrowDown"?1:-1)));
        const options=[...byId(id+"-options").querySelectorAll(".option")];
        options.forEach((el,i)=>el.setAttribute("aria-selected",String(i===state.selected)));
        input.setAttribute("aria-activedescendant",id+"-opt-"+state.selected);
        options[state.selected].scrollIntoView({block:"nearest"});
      }
    }
    if (e.key==="Enter" && !byId(id+"-options").hidden && state.selected>=0 && list[state.selected]) {
      e.preventDefault();choose(id,list[state.selected]);message("");
    }
  });
}
function resolvePlace(id) {
  if (fieldState[id].place) return fieldState[id].place;
  const q=byId(id).value.trim(), n=normalize(q);
  if (!n) return null;
  const exact=Object.values(loaded.map.places).find(p=>normalize(p.name)===n);
  if (exact) return exact;
  const coord=coordinateFrom(q);
  const options=placeSuggestions(q);
  return coord || (options.length===1 ? options[0] : null);
}
function switchTime() {
  const custom=selected("time")!=="now";
  byId("date-options").hidden=!custom;
  for (const n of ["date","time"]) byId(n).disabled=!custom;
}
form.addEventListener("change", () => {
  switchTime();
  byId("vehicle-options").hidden=selected("mode")!=="c";
});
byId("swap").addEventListener("click",()=>{
  const a=fieldState.origin.place, b=fieldState.destination.place;
  const va=byId("origin").value,vb=byId("destination").value;
  choose("origin",b); choose("destination",a);
  if (!b) byId("origin").value=vb;
  if (!a) byId("destination").value=va;
  message("");
});
function locateUser(onFound,onFailure) {
  if (!navigator.geolocation) {
    onFailure("この環境では現在地を取得できません。地図または手入力をご利用ください。");
    return;
  }
  navigator.geolocation.getCurrentPosition(({coords})=>{
    const accuracy=Math.round(coords.accuracy);
    const p=landPin(coords.latitude,coords.longitude,"現在地","位置精度 約 "+accuracy+" m");
    if (!p) {
      onFailure("現在地は収録エリア外です。地図の地点を指定してください。");
      return;
    }
    currentPosition={...p,accuracy,observedAt:Date.now()};
    map?.showPosition(currentPosition);
    onFound(currentPosition);
  },()=>onFailure("現在地を取得できませんでした。地図または手入力をご利用ください。"),
  {timeout:7500,maximumAge:30000});
}
byId("gps").addEventListener("click",()=>{
  if (!map) return;
  message("現在地を確認しています。");
  locateUser(p=>{
    choose("origin",p);
    message(p.precision+"。座標はこの端末でのみ利用します。");
    map.focusPlace(p);
  },message);
});
function beginPick(id) {
  if (!map) return;
  if (!map.hasDetailedAreaInView()) map.reset();
  picking=id;
  byId("map-prompt").hidden=false;
  byId("map-prompt").textContent=fieldNames[id]+"を選択 · マーカーまたは任意の地点";
  map.pick(true);
  byId("map-card").scrollIntoView({block:"nearest",behavior:"instant"});
  byId("map").focus({preventScroll:true});
}
function endPick() {
  picking=null;
  map?.pick(false);
  byId("map-prompt").hidden=true;
}
function selectFor(field,place) {
  if (dialog.open) dialog.close();
  endPick();
  choose(field,place);
  message(fieldNames[field]+"を「"+place.name+"」に設定しました。");
  byId(field).focus();
  closeSuggestions(field);
}
function selectOnMap(pt,place) {
  const pin=place || landPin(pt[0],pt[1]);
  if (!pin) {
    if (picking) message("地図の検索範囲内から地点を指定してください。");
    return;
  }
  if (picking) selectFor(picking,pin);
  else showPlace(pin,false);
}
byId("pick-origin").addEventListener("click",()=>beginPick("origin"));
byId("pick-destination").addEventListener("click",()=>beginPick("destination"));
byId("show-map").addEventListener("click",()=>{
  if (!map) return;
  byId("map-card").scrollIntoView({block:"start",behavior:"instant"});
  byId("map").focus({preventScroll:true});
});
byId("map").addEventListener("keydown",e=>{ if(e.key==="Escape" && picking) endPick(); });
byId("map-kamijima").addEventListener("click",()=>{
  map.reset();
  byId("map").focus({preventScroll:true});
});
for (const button of document.querySelectorAll("[data-map-layer]")) {
  button.addEventListener("click",()=>{
    if (!map) return;
    document.querySelectorAll("[data-map-layer]").forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
    map.setLayer(button.dataset.mapLayer);
  });
}
byId("nearby").addEventListener("click",()=>{
  const origin=fieldState.origin.place;
  const recentPosition = currentPosition && Date.now()-currentPosition.observedAt<=120_000 ? currentPosition : null;
  showNearby(recentPosition || (origin?.coord ? origin : mapCenter()),recentPosition?"現在地":origin?.coord?"出発地":"地図中心");
});
byId("zoom-in").addEventListener("click",()=>map?.adjust(1.29));
byId("zoom-out").addEventListener("click",()=>map?.adjust(.775));
byId("map-fit").addEventListener("click",()=>{
  endPick();
  map?.showRegion();
  if (matchMedia("(max-width:740px)").matches) {
    byId("map-card").scrollIntoView({block:"start",behavior:"instant"});
  }
});

function submitRoute(wasManual) {
  if (!worker) return;
  message("");
  const from=resolvePlace("origin"),to=resolvePlace("destination");
  if (!from || !to) {
    const id=from?"destination":"origin";
    message(fieldNames[id]+"を候補・地図・座標から選択してください。");
    byId(id).focus();return;
  }
  if (from.id===to.id) { message(reasons.invalid);return; }
  const type=selected("time");
  const datetime=type==="now" ? jstNow() : parseJst(byId("date").value,byId("time").value);
  if (!datetime) { message("正しい日付と時刻を入力してください。");return; }
  const mode=selected("mode");
  const carLength=Number(byId("vehicle-length").value);
  if (mode==="c" && !(carLength>=2 && carLength<=6)) { message("車長は2〜6mの範囲で入力してください。");return; }
  if (mode!=="w" && [from,to].some(p=>p.kind==="bus" && !p.coord)) {
    message("この停留所は座標の確認が必要です。徒歩で時刻表を検索するか、地図で地点を指定してください。");return;
  }
  choose("origin",from);choose("destination",to);
  const id=++newest;
  workerPending={ from,to,type,datetime,mode,carLength,wasManual };
  byId("search").disabled=true;
  byId("search").lastChild.textContent=" 検索中…";
  routeResult("経路を検索しています。");
  worker.postMessage({id,query:{from,to,mode,timestamp:datetime,arrive:type==="arrive",carLength}});
}
function finishSearch({data}) {
  if (data.id!==newest) return;
  byId("search").disabled=false;
  byId("search").lastChild.textContent=" 経路を検索";
  if (data.error) {
    message("経路データを読み込めませんでした。再試行してください。");
    routeResult("経路検索時にエラーが発生しました。");
    console.error(data.error);return;
  }
  const ctx=workerPending;
  const results=data.result.itineraries;
  const next=data.result.next;
  latestSearch={ctx,results};
  renderResults(results,ctx,data.result.reason,next);
  if (ctx.wasManual && matchMedia("(max-width:740px)").matches) {
    byId("results-title").scrollIntoView({block:"start",behavior:"instant"});
  }
}
form.addEventListener("submit",e=>{ e.preventDefault();submitRoute(true); });
byId("route-example").addEventListener("click",()=>{
  choose("origin",getPlace("fukuyama-sta"));
  choose("destination",getPlace("tateishi"));
  form.elements.namedItem("mode").value="w";
  form.elements.namedItem("time").value="depart";
  byId("date").value=jstInput(jstNow()).slice(0,10);
  byId("time").value="07:00";
  form.dispatchEvent(new Event("change"));
  submitRoute(true);
});
const displayName = (id, ctx) => id===ctx.from.id ? ctx.from.name : id===ctx.to.id ? ctx.to.name : title(getPlace(id));
function fareText(plan,mode) {
  if (plan.fareComplete) return plan.knownFare ? yen(plan.knownFare)+"（大人1名）" : "船・バス運賃なし";
  const base=plan.knownFare ? "確認分 "+yen(plan.knownFare) : plan.unknownFare ? "運賃は要確認" : "船・バス運賃なし";
  const parts=[base];
  if (plan.unknownFare && plan.knownFare) parts.push("追加料金は要確認");
  if (mode==="c" && plan.legs.some(l=>l.type==="road")) parts.push("道路料金別");
  return parts.join("・");
}
function timeline(plan,ctx) {
  const list=elt("ol",{class:"timeline","aria-label":"経路の詳細"});
  const options={ wait:["clock","待ち時間"], prepare:["clock","乗船・乗車の準備"], exit:["walk","下船"] };
  for (const leg of plan.legs) {
    const time=elt("time",{},tripClock(leg.start,plan.start));
    if (options[leg.type]) {
      const [glyph,label]=options[leg.type];
      list.append(elt("li",{class:"aux"},time,icon(glyph),elt("div",{},label+" "+dur(leg.end-leg.start))));
      continue;
    }
    if (leg.type==="road") {
      const glyph={w:"walk",b:"bike",c:"car"}[leg.mode];
      const desc=displayName(leg.from,ctx)+" → "+displayName(leg.to,ctx);
      const bridges=leg.bridges.map(i=>bridgeNames[i]).filter(Boolean);
      list.append(elt("li",{},time,icon(glyph),elt("div",{},
        elt("strong",{},MODES[leg.mode]+"  "+dur(leg.end-leg.start)+" · "+km(leg.distance)),
        elt("small",{},desc+(bridges.length ? " · "+bridges.join("・") : "")),
        leg.snapDistance>20 ? elt("small",{},"道路への接続は地点から概算（計 "+km(leg.snapDistance)+"）") : null)));
      continue;
    }
    const via=leg.stops.slice(1,-1);
    const link = safeLink(leg.statusUrl || leg.url,"公式情報");
    const stops = via.length ? elt("details",{},elt("summary",{},"途中の停車・寄港 "+via.length+"か所"),
      elt("ul",{},...via.map(s=>elt("li",{},tripClock(s.arr,plan.start)+" "+displayName(s.id,ctx)+(s.dep!==s.arr?"／発 "+tripClock(s.dep,plan.start):""))))) : null;
    list.append(elt("li",{},time,icon(leg.type),elt("div",{},
      elt("strong",{},leg.serviceName),
      elt("small",{},displayName(leg.from,ctx)+" → "+displayName(leg.to,ctx)+" "+tripClock(leg.end,plan.start)+"着"),
      elt("small",{},(leg.fare==null?"運賃は要確認":(leg.fareKind ? leg.fareKind+" " : "")+yen(leg.fare)+(leg.farePartial?"（追加分は要確認）":""))+" · ",link),
      ...(leg.notes || []).map(n=>elt("small",{},n)),stops)));
  }
  return list;
}
function privateRoute(ctx) { return [ctx.from,ctx.to].some(p=>p.kind==="pin"); }
function showSelectedOnMap(plan,ctx) {
  map?.show(plan,[ctx.from,ctx.to]);
  byId("map-subtitle").textContent=ctx.from.name+" → "+ctx.to.name;
}
function makeCard(plan,ctx,index,open) {
  const detailsId="result-details-"+index;
  const expander=elt("button",{type:"button",class:"result-toggle","aria-expanded":String(open),"aria-controls":detailsId},
    elt("p",{class:"result-kicker"},plan.label || "翌日の候補"),
    elt("div",{class:"clock"},tripClock(plan.start,toMinute(ctx.datetime)),elt("span",{"aria-hidden":true},"→"),tripClock(plan.end,plan.start)),
    elt("p",{},dur(plan.end-plan.start)+" · "+(plan.rides ? plan.rides+"便を利用" : MODES[ctx.mode]+"のみ")));
  const chevron=icon("chevron");chevron.classList.add("chevron");expander.append(chevron);
  const actions=elt("div",{class:"actions"});
  const body=elt("div",{class:"result-detail",id:detailsId,hidden:!open},
    elt("div",{class:"result-metrics"},elt("span",{},fareText(plan,ctx.mode)),
      elt("span",{},MODES[ctx.mode]+" "+km(plan.roadDistance)),elt("span",{},"待ち "+dur(plan.wait))),
    timeline(plan,ctx),
    elt("p",{class:"disclaimer"},plan.rides?"時刻表による計画です。準備時間は目安です。最新の運航・空席は各社へご確認ください。":"道路所要時間の目安です。現地の通行規制をご確認ください。"),
    actions);
  const card=elt("article",{class:"result-card"+(open?" selected":"")},expander,body);
  expander.addEventListener("click",()=>{
    const opening=body.hidden;
    document.querySelectorAll(".result-card").forEach(c=>{
      c.classList.remove("selected");
      c.querySelector(".result-detail").hidden=true;
      c.querySelector(".result-toggle").setAttribute("aria-expanded","false");
    });
    if (opening) {
      card.classList.add("selected");body.hidden=false;expander.setAttribute("aria-expanded","true");showSelectedOnMap(plan,ctx);
    } else map?.show(null,[ctx.from,ctx.to],false);
  });
  if (!privateRoute(ctx)) {
    actions.append(elt("button",{class:"subtle",type:"button",onClick:()=>savePlan(plan,ctx)},icon("bookmark")," この経路を保存"),
      elt("button",{class:"subtle",type:"button",onClick:()=>sharePlan(ctx)},icon("link")," 検索リンクをコピー"));
  }
  const closest=plan.legs.find(l=>l.type==="ferry")?.from;
  if (closest) actions.append(elt("button",{class:"subtle",type:"button",onClick:()=>showTimetable(closest)},icon("clock")," 港の時刻表"));
  return card;
}
function renderResults(results,ctx,reason,next) {
  const host=byId("results-list");host.replaceChildren();
  byId("results-sub").textContent=formatDay(jstInput(ctx.datetime).slice(0,10))+" · "+MODES[ctx.mode]+" · "+results.length+"件";
  if (reason) host.append(elt("div",{class:"empty"},icon("info"),elt("p",{},reasons[reason])));
  const areas=["弓削","弓削島","佐島","生名","生名島","岩城","岩城島"];
  if (reason==="no-route" && ctx.mode==="w" && [ctx.from,ctx.to].every(p=>areas.includes(p.area))) {
    host.append(elt("p",{class:"disclaimer"},"町内4島の会員制・事前予約交通 ",
      safeLink("https://kamijima.aisin-choisoko.com/","チョイソコゆめしま")));
  }
  if (next) {
    host.append(elt("p",{class:"disclaimer"},"翌日 "+formatDay(dateKey(Math.floor(next.start/1440)))+" の候補"));
    host.append(makeCard(next,ctx,0,true));showSelectedOnMap(next,ctx);
  } else if (results.length) {
    host.append(...results.map((p,i)=>makeCard(p,ctx,i,i===0)));
    showSelectedOnMap(results[0],ctx);
  } else {
    map?.show(null,[ctx.from,ctx.to]);
    byId("map-subtitle").textContent="縮小して中四国全体を見る";
  }
  routeResult(results.length ? results.length+"件の経路が見つかりました。" : (reasons[reason] || "")+(next?" 翌日の経路あり。":""));
}
function withPanel(name) {
  byId("panel-title").textContent=name;
  byId("panel-body").replaceChildren();
  if (!dialog.open) dialog.showModal();
  return byId("panel-body");
}

function mapCenter() {
  return map && landPin(...map.center,"地図中心");
}
function action(label,glyph,run,extra="") {
  return elt("button",{type:"button",class:"subtle place-action"+extra,onClick:run},icon(glyph)," "+label);
}
function showPlace(place,canCenter=true) {
  if (!place) return;
  const host=withPanel(place.name);
  const summary=placeDescription(place);
  const settings=elt("div",{class:"place-actions"},
    action("出発地に設定","route",()=>selectFor("origin",place)," prominent"),
    action("目的地に設定","pin",()=>selectFor("destination",place)," prominent"));
  host.append(elt("p",{class:"place-context"},summary),settings);
  const utilities=elt("div",{class:"place-actions secondary"});
  if (place.coord) {
    utilities.append(action("ここ周辺の交通","locate",()=>showNearby(place,"選択地点")));
    if (canCenter) utilities.append(action("地図で表示","map",()=>{
      dialog.close();
      byId("map-card").scrollIntoView({block:"nearest",behavior:"instant"});
      map.focusPlace(place);
    }));
  }
  if (engine.scheduledStops.has(place.id)) {
    utilities.append(action("時刻表","clock",()=>showTimetable(place.id)));
  }
  host.append(utilities);
}
function showNearby(place, basis) {
  if (!map || !worker) return;
  const host=withPanel("周辺の交通");
  const summary=elt("p",{class:"nearby-context"});
  const view=elt("div",{class:"nearby-results","aria-live":"polite"});
  const isActive = () => dialog.open && view.isConnected;
  const showMessage = text => view.replaceChildren(elt("p",{class:"notice"},text));
  function loadNearest(origin,label) {
    const id=++nearbyVersion;
    summary.textContent=origin ?
      [label,origin.name!==label ? origin.name : null,origin.accuracy != null ? origin.precision : null].filter(Boolean).join(" · ") : label;
    if (!origin?.coord) {
      showMessage("地図の収録エリア内で地点を選んでください。");
      return;
    }
    showMessage("近くの港・バス停を確認しています。");
    const timestamp=jstNow();
    nearbyPending={id,view,isActive,showMessage,ref:toMinute(timestamp)};
    worker.postMessage({kind:"nearby",id,query:{place:origin,timestamp}});
  }
  host.append(elt("div",{class:"place-actions nearby-origins"},
    action("現在地から","locate",()=>{
      const id=++nearbyVersion;
      summary.textContent="現在地";
      showMessage("現在地を確認しています。");
      locateUser(origin=>{
        if (!isActive() || nearbyVersion!==id) return;
        map.focusPlace(origin);
        loadNearest(origin,"現在地");
      },error=>{
        if (isActive() && nearbyVersion===id) showMessage(error);
      });
    }),
    action("地図中心から","map",()=>loadNearest(mapCenter(),"地図中心")),
    action("出発地から","route",()=>loadNearest(fieldState.origin.place,"出発地"))),
    summary,view);
  loadNearest(place,basis);
}
function finishNearby({data}) {
  const ctx=nearbyPending;
  if (!ctx || ctx.id!==data.id || nearbyVersion!==data.id || !ctx.isActive()) return;
  nearbyPending=null;
  if (data.error) {
    ctx.showMessage("周辺の交通データを読み込めませんでした。再度お試しください。");
    return;
  }
  const {port,bus}=data.result;
  const row = entry => {
    const p=getPlace(entry.id);
    if (!p) return null;
    let status = "時刻表未収録";
    if (entry.scheduled) {
      status = !entry.current ? "時刻表の確認期間外" :
        entry.next ? "次の予定 "+tripClock(entry.next.start,ctx.ref)+" · "+title(getPlace(entry.next.destination))+"方面" :
        "近日発の登録便なし";
    }
    const distance=entry.walkMinutes===null ? "直線 "+km(entry.distance)+" · 徒歩接続未確認" :
      entry.walkMinutes===0 ? "基準地点" : "徒歩 約"+entry.walkMinutes+"分 · "+km(entry.distance);
    return elt("li",{},elt("button",{type:"button",class:"nearby-row",onClick:()=>showPlace(p)},
      elt("span",{class:"nearby-row-icon"},icon(p.kind==="port"?"ferry":"bus")),
      elt("span",{class:"nearby-row-body"},elt("strong",{},p.name),elt("span",{class:"service-note"},distance),
        elt("span",{class:"nearby-next"},status)),icon("chevron")));
  };
  const group=(name,entries)=>elt("section",{class:"nearby-group"},elt("h3",{},name),
    entries.length ? elt("ul",{},...entries.map(row)) : elt("p",{class:"notice"},"近くに登録地点がありません。"));
  ctx.view.replaceChildren(group("バス停",bus),group("港",port),
    elt("p",{class:"disclaimer"},"通常ダイヤによる予定時刻です。運航・運行の最新状況は各事業者へご確認ください。"));
}

function showTimetable(stopId) {
  if (!engine) return;
  const host=withPanel("港・バス停の時刻表");
  const stopOpts=Object.values(loaded.map.places).filter(p=>engine.scheduledStops.has(p.id));
  const place=elt("select",{id:"timetable-stop"},...stopOpts.map(p=>elt("option",{value:p.id},p.name)));
  const date=elt("input",{type:"date",id:"timetable-date",max:loaded.schedule.validUntil});
  const mode=elt("select",{id:"timetable-mode"},...Object.entries(MODES).map(([k,v])=>elt("option",{value:k},v)));
  const view=elt("div",{"aria-live":"polite"});
  place.value=stopOpts.some(p=>p.id===stopId)?stopId:
    (engine.scheduledStops.has(fieldState.origin.place?.id)?fieldState.origin.place.id:"yuge");
  date.value=jstInput(latestSearch?.ctx.datetime || jstNow()).slice(0,10);
  mode.value=selected("mode");
  host.append(elt("div",{class:"panel-grid"},
    elt("label",{for:"timetable-stop"},"港・バス停",place),elt("label",{for:"timetable-date"},"運航日（日本時間）",date),elt("label",{for:"timetable-mode"},"移動手段",mode)),view);
  function render() {
    view.replaceChildren();
    const now=jstNow(), timestamp=parseJst(date.value,"00:00");
    if (!timestamp) return;
    if (date.value>loaded.schedule.validUntil || date.value<loaded.schedule.version) {
      view.append(elt("p",{class:"notice"},"時刻表の確認範囲外です。事業者の公式情報をご確認ください。"));return;
    }
    const current = dayNumber(now)===dayNumber(timestamp);
    const all=engine.departures(place.value,current?now:timestamp,mode.value);
    const last=all.today.at(-1);
    const first=all.next[0];
    const ref=toMinute(timestamp);
    const pfx=route=>title(getPlace(route.at(-1)[0]));
    const summary=last ? "当日の最終便 "+tripClock(last.start,ref)+" "+pfx(last.route)+"行き" : "当日発の登録便はありません。";
    const upcoming=first ? "／乗船・乗車の準備に間に合う次の便 "+tripClock(first.start,ref) : "";
    view.append(elt("p",{class:"notice"},summary+upcoming),
      elt("p",{class:"disclaimer"},"通常ダイヤ・運航未確認。準備時間は港・停留所に着いてからの目安です。"));
    const rows=all.today.map(row=>elt("tr",{},elt("td",{},elt("time",{},tripClock(row.start,ref))),
      elt("td",{},pfx(row.route),elt("small",{class:"service-note"},row.source.name),row.trip.capacityNote ?
        elt("small",{class:"service-note"},row.trip.capacityNote) : null),
      elt("td",{},safeLink(row.source.statusUrl||row.source.url,"公式情報"))));
    if (!rows.length) return;
    view.append(elt("div",{class:"table-scroll"},elt("table",{},
      elt("thead",{},elt("tr",{},...["発時刻","行き先・運航事業者","確認先"].map(t=>elt("th",{scope:"col"},t)))),
      elt("tbody",{},...rows))));
  }
  for (const f of [place,date,mode]) f.addEventListener("change",render);
  render();
}
function showSources() {
  if (!loaded.schedule) return;
  const host=withPanel("運航状況・データ");
  const schedule=loaded.schedule;
  host.append(elt("p",{class:"notice"},"リアルタイムの運航状況は未確認です。出発前に各事業者の情報をご確認ください。"),
    elt("p",{},"時刻表確認 "+formatDay(schedule.version)+" ／ 検索用データ再確認期限 "+formatDay(schedule.validUntil)),
    elt("p",{},"準備時間の目安は船が徒歩5分・自転車8分・自動車10分、バスが2分、高速予約便が5分です。"));
  const day=dateKey(dayNumber(latestSearch?.ctx.datetime || jstNow()));
  const notices=loaded.status.disruptions.filter(n=>n.from<=day && n.to>=day);
  for (const n of notices) {
    const service=n.service || schedule.trips.find(t=>t.id===n.trip)?.service;
    const name=n.type==="bridge" ? bridgeNames[n.bridge] : engine.sources.get(service)?.name;
    host.append(elt("p",{class:"notice"},name+" · "+(n.type==="bridge"?"通行止め":"欠航・運休")+" · "+
      formatDay(n.from)+"～"+formatDay(n.to)+" ",safeLink(n.source,"公式発表")));
  }
  const list=elt("ul",{class:"source-list"});
  for (const s of schedule.sources) {
    list.append(elt("li",{},elt("h3",{},s.name),
      elt("small",{},STATUS[s.state]+(s.from?" · "+formatDay(s.from)+"から":" · 適用開始日未記載")),
      elt("p",{},s.note), s.licence ? elt("small",{},s.licence) : null,
      safeLink(s.url,"原典"),s.statusUrl?" ／ ":null,safeLink(s.statusUrl,s.state==="reservation"?"予約受付":"公式運航情報")));
  }
  host.append(list);
}
const savedKey="aqua-transit-saved-v1";
function savedList() {
  try {
    const saved=JSON.parse(localStorage.getItem(savedKey) || "[]");
    return Array.isArray(saved)?saved:[];
  } catch { return []; }
}
function savePlan(plan,ctx) {
  if (privateRoute(ctx)) return;
  try {
    const key=[ctx.from.id,ctx.to.id,ctx.mode,plan.start,plan.end].join("/");
    const current=savedList().filter(x=>x.key!==key);
    current.unshift({key,plan,ctx,version:loaded.schedule.version,validUntil:loaded.schedule.validUntil});
    localStorage.setItem(savedKey,JSON.stringify(current.slice(0,12)));
    message("この端末に経路を保存しました。");routeResult("この端末に経路を保存しました。");
  } catch {
    message("ブラウザの保存領域が利用できません。");
  }
}
function showSaved() {
  const host=withPanel("保存済みの経路");
  const list=savedList();
  host.append(elt("p",{},"保存時点の時刻表を表示します。運航の最新状況は公式情報を確認してください。"));
  if (!list.length) {host.append(elt("p",{class:"notice"},"保存済みの経路はありません。"));return;}
  for (const item of list) {
    const {ctx,plan}=item;
    const expired=dateKey(dayNumber(jstNow()))>item.validUntil;
    host.append(elt("article",{class:"saved-entry"},
      elt("h3",{},ctx.from.name+" → "+ctx.to.name),
      elt("p",{},formatDay(jstInput(ctx.datetime).slice(0,10))+" "+tripClock(plan.start)+" → "+tripClock(plan.end,plan.start)+" · "+MODES[ctx.mode]),
      elt("p",{},"データ "+formatDay(item.version)+(expired?" · 再確認期限切れ":"")),
      elt("button",{type:"button",class:"subtle",onClick:()=>{
        dialog.close();renderResults([plan],ctx,null,null);
      }},"経路を表示"),
      elt("button",{type:"button",class:"subtle",onClick:()=>{
        try {localStorage.setItem(savedKey,JSON.stringify(savedList().filter(x=>x.key!==item.key)));showSaved();}
        catch {host.append(elt("p",{class:"notice"},"端末の保存領域が利用できません。"));}
      }},"この端末から削除")));
  }
}
async function sharePlan(ctx) {
  if (privateRoute(ctx)) return;
  const url=new URL(location.pathname,location.origin);
  const entries={from:ctx.from.id,to:ctx.to.id,mode:ctx.mode,type:ctx.type};
  if (ctx.type!=="now") entries.when=jstInput(ctx.datetime);
  if (ctx.mode==="c") entries.length=ctx.carLength;
  for (const [k,v] of Object.entries(entries)) url.searchParams.set(k,v);
  try {
    await navigator.clipboard.writeText(url.href);message("検索リンクをコピーしました。");routeResult("検索リンクをコピーしました。");
  } catch {
    const host=withPanel("検索リンク");
    const input=elt("input",{value:url.href,readonly:true,"aria-label":"検索リンク",style:"width:100%"});
    host.append(input);input.select();
  }
}
byId("schedule-nav").addEventListener("click",()=>showTimetable());
byId("source-nav").addEventListener("click",showSources);
byId("data-button").addEventListener("click",showSources);
byId("saved-nav").addEventListener("click",showSaved);
byId("plan-nav").addEventListener("click",()=>byId("heading").scrollIntoView({block:"start"}));
const online=()=>{byId("online-state").textContent=navigator.onLine?"":"オフライン · 保存時点のデータ";};
addEventListener("online",online);addEventListener("offline",online);online();

async function load(name) {
  const response=await fetch("./"+name);
  if (!response.ok) throw new Error(name+" "+response.status);
  return response.json();
}
async function start() {
  [loaded.schedule,loaded.map,loaded.status]=await Promise.all(["schedules.json","map.json","status.json"].map(load));
  engine=new Transit(loaded.schedule,loaded.map,null,loaded.status.disruptions);
  map=new IslandMap(byId("map"),byId("scale"),loaded.map,engine.scheduledStops,selectOnMap);
  load("regional-map.json").then(region=>{
    map.setRegion(region,byId("map-kamijima"));
    byId("map-fit").disabled=false;
    byId("regional-map-credit").hidden=false;
  }).catch(error=>console.error("広域地図の読込に失敗しました。",error));
  worker=new Worker(new URL("./search-worker.mjs",import.meta.url),{type:"module"});
  worker.addEventListener("message",event=>{
    if(event.data.kind==="nearby") finishNearby(event);
    else finishSearch(event);
  });
  worker.addEventListener("error",e=>{
    const error=e.message || "Worker error";
    finishSearch({data:{id:newest,error}});
    if(nearbyPending) finishNearby({data:{id:nearbyPending.id,error}});
  });
  const url=new URLSearchParams(location.search);
  choose("origin",getPlace(url.get("from")) || getPlace("yuge"));
  choose("destination",getPlace(url.get("to")) || getPlace("habu"));
  const normal=jstInput(jstNow());
  const when=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(url.get("when")||"") ? url.get("when") : normal;
  byId("date").value=when.slice(0,10);
  byId("date").min=loaded.schedule.version;
  byId("date").max=loaded.schedule.validUntil;
  byId("time").value=when.slice(11,16);
  const mode=url.get("mode"),type=url.get("type"),length=Number(url.get("length"));
  if (mode in MODES) form.elements.namedItem("mode").value=mode;
  if (length>=2 && length<=6) byId("vehicle-length").value=length;
  if (["now","depart","arrive"].includes(type)) form.elements.namedItem("time").value=type;
  form.dispatchEvent(new Event("change"));
  byId("freshness").textContent="時刻表確認 "+formatDay(loaded.schedule.version)+" · 日本時間";
  const expired=normal.slice(0,10)>loaded.schedule.validUntil;
  if (expired) byId("freshness").textContent+=" · 再確認期限切れ";
  if (!expired && normal.slice(0,10)>=loaded.schedule.version && getPlace("fukuyama-sta") && getPlace("tateishi")) {
    byId("route-example").hidden=false;
    byId("route-example").disabled=false;
  }
  byId("search").disabled=false;
  byId("nearby").disabled=false;
  if (url.has("from") && url.has("to")) submitRoute(false);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
start().catch(error=>{
  message("地図または時刻表を読み込めませんでした。ページを再読み込みしてください。");
  console.error(error);
});
