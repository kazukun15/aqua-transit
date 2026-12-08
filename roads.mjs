export class MinHeap {
  #items = [];
  get size() { return this.#items.length; }
  push(priority, value) {
    const heap = this.#items;
    let pos = heap.length;
    heap.push([priority, value]);
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      if (heap[parent][0] <= priority) break;
      heap[pos] = heap[parent];
      pos = parent;
    }
    heap[pos] = [priority, value];
  }
  pop() {
    const heap = this.#items;
    const first = heap[0];
    const last = heap.pop();
    if (!heap.length) return first;
    let pos = 0;
    while (pos * 2 + 1 < heap.length) {
      let next = pos * 2 + 1;
      if (next + 1 < heap.length && heap[next + 1][0] < heap[next][0]) next++;
      if (heap[next][0] >= last[0]) break;
      heap[pos] = heap[next];
      pos = next;
    }
    heap[pos] = last;
    return first;
  }
}

export const modeIndex = { w: 0, b: 1, c: 2 };

function metres(a, b) {
  return Math.hypot((a[0] - b[0]) * 1.112, (a[1] - b[1]) * .920);
}

export class Roads {
  constructor(graph, mode, closures = []) {
    this.points = graph.points;
    this.mode = mode;
    this.index = modeIndex[mode];
    this.graph = Array.from({ length: graph.points.length }, () => []);
    this.turns = new Map();
    this.snaps = new Map();
    this.tiles = new Map();
    if (mode === "c") {
      for (const [at, from, to, only] of graph.restrictions) {
        if (!this.turns.has(at)) this.turns.set(at, new Map());
        const junction = this.turns.get(at);
        if (!junction.has(from)) junction.set(from, { only: new Set(), no: new Set() });
        junction.get(from)[only ? "only" : "no"].add(to);
      }
    }
    const bit = 1 << this.index;
    const closed = new Set(closures);
    const incoming = new Uint8Array(this.points.length);
    for (const row of graph.edges) {
      const [a, b, length, ab, ba, , , , bridge, way] = row;
      if (closed.has(bridge)) continue;
      const time = row[5 + this.index];
      if (ab & bit) { this.graph[a].push([b, time, length, way, bridge]); incoming[b] = 1; }
      if (ba & bit) { this.graph[b].push([a, time, length, way, bridge]); incoming[a] = 1; }
    }
    for (let i = 0; i < this.points.length; i++) {
      if (!this.graph[i].length && !incoming[i]) continue;
      const [lat, lon] = this.points[i];
      const key = Math.floor(lat / 100) + "/" + Math.floor(lon / 100);
      if (!this.tiles.has(key)) this.tiles.set(key, []);
      this.tiles.get(key).push(i);
    }
  }
  snap(place) {
    if (this.snaps.has(place.id)) return this.snaps.get(place.id);
    if (!place.coord) return null;
    const point = place.coord.map(x => Math.round(x * 1e5));
    const [lat, lon] = point.map(x => Math.floor(x / 100));
    let best = null;
    const limit = place.kind === "port" ? 165 : place.kind === "pin" ? 45 : 95;
    for (let y = lat - 2; y <= lat + 2; y++) {
      for (let x = lon - 2; x <= lon + 2; x++) {
        for (const node of this.tiles.get(y + "/" + x) || []) {
          const distance = metres(point, this.points[node]);
          if (distance <= limit && (!best || distance < best.distance)) best = { node, point, distance };
        }
      }
    }
    if (place.kind !== "pin") this.snaps.set(place.id,best);
    return best;
  }
  matrix(places, limitSeconds) {
    const snapped = places.map(p => this.snap(p));
    const targets = new Map();
    for (let i = 0; i < places.length; i++) {
      if (snapped[i]) targets.set(snapped[i].node, true);
    }
    const computed = new Map();
    return places.map((place, index) => {
      const src = snapped[index];
      if (!src) return [];
      if (!computed.has(src.node)) {
        computed.set(src.node, this.#search(src.node, targets, limitSeconds));
      }
      const found = computed.get(src.node);
      return places.flatMap((to, pos) => {
        const dst = snapped[pos];
        if (!dst || pos === index || !found.has(dst.node)) return [];
        const end = found.get(dst.node);
        const trip = this.#travel(src,dst,end);
        if (trip.minutes * 60 > limitSeconds) return [];
        return [{ type:"road", from:place.id, to:to.id, ...trip, trail:end,
          src:src.point, dst:dst.point, mode:this.mode }];
      });
    });
  }
  reachWithin(place, destinations, limitSeconds) {
    const source = this.snap(place);
    if (!source) return new Map();
    const snapped = destinations.map(stop=>[stop.id,this.snap(stop)]);
    const targets = new Set(snapped.flatMap(([,dst])=>dst ? [dst.node] : []));
    const paths = this.#search(source.node,targets,limitSeconds);
    const found = new Map();
    for (const [id,dst] of snapped) {
      const end = dst && paths.get(dst.node);
      if (end) found.set(id,this.#travel(source,dst,end));
    }
    return found;
  }
  #travel(src,dst,end) {
    const samePoint = src.point.every((v,idx)=>v===dst.point[idx]);
    const access = samePoint ? 0 : src.distance + dst.distance;
    return {
      minutes:Math.max(1,Math.ceil((end.time + access*(this.mode==="w" ? .9 : .5))/60)),
      distance:Math.round(end.metres + access),
      snapDistance:Math.round(access),
    };
  }
  #search(start, targets, limit) {
    const queue = new MinHeap();
    const best = new Map([[start, 0]]);
    const result = new Map();
    queue.push(0, { at: start, time: 0, metres: 0, route: 0, parent: null, bridge: 0, key: start });
    while (queue.size) {
      const [time, item] = queue.pop();
      if (best.get(item.key) !== time) continue;
      if (!result.has(item.at) && targets.has(item.at)) result.set(item.at, item);
      const allowed = this.turns.get(item.at)?.get(item.route);
      for (const [at, cost, length, way, bridge] of this.graph[item.at]) {
        if (allowed && (allowed.no.has(way) || (allowed.only.size && !allowed.only.has(way)))) continue;
        const key = this.turns.has(at) && way ? at + "/" + way : at;
        const next = time + cost;
        if (next > limit || next >= (best.get(key) ?? Infinity)) continue;
        best.set(key, next);
        queue.push(next, { at, time: next, metres: item.metres + length, route: way, parent: item, bridge, key });
      }
    }
    return result;
  }
  segment(edge) {
    const points = [], bridges = new Set();
    for (let at = edge.trail; at; at = at.parent) {
      points.push(this.points[at.at]);
      if (at.bridge) bridges.add(at.bridge);
    }
    points.reverse();
    return {
      ...edge, trail: undefined, src: undefined, dst: undefined,
      geometry: [edge.src, ...points, edge.dst].map(p => p.map(x => x / 1e5)),
      bridges: [...bridges],
    };
  }
}
