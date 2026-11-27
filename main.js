const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");

let mainWindow;
let pageWindow;
let openedUrl;
let operationInProgress = false;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    minWidth: 620,
    minHeight: 560,
    title: "HTML to PDF",
    backgroundColor: "#f5f7fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

function validateUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter a valid website address.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS website addresses are supported.");
  }

  return url;
}

function ensureNoOperationInProgress() {
  if (operationInProgress) {
    throw new Error("Please wait for the current operation to finish.");
  }
  operationInProgress = true;
}

async function createPageScreenshotPdf(captureWindow) {
  const savedScroll = await captureWindow.webContents.executeJavaScript(`(async () => {
    const root = document.scrollingElement || document.documentElement;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const step = Math.max(window.innerHeight * 0.8, 400);

    for (let y = 0; y < root.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    await Promise.all(Array.from(document.images, (image) =>
      image.decode().catch(() => undefined)
    ));
    await document.fonts.ready;
    window.scrollTo(0, 0);
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );

    return { scrollX, scrollY };
  })()`);

  const webContents = captureWindow.webContents;
  const devTools = webContents.debugger;
  let attachedHere = false;
  let tempDirectory;
  let printWindow;

  try {
    if (!devTools.isAttached()) {
      devTools.attach("1.3");
      attachedHere = true;
    }

    const { cssContentSize } = await devTools.sendCommand("Page.getLayoutMetrics");
    const { width, height } = cssContentSize;
    if (width <= 0 || height <= 0 || width > 16000 || height > 30000 || width * height > 50000000) {
      throw new Error("This page is too large to capture. Try the website's own export option.");
    }

    const { data } = await devTools.sendCommand("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 }
    });

    const pageHeightMm = 210;
    const screenshotHeightMm = (height / width) * 297;
    const pageCount = Math.ceil(screenshotHeightMm / pageHeightMm);
    tempDirectory = await fs.mkdtemp(path.join(app.getPath("temp"), "html-to-pdf-"));
    await fs.writeFile(path.join(tempDirectory, "page.png"), Buffer.from(data, "base64"));

    const pageMarkup = Array.from({ length: pageCount }, (_, index) =>
      `<section class="page"><img src="page.png" style="top: -${index * pageHeightMm}mm"></section>`
    ).join("");
    const printHtml = `<!doctype html>
      <html><head><meta charset="utf-8"><style>
        @page { size: A4 landscape; margin: 0; }
        * { box-sizing: border-box; }
        html, body { width: 297mm; margin: 0; padding: 0; }
        .page { position: relative; width: 297mm; height: 210mm; overflow: hidden; break-after: page; page-break-after: always; }
        .page:last-child { break-after: auto; page-break-after: auto; }
        img { position: absolute; left: 0; display: block; width: 297mm; max-width: none; }
      </style></head><body>${pageMarkup}</body></html>`;
    await fs.writeFile(path.join(tempDirectory, "print.html"), printHtml, "utf8");

    printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    await printWindow.loadFile(path.join(tempDirectory, "print.html"));
    return await printWindow.webContents.printToPDF({
      pageSize: "A4",
      landscape: true,
      printBackground: true,
      preferCSSPageSize: true,
      marginsType: 1
    });
  } finally {
    if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
    if (attachedHere && devTools.isAttached()) devTools.detach();
    try {
      if (!captureWindow.isDestroyed()) {
        await captureWindow.webContents.executeJavaScript(
          `window.scrollTo(${savedScroll.scrollX}, ${savedScroll.scrollY})`
        );
      }
    } finally {
      if (tempDirectory) {
        await fs.rm(tempDirectory, { recursive: true, force: true });
      }
    }
  }
}

async function createTextPdf(captureWindow) {
  const webContents = captureWindow.webContents;
  const marker = `data-html-to-pdf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const fixes = await webContents.executeJavaScript(`(() => {
    const marker = ${JSON.stringify(marker)};
    const fixes = [];

    for (const element of document.querySelectorAll("body *")) {
      const style = getComputedStyle(element);
      const declarations = [];

      if (style.position === "fixed") {
        declarations.push("display:none !important");
      } else if (style.position === "sticky") {
        declarations.push("position:static !important", "top:auto !important");
      }

      const scrollsVertically = ["auto", "scroll", "hidden"].includes(style.overflowY)
        && element.scrollHeight > element.clientHeight + 4;
      if (scrollsVertically) {
        declarations.push(
          "overflow-y:visible !important",
          "height:auto !important",
          "max-height:none !important"
        );
      }

      if (declarations.length) {
        const index = fixes.length;
        element.setAttribute(marker, String(index));
        fixes.push(\`[\${marker}="\${index}"]{\${declarations.join(";")}}\`);
      }
    }

    return fixes;
  })()`);

  let insertedCssKey;
  try {
    insertedCssKey = await webContents.insertCSS(`@media print {
      html, body {
        height: auto !important;
        min-height: 0 !important;
        overflow: visible !important;
      }
      ${fixes.join("\n")}
    }`);
    await webContents.executeJavaScript(`(async () => {
      await Promise.all(Array.from(document.images, image =>
        image.decode().catch(() => undefined)
      ));
      await document.fonts.ready;
    })()`);

    return await webContents.printToPDF({
      pageSize: "A4",
      landscape: true,
      printBackground: true,
      preferCSSPageSize: false,
      marginsType: 1
    });
  } finally {
    if (insertedCssKey) await webContents.removeInsertedCSS(insertedCssKey);
    if (!captureWindow.isDestroyed()) {
      await webContents.executeJavaScript(
        `document.querySelectorAll("[${marker}]").forEach(element => element.removeAttribute("${marker}"))`
      );
    }
  }
}

ipcMain.handle("open-page-for-conversion", async (_event, input) => {
  ensureNoOperationInProgress();
  try {
    const url = validateUrl(input);

    if (pageWindow && !pageWindow.isDestroyed() && openedUrl === url.href) {
      pageWindow.show();
      pageWindow.focus();
      return { alreadyOpen: true };
    }

    if (pageWindow && !pageWindow.isDestroyed()) pageWindow.destroy();

    const captureWindow = new BrowserWindow({
      width: 1200,
      height: 900,
      title: "Page to convert",
      webPreferences: {
        partition: "persist:pdf-pages",
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    pageWindow = captureWindow;
    openedUrl = url.href;
    captureWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
      let target;
      try {
        target = new URL(targetUrl);
      } catch {
        return { action: "deny" };
      }

      if (target.protocol !== "http:" && target.protocol !== "https:") {
        return { action: "deny" };
      }

      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          webPreferences: {
            partition: "persist:pdf-pages",
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      };
    });
    captureWindow.webContents.on("will-navigate", (event, navigationUrl) => {
      if (!["http:", "https:"].includes(new URL(navigationUrl).protocol)) {
        event.preventDefault();
      }
    });
    captureWindow.on("closed", () => {
      if (pageWindow === captureWindow) {
        pageWindow = null;
        openedUrl = null;
      }
    });

    await captureWindow.loadURL(url.href);
    return { alreadyOpen: false };
  } finally {
    operationInProgress = false;
  }
});

ipcMain.handle("save-current-page-to-pdf", async (_event, screenCapture = false) => {
  ensureNoOperationInProgress();
  try {
    const captureWindow = pageWindow;
    if (!captureWindow || captureWindow.isDestroyed()) {
      throw new Error("Open a website first, then sign in if it requires an account.");
    }
    if (captureWindow.webContents.isLoading()) {
      throw new Error("Wait for the page to finish loading before saving it.");
    }

    await captureWindow.webContents.executeJavaScript(
      "document.fonts ? document.fonts.ready.then(() => true) : true"
    );

    const currentUrl = validateUrl(captureWindow.webContents.getURL());
    const suggestedName = `${currentUrl.hostname.replace(/[^a-z0-9.-]/gi, "_")}.pdf`;
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Save PDF",
      defaultPath: path.join(app.getPath("documents"), suggestedName),
      buttonLabel: "Save PDF",
      filters: [{ name: "PDF files", extensions: ["pdf"] }]
    });

    if (canceled || !filePath) return { canceled: true };
    if (captureWindow.isDestroyed()) {
      throw new Error("The browser window was closed before the PDF could be created.");
    }

    const pdf = screenCapture
      ? await createPageScreenshotPdf(captureWindow)
      : await createTextPdf(captureWindow);
    await fs.writeFile(filePath, pdf);
    return { canceled: false, filePath };
  } finally {
    operationInProgress = false;
  }
});

app.whenReady().then(() => {
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
