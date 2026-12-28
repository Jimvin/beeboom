// Play BeeBooM in a browser.  Every tab that opens the page gets its own
// emulated BBC Micro; all of them share one virtual Econet cable.
//   npm run play              this computer only
//   npm run play -- --lan     let other computers on your network join too
import http from "node:http";
import * as N from "./beebnet.mjs";
const lan = process.argv.includes("--lan"), port = 6502, MAX = 8;
const bus = new N.Bus(), players = new Map();
const KEYS = { ArrowLeft: N.K.left, ArrowRight: N.K.right, ArrowUp: N.K.up, ArrowDown: N.K.down, Space: N.K.space,
    Enter: [9, 4], KeyZ: [1, 6], KeyX: [2, 4], Tab: N.K.tab, Escape: N.K.escape, Digit1: [0, 3], KeyA: [1, 4], KeyB: [4, 6], KeyC: [2, 5], ShiftLeft: [0, 0], ShiftRight: [0, 0] };

const page = `<!doctype html><meta charset=utf-8><title>BeeBooM</title><style>
body{background:#111;color:#ccc;font:16px system-ui;margin:0;display:grid;place-items:center;min-height:100vh;text-align:center}
canvas{width:min(96vw,125vh);aspect-ratio:4/3;background:#000;image-rendering:pixelated}</style>
<main><canvas id=c width=896 height=600></canvas><p id=s>Switching on a Beeb&hellip;</p></main><script>
const id=Math.random().toString(36).slice(2),g=c.getContext("2d"),held=new Set(),keys=${JSON.stringify(Object.keys(KEYS))};
const send=(k,d)=>fetch("/key?id="+id+"&k="+k+"&d="+d,{method:"POST",keepalive:true});
onkeydown=e=>{if(!keys.includes(e.code))return;e.preventDefault();if(!held.has(e.code)){held.add(e.code);send(e.code,1)}};
onkeyup=e=>{if(held.delete(e.code)){e.preventDefault();send(e.code,0)}};
onblur=()=>{for(const k of held)send(k,0);held.clear()};
onpagehide=()=>navigator.sendBeacon("/bye?id="+id);
(async()=>{for(;;){const r=await fetch("/frame?id="+id).catch(()=>null);
if(!r||!r.ok){s.textContent=r?await r.text():"The server has stopped.";return}
s.textContent="Econet station "+r.headers.get("x-station")+". Open this page in another tab or computer for another player.";
g.drawImage(await createImageBitmap(await r.blob()),0,0)}})();
</script>`;

async function join(id) {
    if (players.size >= MAX) return null;
    const used = new Set([...players.values()].map((p) => p.station));
    let station = 1; while (used.has(station)) station++;
    const p = { station, beeb: null, seen: Date.now(), shown: -1 };
    players.set(id, p);
    const b = await N.makeBeeb({ station, bus, disc: N.root + "beeboom.ssd" });
    await b.boot();
    await b.type("*RUN BEEBOOM");
    p.beeb = b;
    return p;
}
function leave(id) {
    const p = players.get(id);
    if (!p) return;
    players.delete(id);
    bus.stations = bus.stations.filter((s) => s.stationId !== p.station);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer(async (req, res) => {
    try {
        const u = new URL(req.url, "http://x"), id = u.searchParams.get("id") ?? "";
        if (u.pathname === "/") return void res.setHeader("content-type", "text/html").end(page);
        if (!/^\w{1,20}$/.test(id)) return void res.writeHead(404).end();
        let p = players.get(id);
        if (u.pathname === "/bye") { leave(id); return void res.end(); }
        if (u.pathname === "/key") {
            const k = KEYS[u.searchParams.get("k")];
            if (p?.beeb && k) u.searchParams.get("d") === "1" ? p.beeb.keyDownRaw(k) : p.beeb.keyUpRaw(k);
            return void res.end();
        }
        if (u.pathname !== "/frame") return void res.writeHead(404).end();
        p ??= await join(id);
        if (!p) return void res.writeHead(503).end("All eight Beebs are in use.");
        while (!p.beeb || p.beeb.frameCount === p.shown) await sleep(5);
        p.seen = Date.now(); p.shown = p.beeb.frameCount;
        const png = await p.beeb.screenshotActive({ scale: 1 });
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store", "x-station": p.station }).end(png);
    } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
});
let last = performance.now();
(function tick() {
    const now = performance.now(), ms = Math.min(now - last, 60); last = now;
    for (const [id, p] of players) if (p.beeb && Date.now() - p.seen > 20000) leave(id);
    const on = [...players.values()].filter((p) => p.beeb).map((p) => p.beeb);
    if (on.length) N.runAll(on, ms * 2000);
    setTimeout(tick, Math.max(1, 16 - (performance.now() - now)));
})();
server.listen(port, lan ? "0.0.0.0" : "127.0.0.1", () => console.log(`BeeBooM: open http://localhost:${port} in as many tabs as you want players` + (lan ? "\n(other computers: use this machine's address, same port)" : "")));
