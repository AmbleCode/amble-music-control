/**
 * The browser features the panel uses: files, storage, keyboard and pointer events, Web MIDI and
 * Web Bluetooth. They exist in Amble's desktop and web apps; in the phone apps `isWeb` is false
 * and the controls that need them are not offered.
 */
import { useEffect, useState } from "react";
import { Platform } from "react-native";

// The project builds without the DOM lib.
type Dom = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const g = globalThis as Dom;

export const isWeb = Platform.OS === "web" && typeof g.document !== "undefined";
export const isTouch = !isWeb || ((g.navigator?.maxTouchPoints ?? 0) > 0 && !!g.matchMedia?.("(pointer: coarse)").matches);

/** Modifier keys as of the last keyboard or pointer event. */
export const modifiers = { shift: false, alt: false, mod: false };
if (isWeb) {
  const read = (e: Dom) => { modifiers.shift = e.shiftKey; modifiers.alt = e.altKey; modifiers.mod = e.ctrlKey || e.metaKey; };
  for (const name of ["keydown", "keyup", "pointerdown", "pointermove"]) g.document.addEventListener(name, read, true);
}

/** Attaches a DOM listener to the element behind a React Native view. Returns the view's ref. */
export function useDomEvent(name: string, handler: (event: Dom, element: Dom) => void): (node: unknown) => void {
  const [node, setNode] = useState<Dom>(null);
  useEffect(() => {
    if (!isWeb || !node?.addEventListener) return;
    const listener = (e: Dom) => handler(e, node);
    node.addEventListener(name, listener, { passive: false });
    return () => node.removeEventListener(name, listener);
  }, [node, name, handler]);
  return setNode;
}

/** A pointer event's position inside an element. */
export function localPoint(event: Dom, element: Dom): { x: number; y: number } {
  const box = element.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
}

export function mergeRefs(...refs: ((node: unknown) => void)[]) {
  return (node: unknown) => { for (const ref of refs) ref(node); };
}

export function readStored<T extends object>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(g.localStorage?.getItem(key) ?? "null");
    return value && typeof value === "object" ? { ...fallback, ...value } : fallback;
  } catch {
    return fallback;
  }
}
export function writeStored(key: string, value: unknown): void {
  try { g.localStorage?.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

export function language(): string {
  return g.navigator?.language ?? "en";
}

export interface PickedFile { name: string; data: ArrayBuffer; handle: Dom | null }

/** Asks for one file. Keeps a handle where the browser allows saving back to it. */
export async function pickFile(extensions: string[]): Promise<PickedFile | null> {
  if (!isWeb) return null;
  if (g.showOpenFilePicker) {
    try {
      const [handle] = await g.showOpenFilePicker({ types: [{ accept: { "application/octet-stream": extensions } }] });
      const file = await handle.getFile();
      return { name: file.name, data: await file.arrayBuffer(), handle };
    } catch (error) {
      if ((error as Error).name === "AbortError") return null;
      // Sandboxed frames refuse the picker; fall back to a file input.
    }
  }
  return new Promise((resolve) => {
    const input = g.document.createElement("input");
    input.type = "file";
    input.accept = extensions.join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, data: await file.arrayBuffer(), handle: null } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function download(fileName: string, data: Uint8Array, type: string): void {
  if (!isWeb) return;
  const url = g.URL.createObjectURL(new g.Blob([data], { type }));
  const anchor = g.document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => g.URL.revokeObjectURL(url), 10_000);
}

export const canPickSaveFile = () => isWeb && !!g.showSaveFilePicker;

/** Writes to a file the user chose, asking when there is no handle yet. Null when cancelled or unsupported. */
export async function saveFile(handle: Dom | null, fileName: string, data: Uint8Array): Promise<Dom | null> {
  try {
    const target = handle ?? (await g.showSaveFilePicker({ suggestedName: fileName, types: [{ accept: { "audio/midi": [".mid", ".midi"] } }] }));
    const stream = await target.createWritable();
    await stream.write(data);
    await stream.close();
    return target;
  } catch (error) {
    if ((error as Error).name === "AbortError") return null;
    download(fileName, data, "audio/midi");
    return null;
  }
}

// ---------------------------------------------------------------- stored SoundFont

function database(): Promise<Dom> {
  return new Promise((resolve, reject) => {
    const open = g.indexedDB.open("amble-music-control", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("soundfonts");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function transaction<T>(mode: "readonly" | "readwrite", run: (store: Dom) => Dom): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("soundfonts", mode);
    const request = run(tx.objectStore("soundfonts"));
    tx.oncomplete = () => resolve(request.result as T);
    tx.onerror = () => reject(tx.error);
  });
}
export const soundFontStore = {
  names: () => (isWeb && g.indexedDB ? transaction<string[]>("readonly", (s) => s.getAllKeys()) : Promise.resolve([])),
  get: (name: string) => transaction<ArrayBuffer | undefined>("readonly", (s) => s.get(name)),
  put: (name: string, data: ArrayBuffer) => transaction("readwrite", (s) => s.put(data, name)),
  remove: (name: string) => transaction("readwrite", (s) => s.delete(name)),
};

// ---------------------------------------------------------------- MIDI devices

export interface MidiDevice { id: string; name: string }
export interface MidiHub {
  inputs: MidiDevice[];
  outputs: MidiDevice[];
  onMessage(listener: (deviceId: string, bytes: number[]) => void): () => void;
  onChange(listener: () => void): () => void;
  send(deviceId: string, bytes: number[], delayMs: number): void;
  connectBluetooth(): Promise<void>;
  canBluetooth: boolean;
}

const BLE_SERVICE = "03b80e5a-ede8-4b33-a751-6ce34ec4c700";
const BLE_CHARACTERISTIC = "7772e5db-3868-4112-a1a9-f2669d106bf3";

/** The MIDI messages inside one Bluetooth LE MIDI packet (header, then timestamped messages). */
export function parseBlePacket(packet: ArrayLike<number>): number[][] {
  const messages: number[][] = [];
  let status = 0;
  let i = 1;
  while (i < packet.length) {
    if (packet[i] & 0x80) {
      i++; // timestamp
      if (i < packet.length && packet[i] & 0x80) status = packet[i++];
    }
    if (status >= 0xf0 || !status) { i++; continue; }
    const size = (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 1 : 2;
    const data: number[] = [];
    while (data.length < size && i < packet.length && !(packet[i] & 0x80)) data.push(packet[i++]);
    if (data.length === size) messages.push([status, ...data]);
  }
  return messages;
}

export async function openMidi(): Promise<MidiHub> {
  if (!isWeb) throw new Error("MUSIC_EDITOR_MIDI_UNAVAILABLE");
  const access = g.navigator.requestMIDIAccess ? await g.navigator.requestMIDIAccess({ sysex: false }).catch(() => null) : null;
  const canBluetooth = !!g.navigator.bluetooth?.requestDevice;
  if (!access && !canBluetooth) throw new Error("MUSIC_EDITOR_MIDI_UNAVAILABLE");
  const listeners = new Set<(id: string, bytes: number[]) => void>();
  const changes = new Set<() => void>();
  const bluetooth: MidiDevice[] = [];
  const emit = (id: string, bytes: number[]) => { for (const l of listeners) l(id, bytes); };
  const hub: MidiHub = {
    inputs: [], outputs: [], canBluetooth,
    onMessage(l) { listeners.add(l); return () => listeners.delete(l); },
    onChange(l) { changes.add(l); return () => changes.delete(l); },
    send(id, bytes, delayMs) { access?.outputs.get(id)?.send(bytes, g.performance.now() + delayMs); },
    async connectBluetooth() {
      const device = await g.navigator.bluetooth.requestDevice({ filters: [{ services: [BLE_SERVICE] }] });
      const server = await device.gatt.connect();
      const characteristic = await (await server.getPrimaryService(BLE_SERVICE)).getCharacteristic(BLE_CHARACTERISTIC);
      characteristic.addEventListener("characteristicvaluechanged", (e: Dom) => {
        const view = e.target.value;
        for (const bytes of parseBlePacket(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))) emit(device.id, bytes);
      });
      await characteristic.startNotifications();
      device.addEventListener("gattserverdisconnected", () => { bluetooth.splice(bluetooth.findIndex((d) => d.id === device.id), 1); refresh(); });
      if (!bluetooth.some((d) => d.id === device.id)) bluetooth.push({ id: device.id, name: device.name ?? "Bluetooth MIDI" });
      refresh();
    },
  };
  function refresh() {
    const list = (map: Dom): MidiDevice[] => (map ? [...map.values()].map((p: Dom) => ({ id: p.id, name: p.name ?? p.id })) : []);
    hub.inputs = [...list(access?.inputs), ...bluetooth];
    hub.outputs = list(access?.outputs);
    for (const input of access?.inputs.values() ?? []) input.onmidimessage = (e: Dom) => emit(input.id, [...e.data]);
    for (const l of changes) l();
  }
  if (access) access.onstatechange = refresh;
  refresh();
  return hub;
}
