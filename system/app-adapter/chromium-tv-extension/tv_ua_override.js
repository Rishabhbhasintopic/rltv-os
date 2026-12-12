(function () {
  if (!window.location.hostname.includes("youtube.com")) return;

  // 1. Consistent Smart TV User-Agent & platform for YouTube TV Leanback (preserves Google TV auth)
  const tvUA = "Mozilla/5.0 (SMART-TV; Linux; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/5.0 TV Safari/537.36";
  try {
    Object.defineProperty(navigator, "userAgent", { get: () => tvUA, configurable: true });
    Object.defineProperty(navigator, "platform", { get: () => "Linux armv7l", configurable: true });
    Object.defineProperty(navigator, "userAgentData", { get: () => undefined, configurable: true });
  } catch (e) {}

  // 2. YouTube TV Leanback (TVHTML5) Ad-Pruner
  // Strips adPlacements, playerAds, adSlots, adBreakParams, and sponsored feed cards from
  // player/browse/next JSON payloads WITHOUT touching OAuth, account, lounge, or cookies.
  const AD_KEYS = new Set([
    "adPlacements",
    "playerAds",
    "adSlots",
    "adBreakHeartbeatParams",
    "adBreakParams",
    "adThrottlingParameters",
    "adSafetyReason"
  ]);

  const AD_RENDERER_KEYS = [
    "adSlotRenderer",
    "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer",
    "displayAdRenderer",
    "inFeedAdLayoutRenderer",
    "compactPromotedVideoRenderer",
    "actionCompanionAdRenderer",
    "tvMastheadRenderer",
    "statementBannerRenderer",
    "bannerPromoRenderer",
    "brandVideoShelfRenderer"
  ];

  function isAdItem(item) {
    if (!item || typeof item !== "object") return false;
    for (let i = 0; i < AD_RENDERER_KEYS.length; i++) {
      if (Object.prototype.hasOwnProperty.call(item, AD_RENDERER_KEYS[i])) {
        return true;
      }
    }
    return false;
  }

  function pruneAdsInPlace(obj, depth) {
    if (!obj || typeof obj !== "object" || depth > 14) return obj;
    if (Array.isArray(obj)) {
      for (let i = obj.length - 1; i >= 0; i--) {
        if (isAdItem(obj[i])) {
          obj.splice(i, 1);
        } else if (obj[i] && typeof obj[i] === "object") {
          pruneAdsInPlace(obj[i], depth + 1);
        }
      }
      return obj;
    }
    for (const key of Object.keys(obj)) {
      if (AD_KEYS.has(key)) {
        delete obj[key];
      } else if (obj[key] && typeof obj[key] === "object") {
        if (isAdItem(obj[key])) {
          delete obj[key];
        } else {
          pruneAdsInPlace(obj[key], depth + 1);
        }
      }
    }
    return obj;
  }

  function looksLikeAdPayload(str) {
    if (typeof str !== "string" || str.length < 32) return false;
    return (
      str.includes("adPlacements") ||
      str.includes("playerAds") ||
      str.includes("adSlots") ||
      str.includes("adSlotRenderer") ||
      str.includes("tvMastheadRenderer") ||
      str.includes("inFeedAdLayoutRenderer") ||
      str.includes("adBreakHeartbeatParams")
    );
  }

  // Hook JSON.parse for YouTube TV player/browse responses
  const origParse = JSON.parse;
  JSON.parse = function (text, reviver) {
    const result = origParse.call(this, text, reviver);
    try {
      if (result && typeof result === "object" && looksLikeAdPayload(text)) {
        pruneAdsInPlace(result, 0);
      }
    } catch (e) {}
    return result;
  };

  // Hook Response.prototype.json
  const origRespJson = Response.prototype.json;
  Response.prototype.json = function () {
    return origRespJson.apply(this, arguments).then((data) => {
      try {
        if (data && typeof data === "object") {
          if (
            data.adPlacements ||
            data.playerAds ||
            data.adSlots ||
            data.adBreakHeartbeatParams ||
            data.contents ||
            data.continuationContents
          ) {
            pruneAdsInPlace(data, 0);
          }
        }
      } catch (e) {}
      return data;
    });
  };

  // Hook Response.prototype.text (YouTube TV frequently calls resp.text() -> JSON.parse)
  const origRespText = Response.prototype.text;
  Response.prototype.text = function () {
    return origRespText.apply(this, arguments).then((txt) => {
      try {
        if (looksLikeAdPayload(txt)) {
          let prefix = "";
          let body = txt;
          if (body.startsWith(")]}\x27")) {
            const nl = body.indexOf("\n");
            if (nl !== -1) {
              prefix = body.slice(0, nl + 1);
              body = body.slice(nl + 1);
            }
          }
          const parsed = origParse(body);
          pruneAdsInPlace(parsed, 0);
          return prefix + JSON.stringify(parsed);
        }
      } catch (e) {}
      return txt;
    });
  };

  // Hook window.ytInitialPlayerResponse assignment if present
  try {
    let _ytPlayerResp;
    Object.defineProperty(window, "ytInitialPlayerResponse", {
      configurable: true,
      get() {
        return _ytPlayerResp;
      },
      set(val) {
        try {
          if (val && typeof val === "object") pruneAdsInPlace(val, 0);
        } catch (e) {}
        _ytPlayerResp = val;
      }
    });
  } catch (e) {}

  // 3. Fallback auto-skipper if YouTube ever serves an inline SSAI ad segment
  const skipActiveAd = () => {
    try {
      const adShowing =
        document.querySelector(".ad-showing") ||
        document.querySelector(".ad-interrupting") ||
        document.querySelector("ytlr-ad-overlay-renderer");
      if (adShowing) {
        const video = document.querySelector("video");
        if (video && isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.1) {
          video.muted = true;
          video.currentTime = video.duration;
        }
        const skipBtn = document.querySelector(
          ".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, [class*=\"skip-button\"]"
        );
        if (skipBtn && typeof skipBtn.click === "function") {
          skipBtn.click();
        }
      }
    } catch (e) {}
  };

  setInterval(skipActiveAd, 400);
})();
