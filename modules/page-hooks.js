/**
 * Scrappey Bot Detector - fingerprinting hooks (page world)
 * Registered by background.js only while "Show Fingerprinting" is on. It counts calls and
 * passes them through unchanged. The page collector reads the counts through an event.
 */
(function () {
  'use strict';

  const counts = Object.create(null);
  const fonts = new Set();
  const bump = target => { counts[target] = (counts[target] || 0) + 1; };

  function wrapMethod(owner, name, target, onCall) {
    const descriptor = owner && Object.getOwnPropertyDescriptor(owner, name);
    if (!descriptor || typeof descriptor.value !== 'function' || !descriptor.configurable) return;
    descriptor.value = new Proxy(descriptor.value, {
      apply(fn, self, args) {
        try { onCall ? onCall(self, args) : bump(target); } catch { /* never disturb the page */ }
        return Reflect.apply(fn, self, args);
      }
    });
    Object.defineProperty(owner, name, descriptor);
  }

  function wrapGetter(owner, name, target) {
    const descriptor = owner && Object.getOwnPropertyDescriptor(owner, name);
    if (!descriptor || !descriptor.get || !descriptor.configurable) return;
    descriptor.get = new Proxy(descriptor.get, {
      apply(fn, self, args) {
        bump(target);
        return Reflect.apply(fn, self, args);
      }
    });
    Object.defineProperty(owner, name, descriptor);
  }

  const proto = name => (typeof window[name] === 'function' ? window[name].prototype : null);

  const methods = {
    HTMLCanvasElement: ['toDataURL', 'toBlob'],
    CanvasRenderingContext2D: ['getImageData'],
    WebGLRenderingContext: ['getParameter', 'getSupportedExtensions', 'getShaderPrecisionFormat', 'readPixels'],
    WebGL2RenderingContext: ['getParameter', 'getSupportedExtensions', 'getShaderPrecisionFormat', 'readPixels'],
    OfflineAudioContext: ['startRendering'],
    AudioBuffer: ['getChannelData'],
    AnalyserNode: ['getFloatFrequencyData'],
    FontFaceSet: ['check'],
    RTCPeerConnection: ['createDataChannel', 'createOffer'],
    MediaDevices: ['enumerateDevices'],
    Navigator: ['getBattery', 'getGamepads'],
    Geolocation: ['getCurrentPosition', 'watchPosition'],
    Clipboard: ['read', 'readText'],
    USB: ['getDevices'],
    Date: ['getTimezoneOffset']
  };
  const getters = {
    Navigator: ['userAgent', 'platform', 'vendor', 'language', 'languages', 'plugins', 'mimeTypes',
      'webdriver', 'doNotTrack', 'hardwareConcurrency', 'deviceMemory', 'maxTouchPoints'],
    Screen: ['width', 'height', 'colorDepth', 'pixelDepth', 'availWidth', 'availHeight', 'availLeft', 'availTop']
  };

  for (const [type, names] of Object.entries(methods)) {
    for (const name of names) wrapMethod(proto(type), name, `${type}.${name}`);
  }
  for (const [type, names] of Object.entries(getters)) {
    for (const name of names) wrapGetter(proto(type), name, `${type}.${name}`);
  }
  // Measuring text is normal; measuring it in dozens of fonts is font detection.
  wrapMethod(proto('CanvasRenderingContext2D'), 'measureText', '', self => {
    if (fonts.size < 200) fonts.add(self.font);
    counts['CanvasRenderingContext2D.measureText:fonts'] = fonts.size;
  });

  document.addEventListener('scrappey-detector-read', event => {
    if (event.detail && typeof event.detail === 'object') event.detail.hooks = { ...counts };
  });
})();
