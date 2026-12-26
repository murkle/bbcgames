/*
 * bbc_gamepad.js — Plug-and-play USB / Bluetooth Gamepad & WebHID helper for BBC Micro JS games
 *
 * Supports BOTH:
 *   1. Standard Web Gamepad API (plug-and-play Xbox, DualShock 4, Logitech Attack 3, Switch Pro,
 *      8BitDo, and retro 1/2-button USB joysticks).
 *   2. WebHID direct USB/HID support (based on https://github.com/murkle/utils/tree/master/webhid)
 *      for:
 *        - Sony DualShock 4 & compatible DS4 controllers (18 VID/PIDs, USB & Bluetooth)
 *        - TTS Scratch Controller (ELO00530, VID 0x0C45 / PID 0x7B02)
 *        - Logitech Attack 3 Joystick (VID 0x046D / PID 0xC214)
 *        - Microsoft Xbox 360 & Xbox One USB Controllers (VID 0x045E / PID 0x028E, 0x02FF, etc.)
 *
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BBCGamepad = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // WebHID device filters (exact VID/PIDs from murkle/utils/webhid)
  // ---------------------------------------------------------------------------
  const DUALSHOCK4_FILTERS = [
    // Official Sony DualShock 4 controllers
    { vendorId: 0x054C, productId: 0x0BA0 },
    { vendorId: 0x054C, productId: 0x05C4 },
    { vendorId: 0x054C, productId: 0x09CC },
    { vendorId: 0x054C, productId: 0x05C5 },
    // Razer Raiju
    { vendorId: 0x1532, productId: 0x1000 },
    { vendorId: 0x1532, productId: 0x1007 },
    { vendorId: 0x1532, productId: 0x1004 },
    { vendorId: 0x1532, productId: 0x1009 },
    // Nacon Revolution
    { vendorId: 0x146B, productId: 0x0D01 },
    { vendorId: 0x146B, productId: 0x0D02 },
    { vendorId: 0x146B, productId: 0x0D08 },
    // Third-party DualShock 4 compatible controllers
    { vendorId: 0x0F0D, productId: 0x00EE },
    { vendorId: 0x7545, productId: 0x0104 },
    { vendorId: 0x2E95, productId: 0x7725 },
    { vendorId: 0x11C0, productId: 0x4001 },
    { vendorId: 0x0C12, productId: 0x57AB },
    { vendorId: 0x0C12, productId: 0x0E16 },
    { vendorId: 0x0F0D, productId: 0x0084 },
  ];

  const SCRATCH_FILTERS = [
    // TTS Scratch Controller (product code ELO00530)
    { vendorId: 0x0C45, productId: 0x7B02 },
  ];

  const ATTACK3_FILTERS = [
    // Logitech Attack 3 Joystick
    { vendorId: 0x046D, productId: 0xC214 },
  ];

  const XBOX_FILTERS = [
    // Microsoft Xbox 360 For Windows
    { vendorId: 0x045E, productId: 0x028E },
    // Microsoft Xbox One For Windows
    { vendorId: 0x045E, productId: 0x02FF },
    // Common additional Xbox One / Series USB PIDs
    { vendorId: 0x045E, productId: 0x02D1 },
    { vendorId: 0x045E, productId: 0x02DD },
    { vendorId: 0x045E, productId: 0x02E3 },
    { vendorId: 0x045E, productId: 0x02EA },
    { vendorId: 0x045E, productId: 0x0B12 },
  ];

  const WEBHID_FILTERS = []
    .concat(DUALSHOCK4_FILTERS)
    .concat(SCRATCH_FILTERS)
    .concat(ATTACK3_FILTERS)
    .concat(XBOX_FILTERS);

  function matchesFilterList(vendorId, productId, list) {
    for (let i = 0; i < list.length; ++i) {
      if (list[i].vendorId === vendorId && list[i].productId === productId) return true;
    }
    return false;
  }

  function detectHIDProfile(device) {
    if (!device) return null;
    const vid = device.vendorId;
    const pid = device.productId;
    if (matchesFilterList(vid, pid, SCRATCH_FILTERS)) return "scratch";
    if (matchesFilterList(vid, pid, ATTACK3_FILTERS)) return "attack3";
    if (matchesFilterList(vid, pid, XBOX_FILTERS)) return "xbox";
    if (matchesFilterList(vid, pid, DUALSHOCK4_FILTERS)) return "dualshock4";
    return null;
  }

  function shortLabelForProfile(profile, fallbackName) {
    if (profile === "dualshock4") return "DualShock 4";
    if (profile === "scratch") return "Scratch Controller";
    if (profile === "attack3") return "Attack 3";
    if (profile === "xbox") return "Xbox Controller";
    return fallbackName || "USB Gamepad";
  }

  function isWebHIDSupported() {
    return typeof navigator !== "undefined" && !!navigator.hid && typeof navigator.hid.requestDevice === "function";
  }

  function makeEmptyInputState() {
    return {
      left: false,
      right: false,
      up: false,
      down: false,
      dpadLeft: false,
      dpadRight: false,
      dpadUp: false,
      dpadDown: false,
      stickX: 0,
      stickY: 0,
      primary: false,
      secondary: false,
      start: false,
      select: false,
      anyButton: false,
      knob: null,
      slider: null,
    };
  }

  // ---------------------------------------------------------------------------
  // WebHID raw input report parsers (exact byte layouts from murkle/utils/webhid)
  // ---------------------------------------------------------------------------
  function parseHIDReport(profile, rawData, reportId, deadzone, productId) {
    const s = makeEmptyInputState();
    if (!rawData || rawData.length === 0) return s;
    const data = rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData.buffer || rawData);
    const dz = deadzone !== undefined ? deadzone : 0.35;

    if (profile === "scratch") {
      // TTS Scratch Controller (ELO00530):
      // data[0] = rotary knob (0..255)
      // data[2]: bit0=South, bit1=East, bit2=West, bit3=North
      // data[3]: bit1=Fire
      if (data.length < 4) return s;
      const south = !!(data[2] & 1);
      const east = !!(data[2] & 2);
      const west = !!(data[2] & 4);
      const north = !!(data[2] & 8);
      const fire = !!(data[3] & 2);
      s.dpadUp = north;
      s.dpadDown = south;
      s.dpadLeft = west;
      s.dpadRight = east;
      s.up = north;
      s.down = south;
      s.left = west;
      s.right = east;
      s.primary = fire;
      s.anyButton = fire || north || south || east || west;
      s.knob = data[0];
      return s;
    }

    if (profile === "attack3") {
      // Logitech Attack 3 Joystick (VID 0x046D, PID 0xC214):
      // data[0] = X (0..255), data[1] = Y (0..255), data[2] = throttle slider (0..255)
      // buttons = data[3] | (data[4] << 8) — bits 0..10 (11 buttons)
      if (data.length < 5) return s;
      const ax = (data[0] - 128) / 128;
      const ay = (data[1] - 128) / 128;
      s.stickX = ax;
      s.stickY = ay;
      if (ax < -dz) s.left = true;
      if (ax > dz) s.right = true;
      if (ay < -dz) s.up = true;
      if (ay > dz) s.down = true;
      s.slider = data[2];

      const buttons = data[3] | (data[4] << 8);
      const fire = !!(buttons & (1 << 0));     // Trigger (Button 1)
      const btn2 = !!(buttons & (1 << 1));     // Bottom thumb (Button 2)
      const btn3 = !!(buttons & (1 << 2));     // Top centre (Button 3)
      const btn4 = !!(buttons & (1 << 3));     // Top left (Button 4)
      const btn5 = !!(buttons & (1 << 4));     // Top right (Button 5)
      const btn6 = !!(buttons & (1 << 5));     // Base left-front (Button 6)
      const btn7 = !!(buttons & (1 << 6));     // Base left-back (Button 7)
      const btn8 = !!(buttons & (1 << 7));     // Base front-left (Button 8)
      const btn9 = !!(buttons & (1 << 8));     // Base front-right (Button 9)
      const btn10 = !!(buttons & (1 << 9));    // Base right-back (Button 10)
      const btn11 = !!(buttons & (1 << 10));   // Base right-front (Button 11)

      s.primary = fire || btn3;
      s.secondary = btn2 || btn4 || btn5;
      s.select = btn6 || btn8 || btn10;
      s.start = btn7 || btn9 || btn11;
      s.anyButton = (buttons & 0x7FF) !== 0;
      return s;
    }

    if (profile === "dualshock4") {
      // Sony DualShock 4 & clones (sony-dualshock4.html):
      // USB reportId 0x01 starts at offset 0; Bluetooth reportId 0x11 has 2-byte header (offset 2).
      const off = reportId === 0x11 ? 2 : 0;
      if (data.length < off + 7) return s;

      const ax = (data[off + 0] - 128) / 128;
      const ay = (data[off + 1] - 128) / 128;
      s.stickX = ax;
      s.stickY = ay;
      if (ax < -dz) s.left = true;
      if (ax > dz) s.right = true;
      if (ay < -dz) s.up = true;
      if (ay > dz) s.down = true;

      const buttons = data[off + 4];
      const dPad = buttons & 0x0F;
      const dpadUp = dPad === 7 || dPad === 0 || dPad === 1;
      const dpadRight = dPad === 1 || dPad === 2 || dPad === 3;
      const dpadDown = dPad === 3 || dPad === 4 || dPad === 5;
      const dpadLeft = dPad === 5 || dPad === 6 || dPad === 7;
      s.dpadUp = dpadUp;
      s.dpadRight = dpadRight;
      s.dpadDown = dpadDown;
      s.dpadLeft = dpadLeft;
      if (dpadUp) s.up = true;
      if (dpadDown) s.down = true;
      if (dpadLeft) s.left = true;
      if (dpadRight) s.right = true;

      const square = !!(buttons & 0x10);
      const cross = !!(buttons & 0x20);
      const circle = !!(buttons & 0x40);
      const triangle = !!(buttons & 0x80);

      const r = data[off + 5];
      const l1 = !!(r & 0x01);
      const r1 = !!(r & 0x02);
      const l2 = !!(r & 0x04) || (data.length > off + 7 && data[off + 7] > 128);
      const r2 = !!(r & 0x08) || (data.length > off + 8 && data[off + 8] > 128);
      const share = !!(r & 0x10);
      const options = !!(r & 0x20);
      const l3 = !!(r & 0x40);
      const r3 = !!(r & 0x80);

      const a = data[off + 6];
      const ps = !!(a & 0x01);
      const touchClick = !!(a & 0x02);

      s.primary = cross || square || r1 || r2;
      s.secondary = circle || triangle || l1 || l2;
      s.select = share;
      s.start = options;
      s.anyButton =
        s.primary || s.secondary || share || options || l3 || r3 || ps || touchClick;
      return s;
    }

    if (profile === "xbox") {
      // Microsoft Xbox 360 / Xbox One over USB HID (microsoft_xbox_controller.html):
      // data[0..1] = xLeft (16-bit LE), data[2..3] = yLeft (16-bit LE)
      // data[9] = ltMinusRt (neutral ~128; >176 = LT, <80 = RT)
      // data[10]: bit0=A, bit1=B, bit2=X, bit3=Y, bit4=LB, bit5=RB, bit6=View, bit7=Menu
      // data[11]: bit0=stickLeft, bit1=stickRight; on Xbox 360 bits 2..5 = D-pad hat (0..8)
      // data[12]: on Xbox One = D-pad hat (0..8)
      if (data.length < 12) return s;

      const xLeft = data[1] + data[0] / 256;
      const yLeft = data[3] + data[2] / 256;
      const ax = (xLeft - 128) / 128;
      const ay = (yLeft - 128) / 128;
      s.stickX = ax;
      s.stickY = ay;
      if (ax < -dz) s.left = true;
      if (ax > dz) s.right = true;
      if (ay < -dz) s.up = true;
      if (ay > dz) s.down = true;

      const ltMinusRt = data[9];
      const lt = ltMinusRt > 176;
      const rt = ltMinusRt < 80;

      const btnA = !!(data[10] & 1);
      const btnB = !!(data[10] & 2);
      const btnX = !!(data[10] & 4);
      const btnY = !!(data[10] & 8);
      const btnLB = !!(data[10] & 16);
      const btnRB = !!(data[10] & 32);
      const btnView = !!(data[10] & 64);
      const btnMenu = !!(data[10] & 128);
      const stickLeft = !!(data[11] & 1);
      const stickRight = !!(data[11] & 2);

      // D-pad hat: 0=None, 1=N, 2=NE, 3=E, 4=SE, 5=S, 6=SW, 7=W, 8=NW
      const hat360 = (data[11] >> 2) & 0x0F;
      const hatOne = data.length > 12 ? (data[12] & 0x0F) : 0;
      const hat = (productId === 0x028E)
        ? hat360
        : (hat360 !== 0 ? hat360 : hatOne);

      if (hat >= 1 && hat <= 8) {
        const dpadUp = hat === 8 || hat === 1 || hat === 2;
        const dpadRight = hat === 2 || hat === 3 || hat === 4;
        const dpadDown = hat === 4 || hat === 5 || hat === 6;
        const dpadLeft = hat === 6 || hat === 7 || hat === 8;
        s.dpadUp = dpadUp;
        s.dpadRight = dpadRight;
        s.dpadDown = dpadDown;
        s.dpadLeft = dpadLeft;
        if (dpadUp) s.up = true;
        if (dpadDown) s.down = true;
        if (dpadLeft) s.left = true;
        if (dpadRight) s.right = true;
      }

      s.primary = btnA || btnX || btnRB || rt;
      s.secondary = btnB || btnY || btnLB || lt;
      s.select = btnView;
      s.start = btnMenu;
      s.anyButton =
        s.primary || s.secondary || btnView || btnMenu || stickLeft || stickRight;
      return s;
    }

    return s;
  }

  function isPressed(btn) {
    if (!btn) return false;
    if (typeof btn === "number") return btn > 0.5;
    return !!(btn.pressed || (typeof btn.value === "number" && btn.value > 0.5));
  }

  // Decode standard Gamepad API hat axis (e.g. non-standard DualShock 4 on Linux/macOS, axes[9])
  function decodeHatAxis(val) {
    // Values ~ -1.0 (N), -0.71 (NE), -0.43 (E), -0.14 (SE), 0.14 (S), 0.43 (SW), 0.71 (W), 1.0 (NW), >1.2 neutral
    if (typeof val !== "number" || val < -1.1 || val > 1.1) {
      return { up: false, right: false, down: false, left: false };
    }
    const idx = Math.round(((val + 1) / 2) * 7); // 0..7 clockwise from N
    return {
      up: idx === 7 || idx === 0 || idx === 1,
      right: idx === 1 || idx === 2 || idx === 3,
      down: idx === 3 || idx === 4 || idx === 5,
      left: idx === 5 || idx === 6 || idx === 7,
    };
  }

  class GamepadPoller {
    constructor(options) {
      const o = options || {};
      this.deadzone = o.deadzone !== undefined ? o.deadzone : 0.35;
      this.onConnectionChange = typeof o.onConnectionChange === "function" ? o.onConnectionChange : null;

      this.connected = false;
      this.padCount = 0;
      this.padName = "";
      this.webhidCount = 0;
      this._hidEntries = new Map(); // HIDDevice -> { device, profile, state, onReport }
      this._connectButtons = [];
      this.prev = {
        primary: false,
        secondary: false,
        start: false,
        select: false,
        anyButton: false,
      };

      this._onConnect = () => this._notifyConnection();
      this._onDisconnect = () => this._notifyConnection();
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("gamepadconnected", this._onConnect);
        window.addEventListener("gamepaddisconnected", this._onDisconnect);
      }

      // Auto-reconnect previously authorized WebHID controllers (Scratch, Attack 3, DualShock 4, Xbox)
      this._onHIDConnect = (e) => {
        if (e && e.device) this._attachHIDDevice(e.device);
      };
      this._onHIDDisconnect = (e) => {
        if (e && e.device) this._detachHIDDevice(e.device);
      };
      if (isWebHIDSupported()) {
        try {
          navigator.hid.addEventListener("connect", this._onHIDConnect);
          navigator.hid.addEventListener("disconnect", this._onHIDDisconnect);
          if (typeof navigator.hid.getDevices === "function") {
            navigator.hid.getDevices().then((devices) => {
              for (let i = 0; i < devices.length; ++i) {
                this._attachHIDDevice(devices[i]);
              }
            }).catch(() => {});
          }
        } catch (_) {}
      }
    }

    async _attachHIDDevice(device) {
      if (!device || this._hidEntries.has(device)) return null;
      const profile = detectHIDProfile(device);
      if (!profile) return null;
      try {
        if (!device.opened) await device.open();
      } catch (_) {
        return null;
      }
      if (this._hidEntries.has(device)) return device;
      const entry = {
        device,
        profile,
        state: makeEmptyInputState(),
        onReport: (e) => {
          const data = new Uint8Array(e.data.buffer, e.data.byteOffset || 0, e.data.byteLength || e.data.buffer.byteLength);
          entry.state = parseHIDReport(profile, data, e.reportId, this.deadzone, device.productId);
        },
      };
      device.addEventListener("inputreport", entry.onReport);
      this._hidEntries.set(device, entry);
      this._notifyConnection();
      return device;
    }

    _detachHIDDevice(device) {
      const entry = this._hidEntries.get(device);
      if (!entry) return;
      try { device.removeEventListener("inputreport", entry.onReport); } catch (_) {}
      this._hidEntries.delete(device);
      this._notifyConnection();
    }

    /**
     * Prompt the user via WebHID to connect a DualShock 4, Scratch Controller,
     * Logitech Attack 3, or Microsoft Xbox USB controller.
     */
    async requestWebHID() {
      if (!isWebHIDSupported()) return [];
      try {
        const devices = await navigator.hid.requestDevice({ filters: WEBHID_FILTERS });
        const opened = [];
        for (let i = 0; i < devices.length; ++i) {
          const d = await this._attachHIDDevice(devices[i]);
          if (d) opened.push(d);
        }
        return opened;
      } catch (_) {
        return [];
      }
    }

    /**
     * Optional helper: set DualShock 4 lightbar RGB & rumble (if a DS4 is connected via WebHID).
     */
    setDualShock4Output(lightRumble, heavyRumble, r, g, b) {
      for (const entry of this._hidEntries.values()) {
        if (entry.profile !== "dualshock4" || !entry.device.opened) continue;
        try {
          const payload = new Uint8Array(15);
          payload[0] = 243;
          payload[3] = lightRumble & 0xFF;
          payload[4] = heavyRumble & 0xFF;
          payload[5] = r & 0xFF;
          payload[6] = g & 0xFF;
          payload[7] = b & 0xFF;
          entry.device.sendReport(5, payload);
        } catch (_) {}
      }
    }

    /**
     * Wire a toolbar button to connect WebHID controllers (DualShock 4, Scratch Controller,
     * Logitech Attack 3, Xbox). Automatically hides the button on browsers without WebHID.
     */
    attachConnectButton(btn, focusEl) {
      if (!btn) return;
      if (!isWebHIDSupported()) {
        btn.style.display = "none";
        return;
      }
      btn.style.display = "";
      this._connectButtons.push(btn);
      this._syncConnectButtons();
      btn.addEventListener("click", async () => {
        await this.requestWebHID();
        btn.blur();
        if (focusEl && typeof focusEl.focus === "function") focusEl.focus();
      });
    }

    _syncConnectButtons() {
      const hidConnected = this._hidEntries.size > 0;
      let firstLabel = "";
      if (hidConnected) {
        const first = this._hidEntries.values().next().value;
        firstLabel = shortLabelForProfile(first.profile, first.device.productName);
      }
      for (let i = 0; i < this._connectButtons.length; ++i) {
        const btn = this._connectButtons[i];
        btn.classList.toggle("active", hidConnected);
        btn.textContent = hidConnected ? ("USB: " + firstLabel) : "USB Controller";
      }
    }

    _getPads() {
      if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
        return [];
      }
      const raw = navigator.getGamepads();
      if (!raw) return [];
      const pads = [];
      for (let i = 0; i < raw.length; ++i) {
        if (raw[i] && raw[i].connected !== false) pads.push(raw[i]);
      }
      return pads;
    }

    _notifyConnection() {
      const pads = this._getPads();
      const hidCount = this._hidEntries.size;
      const totalCount = pads.length + hidCount;
      const wasConnected = this.connected;
      const prevCount = this.padCount;
      const prevHid = this.webhidCount;

      this.padCount = totalCount;
      this.webhidCount = hidCount;
      this.connected = totalCount > 0;

      if (hidCount > 0) {
        const first = this._hidEntries.values().next().value;
        this.padName = first.device.productName || shortLabelForProfile(first.profile);
      } else if (pads.length > 0) {
        this.padName = pads[0].id || "USB Gamepad";
      } else {
        this.padName = "";
      }

      this._syncConnectButtons();
      if (
        this.onConnectionChange &&
        (wasConnected !== this.connected || prevCount !== this.padCount || prevHid !== this.webhidCount)
      ) {
        this.onConnectionChange(this.connected, this.padName, this.padCount);
      }
    }

    /**
     * Poll all connected USB/Bluetooth gamepads (Web Gamepad API + WebHID) and return
     * normalized directional + button state plus edge-triggered `justPressed` flags.
     */
    poll() {
      const pads = this._getPads();
      const totalCount = pads.length + this._hidEntries.size;
      if ((totalCount > 0) !== this.connected || totalCount !== this.padCount) {
        this._notifyConnection();
      }

      const dz = this.deadzone;
      let left = false, right = false, up = false, down = false;
      let dpadLeft = false, dpadRight = false, dpadUp = false, dpadDown = false;
      let stickX = 0, stickY = 0;
      let primary = false;   // A / Cross / Square / Fire / RB / RT
      let secondary = false; // B / Circle / Triangle / Thrust / Pick / LB / LT
      let start = false;     // Start / Options / Menu
      let select = false;    // Select / Back / Share / View
      let anyButton = false;
      let knob = null;
      let slider = null;

      // 1) Merge standard Web Gamepad API controllers
      for (let i = 0; i < pads.length; ++i) {
        const p = pads[i];
        const axes = p.axes || [];
        const btns = p.buttons || [];
        const idLow = (p.id || "").toLowerCase();
        const isStd = p.mapping === "standard";
        const isAttack3 = idLow.includes("attack 3") || (idLow.includes("046d") && idLow.includes("c214"));
        const isDS4Raw = !isStd && (idLow.includes("dualshock") || idLow.includes("054c"));

        // Primary stick (axes 0 & 1)
        const ax = axes.length > 0 ? (axes[0] || 0) : 0;
        const ay = axes.length > 1 ? (axes[1] || 0) : 0;
        if (Math.abs(ax) > Math.abs(stickX)) stickX = ax;
        if (Math.abs(ay) > Math.abs(stickY)) stickY = ay;
        if (ax < -dz) left = true;
        if (ax > dz) right = true;
        if (ay < -dz) up = true;
        if (ay > dz) down = true;

        // Attack 3 throttle axis (axes[2] in -1..+1 -> 0..255)
        if (isAttack3 && axes.length > 2 && slider === null) {
          slider = Math.max(0, Math.min(255, Math.round(((axes[2] + 1) * 0.5) * 255)));
        }

        // Standard D-pad (buttons 12..15)
        if (btns.length >= 16) {
          if (isPressed(btns[12])) { dpadUp = true; up = true; }
          if (isPressed(btns[13])) { dpadDown = true; down = true; }
          if (isPressed(btns[14])) { dpadLeft = true; left = true; }
          if (isPressed(btns[15])) { dpadRight = true; right = true; }
        } else if (isDS4Raw && axes.length >= 10) {
          // Non-standard DualShock 4 hat axis (axes[9])
          const h = decodeHatAxis(axes[9]);
          if (h.up) { dpadUp = true; up = true; }
          if (h.down) { dpadDown = true; down = true; }
          if (h.left) { dpadLeft = true; left = true; }
          if (h.right) { dpadRight = true; right = true; }
        }

        // Buttons by controller layout
        if (isStd) {
          if (isPressed(btns[0]) || isPressed(btns[2]) || isPressed(btns[5]) || isPressed(btns[7])) {
            primary = true;
          }
          if (isPressed(btns[1]) || isPressed(btns[3]) || isPressed(btns[4]) || isPressed(btns[6])) {
            secondary = true;
          }
          if (isPressed(btns[9])) start = true;
          if (isPressed(btns[8])) select = true;
        } else if (isAttack3) {
          // Logitech Attack 3 (11 buttons: 0=trigger, 1=thumb, 2=top-mid, 3=top-L, 4=top-R, 5..10=base)
          if (isPressed(btns[0]) || isPressed(btns[2])) primary = true;
          if (isPressed(btns[1]) || isPressed(btns[3]) || isPressed(btns[4])) secondary = true;
          if (isPressed(btns[6]) || isPressed(btns[8]) || isPressed(btns[10])) start = true;
          if (isPressed(btns[5]) || isPressed(btns[7]) || isPressed(btns[9])) select = true;
        } else if (isDS4Raw) {
          // Non-standard DualShock 4 (0=Square, 1=Cross, 2=Circle, 3=Triangle, 4=L1, 5=R1, 6=L2, 7=R2, 8=Share, 9=Options)
          if (isPressed(btns[0]) || isPressed(btns[1]) || isPressed(btns[5]) || isPressed(btns[7])) primary = true;
          if (isPressed(btns[2]) || isPressed(btns[3]) || isPressed(btns[4]) || isPressed(btns[6])) secondary = true;
          if (isPressed(btns[9])) start = true;
          if (isPressed(btns[8])) select = true;
        } else {
          // Generic / retro USB joystick fallback
          if (isPressed(btns[0]) || isPressed(btns[2])) primary = true;
          if (isPressed(btns[1]) || isPressed(btns[3]) || isPressed(btns[4])) secondary = true;
          if (isPressed(btns[9]) || isPressed(btns[7]) || isPressed(btns[10])) start = true;
          if (isPressed(btns[8]) || isPressed(btns[6])) select = true;
        }

        for (let b = 0; b < btns.length; ++b) {
          if (isPressed(btns[b])) { anyButton = true; break; }
        }
      }

      // 2) Merge WebHID controllers (DualShock 4, Scratch Controller, Logitech Attack 3, Xbox)
      for (const entry of this._hidEntries.values()) {
        const hs = entry.state;
        if (hs.left) left = true;
        if (hs.right) right = true;
        if (hs.up) up = true;
        if (hs.down) down = true;
        if (hs.dpadLeft) dpadLeft = true;
        if (hs.dpadRight) dpadRight = true;
        if (hs.dpadUp) dpadUp = true;
        if (hs.dpadDown) dpadDown = true;
        if (Math.abs(hs.stickX) > Math.abs(stickX)) stickX = hs.stickX;
        if (Math.abs(hs.stickY) > Math.abs(stickY)) stickY = hs.stickY;
        if (hs.primary) primary = true;
        if (hs.secondary) secondary = true;
        if (hs.start) start = true;
        if (hs.select) select = true;
        if (hs.anyButton) anyButton = true;
        if (hs.knob !== null) knob = hs.knob;
        if (hs.slider !== null) slider = hs.slider;
      }

      const justPressed = {
        primary: primary && !this.prev.primary,
        secondary: secondary && !this.prev.secondary,
        start: start && !this.prev.start,
        select: select && !this.prev.select,
        anyButton: anyButton && !this.prev.anyButton,
      };

      this.prev.primary = primary;
      this.prev.secondary = secondary;
      this.prev.start = start;
      this.prev.select = select;
      this.prev.anyButton = anyButton;

      return {
        connected: this.connected,
        padName: this.padName,
        left,
        right,
        up,
        down,
        dpadLeft,
        dpadRight,
        dpadUp,
        dpadDown,
        stickX,
        stickY,
        primary,
        secondary,
        start,
        select,
        anyButton,
        knob,
        slider,
        justPressed,
      };
    }

    destroy() {
      if (typeof window !== "undefined" && window.removeEventListener) {
        window.removeEventListener("gamepadconnected", this._onConnect);
        window.removeEventListener("gamepaddisconnected", this._onDisconnect);
      }
      if (isWebHIDSupported()) {
        try {
          navigator.hid.removeEventListener("connect", this._onHIDConnect);
          navigator.hid.removeEventListener("disconnect", this._onHIDDisconnect);
        } catch (_) {}
      }
      for (const entry of this._hidEntries.values()) {
        try { entry.device.removeEventListener("inputreport", entry.onReport); } catch (_) {}
      }
      this._hidEntries.clear();
    }
  }

  return {
    GamepadPoller,
    WEBHID_FILTERS,
    DUALSHOCK4_FILTERS,
    SCRATCH_FILTERS,
    ATTACK3_FILTERS,
    XBOX_FILTERS,
    detectHIDProfile,
    parseHIDReport,
    isWebHIDSupported,
  };
});
