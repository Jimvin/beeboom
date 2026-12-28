// Several emulated BBC Micros on one virtual Econet cable.
//
// jsbeeb emulates the 6854 ADLC, but the far end of its cable is always a
// built-in file server.  BusEconet replaces that far end with a shared bus:
// each complete frame that a station's ADLC transmits is handed to the ADLC
// of every other station, just as on the real wire.  Everything above that
// (scouts, acknowledgements, broadcasts) is done by Acorn's own NFS ROM.
import { MachineSession } from "jsbeeb/machine-session";
import { Econet, EconetPacket } from "jsbeeb/src/econet.js";

export class Bus {
    constructor() {
        this.stations = [];
        this.frames = 0;
        this.collisions = 0;
        this.log = null;          // set to an array to record frames
        this.loss = 0;            // fraction of deliveries to lose, 0..1
        this.lost = 0;
    }
    deliver(bytes, from) {
        this.frames++;
        if (this.log) this.log.push({ from: from.stationId, bytes });
        for (const s of this.stations) {
            if (s === from || s.unplugged || from.unplugged) continue;
            if (s.beebRx.bytesInBuffer) { this.collisions++; continue; }
            if (this.loss && Math.random() < this.loss) { this.lost++; continue; }
            s.beebRx = new EconetPacket(...bytes);
        }
    }
}

export class BusEconet extends Econet {
    constructor(stationId, bus) {
        super(stationId, 2000000);
        this.bus = bus;
        bus.stations.push(this);
    }
    transmit() {
        const a = this.ADLC;
        if (a.control1 & 128 || !a.txfptr) return;
        const last = !!(a.txftl & this.powers[a.txfptr - 1]);
        this.beebTx.buffer[this.beebTx.pointer++] = a.txfifo[--a.txfptr];
        if (last) {
            this.bus.deliver([...this.beebTx.buffer.subarray(0, this.beebTx.pointer)], this);
            this.beebTx.pointer = this.beebTx.bytesInBuffer = 0;
        }
    }
}

const quiet = (f) => {
    const l = console.log; console.log = () => {};
    try { return f(); } finally { console.log = l; }
};

export async function makeBeeb({ model = "B-DFS1.2", station, bus, disc }) {
    const s = new MachineSession(model, bus ? { econet: true, stationId: station } : {});
    if (bus) {
        // swap the ADLC's far end before the machine is powered on
        const cpu = s.processor;
        cpu.econet = new BusEconet(station, bus);
    }
    const l = console.log; console.log = () => {};
    try { await s.initialise(); } finally { console.log = l; }
    if (disc) s.loadDisc(disc);
    s.station = station;
    return s;
}

/** Run every machine in lockstep; `cycles` per machine, 2,000,000 a second. */
export function runAll(beebs, cycles, slice = 256) {
    quiet(() => {
        for (let done = 0; done < cycles; done += slice)
            for (const b of beebs) b.processor.execute(slice);
    });
}
export const seconds = (n) => Math.round(n * 2000000);

/** Type a line at one machine while every machine keeps running. */
export async function typeOn(beebs, b, text) {
    const others = beebs.filter((x) => x !== b);
    const p = b.type(text);
    const start = b.cycles;
    await p;
    runAll(others, b.cycles - start);
    runAll(beebs, seconds(0.5));
}
export const peek = (b, a) => b.processor.peekmem ? b.processor.peekmem(a) : b.processor.readmem(a);
export const peek16 = (b, a) => peek(b, a) | (peek(b, a + 1) << 8);

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
export const root = fileURLToPath(new URL("..", import.meta.url));
/** Symbols from the last build, upper and lower case as in the source. */
export function labels() {
    const t = readFileSync(root + "build/labels.txt", "utf8");
    const all = Object.fromEntries([...t.matchAll(/'\.?([^']+)':\s*(\d+)/g)].map((m) => [m[1], +m[2]]));
    // BeebAsm does not list constants, so take the plain addresses from defs
    const d = readFileSync(root + "src/defs.6502", "utf8");
    for (const m of d.matchAll(/\b(\w+) *= *&([0-9A-F]{4})\b/g)) all[m[1]] = parseInt(m[2], 16);
    for (const m of d.matchAll(/\b(\w+) *= *fartab\+(\d+)/g)) all[m[1]] = all.fartab + +m[2];
    return all;
}
export async function shot(b, file) {
    writeFileSync(file, await b.screenshotActive({ scale: 1 }));
}
export const K = { left: [9, 1], right: [9, 7], up: [9, 3], down: [9, 2], space: [2, 6], tab: [0, 6], escape: [0, 7], shift: [0, 0] };
/** Boot BeeBooM from disc and choose `key` on its menu. */
export async function startGame(beebs, key) {
    for (const b of beebs) await b.boot();
    for (const b of beebs) await typeOn(beebs, b, "*RUN BEEBOOM");
    runAll(beebs, seconds(6));
    if (!key) return;
    for (const b of beebs) { b.keyDown(key === "1" ? "Digit1" : "Key" + key); runAll(beebs, seconds(0.1)); b.keyUp(key === "1" ? "Digit1" : "Key" + key); }
    runAll(beebs, seconds(1));
}
