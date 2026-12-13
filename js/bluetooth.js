import { SERVICE_UUID, UUID_S, UUID_N, UUID_W, SALT, MSG_DONE } from './constants.js';
import { log, showToast, MD5, clamp } from './utils.js';
import { handleDone, handleBall, stopRun, isRunActive } from './runner.js';
import { startSession } from './state.js'; // <--- ADDED IMPORT

export const bleState = {
    isConnected: false,
    device: null,
    writeChar: null,
    handshakeState: "disconnected",
    connecting: false        // true from the tap on "Connect" until the robot is ready (or it failed)
};

const HANDSHAKE_TIMEOUT_MS = 10000;
let handshakeTimer = null;
let failReason = null;       // shown instead of "Disconnected" when a connection attempt fails

function setConnecting(on) {
    bleState.connecting = on;
    if (!on) { clearTimeout(handshakeTimer); handshakeTimer = null; }
    document.dispatchEvent(new CustomEvent('connection-changed'));
}

let writeLock = Promise.resolve();

// Human readable list of a characteristic's properties (for the debug log)
function describeProps(c) {
    const names = ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'];
    return names.filter(n => c.properties && c.properties[n]).join(',') || 'none';
}

export async function connectDevice() {
    if (bleState.connecting || bleState.isConnected) return;   // a second tap must not start a second search
    if (!navigator.bluetooth) {
        showToast("Bluetooth is not available in this browser (on iPhone use Bluefy)");
        return;
    }
    setConnecting(true);
    try {
        log("Scanning...");
        const device = await navigator.bluetooth.requestDevice({
            filters: [{ services: [SERVICE_UUID] }],
            optionalServices: [UUID_S]
        });

        bleState.device = device;
        device.addEventListener('gattserverdisconnected', onDisconnect);
        log("Device selected");

        const server = await device.gatt.connect();
        log("GATT connected");
        const service = await server.getPrimaryService(UUID_S);
        log("Service found");

        const notifyChar = await service.getCharacteristic(UUID_N);
        log("Notify char: " + describeProps(notifyChar));
        // Listener first, then subscribe: some iOS browsers otherwise miss early notifications
        notifyChar.addEventListener('characteristicvaluechanged', onNotify);
        await notifyChar.startNotifications();
        log("Notifications on");

        bleState.writeChar = await service.getCharacteristic(UUID_W);
        log("Write char: " + describeProps(bleState.writeChar));

        // Give iOS a moment to finish subscribing before the handshake starts
        await new Promise(r => setTimeout(r, 300));
        bleState.handshakeState = "handshake";
        sendPacket([0x07,0,0,0]);
        log("Handshake started");

        // The robot must finish the handshake in time, otherwise give up instead of waiting forever
        handshakeTimer = setTimeout(() => {
            if (bleState.isConnected) return;
            log("Handshake timeout");
            failReason = "The robot did not answer - please try again";
            if (bleState.device && bleState.device.gatt.connected) bleState.device.gatt.disconnect();
            else { showToast(failReason); failReason = null; resetState(); setConnecting(false); }
        }, HANDSHAKE_TIMEOUT_MS);
    } catch(e) {
        log("Connect Error: " + e.message);
        // Closing the device chooser is not an error worth a message
        if (e.name !== 'NotFoundError') showToast("Connection failed: " + e.message);
        if (bleState.device && bleState.device.gatt.connected) {
            failReason = "Connection failed";
            bleState.device.gatt.disconnect();
        } else {
            resetState();
            setConnecting(false);
        }
    }
}

function resetState() {
    bleState.isConnected = false;
    bleState.device = null;
    bleState.writeChar = null;
    bleState.handshakeState = "disconnected";
}

export function disconnectDevice() {
    if (bleState.device && bleState.device.gatt.connected) {
        bleState.device.gatt.disconnect();
    }
}

function onDisconnect() {
    resetState();
    bleState.connecting = false;
    clearTimeout(handshakeTimer); handshakeTimer = null;

    log("Disconnected");
    showToast(failReason || "Disconnected");
    failReason = null;
    // A countdown or drill cannot continue without the robot: don't leave the overlay hanging
    if (isRunActive()) stopRun();
    document.dispatchEvent(new CustomEvent('connection-changed'));
}

export function sendPacket(data) {
    if(!bleState.writeChar) return Promise.reject("No Write Char");
    const arr = new Uint8Array(data);
    writeLock = writeLock.then(() => {
        const char = bleState.writeChar;
        let via, p;
        if (char.properties.write && char.writeValueWithResponse) {
            via = "withResponse"; p = char.writeValueWithResponse(arr);
        } else if (char.properties.writeWithoutResponse && char.writeValueWithoutResponse) {
            via = "withoutResponse"; p = char.writeValueWithoutResponse(arr);
        } else {
            via = "writeValue"; p = char.writeValue(arr);
        }
        if (bleState.handshakeState !== "ready") log(`TX ${arr.length}B ${via}`);
        return p.catch(e => log("TX Error: " + e));
    });
    return writeLock;
}

function onNotify(e) {
    // Use only the bytes the DataView really covers (its buffer can be larger on some browsers)
    const dv = e.target.value;
    const buf = dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength);
    const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2,'0')).join('');
    if (bleState.handshakeState !== "ready") log(`RX ${dv.byteLength}B (${bleState.handshakeState}) ${hex.slice(0, 12)}`);

    // Handshake Sequence
    if(bleState.handshakeState === "handshake") {
        const td = new TextDecoder();
        const str = td.decode(buf);
        if(str.length > 18) {
            const serial = str.slice(6,18);
            const code = str.slice(18);
            let hashme = serial;
            for(let i=0; i<serial.length; i++) hashme += SALT[serial.charCodeAt(i)%0x24];
            hashme += code;
            const hash = MD5(hashme);
            const resp = new Uint8Array(3+hash.length);
            resp.set([0x08,0x20,0,0]);
            resp.set(new TextEncoder().encode(hash),3);
            sendPacket(resp);
            bleState.handshakeState = "auth_1";
        }
    } 
    else if(bleState.handshakeState === "auth_1") { sendPacket([1,0,0]); bleState.handshakeState = "auth_2"; }
    else if(bleState.handshakeState === "auth_2") { sendPacket([2,0,0]); bleState.handshakeState = "auth_3"; }
    else if(bleState.handshakeState === "auth_3") {
        sendPacket([0x80,1,0,0]);
        bleState.handshakeState = "ready";
        bleState.isConnected = true;
        bleState.connecting = false;
        clearTimeout(handshakeTimer); handshakeTimer = null;
        startSession(); // <--- ADDED: Capture stats snapshot on connect
        log("Ready");
        showToast("Connected");
        document.dispatchEvent(new CustomEvent('connection-changed'));
    }

    // Ball report after every ball: 00 05 07 00 | seconds | repetition | balls | position
    const by = new Uint8Array(buf);
    if (by.length >= 11 && by[0] === 0 && by[1] === 5 && by[2] === 7 && by[3] === 0) {
        handleBall({ combo: by[6] | (by[7] << 8), count: by[8] | (by[9] << 8), pos: by[10] });
    }

    // Drill execution callback
    // Byte-aligned match only (an even position in the hex text), not across two bytes
    if (new RegExp('^(?:..)*?' + MSG_DONE).test(hex)) {
        handleDone();
    }
}

// Data Packing Helper
export function packBall(us, ls, bh, dp, freq, reps) {
    const b = new ArrayBuffer(24), v = new DataView(b);
    us = clamp(us, 400, 7500); ls = clamp(ls, 400, 7500);
    const bh_f = (clamp(bh,-50,100)+50)/150*50-20;
    const dp_f = (clamp(dp,-10,10)+10)/20*44-22;
    const fr_f = (clamp(freq,0,100)/100)+0.5;
    
    v.setUint32(0, us, true); 
    v.setUint32(4, ls, true);
    v.setFloat32(8, bh_f, true); 
    v.setFloat32(12, dp_f, true);
    v.setFloat32(16, fr_f, true); 
    v.setUint32(20, reps, true);
    return new Uint8Array(b);
}