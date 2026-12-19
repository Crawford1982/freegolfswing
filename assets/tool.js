(function () {
  'use strict';

  const input = document.getElementById('swing-video');
  if (!input) return;

  const analyser = document.getElementById('analyser');
  const video = document.getElementById('swing-player');
  const canvas = document.getElementById('swing-overlay');
  const stage = video.closest('.stage');
  const ctx = canvas.getContext('2d');
  const timeline = document.getElementById('timeline');
  const currentTime = document.getElementById('current-time');
  const durationEl = document.getElementById('duration');
  const status = document.getElementById('tool-status');
  const progress = document.getElementById('scan-progress');
  const angleResult = document.getElementById('angle-result');
  const peakResult = document.getElementById('peak-result');
  const differenceResult = document.getElementById('difference-result');
  const buttons = {
    back: document.getElementById('frame-back'),
    forward: document.getElementById('frame-forward'),
    play: document.getElementById('play-pause'),
    mark: document.getElementById('mark-line'),
    save: document.getElementById('save-angle'),
    scan: document.getElementById('scan-motion'),
    clear: document.getElementById('clear-analysis')
  };

  let objectUrl = '';
  let points = [];
  let savedAngle = null;
  let currentAngle = null;
  let marking = false;
  let scanning = false;
  let keyboardCursor = { x: 0, y: 0 };
  const frameStep = 1 / 30;

  function setStatus(message, tone) {
    status.textContent = message;
    status.dataset.tone = tone || 'normal';
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return '0:00.00';
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(2).padStart(5, '0');
    return `${mins}:${secs}`;
  }

  function syncCanvasSize() {
    if (!video.videoWidth || !video.videoHeight) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    keyboardCursor = { x: canvas.width / 2, y: canvas.height / 2 };
    drawOverlay();
  }

  function drawOverlay() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#d7ff52';
    ctx.fillStyle = '#d7ff52';
    ctx.lineWidth = Math.max(4, canvas.width / 250);

    points.forEach((point) => {
      ctx.beginPath();
      ctx.arc(point.x, point.y, Math.max(7, canvas.width / 130), 0, Math.PI * 2);
      ctx.fill();
    });

    if (points.length === 2) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      ctx.lineTo(points[1].x, points[1].y);
      ctx.stroke();
      const midX = (points[0].x + points[1].x) / 2;
      const midY = (points[0].y + points[1].y) / 2;
      ctx.font = `700 ${Math.max(22, canvas.width / 35)}px system-ui`;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0b2018';
      ctx.lineWidth = 6;
      const label = `${currentAngle.toFixed(1)}°`;
      ctx.strokeText(label, midX + 12, midY - 12);
      ctx.fillText(label, midX + 12, midY - 12);
    }

    if (marking && document.activeElement === canvas) {
      const size = Math.max(14, canvas.width / 45);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(3, canvas.width / 400);
      ctx.beginPath();
      ctx.moveTo(keyboardCursor.x - size, keyboardCursor.y);
      ctx.lineTo(keyboardCursor.x + size, keyboardCursor.y);
      ctx.moveTo(keyboardCursor.x, keyboardCursor.y - size);
      ctx.lineTo(keyboardCursor.x, keyboardCursor.y + size);
      ctx.stroke();
    }
  }

  function updateTime() {
    timeline.value = video.currentTime || 0;
    currentTime.textContent = formatTime(video.currentTime);
    buttons.play.textContent = video.paused ? 'Play' : 'Pause';
  }

  function seekTo(value) {
    const target = Math.min(Math.max(Number(value), 0), video.duration || 0);
    video.currentTime = target;
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function calculateAngle(a, b) {
    let angle = Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI;
    if (angle < 0) angle += 180;
    if (angle > 180) angle -= 180;
    return angle;
  }

  function resetMarks() {
    points = [];
    currentAngle = null;
    marking = false;
    buttons.mark.textContent = 'Mark swing-plane line';
    buttons.save.disabled = true;
    angleResult.textContent = '—';
    drawOverlay();
  }

  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setStatus('That file is not recognised as a video. Choose an MP4, MOV or WebM clip.', 'error');
      return;
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;
    video.load();
    setStatus('Reading the clip locally. Nothing is being uploaded.');
  });

  video.addEventListener('loadedmetadata', () => {
    if (!video.videoWidth || !video.videoHeight) {
      // Audio decoded but the picture did not (commonly HEVC/H.265 from iPhones in browsers without HEVC support).
      analyser.classList.remove('is-ready');
      resetMarks();
      setStatus('This browser could read the file but not its video picture. iPhone clips are often HEVC: try Safari, export the clip as MP4 (H.264), or set iPhone Settings > Camera > Formats to Most Compatible before recording.', 'error');
      return;
    }
    timeline.max = video.duration;
    timeline.step = 0.01;
    durationEl.textContent = formatTime(video.duration);
    analyser.classList.add('is-ready');
    stage.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
    syncCanvasSize();
    resetMarks();
    savedAngle = null;
    differenceResult.textContent = '—';
    peakResult.textContent = 'Not scanned';
    setStatus(`Ready: ${formatTime(video.duration)} clip loaded locally. Step to a clear frame or run the motion scan.`);
  });

  video.addEventListener('error', () => setStatus('This browser could not decode the video. MP4 (H.264) or WebM usually works best.', 'error'));
  video.addEventListener('timeupdate', updateTime);
  video.addEventListener('play', updateTime);
  video.addEventListener('pause', updateTime);
  video.addEventListener('ended', updateTime);
  window.addEventListener('resize', drawOverlay);

  timeline.addEventListener('input', () => seekTo(timeline.value));
  buttons.back.addEventListener('click', () => seekTo(video.currentTime - frameStep));
  buttons.forward.addEventListener('click', () => seekTo(video.currentTime + frameStep));
  buttons.play.addEventListener('click', () => video.paused ? video.play() : video.pause());

  buttons.mark.addEventListener('click', () => {
    marking = true;
    points = [];
    currentAngle = null;
    buttons.save.disabled = true;
    angleResult.textContent = '—';
    buttons.mark.textContent = 'Click two points on the video';
    keyboardCursor = { x: canvas.width / 2, y: canvas.height / 2 };
    setStatus('Marking mode: click two points, or focus the video overlay, move the crosshair with arrow keys and press Enter twice.');
    drawOverlay();
  });

  function addMeasurementPoint(point) {
    if (!marking || scanning || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    points.push(point);
    if (points.length === 2) {
      if (points[0].x === points[1].x && points[0].y === points[1].y) {
        points.pop();
        setStatus('Both points are in the same place. Place the second point further along the shaft or plane line.', 'error');
        drawOverlay();
        return;
      }
      currentAngle = calculateAngle(points[0], points[1]);
      angleResult.textContent = `${currentAngle.toFixed(1)}°`;
      buttons.save.disabled = false;
      marking = false;
      buttons.mark.textContent = 'Redraw swing-plane line';
      setStatus('Angle measured. Save it, move to another frame and redraw to compare positions.');
    }
    drawOverlay();
  }

  canvas.addEventListener('pointerdown', (event) => {
    addMeasurementPoint(canvasPoint(event));
  });

  canvas.addEventListener('focus', drawOverlay);
  canvas.addEventListener('blur', drawOverlay);
  canvas.addEventListener('keydown', (event) => {
    if (!marking || scanning) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    const xStep = canvas.width * step;
    const yStep = canvas.height * step;
    if (event.key === 'ArrowLeft') keyboardCursor.x = Math.max(0, keyboardCursor.x - xStep);
    else if (event.key === 'ArrowRight') keyboardCursor.x = Math.min(canvas.width, keyboardCursor.x + xStep);
    else if (event.key === 'ArrowUp') keyboardCursor.y = Math.max(0, keyboardCursor.y - yStep);
    else if (event.key === 'ArrowDown') keyboardCursor.y = Math.min(canvas.height, keyboardCursor.y + yStep);
    else if (event.key === 'Enter' || event.key === ' ') addMeasurementPoint({ ...keyboardCursor });
    else return;
    event.preventDefault();
    drawOverlay();
  });

  buttons.save.addEventListener('click', () => {
    if (currentAngle === null || !Number.isFinite(currentAngle)) return;
    if (savedAngle === null) {
      savedAngle = currentAngle;
      differenceResult.textContent = 'Baseline saved';
      setStatus(`Saved ${savedAngle.toFixed(1)}° as the baseline. Move to another frame and mark a second line.`);
    } else {
      // Lines have no direction, so 178° and 2° are 4° apart, not 176°.
      const rawDifference = Math.abs(currentAngle - savedAngle) % 180;
      const difference = Math.min(rawDifference, 180 - rawDifference);
      differenceResult.textContent = `${difference.toFixed(1)}°`;
      setStatus(`Compared with the saved baseline: ${difference.toFixed(1)}° difference. Camera position must remain fixed for a useful comparison.`);
    }
  });

  function seekVideo(time) {
    return new Promise((resolve) => {
      if (Math.abs(video.currentTime - time) < 0.005) {
        resolve();
        return;
      }
      video.addEventListener('seeked', resolve, { once: true });
      video.currentTime = time;
    });
  }

  async function scanMotion() {
    if (scanning || !Number.isFinite(video.duration)) return;
    scanning = true;
    Object.values(buttons).forEach((button) => { button.disabled = true; });
    progress.hidden = false;
    progress.value = 0;
    video.pause();
    const originalTime = video.currentTime;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 96;
    sampleCanvas.height = 54;
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const samples = Math.min(30, Math.max(10, Math.floor(video.duration * 4)));
    let previous = null;
    let peakScore = -1;
    let peakTime = 0;

    try {
      for (let i = 0; i < samples; i += 1) {
        const time = samples === 1 ? 0 : (video.duration * 0.98) * i / (samples - 1);
        await seekVideo(time);
        sampleCtx.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
        const pixels = sampleCtx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
        if (previous) {
          let delta = 0;
          for (let p = 0; p < pixels.length; p += 16) {
            delta += Math.abs(pixels[p] - previous[p]) + Math.abs(pixels[p + 1] - previous[p + 1]) + Math.abs(pixels[p + 2] - previous[p + 2]);
          }
          if (delta > peakScore) {
            peakScore = delta;
            peakTime = time;
          }
        }
        previous = new Uint8ClampedArray(pixels);
        progress.value = ((i + 1) / samples) * 100;
        setStatus(`Scanning motion locally… ${Math.round(progress.value)}%`);
      }
      await seekVideo(peakTime);
      peakResult.textContent = formatTime(peakTime);
      setStatus(`Highest frame-to-frame movement was near ${formatTime(peakTime)}. This is a motion cue, not a diagnosis; inspect nearby frames.`);
    } catch (error) {
      video.currentTime = originalTime;
      setStatus('The browser could not complete the motion scan. You can still step through and measure frames manually.', 'error');
    } finally {
      scanning = false;
      progress.hidden = true;
      Object.values(buttons).forEach((button) => { button.disabled = false; });
      buttons.save.disabled = currentAngle === null;
    }
  }

  buttons.scan.addEventListener('click', scanMotion);
  buttons.clear.addEventListener('click', () => {
    resetMarks();
    savedAngle = null;
    differenceResult.textContent = '—';
    peakResult.textContent = 'Not scanned';
    setStatus('Analysis marks cleared. Your video remains on this device.');
  });
})();

