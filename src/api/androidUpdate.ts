import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

type UpdateCheck = { version: string; available: boolean };
type InstallResult = { state: 'current' | 'permission' | 'installer' };
interface SodaUpdatePlugin {
  check(): Promise<UpdateCheck>;
  install(): Promise<InstallResult>;
  addListener(event: 'progress', callback: (progress: { percent: number }) => void): Promise<PluginListenerHandle>;
}
export const sodaUpdate = registerPlugin<SodaUpdatePlugin>('SodaUpdate');
