import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('xenolab', {
  platform: process.platform,
});
