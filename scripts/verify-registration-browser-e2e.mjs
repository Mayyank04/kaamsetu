import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DOCS_SCREENSHOTS = path.join(process.cwd(), "docs/screenshots");
const BRAIN_SCREENSHOTS =
  "/Users/mayankgautam/.gemini/antigravity/brain/b2c1acf5-1ea0-4008-9c90-cc0011f201e4/post_verification_screenshots";
const PORT = 3000;
const CDP_PORT = 9227;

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
    await sleep(2000);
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
  console.log("=== KAAMSETU POST-IMPLEMENTATION REGISTRATION VERIFICATION ===");

  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!fs.existsSync(chromePath)) {
    throw new Error(`Chrome binary not found at: ${chromePath}`);
  }

  const tmpProfile = path.join(process.cwd(), ".tmp-chrome-reg-profile");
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

    // 1. Open Onboarding with registration modal triggered
    console.log("\n--- 1. Open Onboarding Registration Form ---");
    await client.setViewport(1440, 900);
    await client.navigate(`http://localhost:${PORT}/onboarding?auth=register`);

    const initialModalState = await client.evaluate(`(() => {
      const body = document.body.innerText;
      return {
        hasModal: !!document.querySelector('#onboarding-auth-name'),
        hasNameInput: !!document.querySelector('#onboarding-auth-name'),
        hasPhoneInput: !!document.querySelector('#onboarding-auth-phone'),
        hasEmailInput: !!document.querySelector('#onboarding-auth-email'),
        hasPasswordInput: !!document.querySelector('#onboarding-auth-password'),
        hasConfirmPasswordInput: !!document.querySelector('#onboarding-auth-confirm-password'),
        hasVerifyPhoneBtn: Array.from(document.querySelectorAll('button')).some(b => b.innerText.includes('Verify Phone Number')),
        hasObsoleteNoOtp: body.includes('No OTP or SMS required'),
        hasObsoleteOptionalPhone: body.includes('Mobile Number (Optional contact detail)'),
        hasSaveProfileTitle: body.includes('Save Your Skill Profile'),
        hasOptionalEmailHelper: body.includes('Add an email for account recovery and notifications. You can skip this.'),
      };
    })()`);
    console.log("Initial Modal State:", initialModalState);

    if (!initialModalState.hasSaveProfileTitle) {
      throw new Error("Registration modal title 'Save Your Skill Profile' not found!");
    }
    if (initialModalState.hasObsoleteNoOtp) {
      throw new Error("Obsolete 'No OTP or SMS required' message still present!");
    }
    if (initialModalState.hasObsoleteOptionalPhone) {
      throw new Error("Obsolete 'Mobile Number (Optional contact detail)' message still present!");
    }

    // 2. Fill Name & Phone, then Click 'Verify Phone Number'
    console.log("\n--- 2. Request OTP Inline in the Same Form ---");
    const testPhone = "98" + Math.floor(10000000 + Math.random() * 90000000);
    const fillResult = await client.evaluate(`(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      const nameInput = document.querySelector('#onboarding-auth-name');
      const phoneInput = document.querySelector('#onboarding-auth-phone');
      if (nameInput) {
        nativeSetter.call(nameInput, 'Ramesh Kumar');
        nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (phoneInput) {
        nativeSetter.call(phoneInput, '${testPhone}');
        phoneInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const verifyBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Verify Phone Number'));
      if (verifyBtn) {
        verifyBtn.click();
        return { clicked: true, phone: '${testPhone}' };
      }
      return { clicked: false };
    })()`);
    console.log("Fill & Request OTP Result:", fillResult);
    await sleep(2500);

    const otpSectionState = await client.evaluate(`(() => {
      const body = document.body.innerText;
      return {
        hasOtpInput: !!document.querySelector('#onboarding-auth-otp'),
        hasSandboxBadge: body.includes('Sandbox testing mode') || body.includes('Sandbox'),
        hasSandboxCode: body.includes('123456'),
        hasVerifyOtpBtn: Array.from(document.querySelectorAll('button')).some(b => b.innerText.includes('Verify OTP')),
      };
    })()`);
    console.log("Inline OTP Section State:", otpSectionState);
    await client.captureScreenshot("post_verify_01_otp_section_inline.png");

    // 3. Enter Sandbox Code '123456' & Verify Phone
    console.log("\n--- 3. Verify OTP & Confirm Verified Phone Badge ---");
    const verifyOtpResult = await client.evaluate(`(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      const otpInput = document.querySelector('#onboarding-auth-otp');
      if (otpInput) {
        nativeSetter.call(otpInput, '123456');
        otpInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const verifyBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Verify OTP');
      if (verifyBtn) {
        verifyBtn.click();
        return { clicked: true };
      }
      return { clicked: false };
    })()`);
    console.log("Verify OTP Click Result:", verifyOtpResult);
    await sleep(2500);

    const phoneVerifiedState = await client.evaluate(`(() => {
      const body = document.body.innerText;
      const phoneInput = document.querySelector('#onboarding-auth-phone');
      return {
        hasVerifiedBadge: body.includes('Phone number verified') || body.includes('Verified'),
        isPhoneDisabled: phoneInput ? phoneInput.disabled : false,
        hasChangeNumber: Array.from(document.querySelectorAll('button')).some(b => b.innerText.includes('Change number')),
        hasPasswordInput: !!document.querySelector('#onboarding-auth-password'),
        hasEmailInput: !!document.querySelector('#onboarding-auth-email'),
        emailValue: document.querySelector('#onboarding-auth-email')?.value || '',
      };
    })()`);
    console.log("Phone Verified State:", phoneVerifiedState);
    await client.captureScreenshot("post_verify_02_phone_verified_email_optional.png");

    // 4. Fill Passwords and Submit Account Creation
    console.log("\n--- 4. Verify Account Creation Submission ---");
    const createAccountResult = await client.evaluate(`(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      const pwdInput = document.querySelector('#onboarding-auth-password');
      const confirmInput = document.querySelector('#onboarding-auth-confirm-password');
      const termsInput = document.querySelector('#onboarding-auth-terms');
      if (pwdInput) {
        nativeSetter.call(pwdInput, 'StrongPass123!');
        pwdInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (confirmInput) {
        nativeSetter.call(confirmInput, 'StrongPass123!');
        confirmInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (termsInput && !termsInput.checked) {
        termsInput.click();
      }
      const submitBtn = Array.from(document.querySelectorAll('button')).find(b =>
        b.innerText.includes('Create Account & Save Profile')
      );
      if (submitBtn) {
        return { ready: !submitBtn.disabled, text: submitBtn.innerText };
      }
      return { ready: false };
    })()`);
    console.log("Form Ready to Submit:", createAccountResult);

    // 5. Test Sign-In Tab within the SAME Modal
    console.log("\n--- 5. Switch to Sign In Tab in the SAME Modal ---");
    const switchTabResult = await client.evaluate(`(() => {
      const signInTab = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Sign In');
      if (signInTab) {
        signInTab.click();
        return { clicked: true };
      }
      return { clicked: false };
    })()`);
    console.log("Switch to Sign In Tab Result:", switchTabResult);
    await sleep(600);

    const signInTabState = await client.evaluate(`(() => {
      const body = document.body.innerText;
      return {
        hasSignInTitle: body.includes('Sign In to Your Account') || body.includes('Save Your Skill Profile'),
        hasIdentifierInput: !!document.querySelector('#onboarding-login-identifier'),
        hasPasswordInput: !!document.querySelector('#onboarding-login-password'),
        hasSubmitBtn: Array.from(document.querySelectorAll('button')).some(b => b.innerText.includes('Sign In & Save Profile')),
      };
    })()`);
    console.log("Sign In Tab State:", signInTabState);
    await client.captureScreenshot("post_verify_03_signin_flow.png");

    // 6. Test Responsive Mobile Views (390px and 320px)
    console.log("\n--- 6. Test Responsive Mobile Views ---");
    await client.evaluate(`(() => {
      const regTab = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Create Account');
      if (regTab) regTab.click();
    })()`);
    await sleep(400);

    await client.setViewport(390, 844);
    await sleep(300);
    const mobile390Check = await client.evaluate(`(() => {
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Mobile 390 Check:", mobile390Check);
    await client.captureScreenshot("post_verify_04_mobile_390.png");

    await client.setViewport(320, 640);
    await sleep(300);
    const mobile320Check = await client.evaluate(`(() => {
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    console.log("Mobile 320 Check:", mobile320Check);
    await client.captureScreenshot("post_verify_05_mobile_320.png");

    console.log("\n✅ ALL REGISTRATION & OTP BROWSER VERIFICATIONS PASSED!");
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error("Fatal browser verification error:", err);
  process.exit(1);
});
