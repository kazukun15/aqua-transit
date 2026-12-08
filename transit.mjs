import { MinHeap, Roads } from "./roads.mjs";

export const MINUTE = 60_000;
const DAY = 1440;
const JST = 9 * 60;
const calendarIs = (d, lo, hi) => d >= lo && d <= hi;
export const dayNumber = timestamp => Math.floor((timestamp / MINUTE + JST) / DAY);
const utcDay = day => new Date(day * DAY * MINUTE);
export const dateKey = day => utcDay(day).toISOString().slice(0, 10);
export const jstInput = timestamp => new Date(timestamp + JST * MINUTE).toISOString().slice(0, 16);
export const jstNow = () => Date.now();
export const tripClock = (t, ref = t) => {
  const h = Math.floor(((t % DAY) + DAY) % DAY / 60);
  const m = ((t % 60) + 60) % 60;
  const day = Math.floor(t / DAY), base = Math.floor(ref / DAY);
  return (day === base ? "" : dateKey(day).slice(5).replace("-", "/") + " ") +
    String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
};
export const toMinute = (value, latest = false) => (latest ? Math.floor : Math.ceil)(value / MINUTE + JST);
export function parseJst(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const value = Date.parse(date + "T" + time + ":00+09:00");
  return Number.isFinite(value) && jstInput(value).slice(0,10) === date ? value : null;
}

export function operates(trip, day, schedule, sources, holidays) {
  const date = dateKey(day);
  const md = date.slice(5), year = date.slice(0,4);
  const source = sources.get(trip.service);
  if (!source || date < (source.from || "0000") || date > schedule.validUntil) return false;
  if (trip.during && !calendarIs(date,...trip.during)) return false;
  if (trip.exceptMD?.includes(md) || trip.exceptDates?.includes(date)) return false;
  const weekday = utcDay(day).getUTCDay();
  const holiday = holidays.has(date);
  const weekend = weekday === 0 || weekday === 6;
  const geiyo = weekend || holiday || calendarIs(md,"08-12","08-16") || md >= "12-29" || md <= "01-04";
  const cal = trip.calendar;
  if (cal === "daily") return true;
  if (cal === "weekday") return !weekend && !holiday;
  if (cal === "saturday") return weekday === 6 && !holiday;
  if (cal === "no-sunday") return weekday !== 0;
  if (cal === "no-sunday-holiday" || cal === "bus-mon-sat") return weekday !== 0 && !holiday;
  if (cal === "geiyo-week") return !geiyo;
  if (cal === "geiyo-holiday") return geiyo;
  throw new Error("Unknown service calendar " + cal + " for " + year);
}

function fareFor(trip, from, to, places, fares, mode, carLength) {
  const price = fares[trip.service] || {};
  const pair = [from,to].sort().join("/");
  const confirmed = amount => ({ amount, partial:false });
  const partial = (amount = null, kind = null) => ({ amount, partial:true, kind });
  if (price.zone) return confirmed(price.zone[Number(places[from]?.area !== places[to]?.area)]);
  if (mode === "c") {
    const vehicleAndDriver = price.carPairs?.[pair]?.find(([upper]) => carLength < upper)?.[1];
    if (vehicleAndDriver != null) return confirmed(vehicleAndDriver);
    const vehicle = price.carOnlyInclusive?.find(([upper]) => carLength <= upper)?.[1] ??
      price.carOnly?.find(([upper]) => carLength < upper)?.[1];
    return partial(vehicle,vehicle == null ? null : "車両料金");
  }
  const base = price.pairs?.[pair] ?? price.walk ?? null;
  if (mode === "w") return base == null ? partial() : confirmed(base);
  if (price.bike != null) return confirmed(price.bike);
  const extra = price.bikeAdd;
  return base != null && extra != null ? confirmed(base + extra) : partial(base,base == null ? null : "旅客運賃");
}

function leadFor(kind, mode) { return kind === "bus" ? 2 : { w: 5, b: 8, c: 10 }[mode]; }
function exitFor(kind) { return kind === "bus" ? 0 : 1; }

function makeTrips(trips) {
  const group = trips.filter(t => t.through === "指定接続（岩城）");
  const linked = [];
  for (const first of group) {
    const last = first.events.at(-1);
    if (last[0] !== "iwagi") continue;
    const before = new Set(first.events.slice(0,-1).map(([id])=>id));
    const second = group.find(t => t.events[0][0] === last[0] && !t.events.slice(1).some(([id])=>before.has(id)) &&
      t.events[0][1] > last[2] && t.events[0][1] - last[2] <= 7);
    if (!second) continue;
    linked.push({ ...first, id: first.id + "+" + second.id, modes: "w",
      tripIds: [first.id, second.id], linkAt: first.events.length - 1,
      label: first.label + " / " + second.label,
      events: [...first.events.slice(0,-1), ["iwagi",last[1],second.events[0][2]], ...second.events.slice(1)]
    });
  }
  return [...trips, ...linked];
}

function covered(disruption, day) {
  const date = dateKey(day);
  return date >= disruption.from && date <= disruption.to;
}

function tripClosed(status, trip, day) {
  const ids = trip.tripIds || [trip.id];
  return status.some(d => d.type === "cancel" && covered(d,day) &&
    (d.trip ? ids.includes(d.trip) : d.service === trip.service));
}

function servicesIndex(routes) {
  const linked = {};
  for (const edge of routes) {
    (linked[edge.from] ||= { outgoing: [], incoming: [] }).outgoing.push(edge);
    (linked[edge.to] ||= { outgoing: [], incoming: [] }).incoming.push(edge);
  }
  return linked;
}

function coastalLines(path) {
  const result = new Map();
  for (const [way, pts] of path) result.set(way, pts.map(p => p.map(v => v / 1e5)));
  return result;
}

const ferryWays = {
  "tateishi/nagasaki": 44306483, "sune/okogi": 43149988, "karouto/kamiyuge": 43210135,
  "habu/yuge": 858676561, "takaikami/toyoshima": 479048612, "toyoshima/yuge": 479049998,
  "takaikami/uoshima": 479040711, "takaikami/yuge": 858676576,
  "habu/ikina": 858996221, "ikina/yuge": 858996222, "sashima/yuge": 858996223,
  "iwagi/sashima": 858996224, "iwagi/kiura": 858996225,"kiura/tomoura": 858996227,
  "imabari/tomoura": 848183740, "mall/tateishi-fast": 862429034, "habu/tateishi-fast": 862429035,
  "mall/shigei": 860085945,"sagi/shigei": 860085927,"mihara/sagi": 860085926,
  "sawa/setoda": 859411715, "mihara/sawa": 860085889, "akasaki/kanayama": 44306485,
};

export class Transit {
  constructor(schedule, cartography, graph, status = []) {
    this.schedule = schedule;
    this.sources = new Map(schedule.sources.map(s => [s.id,s]));
    this.holidays = new Set(schedule.holidays);
    this.trips = makeTrips(schedule.trips);
    this.scheduledStops = new Set(schedule.trips.flatMap(trip=>trip.events.map(([id])=>id)));
    this.places = cartography.places;
    this.ferries = coastalLines(cartography.ferries);
    this.graph = graph;
    this.status = status;
    this.roadMemo = new Map();
    this.roadMatrices = new Map();
  }
  departures(id, timestamp, mode = "w") {
    const minute = toMinute(timestamp), day = Math.floor(minute / DAY);
    const result = [];
    for (const dayOffset of [-1,0,1]) {
      const sd = day + dayOffset;
      for (const trip of this.schedule.trips) {
        if (!trip.modes.includes(mode) || !operates(trip,sd,this.schedule,this.sources,this.holidays) || tripClosed(this.status,trip,sd)) continue;
        for (let i = 0; i < trip.events.length - 1; i++) {
          const [at,,dep] = trip.events[i];
          const start = sd * DAY + dep;
          if (at !== id || trip.noPickup?.includes(at) || start < day * DAY || start >= (day + 2) * DAY) continue;
          const route = trip.events.slice(i+1).filter(([stop])=>!trip.noDropoff?.includes(stop));
          if (!route.length) continue;
          const source = this.sources.get(trip.service);
          result.push({ trip, start, ready: start - (trip.boardingMinutes ?? leadFor(source.kind,mode)), route,
            source, day: Math.floor(start / DAY), operational: "運航未確認" });
        }
      }
    }
    result.sort((a,b) => a.start - b.start);
    return { today: result.filter(r => r.day === day), next: result.filter(r => r.ready >= minute).slice(0,10), day };
  }
  nearby({ place,timestamp }) {
    const coord = place?.coord;
    if (coord?.length!==2 || !coord.every(Number.isFinite) || !Number.isFinite(timestamp)) {
      return { bus:[], port:[] };
    }
    const day = dayNumber(timestamp);
    const [lat,lon] = coord;
    const options = Object.values(this.places).flatMap(stop=>{
      if (!stop.coord || !["bus","port"].includes(stop.kind)) return [];
      const d = Math.round(Math.hypot((stop.coord[0]-lat)*111195,(stop.coord[1]-lon)*92000));
      return d<=3500 ? [{stop,d}] : [];
    });
    const [roads] = this.#getRoads("w",[day]);
    const walked = roads.reachWithin(place,options.map(x=>x.stop),65*60);
    const today = dateKey(day);
    const current = today>=this.schedule.version && today<=this.schedule.validUntil;
    const results = {};
    for (const kind of ["bus","port"]) {
      const entries = options.filter(x=>x.stop.kind===kind);
      const reachable = entries.flatMap(({stop,d})=>{
        const path = walked.get(stop.id);
        if (d===0) return [{id:stop.id,distance:0,walkMinutes:0}];
        return path && path.distance<=3500 ? [{id:stop.id,distance:path.distance,walkMinutes:path.minutes}] : [];
      });
      const nearby = reachable.length ? reachable : entries.filter(x=>x.d<=2000)
        .map(x=>({id:x.stop.id,distance:x.d,walkMinutes:null}));
      nearby.sort((a,b)=>a.distance-b.distance || Number(this.scheduledStops.has(b.id))-Number(this.scheduledStops.has(a.id)));
      results[kind] = nearby.slice(0,5).map(entry=>{
        const scheduled = this.scheduledStops.has(entry.id);
        const next = current && scheduled
          ? this.departures(entry.id,timestamp+(entry.walkMinutes ?? 0)*MINUTE).next[0] : undefined;
        return { ...entry, scheduled, current, next: next ? {
          start:next.start, destination:next.route.at(-1)[0], service:next.source.name
        } : null };
      });
    }
    return results;
  }
  #getRoads(mode, days) {
    const closures = this.status.filter(s => s.type === "bridge" && days.some(day=>covered(s,day))).map(s => s.bridge);
    const key = mode + "/" + closures.join(",");
    if (!this.roadMemo.has(key)) this.roadMemo.set(key, new Roads(this.graph,mode,closures));
    return [this.roadMemo.get(key),key];
  }
  #serviceEdges(ids, places, mode, day, carLength) {
    const legs = [];
    for (const sd of [day - 1, day, day + 1]) {
      for (const trip of this.trips) {
        if (!trip.modes.includes(mode) || !operates(trip,sd,this.schedule,this.sources,this.holidays) ||
            tripClosed(this.status,trip,sd)) continue;
        const service = this.sources.get(trip.service);
        for (let i = 0; i < trip.events.length - 1; i++) {
          const [from,,dep] = trip.events[i];
          if (!ids.has(from) || trip.noPickup?.includes(from)) continue;
          for (let j = i+1; j < trip.events.length; j++) {
            const [to,arr] = trip.events[j];
            if (!ids.has(to) || from===to || trip.noDropoff?.includes(to) ||
                (trip.linkAt != null && !(i < trip.linkAt && j > trip.linkAt))) continue;
            const start = sd * DAY + dep, end = sd * DAY + arr;
            const fare = fareFor(trip,from,to,places,this.schedule.fares,mode,carLength);
            legs.push({ type: service.kind, from, to, start, end, trip: trip.id, tripLabel: trip.label,
              service: trip.service, serviceName: service.name, url: service.url, statusUrl: service.statusUrl,
              ready: start - (trip.boardingMinutes ?? leadFor(service.kind,mode)), out: end + exitFor(service.kind), serviceDay: sd,
              fare: fare.amount, farePartial: fare.partial, fareKind: fare.kind, modes: trip.modes,
              notes: [trip.durationEstimate && "到着は公表所要時間からの目安", trip.fareNote,
                trip.capacityNote, trip.linkAt != null && "岩城港で公式指定便に乗り継ぎ",
                (from === "toyoshima" || to === "toyoshima") && "豊島の乗降条件は事業者に確認",
                mode !== "w" && "積載・空き状況は未確認", service.kind === "bus" &&
                [from,to].some(id=>places[id]?.precision) && "停車位置は路線図もご確認ください"].filter(Boolean),
              stops: trip.events.slice(i,j+1).map(([id,a,d]) => ({ id, arr: sd * DAY + a, dep: sd * DAY + d })),
            });
          }
        }
      }
    }
    return legs;
  }
  #transferLegs(places, tripEdges, roads, key) {
    const active = new Set([places[0].id,places[1].id]);
    for (const e of tripEdges) { active.add(e.from); active.add(e.to); }
    const list = [...active].map(id => places.find(p => p.id === id)).filter(Boolean);
    const cacheable = places.slice(0,2).every(p => p.kind !== "pin");
    const cacheKey = key + "/" + [...active].sort().join(",");
    if (this.roadMatrices.has(cacheKey)) return this.roadMatrices.get(cacheKey);
    const matrix = roads.matrix(list, roads.mode === "w" ? 3 * 3600 : 5 * 3600).flat();
    if (cacheable) {
      if (this.roadMatrices.size >= 4) this.roadMatrices.delete(this.roadMatrices.keys().next().value);
      this.roadMatrices.set(cacheKey,matrix);
    }
    return matrix;
  }
  search({ from, to, mode, timestamp, arrive = false, carLength = 4.5 }) {
    if (!from || !to || from.id === to.id || !["w","b","c"].includes(mode) || !Number.isFinite(timestamp)) {
      return { itineraries: [], reason: "invalid" };
    }
    const minute = toMinute(timestamp,arrive);
    const day = Math.floor(minute / DAY), when = dateKey(day);
    if (when < this.schedule.version || when > this.schedule.validUntil) return { itineraries: [], reason: "expired" };
    const places = { ...this.places, [from.id]:from, [to.id]:to };
    const ids = new Set(Object.keys(places));
    const transit = this.#serviceEdges(ids,places,mode,day,carLength);
    const [roads,key] = this.#getRoads(mode,arrive?[day-1,day]:[day,day+1]);
    const list = [from,to,...Object.values(this.places)];
    const roadLegs = this.#transferLegs(list,transit,roads,key);
    const map = servicesIndex([...roadLegs,...transit]);
    const lower = arrive ? (day - 1) * DAY : minute;
    const upper = arrive ? minute : (day + 1) * DAY + 180;
    const best = this.#path(map,from.id,to.id,minute,arrive,lower,upper,new Set(),day);
    let next = null, nextRoads = roads;
    if (!best && !arrive && dateKey(day+1) <= this.schedule.validUntil) {
      const [nextRouter,nextKey] = this.#getRoads(mode,[day+1,day+2]);
      nextRoads = nextRouter;
      const nextMap = nextKey===key ? map :
        servicesIndex([...this.#transferLegs(list,transit,nextRouter,nextKey),...transit]);
      next = this.#path(nextMap,from.id,to.id,(day + 1) * DAY,false,(day+1)*DAY,(day+2)*DAY+180,new Set(),day+1);
    }
    if (!best) return { itineraries: [], next: next && this.#summarize(next,nextRoads,places),
      reason: next ? "last" : "no-route" };
    const found = this.#summarize(best,roads,places);
    const alternatives = [found];
    const keyOf = path => {
      const ferries = path.legs.filter(x=>x.type==="ferry");
      const legs = ferries.length ? ferries : path.legs.filter(x=>x.type==="bus");
      return legs.map(x => x.service + "/" + x.from + "/" + x.to).join(";");
    };
    const seen = new Set([keyOf(found)]);
    const bans = best.filter(x => x.type !== "road").slice(0,5).flatMap(e => [e.service, e.service + "/" + e.from + "/" + e.to]);
    if (!bans.length) bans.push("road-direct");
    for (const ban of new Set(bans)) {
      const path = this.#path(map,from.id,to.id,minute,arrive,lower,upper,new Set([ban]),day);
      if (!path) continue;
      const candidate = this.#summarize(path,roads,places);
      const label = keyOf(candidate);
      if (seen.has(label)) continue;
      seen.add(label);
      if (candidate.end - candidate.start > Math.max(120, (found.end - found.start) * 2.7)) continue;
      if (arrive ? found.start - candidate.start > 180 : candidate.end - found.end > 180) continue;
      if (found.rides===0 && candidate.rides>0 && found.roadDistance-candidate.roadDistance<2000) continue;
      alternatives.push(candidate);
    }
    alternatives.sort((a,b) => (arrive ? b.start-a.start || a.end-b.end : a.end-b.end) ||
      a.rides-b.rides || a.roadDistance-b.roadDistance || b.start-a.start);
    const final = alternatives.slice(0,3);
    final[0].label = arrive ? "期限内の最遅出発" : "最も早く到着";
    for (let i = 1; i < final.length; i++) {
      final[i].label = final[i].fareComplete && final[0].fareComplete && final[i].knownFare < final[0].knownFare
        ? "運賃を抑える" : "別の経路";
    }
    return { itineraries: final, reason: null };
  }
  #path(map, from, to, minute, reverse, lower, upper, bans, lastServiceDay) {
    const queue = new MinHeap();
    const sign = reverse ? -1 : 1;
    const start = reverse ? to : from, finish = reverse ? from : to;
    const score = (time, rides, road) => time * sign * 100000 + Math.min(rides,99)*1000 + Math.min(Math.floor(road/20),999);
    const cleanStart = score(minute,0,0);
    const states = new Map([[start,cleanStart]]);
    queue.push(cleanStart,{id:start,prev:null,key:start,time:minute,rides:0,road:0});
    while (queue.size) {
      const [value,current] = queue.pop();
      if (value !== states.get(current.key)) continue;
      if (current.id === finish) {
        const edges = [];
        for (let c = current; c.edge; c = c.prev) edges.push(c.edge);
        if (!reverse) edges.reverse();
        return edges;
      }
      for (const e of map[current.id]?.[reverse ? "incoming" : "outgoing"] || []) {
        const road = e.type === "road";
        if (road && current.edge?.type === "road") continue;
        if (bans.has(e.service) || bans.has(e.service + "/" + e.from + "/" + e.to) ||
            (road && e.from===from && e.to===to && bans.has("road-direct"))) continue;
        if (!road && (reverse ? e.out > current.time : e.ready < current.time || e.serviceDay>lastServiceDay)) continue;
        const time = road ? current.time + e.minutes * sign : (reverse ? e.ready : e.out);
        if (time < lower || time > upper) continue;
        const id = reverse ? e.from : e.to;
        const key = id + (road ? "@road" : "@ride");
        const rides = current.rides + Number(!road);
        const distance = current.road + (road ? e.distance : 0);
        const priority = score(time,rides,distance);
        if (priority >= (states.get(key) ?? Infinity)) continue;
        const edge = road ? { ...e, start: reverse ? time : current.time, end: reverse ? current.time : time } : e;
        states.set(key,priority);
        queue.push(priority,{id,prev:current,edge,key,time,rides,road:distance});
      }
    }
    return null;
  }
  #summarize(path, roads, places) {
    const timeline = [];
    let last;
    if (path[0]?.type === "road" && path[1]?.type !== "road" && path[1]) {
      path[0] = { ...path[0], start: path[1].ready - path[0].minutes, end: path[1].ready };
    }
    for (const original of path) {
      // Reverse search locates the latest possible road departure. Once in transit,
      // leave the transfer stop at arrival and use spare time as boarding margin.
      const e = original.type==="road" && last!=null && last<original.start
        ? { ...original,start:last,end:last+original.minutes } : original;
      const start = e.type === "road" ? e.start : e.ready;
      if (last != null && start > last) timeline.push({ type:"wait", from:e.from, start:last, end:start });
      if (e.type === "road") {
        timeline.push(roads.segment(e));
        last = e.end;
        continue;
      }
      timeline.push({ type:"prepare", from:e.from, start:e.ready, end:e.start });
      const geometry = [];
      if (e.type === "ferry") {
        for (let i=0; i<e.stops.length-1; i++) {
          const a=e.stops[i].id,b=e.stops[i+1].id;
          const key = a + "/" + b, other = b + "/" + a;
          const one = this.ferries.get(ferryWays[key] || ferryWays[other]);
          const start = places[a]?.coord, end = places[b]?.coord;
          if (one?.length && start && end) {
            const near = x => Math.hypot(x[0]-start[0],x[1]-start[1]);
            const inOrder = near(one[0]) <= near(one.at(-1));
            geometry.push({ points:[start,...(inOrder ? one : [...one].reverse()),end], schematic:false });
          } else if (start && end) geometry.push({ points:[start,end],schematic:true });
        }
      }
      if (e.type === "bus") {
        const points = e.stops.flatMap(x => places[x.id]?.coord ? [places[x.id].coord] : []);
        if (points.length >= 2) geometry.push({ points, schematic:true });
      }
      timeline.push({ ...e, geometry });
      if (e.out > e.end) timeline.push({ type:"exit", from:e.to, start:e.end, end:e.out });
      last = e.out;
    }
    const rides = timeline.filter(x => x.type === "bus" || x.type === "ferry");
    return {
      legs: timeline, start: timeline[0].start, end: timeline.at(-1).end,
      knownFare: rides.reduce((total,r) => total + (r.fare ?? 0),0),
      fareComplete: rides.every(r => !r.farePartial) && !timeline.some(e => e.type === "road" && e.mode === "c"),
      unknownFare: rides.some(r => r.farePartial), rides:rides.length,
      roadDistance:timeline.filter(x=>x.type==="road").reduce((n,x)=>n+x.distance,0),
      wait:timeline.filter(x=>x.type==="wait").reduce((n,x)=>n+x.end-x.start,0),
    };
  }
}
