const { contextBridge, ipcRenderer: r } = require('electron');
contextBridge.exposeInMainWorld('regulocNative', {
  load: () => r.invoke('load'), refresh: () => r.invoke('update:now'), save: o => r.invoke('save', o),
  smtpGet: () => r.invoke('smtp:get'), smtpSet: v => r.invoke('smtp:set', v), send: m => r.invoke('smtp:send', m),
  putFile: (n, b) => r.invoke('file:put', n, b), delFile: id => r.invoke('file:del', id), saveDialog: (f, d) => r.invoke('dl:save', f, d)
});
