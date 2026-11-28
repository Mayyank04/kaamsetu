import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DOCS_SCREENSHOTS = path.join(process.cwd(), "docs/screenshots");
const BRAIN_SCREENSHOTS = "/Users/mayankgautam/.gemini/antigravity/brain/b2c1acf5-1ea0-4008-9c90-cc0011f201e4/phase53_2_screenshots";
const PORT = 3000;
const CDP_PORT = 9224;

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
  }
}

async function findChromePath() {
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("No Chrome binary found on system");
}

async function main() {
  console.log("================================================================================");
  console.log("KAAMSETU PHASE 53.2: ACTUAL SIGNUP UI & OTP VERIFICATION IN-BROWSER TEST");
  console.log("================================================================================\n");

  const chromePath = await findChromePath();
  const userDataDir = `/tmp/chrome-test-signup-${Date.now()}`;

  console.log(`[1] Launching Headless Chrome on CDP port ${CDP_PORT}...`);
  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--disable-extensions",
    ],
    { stdio: "ignore" }
  );

  let versionInfo = null;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) {
        versionInfo = await res.json();
        break;
      }
    } catch {
      await sleep(200);
    }
  }

  if (!versionInfo) {
    chrome.kill();
    throw new Error("Could not connect to Chrome debugging endpoint");
  }

  const newTabRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: "PUT" });
  const tabInfo = await newTabRes.json();
  const cdp = new CDPClient(tabInfo.webSocketDebuggerUrl);
  await cdp.connect();

  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("DOM.enable");

  const testPhone = `9854${Math.floor(100000 + Math.random() * 900000)}`;

  try {
    // -------------------------------------------------------------
    // Scenario 1: Initial Registration Form (Desktop 1440x900)
    // -------------------------------------------------------------
    console.log(`[2] Navigating to http://localhost:${PORT}/signup...`);
    await cdp.setViewport(1440, 900);
    await cdp.send("Page.navigate", { url: `http://localhost:${PORT}/signup` });
    await sleep(2500);

    // Verify presence of visible elements
    const initialCheck = await cdp.evaluate(`
      (() => {
        const phoneInput = document.querySelector("#reg-phone");
        const verifyBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("Verify phone number"));
        const emailInput = document.querySelector("#reg-email");
        const nameInput = document.querySelector("#reg-name");
        return {
          hasName: !!nameInput,
          hasPhone: !!phoneInput,
          hasVerifyBtn: !!verifyBtn,
          hasEmail: !!emailInput,
          emailPlaceholder: emailInput?.placeholder,
          phonePlaceholder: phoneInput?.placeholder
        };
      })()
    `);

    console.log("Initial Form Elements Check:", initialCheck);
    await cdp.captureScreenshot("actual_signup_01_initial_form.png");

    // -------------------------------------------------------------
    // Scenario 2: Enter Name & Phone, Click "Verify phone number"
    // -------------------------------------------------------------
    console.log(`[3] Entering Name and Phone (${testPhone}), clicking Verify phone number...`);
    await cdp.evaluate(`
      (() => {
        function setReactInputValue(input, value) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
          setter.call(input, value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }

        const nameInput = document.querySelector("#reg-name");
        if (nameInput) setReactInputValue(nameInput, "Pranjal Baruah");

        const phoneInput = document.querySelector("#reg-phone");
        if (phoneInput) setReactInputValue(phoneInput, "${testPhone}");

        const verifyBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("Verify phone number"));
        if (verifyBtn) verifyBtn.click();
      })()
    `);

    // Wait for OTP section to expand
    await sleep(2500);

    const otpSectionCheck = await cdp.evaluate(`
      (() => {
        const otpInput = document.querySelector("#signup-otp");
        const bodyText = document.body.innerText;
        const sandboxLabel = bodyText.includes("Sandbox testing mode") || bodyText.includes("Sandbox verification");
        const hasVerifyOtpBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("Verify OTP"));
        const hasCopyBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("Copy"));
        const phoneErrorEl = document.querySelector(".text-red-600");
        return {
          hasOtpInput: !!otpInput,
          sandboxLabel,
          hasVerifyOtpBtn: !!hasVerifyOtpBtn,
          hasCopyBtn: !!hasCopyBtn,
          errorText: phoneErrorEl?.innerText || null
        };
      })()
    `);

    console.log("OTP Section Check:", otpSectionCheck);
    await cdp.captureScreenshot("actual_signup_02_otp_requested.png");

    // -------------------------------------------------------------
    // Scenario 3: Enter Sandbox OTP '123456' & Verify
    // -------------------------------------------------------------
    console.log("[4] Entering Sandbox OTP '123456' and clicking Verify OTP...");
    await cdp.evaluate(`
      (() => {
        function setReactInputValue(input, value) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
          setter.call(input, value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }

        const otpInput = document.querySelector("#signup-otp");
        if (otpInput) {
          setReactInputValue(otpInput, "123456");
        }
        const verifyOtpBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("Verify OTP"));
        if (verifyOtpBtn) verifyOtpBtn.click();
      })()
    `);

    // Wait for verification success banner
    await sleep(2500);

    const verifiedBannerCheck = await cdp.evaluate(`
      (() => {
        const bodyText = document.body.innerText;
        const hasVerifiedBanner = bodyText.includes("Phone verified — Sandbox mode") || bodyText.includes("Phone verified");
        const createAccountBtn = Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("Create Account"));
        return {
          hasVerifiedBanner,
          createAccountDisabled: createAccountBtn?.disabled
        };
      })()
    `);

    console.log("Verified Status Check:", verifiedBannerCheck);
    await cdp.captureScreenshot("actual_signup_03_verification_success.png");

    // -------------------------------------------------------------
    // Scenario 3b: Fill Password and Terms, Submit Account Creation
    // -------------------------------------------------------------
    console.log("[4b] Submitting account creation with verified phone...");
    await cdp.evaluate(`
      (() => {
        function setReactInputValue(input, value) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
          setter.call(input, value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }

        const pwdInput = document.querySelector("#reg-password");
        if (pwdInput) setReactInputValue(pwdInput, "StrongPassword2026!");

        const confirmInput = document.querySelector("#reg-confirm");
        if (confirmInput) setReactInputValue(confirmInput, "StrongPassword2026!");

        const checkbox = document.querySelector("input[type='checkbox']");
        if (checkbox && !checkbox.checked) {
          checkbox.click();
        }
      })()
    `);

    await sleep(600);
    await cdp.captureScreenshot("actual_signup_03b_ready_to_create.png");

    // -------------------------------------------------------------
    // Scenario 4: Responsive Mobile Viewports (320px, 360px, 390px, 430px)
    // -------------------------------------------------------------
    console.log("[5] Auditing Responsive Viewports...");

    // Reload page to test clean initial mobile viewports
    const mobileViewports = [
      { w: 320, h: 640, file: "actual_signup_04_mobile_320.png" },
      { w: 360, h: 780, file: "actual_signup_05_mobile_360.png" },
      { w: 390, h: 844, file: "actual_signup_06_mobile_390.png" },
      { w: 430, h: 932, file: "actual_signup_07_mobile_430.png" },
    ];

    for (const vp of mobileViewports) {
      await cdp.setViewport(vp.w, vp.h);
      await cdp.send("Page.navigate", { url: `http://localhost:${PORT}/signup` });
      await sleep(1500);
      await cdp.captureScreenshot(vp.file);
      console.log(`Captured ${vp.file} at ${vp.w}x${vp.h}`);
    }

    console.log("\n[SUCCESS] In-browser CDP execution complete. All screenshots generated!");

  } finally {
    try {
      await cdp.send("Page.close");
    } catch {}
    chrome.kill();
    await sleep(500);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("FATAL ERROR in browser verification:", err);
  process.exit(1);
});
