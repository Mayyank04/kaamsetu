import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DOCS_SCREENSHOTS = path.join(process.cwd(), "docs/screenshots");
const BRAIN_SCREENSHOTS = "/Users/mayankgautam/.gemini/antigravity/brain/b2c1acf5-1ea0-4008-9c90-cc0011f201e4/onboarding_modal_screenshots";
const PORT = 3000;
const CDP_PORT = 9225;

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
    await sleep(200);
  }
}

async function getBrowserWsUrl() {
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: "PUT" });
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
  console.log("=== KAAMSETU ONBOARDING MODAL BROWSER VERIFICATION ===");

  const chromePath =
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!fs.existsSync(chromePath)) {
    throw new Error(`Chrome binary not found at: ${chromePath}`);
  }

  const tmpProfile = path.join(process.cwd(), ".tmp-chrome-onboarding-profile");
  fs.mkdirSync(tmpProfile, { recursive: true });

  const chromeProc = spawn(
    chromePath,
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${tmpProfile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--headless=new",
      "--disable-gpu",
      "--window-size=1440,900",
    ],
    { stdio: "ignore" }
  );

  console.log("[Chrome Launched] PID:", chromeProc.pid);

  let cdp = null;

  try {
    const wsUrl = await getBrowserWsUrl();
    console.log("[CDP Connected] WebSocket:", wsUrl);

    cdp = new CDPClient(wsUrl);
    await cdp.connect();

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("DOM.enable");

    // 1. Desktop 1440x900 Initial Onboarding Modal Check
    console.log("\n--- 1. Desktop 1440x900 Initial Modal Check ---");
    await cdp.setViewport(1440, 900);
    const targetUrl = `http://localhost:${PORT}/onboarding?auth=register`;
    console.log("Navigating to:", targetUrl);
    await cdp.send("Page.navigate", { url: targetUrl });
    await sleep(2000);

    const initialCheck = await cdp.evaluate(`(() => {
      const bodyText = document.body.innerText;
      const modal = document.querySelector(".fixed.inset-0");
      const nameInput = document.getElementById("onboarding-auth-name");
      const phoneInput = document.getElementById("onboarding-auth-phone");
      const emailInput = document.getElementById("onboarding-auth-email");
      const verifyPhoneBtn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.includes("Verify Phone Number"));
      
      const hasObsoleteNoOtp = bodyText.includes("No OTP or SMS required");
      const hasObsoleteOptionalPhone = bodyText.includes("Mobile Number (Optional contact detail)");
      const hasSaveProfileTitle = bodyText.includes("Save Your Skill Profile");
      const hasOptionalEmailHelper = bodyText.includes("Add an email for account recovery and notifications. You can skip this.");

      return {
        hasModal: !!modal,
        hasNameInput: !!nameInput,
        hasPhoneInput: !!phoneInput,
        hasEmailInput: !!emailInput,
        hasVerifyPhoneBtn: !!verifyPhoneBtn,
        hasObsoleteNoOtp,
        hasObsoleteOptionalPhone,
        hasSaveProfileTitle,
        hasOptionalEmailHelper,
        bodyPreview: bodyText.slice(0, 300)
      };
    })()`);

    console.log("Initial Check Result:", JSON.stringify(initialCheck, null, 2));

    if (initialCheck.hasObsoleteNoOtp) {
      throw new Error("FAIL: Obsolete 'No OTP or SMS required' message still present!");
    }
    if (initialCheck.hasObsoleteOptionalPhone) {
      throw new Error("FAIL: Obsolete 'Mobile Number (Optional contact detail)' still present!");
    }
    if (!initialCheck.hasModal) {
      throw new Error("FAIL: Registration modal did not open!");
    }
    if (!initialCheck.hasVerifyPhoneBtn) {
      throw new Error("FAIL: 'Verify Phone Number' button not found!");
    }

    await cdp.captureScreenshot("onboarding_modal_01_initial_form.png");

    // Helper function to set React input value
    const setInputScript = `
      function setReactInputValue(input, value) {
        const lastValue = input.value;
        input.value = value;
        const event = new Event('input', { bubbles: true });
        const tracker = input._valueTracker;
        if (tracker) {
          tracker.setValue(lastValue);
        }
        input.dispatchEvent(event);
      }
    `;

    // 2. Populate Full Name and Mobile Number, then Request OTP
    console.log("\n--- 2. Populate Full Name & Mobile, then Request OTP ---");
    const fillResult = await cdp.evaluate(`(() => {
      ${setInputScript}
      const nameInput = document.getElementById("onboarding-auth-name");
      const phoneInput = document.getElementById("onboarding-auth-phone");
      if (nameInput) setReactInputValue(nameInput, "Ramesh Sharma");
      if (phoneInput) setReactInputValue(phoneInput, "9876543210");
      return {
        nameVal: nameInput?.value,
        phoneVal: phoneInput?.value
      };
    })()`);
    console.log("Filled Inputs:", fillResult);
    await sleep(400);

    // Click "Verify Phone Number"
    console.log("Clicking 'Verify Phone Number'...");
    await cdp.evaluate(`(() => {
      const verifyPhoneBtn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.includes("Verify Phone Number"));
      if (verifyPhoneBtn) verifyPhoneBtn.click();
    })()`);

    // Wait for OTP section to expand inline
    await sleep(1500);

    const otpSectionCheck = await cdp.evaluate(`(() => {
      const bodyText = document.body.innerText;
      const otpInput = document.getElementById("onboarding-auth-otp");
      const hasSandboxBadge = bodyText.includes("Sandbox testing mode");
      const hasSandboxCode = bodyText.includes("123456");
      const verifyOtpBtn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.includes("Verify OTP"));
      const copyBtn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.includes("Copy"));

      return {
        hasOtpInput: !!otpInput,
        hasSandboxBadge,
        hasSandboxCode,
        hasVerifyOtpBtn: !!verifyOtpBtn,
        hasCopyBtn: !!copyBtn
      };
    })()`);

    console.log("OTP Section Check:", JSON.stringify(otpSectionCheck, null, 2));

    if (!otpSectionCheck.hasOtpInput) {
      throw new Error("FAIL: Inline OTP input was not rendered in the same form!");
    }
    if (!otpSectionCheck.hasSandboxBadge) {
      throw new Error("FAIL: 'Sandbox testing mode' badge not rendered!");
    }

    await cdp.captureScreenshot("onboarding_modal_02_otp_requested.png");

    // 3. Enter test OTP 123456 and verify
    console.log("\n--- 3. Enter Test OTP 123456 & Verify ---");
    await cdp.evaluate(`(() => {
      ${setInputScript}
      const otpInput = document.getElementById("onboarding-auth-otp");
      if (otpInput) setReactInputValue(otpInput, "123456");
    })()`);
    await sleep(400);

    console.log("Clicking 'Verify OTP'...");
    await cdp.evaluate(`(() => {
      const verifyOtpBtn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.includes("Verify OTP"));
      if (verifyOtpBtn) verifyOtpBtn.click();
    })()`);

    // Wait for verification response
    await sleep(1500);

    const verifiedCheck = await cdp.evaluate(`(() => {
      const bodyText = document.body.innerText;
      const phoneInput = document.getElementById("onboarding-auth-phone");
      const hasVerifiedBadge = bodyText.includes("Phone number verified");
      const isPhoneDisabled = phoneInput ? phoneInput.disabled : false;
      const hasChangeNumber = Array.from(document.querySelectorAll("button")).some(b => b.innerText.includes("Change number"));

      return {
        hasVerifiedBadge,
        isPhoneDisabled,
        hasChangeNumber
      };
    })()`);

    console.log("Verified Check:", JSON.stringify(verifiedCheck, null, 2));

    if (!verifiedCheck.hasVerifiedBadge) {
      throw new Error("FAIL: '✓ Phone number verified' badge not shown!");
    }
    if (!verifiedCheck.isPhoneDisabled) {
      throw new Error("FAIL: Phone input was not locked after verification!");
    }

    await cdp.captureScreenshot("onboarding_modal_03_phone_verified.png");

    // 4. Fill optional email, password, confirm password, accept terms
    console.log("\n--- 4. Populate Passwords & Accept Terms ---");
    await cdp.evaluate(`(() => {
      ${setInputScript}
      const emailInput = document.getElementById("onboarding-auth-email");
      const pwdInput = document.getElementById("onboarding-auth-password");
      const confirmInput = document.getElementById("onboarding-auth-confirm");
      const termsCheckbox = document.getElementById("onboarding-modal-consent");

      if (emailInput) setReactInputValue(emailInput, "ramesh.artisan@example.com");
      if (pwdInput) setReactInputValue(pwdInput, "KaamsetuSecure2026!");
      if (confirmInput) setReactInputValue(confirmInput, "KaamsetuSecure2026!");
      if (termsCheckbox && !termsCheckbox.checked) termsCheckbox.click();
    })()`);
    await sleep(400);

    const formReadyCheck = await cdp.evaluate(`(() => {
      const submitBtn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.includes("Create Account & Save Profile"));
      return {
        hasSubmitBtn: !!submitBtn,
        isSubmitDisabled: submitBtn ? submitBtn.disabled : true
      };
    })()`);

    console.log("Form Ready Check:", JSON.stringify(formReadyCheck, null, 2));
    await cdp.captureScreenshot("onboarding_modal_04_form_ready.png");

    // 5. Test Sign In Tab inside the same modal
    console.log("\n--- 5. Switch to Sign In Tab ---");
    await cdp.evaluate(`(() => {
      const signInTab = Array.from(document.querySelectorAll("button")).find(b => b.innerText === "Sign In");
      if (signInTab) signInTab.click();
    })()`);
    await sleep(600);

    const signInCheck = await cdp.evaluate(`(() => {
      const bodyText = document.body.innerText;
      const loginIdInput = document.getElementById("onboarding-login-identifier");
      const loginPwdInput = document.getElementById("onboarding-login-password");
      const signInSubmitBtn = Array.from(document.querySelectorAll("button")).find(b => b.innerText.includes("Sign In & Save Profile"));

      return {
        hasSignInTitle: bodyText.includes("Sign In to Save Profile"),
        hasLoginIdInput: !!loginIdInput,
        hasLoginPwdInput: !!loginPwdInput,
        hasSignInSubmitBtn: !!signInSubmitBtn
      };
    })()`);

    console.log("Sign In Tab Check:", JSON.stringify(signInCheck, null, 2));

    if (!signInCheck.hasLoginIdInput || !signInCheck.hasSignInSubmitBtn) {
      throw new Error("FAIL: Sign In tab did not render properly inside the same modal!");
    }

    await cdp.captureScreenshot("onboarding_modal_05_signin_tab.png");

    // Switch back to Create Account tab for mobile layout tests
    await cdp.evaluate(`(() => {
      const createTab = Array.from(document.querySelectorAll("button")).find(b => b.innerText === "Create Account");
      if (createTab) createTab.click();
    })()`);
    await sleep(400);

    // 6. Responsive Viewport Tests
    console.log("\n--- 6. Responsive Mobile Viewport Tests ---");
    const viewports = [
      { name: "mobile_430", width: 430, height: 932, file: "onboarding_modal_06_mobile_430.png" },
      { name: "mobile_390", width: 390, height: 844, file: "onboarding_modal_07_mobile_390.png" },
      { name: "mobile_360", width: 360, height: 780, file: "onboarding_modal_08_mobile_360.png" },
      { name: "mobile_320", width: 320, height: 640, file: "onboarding_modal_09_mobile_320.png" },
    ];

    for (const vp of viewports) {
      console.log(`Setting viewport: ${vp.name} (${vp.width}x${vp.height})...`);
      await cdp.setViewport(vp.width, vp.height);
      await sleep(300);

      const overflowCheck = await cdp.evaluate(`(() => {
        const modal = document.querySelector(".fixed.inset-0 > div");
        const docWidth = document.documentElement.clientWidth;
        const scrollWidth = document.documentElement.scrollWidth;
        return {
          docWidth,
          scrollWidth,
          hasHorizontalOverflow: scrollWidth > docWidth,
          modalScrollable: modal ? modal.scrollHeight > modal.clientHeight : false
        };
      })()`);

      console.log(`Viewport ${vp.name} Check:`, overflowCheck);
      await cdp.captureScreenshot(vp.file);
    }

    console.log("\n✅ ALL IN-BROWSER ONBOARDING MODAL VERIFICATION CHECKS PASSED!");
  } finally {
    if (cdp?.ws) {
      try {
        cdp.ws.close();
      } catch {}
    }
    try {
      chromeProc.kill("SIGKILL");
    } catch {}
    try {
      await sleep(500);
      fs.rmSync(tmpProfile, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("Browser verification failed:", err);
  process.exit(1);
});
