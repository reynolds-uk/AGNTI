// The browser's own store for a few choices kept on this device.
// A blocked or full store never breaks a screen.
export interface DeviceStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserDeviceStore(): DeviceStore | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const store = localStorage;
    if (typeof store.getItem !== "function" || typeof store.setItem !== "function") return null;
    store.getItem("agnti.device");
    return store;
  } catch {
    return null;
  }
}

export function readDeviceItem(
  key: string,
  store: DeviceStore | null = browserDeviceStore(),
): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeDeviceItem(
  key: string,
  value: string,
  store: DeviceStore | null = browserDeviceStore(),
): void {
  try {
    store?.setItem(key, value);
  } catch {
    // A blocked or full device store leaves the choice working for this visit.
  }
}
