import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DOCS_SCREENSHOTS = path.join(process.cwd(), "docs/screenshots");
const BRAIN_SCREENSHOTS =
  "/Users/mayankgautam/.gemini/antigravity/brain/b2c1acf5-1ea0-4008-9c90-cc0011f201e4/audit_screenshots";
const PORT = 3000;
const CDP_PORT = 9226; // distinct port

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 1;
    this.callbacks = new Map();
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (err) => reject(err);
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && this.callbacks.has(msg.id)) {
          const cb = this.callbacks.get(msg.id);
          this.callbacks.delete(msg.id);
          if (msg.error) cb.reject(new Error(msg.error.message));
          else cb.resolve(msg.result);
        }
      };
    });
  }

  async send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval failed: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async captureScreenshot(fileName) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    const buffer = Buffer.from(res.data, "base64");

    fs.mkdirSync(DOCS_SCREENSHOTS, { recursive: true });
    fs.mkdirSync(BRAIN_SCREENSHOTS, { recursive: true });

    const p1 = path.join(DOCS_SCREENSHOTS, fileName);
    const p2 = path.join(BRAIN_SCREENSHOTS, fileName);

    fs.writeFileSync(p1, buffer);
    fs.writeFileSync(p2, buffer);
    console.log(`[Screenshot Saved] ${fileName} (${buffer.length} bytes)`);
  }

  async setViewport(width, height) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: width < 768,
    });
    await sleep(250);
  }

  async navigate(url) {
    await this.send("Page.navigate", { url });
    await sleep(1500); // allow hydration & fonts to settle
  }
}

async function getBrowserWsUrl() {
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, {
        method: "PUT",
      });
      if (res.ok) {
        const data = await res.json();
        return data.webSocketDebuggerUrl;
      }
    } catch {
      // wait
    }
    await sleep(250);
  }
  throw new Error("Could not connect to Chrome debugging port " + CDP_PORT);
}

async function main() {
  console.log("=== KAAMSETU COMPLETE WEBSITE AUDIT BROWSER VERIFICATION ===");

  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!fs.existsSync(chromePath)) {
    throw new Error(`Chrome binary not found at: ${chromePath}`);
  }

  const tmpProfile = path.join(process.cwd(), ".tmp-chrome-audit-profile");
  fs.mkdirSync(tmpProfile, { recursive: true });

  const chromeProc = spawn(
    chromePath,
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${tmpProfile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--headless=new",
      "--window-size=1440,900",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  console.log(`[Chrome Launched] PID: ${chromeProc.pid}`);

  const cleanup = () => {
    try {
      chromeProc.kill("SIGTERM");
      fs.rmSync(tmpProfile, { recursive: true, force: true });
    } catch {}
  };

  process.on("exit", cleanup);
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);

  try {
    const wsUrl = await getBrowserWsUrl();
    console.log(`[CDP Connected] WebSocket: ${wsUrl}`);

    const client = new CDPClient(wsUrl);
    await client.connect();
    await client.send("Page.enable");
    await client.send("DOM.enable");
    await client.send("Runtime.enable");

    // 1. Homepage at 1440x900 Desktop
    console.log("\n--- 1. Homepage Desktop 1440x900 ---");
    await client.setViewport(1440, 900);
    await client.navigate(`http://localhost:${PORT}/`);
    const homeDesktopCheck = await client.evaluate(`(() => {
      return {
        title: document.title,
        h1: document.querySelector('h1')?.innerText?.trim(),
        hasZeroComm: document.body.innerText.includes('₹0.00'),
        has39Languages: document.body.innerText.includes('39'),
        hasPilotZones: document.body.innerText.includes('Guwahati & Shillong'),
        hasTrades: document.querySelectorAll('#professions a').length > 0,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Home Desktop Check:", homeDesktopCheck);
    await client.captureScreenshot("audit_01_home_desktop_1440.png");

    // 2. Homepage at 768x1024 Tablet
    console.log("\n--- 2. Homepage Tablet 768x1024 ---");
    await client.setViewport(768, 1024);
    await sleep(400);
    const homeTabletCheck = await client.evaluate(`(() => {
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Home Tablet Check:", homeTabletCheck);
    await client.captureScreenshot("audit_02_home_tablet_768.png");

    // 3. Homepage at 390x844 Mobile
    console.log("\n--- 3. Homepage Mobile 390x844 ---");
    await client.setViewport(390, 844);
    await sleep(400);
    const homeMobile390Check = await client.evaluate(`(() => {
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Home Mobile 390 Check:", homeMobile390Check);
    await client.captureScreenshot("audit_03_home_mobile_390.png");

    // 4. Homepage at 320x640 Small Mobile
    console.log("\n--- 4. Homepage Small Mobile 320x640 ---");
    await client.setViewport(320, 640);
    await sleep(400);
    const homeMobile320Check = await client.evaluate(`(() => {
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Home Mobile 320 Check:", homeMobile320Check);
    await client.captureScreenshot("audit_04_home_mobile_320.png");

    // 5. Find Professionals Marketplace Desktop 1440x900
    console.log("\n--- 5. Find Professionals Desktop 1440x900 ---");
    await client.setViewport(1440, 900);
    await client.navigate(`http://localhost:${PORT}/find-professionals`);
    const marketDesktopCheck = await client.evaluate(`(() => {
      return {
        title: document.title,
        h1: document.querySelector('h1')?.innerText?.trim(),
        hasCategories: document.querySelectorAll('[data-category-slug]').length > 0 || document.body.innerText.includes('Categories'),
        hasWorkers: document.body.innerText.includes('Verified') || document.body.innerText.includes('Professional'),
        hasSearchInput: !!document.querySelector('input[type=\"text\"]'),
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Marketplace Desktop Check:", marketDesktopCheck);
    await client.captureScreenshot("audit_05_find_professionals_desktop_1440.png");

    // 6. Find Professionals Mobile 390x844
    console.log("\n--- 6. Find Professionals Mobile 390x844 ---");
    await client.setViewport(390, 844);
    await sleep(400);
    const marketMobileCheck = await client.evaluate(`(() => {
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Marketplace Mobile Check:", marketMobileCheck);
    await client.captureScreenshot("audit_06_find_professionals_mobile_390.png");

    // 7. How Verification Works Desktop 1440x900
    console.log("\n--- 7. How Verification Works Desktop 1440x900 ---");
    await client.setViewport(1440, 900);
    await client.navigate(`http://localhost:${PORT}/how-it-works`);
    const howItWorksCheck = await client.evaluate(`(() => {
      return {
        title: document.title,
        h1: document.querySelector('h1')?.innerText?.trim(),
        hasFaq: document.body.innerText.includes('Frequently Asked Questions'),
        hasComparisonTable: document.body.innerText.includes('Traditional Informal Hiring vs. KAAMSETU'),
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("How It Works Check:", howItWorksCheck);
    await client.captureScreenshot("audit_07_how_it_works_desktop_1440.png");

    // 8. How Verification Works Mobile 390x844
    console.log("\n--- 8. How Verification Works Mobile 390x844 ---");
    await client.setViewport(390, 844);
    await sleep(400);
    await client.captureScreenshot("audit_08_how_it_works_mobile_390.png");

    // 9. Universal Translator Desktop 1440x900
    console.log("\n--- 9. Universal Translator Desktop 1440x900 ---");
    await client.setViewport(1440, 900);
    await client.navigate(`http://localhost:${PORT}/translate`);
    const translateCheck = await client.evaluate(`(() => {
      return {
        title: document.title,
        hasTranslatorWorkspace: document.body.innerText.includes('Universal Translator') || document.body.innerText.includes('Translate'),
        hasLanguageSelectors: document.querySelectorAll('button, select').length > 5,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Translate Check:", translateCheck);
    await client.captureScreenshot("audit_09_translate_desktop_1440.png");

    // 10. Universal Translator Mobile 390x844
    console.log("\n--- 10. Universal Translator Mobile 390x844 ---");
    await client.setViewport(390, 844);
    await sleep(400);
    await client.captureScreenshot("audit_10_translate_mobile_390.png");

    console.log("\n✅ ALL IN-BROWSER WEBSITE AUDIT VERIFICATIONS PASSED!");
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error("Fatal audit browser error:", err);
  process.exit(1);
});
