// Single player and compatibility checks.
// usage: test-single.mjs [model|walk|items|map|results|rage|sound|tune|low|master]; no name runs all, in parallel
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import * as N from "./beebnet.mjs";
const [, me, which] = process.argv;
if (!which) {
    const codes = await Promise.all(["model", "walk", "items", "map", "results", "rage", "sound", "tune", "low", "master"].map((t) => new Promise((r) =>
        spawn(process.execPath, [me, t], { stdio: "inherit" }).on("exit", r))));
    process.exit(codes.some(Boolean) ? 1 : 0);
}
const L = N.labels(), disc = N.root + "beeboom.ssd";
let failed = 0;
const ok = (c, what, extra = "") => { if (!c) failed++; console.log(`${which}: ${c ? "ok  " : "FAIL"} ${what} ${extra}`); };
const get = (b, l, i = 0) => N.peek(b, L[l] + i), set = (b, a, v) => b.processor.writemem(a, v);
const at = (b, x, y, a) => { set(b, 0, (x * 256) & 255); set(b, 1, x | 0); set(b, 2, (y * 256) & 255); set(b, 3, y | 0); set(b, 5, a); };

if (which === "model") {
    // the assembled raycaster against the same sums done in floating point
    const b = await N.makeBeeb({ disc }); await N.startGame([b], "1");
    let worst = 0, sum = 0, n = 0;
    for (let i = 0; i < 24; i++) {
        for (let o = 0; o < 28; o++) set(b, L.otype + o, 0);
        const x = 14.3 + (i * 0.37) % 3.4, y = 17.2 + (i * 0.53) % 3.5, ang = (i * 37) & 255;
        at(b, x, y, ang); N.runAll([b], N.seconds(0.4));
        const px = N.peek16(b, 0) / 256, py = N.peek16(b, 2) / 256, th = N.peek(b, 5) * Math.PI / 128;
        const solid = (X, Y) => N.peek(b, L.map + Math.floor(Y) * 32 + Math.floor(X)) !== 0;
        for (let c = 0; c < 64; c++) {
            const k = 80 / 99 * (c - 31.5) / 31.7, dx = Math.cos(th) - Math.sin(th) * k, dy = Math.sin(th) + Math.cos(th) * k;
            let t = 0; while (!solid(px + dx * t, py + dy * t) && t < 40) t += 0.004;
            const mine = get(b, "zbuf", c) / 16 / 1.298;
            if (t < 11) { const e = Math.abs(mine - t) / t; if (e > 0.12) worst++; sum += e; n++; }
        }
    }
    // rays that graze a corner may honestly differ
    ok(sum / n < 0.03 && worst / n < 0.03, "wall distances agree with floating point", `mean error ${(100 * sum / n).toFixed(1)}%, ${worst} of ${n} columns out by over 12%`);
}
if (which === "walk") {
    const b = await N.makeBeeb({ disc }), run = (s) => N.runAll([b], N.seconds(s)); await N.startGame([b], "1");
    at(b, 7, 2.5, 0); run(0.3); b.keyDownRaw(N.K.space); run(2.5); b.keyUpRaw(N.K.space);
    ok(get(b, "left") === 11, "an imp can be shot");
    at(b, 28.5, 27.5, 0); b.keyDownRaw(N.K.up); run(1); b.keyUpRaw(N.K.up);
    b.keyDownRaw(N.K.space); run(0.4); b.keyUpRaw(N.K.space); run(0.4);
    ok(get(b, "level") === 1, "the exit leads to level 2");
    // two and a half minutes of mashing keys must not get us inside a wall
    const keys = [N.K.left, N.K.right, N.K.up, N.K.up, N.K.space], rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(42);
    let bad = 0, deaths = 0, wasDead = 0, flips = 0, last = 0, low = 255;
    for (let i = 0; i < 300; i++) {
        const k = keys[(rnd() * keys.length) | 0]; b.keyDownRaw(k);
        for (let j = 0; j < 25; j++) {
            N.runAll([b], 40000, 2000); low = Math.min(low, b.processor.s);
            const v = get(b, "back"); if (v !== last) flips++, last = v;
        }
        b.keyUpRaw(k);
        if (N.peek(b, L.map + N.peek(b, 3) * 32 + N.peek(b, 1)) !== 0) bad++;
        const d = get(b, "pdead"); if (d && !wasDead) deaths++; wasDead = d;
        if (get(b, "ammo") < 5) set(b, L.ammo, 40);
    }
    ok(bad === 0, "never inside a wall in 150 seconds of random play", `level ${get(b, "level") + 1}, ${get(b, "left")} imps left, ${deaths} deaths, ${(flips / 150).toFixed(1)} pictures/s`);
    ok(get(b, "level") < 3 && get(b, "left") <= 12, "state still sane", `lowest stack seen &1${low.toString(16)}`);
}
if (which === "items") {
    // stand on every medkit and ammunition box in every level
    const maps = readFileSync(N.root + "assets/levels.txt", "utf8").split(/^= .*\n/m).slice(1).map((m) => m.split("\n"));
    const b = await N.makeBeeb({ disc }), run = (s) => N.runAll([b], N.seconds(s)); await N.startGame([b], "1");
    for (let lev = 0; lev < 3; lev++) {
        if (lev) {                              // out by the exit of the one before
            const y = maps[lev - 1].findIndex((r) => r.includes("X")), x = maps[lev - 1][y].indexOf("X");
            const [dx, dy, a] = [[-1, 0, 0], [1, 0, 128], [0, -1, 64], [0, 1, 192]].find(([dx, dy]) => /[^#%XD]/.test(maps[lev - 1][y + dy]?.[x + dx] ?? "#"));
            at(b, x + 0.5 + dx, y + 0.5 + dy, a); b.keyDownRaw(N.K.up); run(1); b.keyUpRaw(N.K.up);
            b.keyDownRaw(N.K.space); run(0.3); b.keyUpRaw(N.K.space); run(0.3);
            ok(get(b, "level") === lev, `level ${lev + 1} reached`);
        }
        let imps = 0;
        for (let o = 0; o < 12; o++) if (get(b, "otype", o) === 1) { imps++; set(b, L.otype + o, 0); }
        ok(imps === 12 && get(b, "left") === 12, `level ${lev + 1} has all its imps`, `${imps}`);
        const missed = []; let n = 0;
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
            const c = maps[lev][y][x]; if (c !== "H" && c !== "A") continue;
            n++; set(b, L.hp, 50); set(b, L.ammo, 95); at(b, x + 0.5, y + 0.5, 0); run(0.25);
            if (c === "H" ? get(b, "hp") !== 75 : get(b, "ammo") !== 99) missed.push(`${c}@${x},${y}`);
        }
        ok(!missed.length, `level ${lev + 1}: all ${n} boxes can be picked up`, missed.join(" "));
    }
}
if (which === "map") {
    // only walls that have been in view may show on the map
    const b = await N.makeBeeb({ disc }), run = (s) => N.runAll([b], N.seconds(s)); await N.startGame([b], "1");
    const tiles = () => [...Array(1024)].map((_, i) => N.peek(b, L.map + i)), seen = (t) => t.filter((v) => v & 128).length;
    const t0 = tiles();
    ok(seen(t0) > 5 && seen(t0) < 60, "at first only the first room is known", `${seen(t0)} walls`);
    ok(t0.every((v, i) => !(v & 128) || (i % 32 <= 6 && i >> 5 <= 6)), "and nothing beyond it");
    // the panel is black where the map is blank: look at its bottom left corner, in the buffer on show
    const panel = () => { const buf = 0x4400 + 0x6200 - get(b, "back") * 256; for (let i = 0; i < 64; i++) if (N.peek(b, buf + 11 * 512 + 144 + i)) return false; return true; };
    ok(!panel(), "no map until asked");
    b.keyDownRaw([5, 6]); run(0.4); ok(!panel(), "M does nothing now"); b.keyUpRaw([5, 6]);
    b.keyDownRaw(N.K.shift); run(0.4); ok(panel(), "SHIFT shows it");
    const shots = get(b, "ammo"), x0 = N.peek16(b, 0);
    b.keyDownRaw(N.K.up); b.keyDownRaw(N.K.space); run(0.5); b.keyUpRaw(N.K.up); b.keyUpRaw(N.K.space);
    ok(panel() && get(b, "ammo") < shots && N.peek16(b, 0) !== x0, "and we can walk and fire with it held");
    if (process.argv[3]) await N.shot(b, process.argv[3] + "0.png");
    b.keyDownRaw(N.K.right); run(3.2); b.keyUpRaw(N.K.right); b.keyUpRaw(N.K.shift); run(0.4);
    const t1 = tiles();
    ok(seen(t1) >= seen(t0) && t1.every((v) => v === 0 || (v & 127) <= 4 && (v & 127) > 0), "drawing the map leaves no marks on it", `${seen(t1)} walls`);
    for (const [x, y] of [[8, 3], [17, 2], [25, 3], [17, 9], [25, 10], [15, 17], [21, 19], [28, 21]]) for (let a = 0; a < 256; a += 48) {
        at(b, x + 0.5, y + 0.5, a); set(b, L.hp, 100); run(0.12);
    }
    const t2 = tiles();
    ok(seen(t2) > seen(t1) * 2, "exploring adds to it", `${seen(t2)} walls`);
    b.keyDownRaw(N.K.shift); run(0.4);
    if (process.argv[3]) await N.shot(b, process.argv[3] + "1.png");
    let flips = 0, last = 0; for (let i = 0; i < 500; i++) { N.runAll([b], 4000, 500); const v = get(b, "back"); if (v !== last) flips++, last = v; }
    console.log(`map:      ${flips} pictures/s with the map up`);
    b.keyUpRaw(N.K.shift); run(0.5);
    if (process.argv[3]) await N.shot(b, process.argv[3] + "2.png");
    set(b, L.pdead, 255); set(b, L.deadt, 0); b.keyDownRaw(N.K.space); run(0.4); b.keyUpRaw(N.K.space);
    ok(seen(tiles()) < 60, "a restarted level is unexplored again");
}
if (which === "results") {
    const b = await N.makeBeeb({ disc }), run = (s) => N.runAll([b], N.seconds(s)); await N.startGame([b], "1");
    const maps = readFileSync(N.root + "assets/levels.txt", "utf8").split(/^= .*\n/m).slice(1).map((m) => m.split("\n"));
    const pics = process.argv[3], tap = () => { b.keyDownRaw(N.K.space); run(0.3); b.keyUpRaw(N.K.space); run(0.5); };
    const screen = () => { let h = 0; for (let a = 0x4400; a < 0x8000; a++) h = (h * 31 + N.peek(b, a)) | 0; return h; };
    // the clock, against the emulated machine's own
    const time = () => N.peek(b, L.mins) * 60 + get(b, "secs"), t0 = time(); run(20);
    ok(Math.abs(time() - t0 - 20) <= 1, "20 seconds take 20 seconds", `${time() - t0}`);
    set(b, L.mins, 2); set(b, L.secs, 58); run(4);
    ok(get(b, "mins") === 3 && get(b, "secs") <= 3, "the minute follows 59 seconds", `${get(b, "mins")}:${get(b, "secs")}`);
    set(b, L.pdead, 255); set(b, L.deadt, 0); tap();
    ok(time() <= 1, "dying starts the clock again");
    // a real kill and real wounds; health lost must equal the damage counted
    at(b, 7, 2.5, 0); run(0.3); b.keyDownRaw(N.K.space); run(2.5); b.keyUpRaw(N.K.space);
    ok(get(b, "kills") === 1 && get(b, "left") === 11, "a kill moves one imp from left to killed");
    set(b, L.hp, 100); set(b, L.damage, 0);
    let o = 0; while (get(b, "otype", o) !== 1) o++;            // bring a living imp into the room
    set(b, L.oxl + o, 128); set(b, L.oxh + o, 9); set(b, L.oyl + o, 128); set(b, L.oyh + o, 2);
    b.keyDownRaw(N.K.space); run(0.2); b.keyUpRaw(N.K.space);   // and wake it
    for (let i = 0; i < 60 && get(b, "damage") < 10; i++) run(0.5);
    ok(get(b, "damage") > 0 && get(b, "damage") === 100 - get(b, "hp"), "damage counted equals health lost", `${get(b, "damage")}`);
    for (let lev = 0; lev < 3; lev++) {
        for (let o = 0; o < 12; o++) set(b, L.otype + o, 0);
        const y = maps[lev].findIndex((r) => r.includes("X")), x = maps[lev][y].indexOf("X");
        const [dx, dy, a] = [[-1, 0, 0], [1, 0, 128], [0, -1, 64], [0, 1, 192]].find(([dx, dy]) => /[^#%XD]/.test(maps[lev][y + dy]?.[x + dx] ?? "#"));
        if (!lev) { set(b, L.mins, 12); set(b, L.secs, 34); }
        // fire is held down on arrival: that must not skip the results
        at(b, x + 0.5 + dx, y + 0.5 + dy, a); b.keyDownRaw(N.K.space); b.keyDownRaw(N.K.up); run(1.5); b.keyUpRaw(N.K.up);
        const want = [get(b, "kills"), get(b, "left"), get(b, "damage"), get(b, "secs"), get(b, "mins")], now = () => ["kills", "left", "damage", "secs", "mins"].map((l) => get(b, l));
        const h = screen(); run(1);
        ok(get(b, "level") === lev && screen() === h, `level ${lev + 1}: results wait while fire is held`);
        b.keyUpRaw(N.K.space); run(lev ? 1 : 12);
        ok(get(b, "level") === lev && screen() === h, `level ${lev + 1}: and until it is pressed again`, `killed/left/damage/secs/mins ${want}`);
        ok(`${want}` === `${now()}`, `level ${lev + 1}: figures are as they were at the exit`);
        if (pics) await N.shot(b, `${pics}${lev}.png`);
        const hp = get(b, "hp"); tap();
        ok(get(b, "level") === (lev + 1) % 3 && get(b, "kills") === 0 && get(b, "left") === 12 && time() <= 1, `level ${lev + 1}: then the next level starts afresh`, `health ${hp} to ${get(b, "hp")}, damage ${get(b, "damage")}`);
        if (pics && !lev) { run(3); await N.shot(b, pics + "3.png"); }
    }
    ok(get(b, "rage") === 8, "after all three levels the imps hit harder", `${get(b, "rage")}`);
    ok(get(b, "round") === 2, "and it is round 2");
    // the numbering at its longest, then a death in the middle of a later round
    set(b, L.round, 12); set(b, L.level, 1);
    { const y = maps[0].findIndex((r) => r.includes("X")), x = maps[0][y].indexOf("X"); at(b, x - 0.5, y + 0.5, 0); }
    b.keyDownRaw(N.K.up); run(1.5); b.keyUpRaw(N.K.up); if (pics) await N.shot(b, pics + "4.png"); tap();
    ok(get(b, "round") === 12 && get(b, "level") === 2, "12-2 leads to 12-3");
    set(b, L.ammo, 3); set(b, L.hp, 0); set(b, L.pdead, 255); set(b, L.deadt, 0); tap();
    ok(get(b, "round") === 1 && get(b, "level") === 0 && get(b, "rage") === 4, "dying goes back to 1-1 and calms the imps");
    ok(get(b, "hp") === 100 && get(b, "ammo") >= 39 && get(b, "left") === 12 && get(b, "pdead") === 0, "with everything as in a new game");
    ok([...Array(1024)].every((_, i) => { const c = maps[0][i >> 5][i & 31], t = N.peek(b, L.map + i) & 7; return (c === "#" || c === "%") === (t === 1 || t === 2); }), "on the first level's map");
    b.keyDownRaw(N.K.escape); run(0.3); b.keyUpRaw(N.K.escape); run(3); b.drainOutput();
    await N.typeOn([b], b, "PRINT 6*7"); run(1);
    ok(/42/.test(b.drainOutput().screenText || ""), "Escape leaves a working machine");
}
if (which === "rage") {
    const b = await N.makeBeeb({ disc }), run = (s) => N.runAll([b], N.seconds(s)); await N.startGame([b], "1");
    ok(get(b, "rage") === 4, "a new game starts at the gentlest");
    // the sizes of real hits from an imp across the room, the first time round and later
    for (const rage of [4, 8, 36]) {
        set(b, L.rage, rage); at(b, 7, 2.5, 128);
        let lo = 999, hi = 0, n = 0;
        for (let i = 0; i < 1600 && n < 25; i++) {
            set(b, L.otype, 1); set(b, L.oxl, 128); set(b, L.oxh, 9); set(b, L.oyl, 128); set(b, L.oyh, 2);
            if (get(b, "ostate") === 0) set(b, L.ostate, 1);
            set(b, L.hp, 100); set(b, L.damage, 0); if (get(b, "otime") > 25) set(b, L.otime, 1);
            run(0.1); const d = 100 - get(b, "hp"); if (d) { n++; lo = Math.min(lo, d); hi = Math.max(hi, d); }
        }
        ok(n === 25 && lo > rage && hi <= rage + 8, `hits cost ${rage + 1} to ${rage + 8}`, `saw ${lo} to ${hi} in ${n}`);
    }
    // go round from the last level again and again: it must climb by 4 and stop at 36
    const seen = []; set(b, L.rage, 4); for (let o = 0; o < 12; o++) set(b, L.otype + o, 0);
    const rows = readFileSync(N.root + "assets/levels.txt", "utf8").split(/^= .*\n/m).slice(1)[0].split("\n"), y = rows.findIndex((r) => r.includes("X")), x = rows[y].indexOf("X");
    for (let i = 0; i < 10; i++) {
        set(b, L.level, 2); at(b, x - 0.5, y + 0.5, 0);     // still level 1's map, but counted as the last
        b.keyDownRaw(N.K.up); run(1); b.keyUpRaw(N.K.up); b.keyDownRaw(N.K.space); run(0.3); b.keyUpRaw(N.K.space); run(0.3);
        seen.push(get(b, "rage"));
    }
    ok(`${seen}` === "8,12,16,20,24,28,32,36,36,36", "4 more each time round, up to a limit", `${seen}`);
}
if (which === "sound") {
    // cause each sound in play, and follow what its channel of the sound chip is told
    const b = await N.makeBeeb({ disc }), run = (s) => N.runAll([b], N.seconds(s)); await N.startGame([b], "1");
    const chip = b.processor.soundChip, poke = chip.poke.bind(chip), per = [0, 0, 0], vol = [15, 15, 15]; let latch = 0;
    chip.poke = (v) => {
        const c = latch >> 1;
        if (v & 128) {
            latch = (v >> 4) & 7; const c = latch >> 1;
            if (c < 3) { if (latch & 1) vol[c] = v & 15; else per[c] = (per[c] & ~15) | (v & 15); }
        } else if (c < 3 && !(latch & 1)) per[c] = (per[c] & 15) | ((v & 63) << 4);
        return poke(v);
    };
    const clips = {};
    const listen = (name, channel, s, until = () => true) => {      // SOUND channel 3 is the chip's first
        const c = 3 - channel, clip = []; let on = false;
        for (let i = 0; i < s * 1000; i++) {
            N.runAll([b], 2000); on ||= until();
            if (on) clip.push([Math.round(125000 / (per[c] || 1024)), 15 - vol[c]]);
        }
        clips[name] = clip; return clip.filter((x) => x[1]).map((x) => x[0]);
    };
    const span = (h) => `${Math.min(...h)} to ${Math.max(...h)} Hz for ${(h.length / 1000).toFixed(1)}s`;
    const within = (h, lo, hi) => h.length > 100 && Math.min(...h) >= lo && Math.max(...h) <= hi;
    for (let o = 0; o < 12; o++) set(b, L.otype + o, 0);
    const doors = [...Array(get(b, "ndoors"))].map((_, i) => [N.peek(b, L.doorx + i), N.peek(b, L.doory + i)]);
    const box = [...Array(16)].map((_, i) => 12 + i).filter((o) => get(b, "otype", o) === 5);
    const door = ([x, y]) => { at(b, x - 0.5, y + 0.5, 0); return listen("door", 3, 1.8); };
    const pick = (o) => { set(b, L.ammo, 20); at(b, get(b, "oxh", o) + 0.5, get(b, "oyh", o) + 0.5, 0); return listen("pickup", 3, 0.8); };
    const d1 = door(doors[0]), p1 = pick(box[0]), d2 = door(doors[1]), p2 = pick(box[1]);
    ok(within(d1, 100, 200), "a door is a low sound", span(d1)); ok(within(p1, 400, 2100), "a pickup is a high one", span(p1));
    ok(within(d2, 100, 200) && within(p2, 400, 2100), "and each still is after the other", `${span(d2)}; ${span(p2)}`);
    // an imp across the room: hit it, kill it, then let another hurt and kill us
    const imp = (hp, state) => { set(b, L.otype, 1); set(b, L.oxl, 128); set(b, L.oxh, 9); set(b, L.oyl, 128); set(b, L.oyh, 2); set(b, L.ohp, hp); set(b, L.ostate, state); set(b, L.otime, state === 2 ? 1 : 200); };
    const fire = () => { b.keyDownRaw(N.K.space); run(0.12); b.keyUpRaw(N.K.space); };
    at(b, 7, 2.5, 0); imp(200, 0); run(0.5); fire(); const hit = listen("imp hit", 2, 1.2);
    imp(1, 0); run(0.3); fire(); const kill = listen("imp killed", 2, 2);
    const wound = (hp, name, s) => {
        set(b, L.hp, hp); set(b, L.pdead, 0); const n = get(b, "damage");
        for (let i = 0; i < 400 && get(b, "damage") === n; i++) { if (i % 10 === 0) imp(200, 2); N.runAll([b], 20000); }
        set(b, L.otype, 0); return listen(name, 1, s);
    };
    at(b, 7, 2.5, 128); const hurt = wound(100, "hurt", 1.2), die = wound(1, "death", 2.8);
    for (const [name, h] of Object.entries({ "imp hit": hit, "imp killed": kill, "being hurt": hurt, "dying": die }))
        ok(within(h, 100, 600), `${name}: no squeal`, span(h));
    if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(clips));
}
if (which === "tune") {
    // the title tune, bar by bar, against the score written out here in semitones above the root
    const roots = [0, 0, -4, -2, 0, 0, 3, -2], riff = [0, 0, null, 0, 3, null, 0, null, 0, 0, null, 5, 6, 5, 3, null];
    const tune = [24, , , 22, , , 19, , 22, , , 19, , , 17, , 19, , , 17, , , 15, , 17, , 15, , 12, , , ,];
    for (const model of ["B-DFS1.2", "Master"]) {
        const b = await N.makeBeeb({ model, disc }), run = (s) => N.runAll([b], N.seconds(s)), chip = b.processor.soundChip; await N.startGame([b], null);
        const near = (c, semis) => { const { tone, attenuation } = chip.inspect(); return attenuation[c] < 15 && Math.abs(125000 / tone[c] / (164.8 * 2 ** (semis / 12)) - 1) < 0.02; };
        const L2 = Object.fromEntries(["bar", "step"].map((l) => [l, L[l]]));
        let right = 0, notes = 0, wrong = [], steps = 0, prev = -1, t = 0, first = 0, last = 0;
        for (; t < 53 * 100; t++) {
            N.runAll([b], 20000, 2000); const s = (N.peek(b, L2.step) + 15) & 15, bar = (N.peek(b, L2.bar) - (s === 15 ? 1 : 0)) & 31;
            if (s === prev) continue; prev = s; steps++; first ||= t; last = t; if (steps === 1) continue;
            N.runAll([b], 60000, 2000); t += 3;             // let the note begin
            const root = roots[bar & 7];
            if (bar >= 4 && riff[s] !== null) { notes++; near(2, root + riff[s]) ? right++ : wrong.push(`bass ${bar}:${s}`); }
            const m = tune[(bar & 1) * 16 + s]; if ((bar >= 16 && bar < 24 || bar >= 28) && m) { notes++; near(0, root + m) ? right++ : wrong.push(`tune ${bar}:${s}`); }
        }
        ok(notes > 350 && right === notes, `${model}: every note of 32 bars is right`, `${right} of ${notes} ${wrong.slice(0, 6)}`);
        const beat = (last - first) / (steps - 1) / 100; ok(Math.abs(beat - 0.1) < 0.002, `${model}: and in time`, `${beat.toFixed(4)}s a step`);
        // a quick tap must start the game and silence the tune
        b.keyDown("Digit1"); run(0.06); b.keyUp("Digit1"); run(0.5);
        const quiet = () => chip.inspect().attenuation.every((a) => a === 15); let hush = quiet(); for (let i = 0; i < 40; i++) { run(0.05); hush &&= quiet(); }
        ok(hush && get(b, "hp") === 100 && get(b, "left") === 12, `${model}: a tap of 1 starts the game in silence`);
    }
}
if (which === "low") {
    // As on a Beeb with an Econet interface but no disc: pretend the NFS was
    // given &1200-&13FF as its workspace, and see that the game moves it.
    const bus = new N.Bus(), list = [];
    for (const station of [7, 8]) list.push(await N.makeBeeb({ station, bus, disc }));
    const run = (s) => N.runAll(list, N.seconds(s));
    await N.startGame(list, null);
    for (const b of list) {
        for (let i = 0; i < 512; i++) set(b, 0x1200 + i, N.peek(b, 0x1900 + i)), set(b, 0x1900 + i, 0xAA);
        set(b, 0x9d, 0x12); set(b, 0x9f, 0x13); set(b, 0xdfe, 0x12);
    }
    for (const b of list) { b.keyDown("KeyC"); run(0.1); b.keyUp("KeyC"); }
    run(2);
    ok(list.every((b) => get(b, "otype", 0) === 3) && N.peek(list[0], 0x9d) === 0x19, "deathmatch works when the NFS workspace is below &1900");
}
if (which === "master") {
    const bus = new N.Bus(), list = [await N.makeBeeb({ model: "Master", station: 20, bus, disc }), await N.makeBeeb({ station: 21, bus, disc })];
    await list[0].boot(); await list[1].boot();
    await N.typeOn(list, list[0], "*DISC"); 
    for (const b of list) await N.typeOn(list, b, "*RUN BEEBOOM");
    N.runAll(list, N.seconds(6));
    for (const b of list) { b.keyDown("KeyC"); N.runAll(list, N.seconds(0.1)); b.keyUp("KeyC"); }
    N.runAll(list, N.seconds(2));
    if (process.argv[3]) await N.shot(list[0], process.argv[3]);
    ok(list.every((b) => get(b, "otype", 0) === 3), "a Master 128 and a Model B play each other");
}
process.exit(failed ? 1 : 0);
