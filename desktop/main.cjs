const { app, BrowserWindow, Menu, session, shell } = require("electron");
const path = require("path");
const {
  parseTargetOrigin,
  isAllowedAppOrigin,
  isSafeExternalHttpsUrl,
  isPermissionAllowed,
  resolveDeepLinkRoute,
} = require("./security-policy.cjs");

const TARGET_URL = process.env.KAAMSETU_APP_URL || "https://www.kaamsetu.cv";
const ALLOWED_ORIGIN = parseTargetOrigin(TARGET_URL);

let mainWindow = null;

function createMenu(win) {
  const navigate = (route) => {
    if (win && !win.isDestroyed()) {
      win.loadURL(`${ALLOWED_ORIGIN}${route}`);
    }
  };

  const template = [
    {
      label: "KAAMSETU",
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Navigate",
      submenu: [
        { label: "Home", accelerator: "CmdOrCtrl+1", click: () => navigate("/") },
        { label: "Find Professionals", accelerator: "CmdOrCtrl+2", click: () => navigate("/find-professionals") },
        { label: "Universal Translator", accelerator: "CmdOrCtrl+3", click: () => navigate("/translate") },
        { label: "Create Skill Profile", accelerator: "CmdOrCtrl+4", click: () => navigate("/onboarding") },
        { type: "separator" },
        { role: "reload" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function configureSessionPermissions() {
  const ses = session.defaultSession;

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details?.requestingUrl || webContents.getURL();
    callback(isPermissionAllowed(permission, requestingUrl, ALLOWED_ORIGIN, details));
  });

  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const origin = requestingOrigin || (webContents ? webContents.getURL() : "");
    return isPermissionAllowed(permission, origin, ALLOWED_ORIGIN, details);
  });
}

function handleDeepLink(rawUrl) {
  const safeRoute = resolveDeepLinkRoute(rawUrl);
  if (!safeRoute || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.loadURL(`${ALLOWED_ORIGIN}${safeRoute}`);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 360,
    minHeight: 600,
    backgroundColor: "#F7F5F0",
    title: "KAAMSETU — Skill Identity & Workforce Platform",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
    },
  });

  createMenu(mainWindow);

  // Block embedded <webview> tags unconditionally
  mainWindow.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });

  // Restrict in-window navigation strictly to the authoritative KAAMSETU origin
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (isAllowedAppOrigin(targetUrl, ALLOWED_ORIGIN)) return;
    event.preventDefault();
    if (isSafeExternalHttpsUrl(targetUrl, ALLOWED_ORIGIN)) {
      shell.openExternal(targetUrl);
    }
  });

  // Deny all secondary Electron windows; open external HTTPS links in the OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalHttpsUrl(url, ALLOWED_ORIGIN)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("did-fail-load", () => {
    mainWindow.loadFile(path.join(__dirname, "..", "mobile", "index.html"));
  });

  mainWindow.loadURL(TARGET_URL);
}

app.setAsDefaultProtocolClient("kaamsetu");

app.on("open-url", (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

app.whenReady().then(() => {
  configureSessionPermissions();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
