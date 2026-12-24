/*
 * bbc_gamepad.js — Plug-and-play USB / Bluetooth Gamepad helper for BBC Micro JS games
 *
 * Works with standard USB gamepads (Xbox, PlayStation, Switch Pro, 8BitDo, Logitech)
 * as well as retro 1-button / 2-button USB joysticks (Competition Pro, Atari USB, etc.).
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

  function isPressed(btn) {
    if (!btn) return false;
    if (typeof btn === "number") return btn > 0.5;
    return !!(btn.pressed || (typeof btn.value === "number" && btn.value > 0.5));
  }

  class GamepadPoller {
    constructor(options) {
      const o = options || {};
      this.deadzone = o.deadzone !== undefined ? o.deadzone : 0.35;
      this.onConnectionChange = typeof o.onConnectionChange === "function" ? o.onConnectionChange : null;

      this.connected = false;
      this.padCount = 0;
      this.padName = "";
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
      const wasConnected = this.connected;
      const prevCount = this.padCount;
      this.padCount = pads.length;
      this.connected = pads.length > 0;
      this.padName = pads.length > 0 ? (pads[0].id || "USB Gamepad") : "";
      if (this.onConnectionChange && (wasConnected !== this.connected || prevCount !== this.padCount)) {
        this.onConnectionChange(this.connected, this.padName, this.padCount);
      }
    }

    /**
     * Poll all connected USB/Bluetooth gamepads and return normalized directional + button state
     * plus edge-triggered `justPressed` flags for menu/pause actions.
     */
    poll() {
      const pads = this._getPads();
      if ((pads.length > 0) !== this.connected || pads.length !== this.padCount) {
        this._notifyConnection();
      }

      const dz = this.deadzone;
      let left = false, right = false, up = false, down = false;
      let dpadLeft = false, dpadRight = false, dpadUp = false, dpadDown = false;
      let stickX = 0, stickY = 0;
      let primary = false;   // A / Cross / X / Fire / RB / RT
      let secondary = false; // B / Circle / Y / Thrust / Pick / LB / LT
      let start = false;     // Start / Options
      let select = false;    // Select / Back / Share
      let anyButton = false;

      for (let i = 0; i < pads.length; ++i) {
        const p = pads[i];
        const axes = p.axes || [];
        const btns = p.buttons || [];
        const isStd = p.mapping === "standard";

        // Primary stick (axes 0 & 1)
        const ax = axes.length > 0 ? (axes[0] || 0) : 0;
        const ay = axes.length > 1 ? (axes[1] || 0) : 0;
        if (Math.abs(ax) > Math.abs(stickX)) stickX = ax;
        if (Math.abs(ay) > Math.abs(stickY)) stickY = ay;
        if (ax < -dz) left = true;
        if (ax > dz) right = true;
        if (ay < -dz) up = true;
        if (ay > dz) down = true;

        // Standard D-pad (buttons 12..15)
        if (btns.length >= 16) {
          if (isPressed(btns[12])) { dpadUp = true; up = true; }
          if (isPressed(btns[13])) { dpadDown = true; down = true; }
          if (isPressed(btns[14])) { dpadLeft = true; left = true; }
          if (isPressed(btns[15])) { dpadRight = true; right = true; }
        }

        // Standard face/shoulder/trigger buttons + retro 1/2-button USB joysticks
        if (isStd) {
          if (isPressed(btns[0]) || isPressed(btns[2]) || isPressed(btns[5]) || isPressed(btns[7])) {
            primary = true;
          }
          if (isPressed(btns[1]) || isPressed(btns[3]) || isPressed(btns[4]) || isPressed(btns[6])) {
            secondary = true;
          }
          if (isPressed(btns[9])) start = true;
          if (isPressed(btns[8])) select = true;
        } else {
          // Generic/retro USB joystick fallback:
          // button 0 / 2 = primary fire, button 1 / 3 = secondary/thrust, button 8/9 = select/start
          if (isPressed(btns[0]) || isPressed(btns[2])) primary = true;
          if (isPressed(btns[1]) || isPressed(btns[3])) secondary = true;
          if (isPressed(btns[9]) || isPressed(btns[7])) start = true;
          if (isPressed(btns[8]) || isPressed(btns[6])) select = true;
        }

        for (let b = 0; b < btns.length; ++b) {
          if (isPressed(btns[b])) { anyButton = true; break; }
        }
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
        justPressed,
      };
    }

    destroy() {
      if (typeof window !== "undefined" && window.removeEventListener) {
        window.removeEventListener("gamepadconnected", this._onConnect);
        window.removeEventListener("gamepaddisconnected", this._onDisconnect);
      }
    }
  }

  return { GamepadPoller };
});
