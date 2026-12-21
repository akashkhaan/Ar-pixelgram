export declare const E2EE_PREFIX: string;
export interface E2EEDevice { device_id: string; public_key: string }
export interface E2EESender { deviceId: string; privateKey: CryptoKey; publicKey: string }
export interface E2EEKeyShare { device_id: string; wrapped: string; sharer_device: string; sharer_pub: string; salt: string }
export declare function isEncrypted(content: unknown): content is string;
export declare function generateDeviceKeyPair(): Promise<{ privateKey: CryptoKey; publicKey: string }>;
export declare function encryptForDevices(plaintext: string, sender: E2EESender, devices: E2EEDevice[]): Promise<string>;
export declare function payloadDeviceIds(content: string): string[];
export declare function openMessageKey(content: string, me: { deviceId: string; privateKey: CryptoKey }, share?: Partial<E2EEKeyShare> | null): Promise<Uint8Array | null>;
export declare function decryptWithRawKey(content: string, rawKey: Uint8Array): Promise<string | null>;
export declare function wrapRawKeyForDevices(rawKey: Uint8Array, sharer: E2EESender, devices: E2EEDevice[]): Promise<E2EEKeyShare[]>;
export declare function decryptContent(content: string, me: { deviceId: string; privateKey: CryptoKey }, share?: Partial<E2EEKeyShare> | null): Promise<string | null>;
export declare function encryptBytes(bytes: ArrayBuffer | Uint8Array): Promise<{ ciphertext: Uint8Array; fragment: string }>;
export declare function parseMediaFragment(url: string): { base: string; key: Uint8Array; iv: Uint8Array } | null;
export declare function decryptBytes(ciphertext: ArrayBuffer | Uint8Array, key: Uint8Array, iv: Uint8Array): Promise<Uint8Array>;
