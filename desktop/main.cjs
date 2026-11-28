// Zone Rush als Desktop-Programm: erst Ladebildschirm mit Logo, dann das Spiel im eigenen Fenster
const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

let splash = null, win = null;
function createWindows() {
  Menu.setApplicationMenu(null);
  splash = new BrowserWindow({ width: 520, height: 340, frame: false, resizable: false, transparent: false, backgroundColor: '#0f2240', alwaysOnTop: true, show: true, icon: path.join(__dirname, 'build', 'icon.png') });
  splash.loadFile(path.join(__dirname, 'splash.html'));
  win = new BrowserWindow({ width: 1280, height: 760, minWidth: 900, minHeight: 560, show: false, backgroundColor: '#0f2240', title: 'Zone Rush', icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true, webPreferences: { contextIsolation: true, backgroundThrottling: false } });
  win.loadFile(path.join(__dirname, 'game', 'index.html'));
  const started = Date.now();
  win.once('ready-to-show', () => {
    // Ladebildschirm mindestens 2,5 s zeigen, dann weich zum Spiel wechseln
    setTimeout(() => { win.maximize(); win.show(); if (splash) { splash.close(); splash = null; } }, Math.max(0, 2500 - (Date.now() - started)));
  });
  // F11 = Vollbild
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
}
app.whenReady().then(createWindows);
app.on('window-all-closed', () => app.quit());
