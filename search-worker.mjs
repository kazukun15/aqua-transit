import { Transit } from "./transit.mjs";
const read = async name => {
  const res = await fetch(new URL(name,import.meta.url));
  if (!res.ok) throw new Error("データを読み込めません " + name);
  return res.json();
};
const loading = Promise.all(["schedules.json","map.json","roads.json","status.json"].map(read))
  .then(([schedule,map,graph,status]) => new Transit(schedule,map,graph,status.disruptions));
self.addEventListener("message", async ({data}) => {
  const kind = data.kind === "nearby" ? "nearby" : "route";
  try {
    const transit = await loading;
    const result = kind==="nearby" ? transit.nearby(data.query) : transit.search(data.query);
    self.postMessage({kind,id:data.id,result});
  } catch (error) {
    self.postMessage({kind,id:data.id,error:error.message});
  }
});
