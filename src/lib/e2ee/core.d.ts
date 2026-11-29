export declare const E2EE_PREFIX: string;
export interface E2EEDevice { device_id: string; public_key: string }
export interface E2EESender { deviceId: string; privateKey: CryptoKey; publicKey: string }
export declare function isEncrypted(content: unknown): content is string;
export declare function generateDeviceKeyPair(): Promise<{ privateKey: CryptoKey; publicKey: string }>;
export declare function encryptForDevices(plaintext: string, sender: E2EESender, devices: E2EEDevice[]): Promise<string>;
export declare function decryptContent(content: string, me: { deviceId: string; privateKey: CryptoKey }): Promise<string | null>;
