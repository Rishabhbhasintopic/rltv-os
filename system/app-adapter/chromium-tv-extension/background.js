const BACKEND = "http://127.0.0.1:8765";
let cachedTheme = "light";
let cachedBrightness = 100;
let cachedBrightnessBackend = "software";
let cachedBindings = {};
let ws = null;
let wsReconnectTimer = null;

function broadcastToTabs(msg) {
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (tab.id != null) {
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
      }
    }
  });
}

async function refreshBackendState() {
  try {
    const [sRes, bRes] = await Promise.all([
      fetch(`${BACKEND}/api/settings`),
      fetch(`${BACKEND}/api/remote/bindings`)
    ]);
    if (sRes.ok) {
      const sData = await sRes.json();
      if (sData && (sData.theme === "dark" || sData.theme === "light")) {
        cachedTheme = sData.theme;
      }
      if (sData && typeof sData.brightnessPercent === "number") {
        cachedBrightness = sData.brightnessPercent;
      }
    }
    if (bRes.ok) {
      const bData = await bRes.json();
      if (bData && bData.bindings && typeof bData.bindings === "object") {
        cachedBindings = bData.bindings;
      }
    }
  } catch {
    // backend may still be starting
  }
}

function connectWs() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  try {
    ws = new WebSocket("ws://127.0.0.1:8765/ws");
    ws.onopen = () => {
      refreshBackendState();
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "PHONE_EDIT" && !msg.launcher && /^[\w-]{32}$/.test(msg.ticket)) {
          deliverPhoneEdit(msg.ticket).catch(() => {});
        } else if (msg.type === "REMOTE_KEY" && /CEC|companion/i.test(msg.deviceName || "")) {
          chrome.tabs.query({active: true, lastFocusedWindow: true}, tabs => {
            if (tabs[0]?.id != null) chrome.tabs.sendMessage(tabs[0].id, msg).catch(() => {});
          });
        } else if (msg.type === "TV_POWER_STATE") {
          broadcastToTabs(msg);
        } else if (msg.type === "VOLUME_OSD") {
          if (msg.theme === "dark" || msg.theme === "light") cachedTheme = msg.theme;
          broadcastToTabs(msg);
        } else if (msg.type === "THEME_CHANGE" && (msg.theme === "dark" || msg.theme === "light")) {
          cachedTheme = msg.theme;
          broadcastToTabs(msg);
        } else if (msg.type === "BRIGHTNESS_OSD" && typeof msg.brightnessPercent === "number") {
          cachedBrightness = msg.brightnessPercent;
          cachedBrightnessBackend = msg.activeBackend || "software";
          broadcastToTabs(msg);
        } else if (msg.type === "BINDINGS_UPDATED" && msg.bindings) {
          cachedBindings = msg.bindings;
          broadcastToTabs(msg);
        } else if (msg.type === "NAVIGATE_URL" && msg.url) {
          chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0] && tabs[0].id != null) {
              chrome.tabs.update(tabs[0].id, { url: msg.url }).catch(() => {});
            }
          });
        }
      } catch {
        // ignore
      }
    };
    ws.onclose = () => {
      ws = null;
      if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
      wsReconnectTimer = setTimeout(connectWs, 3500);
    };
    ws.onerror = () => {
      try { ws.close(); } catch {}
    };
  } catch {
    if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
    wsReconnectTimer = setTimeout(connectWs, 4000);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "RLTV_GET_INIT") {
    refreshBackendState().finally(() => {
      sendResponse({ theme: cachedTheme, bindings: cachedBindings, brightnessPercent: cachedBrightness, brightnessBackend: cachedBrightnessBackend });
    });
    return true;
  }

  if (msg.type === "RLTV_VOLUME_CMD") {
    fetch(`${BACKEND}/api/audio/volume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(msg.payload || {})
    })
      .then((r) => r.json())
      .then((d) => sendResponse({ ok: true, data: d }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === "RLTV_SWITCH_APP") {
    fetch(`${BACKEND}/api/apps/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appId: msg.appId || "launcher",
        query: msg.query || "",
        spawnRealProcess: true
      })
    })
      .then((r) => r.json())
      .then((d) => {
        if (d && !d.supervised && d.navigateUrl && sender.tab && sender.tab.id != null) {
          chrome.tabs.update(sender.tab.id, { url: d.navigateUrl }).catch(() => {});
        }
        sendResponse({ ok: true, data: d });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === "RLTV_EXEC_TASK") {
    fetch(`${BACKEND}/api/remote/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task: msg.task,
        source: msg.source || "extension",
        key: msg.key || ""
      })
    })
      .then((r) => r.json())
      .then((d) => {
        if (d && !d.supervised && d.navigateUrl && sender.tab && sender.tab.id != null) {
          chrome.tabs.update(sender.tab.id, { url: d.navigateUrl }).catch(() => {});
        }
        sendResponse({ ok: true, data: d });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});

refreshBackendState();
connectWs();

// Ask only the active tab whether it can accept text. Do not fan out text to
// inactive tabs, WebSocket observers or web pages with no editable field.
async function deliverPhoneEdit(ticket) {
  const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
  if (tab?.id == null) return;
  const target = await chrome.tabs.sendMessage(tab.id, {type: "PHONE_FOCUS", ticket});
  if (!target?.ready) return;
  const result = await fetch(BACKEND + "/api/connectivity/edit/" + ticket, {method:"POST", cache:"no-store"});
  if (!result.ok) return;
  const {receipt, ...edit} = await result.json();
  let applied = false;
  try {
    const reply = await chrome.tabs.sendMessage(tab.id, {type:"PHONE_TYPE", ticket, edit});
    applied = reply?.applied === true;
  } finally {
    await fetch(BACKEND + "/api/connectivity/edit/" + ticket + "/result", {
      method:"POST", cache:"no-store", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({receipt, applied})
    });
  }
}
