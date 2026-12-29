// The words of the sheet for this device and the others. No React here, so they can be tested.
export const DEVICE_ANOTHER = "Sign in another device";
export const DEVICE_OTHERS = "Sign out the other devices";
export const othersWords = (ended: number): string => (ended === 0 ? "No other device was signed in." : ended === 1 ? "The other device is signed out." : `The ${ended} other devices are signed out.`);
