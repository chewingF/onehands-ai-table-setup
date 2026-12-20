(() => {
  'use strict';

  const quietZone = 4;
  const qrPixels = 720;
  const displayWidth = 300;
  const frameSize = 960;
  const frameInterval = 150;
  const cameraUnavailable = '当前页面无法使用相机。可用系统浏览器打开在线试玩，或粘贴联机代码。';

  function render(canvas, text) {
    const symbol = globalThis.qrcode(0, 'L');
    symbol.addData(text, 'Byte');
    symbol.make();
    const modules = symbol.getModuleCount();
    const side = modules + quietZone * 2;
    const step = Math.max(1, Math.floor(qrPixels / side));
    canvas.width = canvas.height = side * step;
    // Keep each module aligned with display pixels when the panel has enough space.
    const displayStep = Math.max(2, Math.floor(displayWidth / side));
    canvas.style.width = (side * displayStep) + 'px';
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法绘制二维码，可使用联机代码。');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000';
    for (let row = 0; row < modules; row++) {
      for (let column = 0; column < modules; column++) {
        if (symbol.isDark(row, column)) context.fillRect((column + quietZone) * step, (row + quietZone) * step, step, step);
      }
    }
  }

  function canScan() {
    return globalThis.isSecureContext === true &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof globalThis.jsQR === 'function';
  }

  function cameraError(error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
      return '无法使用相机。请允许当前网页使用相机，或粘贴联机代码。';
    }
    if (error?.name === 'NotFoundError') return '找不到可用相机。可以粘贴联机代码。';
    if (error?.name === 'NotReadableError') return '相机暂时不可用。可关闭占用相机的应用，或粘贴联机代码。';
    return cameraUnavailable;
  }

  function scan(video, { accept, onCode, onError }) {
    let stopped = false;
    let stream = null;
    let timer;
    let detector;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', {willReadFrequently:true});

    function stopTracks(media) {
      for (const track of media.getTracks()) {
        track.removeEventListener('ended', cameraEnded);
        track.stop();
      }
    }

    function stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stop);
      if (stream) {
        stopTracks(stream);
        if (video.srcObject === stream) {
          video.pause();
          video.srcObject = null;
        }
      }
    }

    function onVisibility() {
      if (document.hidden) stop();
    }

    function cameraEnded() {
      if (stopped) return;
      stop();
      onError('相机连接已中断。可重开相机，或粘贴联机代码。');
    }

    async function decode() {
      if (detector) {
        try {
          const native = (await detector.detect(canvas)).map(result => result.rawValue).find(accept);
          if (native) return native;
        } catch {
          detector = null;
        }
      }
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const code = globalThis.jsQR(image.data, image.width, image.height, {inversionAttempts:'dontInvert'})?.data;
      return code && accept(code) ? code : undefined;
    }

    async function frame() {
      if (stopped) return;
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (width && height && video.readyState >= 2) {
        const scale = Math.min(1, frameSize / Math.max(width, height));
        const scaledWidth = Math.max(1, Math.round(width * scale));
        const scaledHeight = Math.max(1, Math.round(height * scale));
        if (canvas.width !== scaledWidth || canvas.height !== scaledHeight) {
          canvas.width = scaledWidth;
          canvas.height = scaledHeight;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const code = await decode();
        if (stopped) return;
        if (code) {
          stop();
          onCode(code);
          return;
        }
      }
      if (!stopped) timer = setTimeout(capture, frameInterval);
    }

    function capture() {
      void frame().catch(error => {
        if (stopped) return;
        stop();
        onError(cameraError(error));
      });
    }

    async function begin() {
      if (!canScan() || !context) throw new Error(cameraUnavailable);
      if (document.hidden) {
        stop();
        return;
      }
      try { detector = new globalThis.BarcodeDetector({formats:['qr_code']}); }
      catch { /* jsQR also supports browsers without native QR decoding. */ }
      const media = await navigator.mediaDevices.getUserMedia({
        audio:false, video:{facingMode:{ideal:'environment'}, width:{ideal:1280}, height:{ideal:720}}
      });
      if (stopped) {
        stopTracks(media);
        return;
      }
      stream = media;
      for (const track of stream.getVideoTracks()) track.addEventListener('ended', cameraEnded, {once:true});
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      capture();
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stop);
    void begin().catch(error => {
      if (stopped) return;
      stop();
      onError(cameraError(error));
    });
    return {stop};
  }

  window.LanQr = Object.freeze({render, canScan, scan});
})();
