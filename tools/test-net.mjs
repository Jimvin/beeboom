// Econet deathmatch, tested on emulated Beebs running Acorn's own DNFS ROM.
// usage: test-net.mjs [duel|crowd|loss] [picture-prefix]; no name runs all, in parallel
import { spawn } from "node:child_process";
import * as N from "./beebnet.mjs";
const [, me, which, pics] = process.argv;
if (!which) {
    const codes = await Promise.all(["duel", "crowd", "loss"].map((t) => new Promise((r) =>
        spawn(process.execPath, [me, t], { stdio: "inherit" }).on("exit", r))));
    process.exit(codes.some(Boolean) ? 1 : 0);
}
const L = N.labels();
let failed = 0;
const ok = (c, what, extra = "") => { if (!c) failed++; console.log(`${which}: ${c ? "ok  " : "FAIL"} ${what} ${extra}`); };
const bus = new N.Bus();
const T = { marine: 3, corpse: 2 };
async function beebs(n, key) {
    const list = [];
    for (let i = 0; i < n; i++) list.push(await N.makeBeeb({ station: 101 + i, bus, disc: N.root + "beeboom.ssd" }));
    await N.startGame(list, key);
    return list;
}
const get = (b, l, i = 0) => (L[l] === undefined && (() => { throw new Error("no label " + l); })(),  N.peek(b, L[l] + i)), set = (b, a, v) => b.processor.writemem(a, v);
const at = (b, x, y, a) => { set(b, 0, (x * 256) & 255); set(b, 1, x | 0); set(b, 2, (y * 256) & 255); set(b, 3, y | 0); set(b, 5, a); };
const slotOf = (b, stn) => { for (let i = 0; i < 8; i++) if (get(b, "otype", i) && get(b, "ostn", i) === stn) return i; return -1; };
const frags = (b) => get(b, "frags");

if (which === "duel") {
    const list = await beebs(2, "C"), [a, b] = list, run = (s) => N.runAll(list, N.seconds(s));
    if (pics) await N.shot(a, pics + "0.png");
    ok(slotOf(a, 102) >= 0 && slotOf(b, 101) >= 0, "each sees the other join");
    at(a, 9.5, 8.5, 0); at(b, 13.5, 8.7, 128); run(0.8);
    let s = slotOf(a, 102);
    const x = N.peek(a, L.oxh + s) + N.peek(a, L.oxl + s) / 256, y = N.peek(a, L.oyh + s) + N.peek(a, L.oyl + s) / 256;
    ok(Math.abs(x - 13.5) < 0.02 && Math.abs(y - 8.7) < 0.02, "position arrives to 1/128 of a cell", `${x},${y}`);
    if (pics) { await N.shot(a, pics + "1.png"); }
    ok(get(a, "aim") === s, "opponent is under the crosshair");
    a.keyDownRaw(N.K.space); run(0.3);
    if (pics) await N.shot(b, pics + "2.png");
    a.keyUpRaw(N.K.space); run(0.5);
    const hp1 = get(b, "hp");
    ok(hp1 < 100 && hp1 > 50, "one shot wounds once, however often it is repeated", `hp ${hp1}`);
    a.keyDownRaw(N.K.space); run(3); a.keyUpRaw(N.K.space);
    ok(get(b, "pdead") !== 0 && get(b, "hp") === 0, "victim dies");
    ok(frags(a) === 1 && frags(b) === 0, "shooter gets exactly one frag", `${frags(a)}-${frags(b)}`);
    ok(get(a, "otype", s) === T.corpse, "shooter sees the body");
    if (pics) { await N.shot(a, pics + "3.png"); await N.shot(b, pics + "4.png"); }
    b.keyDownRaw(N.K.space); run(0.5); b.keyUpRaw(N.K.space); run(0.5);
    ok(get(b, "pdead") === 0 && get(b, "hp") === 100, "victim respawns");
    ok(get(a, "otype", s) === T.marine && frags(a) === 1, "and is seen alive again");
    // frag limit
    set(a, L.frags, 9); set(a, L.ammo, 40); at(a, 9.5, 8.5, 0); at(b, 12.5, 8.6, 128); set(b, L.hp, 20); run(0.6);
    a.keyDownRaw(N.K.space); run(1.2); a.keyUpRaw(N.K.space);
    ok(get(a, "wint") && get(b, "wint"), "tenth frag ends the round for both");
    if (pics) { await N.shot(a, pics + "5.png"); await N.shot(b, pics + "6.png"); }
    run(9);
    ok(!get(a, "wint") && !get(b, "wint") && !frags(a) && !frags(b) && get(b, "hp") === 100 && !get(b, "pdead"), "a new round starts at nil-nil");
    // leaving
    b.keyDownRaw(N.K.escape); run(1); b.keyUpRaw(N.K.escape); run(0.5);
    ok(slotOf(a, 102) < 0, "Escape tells the others at once");
    run(3);
    if (pics) await N.shot(b, pics + "7.png");
}
if (which === "crowd") {
    const list = await beebs(8, "A"), run = (s) => N.runAll(list, N.seconds(s));
    run(2);
    const seen = list.map((b) => list.filter((o) => o !== b && slotOf(b, o.station) >= 0).length);
    ok(seen.every((n) => n === 7), "eight players all see the other seven", seen.join(" "));
    list[7].processor.econet.unplugged = true;
    run(7);
    ok(list.slice(0, 7).every((b) => slotOf(b, 108) < 0), "an unplugged player is dropped after five seconds");
    ok(list.slice(0, 7).every((b) => slotOf(b, 101) >= 0 || b.station === 101), "the others stay");
    const f0 = bus.frames; run(2);
    let flips = 0, last = get(list[0], "back");
    for (let i = 0; i < 1000; i++) { N.runAll(list, 4000, 500); const v = get(list[0], "back"); if (v !== last) flips++, last = v; }
    console.log(`crowd:      ${(bus.frames - f0) / 4 | 0} frames/s on the wire, ${bus.collisions} lost to collisions, ${flips / 2} pictures/s`);
}
if (which === "loss") {
    const list = await beebs(2, "C"), [a, b] = list, run = (s) => N.runAll(list, N.seconds(s));
    bus.loss = 0.3;
    let kills = 0;
    for (let i = 0; i < 4; i++) {
        at(a, 9.5, 8.5, 0); at(b, 13.5, 8.7, 128); set(a, L.ammo, 40); run(1);
        a.keyDownRaw(N.K.space); run(4); a.keyUpRaw(N.K.space);
        if (get(b, "pdead")) kills++;
        b.keyDownRaw(N.K.space); run(1); b.keyUpRaw(N.K.space); run(0.5);
    }
    ok(kills === 4 && frags(a) === 4, "with 30% of frames lost, four kills still score four frags", `${kills} kills, ${frags(a)} frags, ${bus.lost} frames lost`);
}
process.exit(failed ? 1 : 0);
