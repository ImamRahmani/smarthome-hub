/**
 * NexHome — Smart IoT Lab Controller (app.js)
 * 100% Sinkron MySQL (server.js) + 3D Digital Twin (house3d.js)
 */

document.addEventListener('DOMContentLoaded', () => {
  // --- Global State (Diisi murni dari GET /api/state MySQL) ---
  let systemState = {
    lamps: [
      { id: 1, status: 'OFF', intensity: 0, updated_at: '-' },
      { id: 2, status: 'OFF', intensity: 0, updated_at: '-' },
      { id: 3, status: 'OFF', intensity: 0, updated_at: '-' }
    ],
    doors: [
      { id: 1, name: 'Pintu lab', lock_status: 'LOCKED', last_uid: '-', access_alert: 'AMAN', updated_at: '-' }
    ],
    doorbell: { bell_pressed: false, last_ring_time: '-', updated_at: '-' },
    thermostat: { temperature: null, humidity: null, fan_status: 'OFF', mode: 'AUTO', auto_on: 32, auto_off: 30, updated_at: '-' },
    camera: { active: false, has_frame: false, updated_at: '-' },
    logs: []
  };

  let selectedLampId = 1;
  let isDraggingIntensity = false;
  let chartFilter = 'both'; // 'both' | 'temperature' | 'humidity'
  let powerChart = null;
  let arOverlayVisible = true;
  let activeWorkspace = 'home'; // 'home' | 'devices' | 'energy' | 'visualizer'
  let camStreamTimer = null;
  let camFetching = false;
  let house3D = null;

  // --- DOM References ---
  const bentoWorkspace = document.getElementById('bentoWorkspace');
  const telemetryViewSection = document.getElementById('telemetryViewSection');
  const visualizerViewSection = document.getElementById('visualizerViewSection');
  const heroStageSlot = document.getElementById('heroStageSlot');
  const visualizerFullStage = document.getElementById('visualizerFullStage');

  const dbStatusBtn = document.getElementById('dbStatusBtn');
  const liveClock = document.getElementById('liveClock');
  const notifBadge = document.getElementById('notifBadge');
  const globalSearch = document.getElementById('globalSearch');

  // Weather & Humidity Widget
  const weatherDate = document.getElementById('weatherDate');
  const ambientTemp = document.getElementById('ambientTemp');
  const thermalConditionLabel = document.getElementById('thermalConditionLabel');
  const weatherHumidity = document.getElementById('weatherHumidity');
  const activeLampsSummary = document.getElementById('activeLampsSummary');
  const securitySummaryVal = document.getElementById('securitySummaryVal');
  const humidityStatusBadge = document.getElementById('humidityStatusBadge');
  const humidityGaugeArc = document.getElementById('humidityGaugeArc');
  const humidityGaugeVal = document.getElementById('humidityGaugeVal');
  const thermoLastSync = document.getElementById('thermoLastSync');
  const lastRfidUidBox = document.getElementById('lastRfidUidBox');
  const lastDoorbellNote = document.getElementById('lastDoorbellNote');

  // Thermostat Dial
  const ecoModePill = document.getElementById('ecoModePill');
  const thermoModeBadgeText = document.getElementById('thermoModeBadgeText');
  const thermoProgressArc = document.getElementById('thermoProgressArc');
  const thermoThumb = document.getElementById('thermoThumb');
  const thermoCurrentTemp = document.getElementById('thermoCurrentTemp');
  const thermoModeLabel = document.getElementById('thermoModeLabel');
  const thermoThresholdText = document.getElementById('thermoThresholdText');
  const btnTempMinus = document.getElementById('btnTempMinus');
  const btnTempPlus = document.getElementById('btnTempPlus');

  // Hero 3D Controls
  const btnToggleArOverlay = document.getElementById('btnToggleArOverlay');
  const btnHeroReset3D = document.getElementById('btnHeroReset3D');
  const btnCamFullscreen = document.getElementById('btnCamFullscreen');

  // Tab Visualisasi Controls
  const btnVizToggleRoof = document.getElementById('btnVizToggleRoof');
  const btnVizTogglePins = document.getElementById('btnVizTogglePins');
  const btnVizDoor = document.getElementById('btnVizDoor');
  const btnVizBell = document.getElementById('btnVizBell');
  const btnVizFan = document.getElementById('btnVizFan');

  // 2x2 Quick Device Cards
  const devCardLighting = document.getElementById('devCardLighting');
  const switchLighting = document.getElementById('switchLighting');
  const btnCycleLamp = document.getElementById('btnCycleLamp');
  const cycleLampDot = document.getElementById('cycleLampDot');
  const cycleLampLabel = document.getElementById('cycleLampLabel');
  const lightingStatusText = document.getElementById('lightingStatusText');
  const lampIntensityWrap = document.getElementById('lampIntensityWrap');
  const lampIntensitySlider = document.getElementById('lampIntensitySlider');
  const lampIntensityVal = document.getElementById('lampIntensityVal');

  const devCardAC = document.getElementById('devCardAC');
  const switchAC = document.getElementById('switchAC');
  const acModeSubtitle = document.getElementById('acModeSubtitle');
  const acStatusText = document.getElementById('acStatusText');

  const devCardDoorlock = document.getElementById('devCardDoorlock');
  const switchDoorlock = document.getElementById('switchDoorlock');
  const doorCardTitle = document.getElementById('doorCardTitle');
  const doorlockUidBadge = document.getElementById('doorlockUidBadge');
  const doorlockStatusText = document.getElementById('doorlockStatusText');

  const devCardDoorbell = document.getElementById('devCardDoorbell');
  const btnCardDoorbell = document.getElementById('btnCardDoorbell');
  const doorbellCardLastTime = document.getElementById('doorbellCardLastTime');
  const doorbellCardStatus = document.getElementById('doorbellCardStatus');

  // ESP32-CAM Live Card (Home Bottom Right)
  const switchCamera = document.getElementById('switchCamera');
  const cameraStatusText = document.getElementById('cameraStatusText');
  const camLiveDot = document.getElementById('camLiveDot');
  const camLiveLabel = document.getElementById('camLiveLabel');
  const camCardViewport = document.getElementById('camCardViewport');
  const esp32CamFeed = document.getElementById('esp32CamFeed');
  const camPlaceholderText = document.getElementById('camPlaceholderText');
  const btnCamCardFullscreen = document.getElementById('btnCamCardFullscreen');

  // Telemetry Dedicated Tab
  const powerChartCanvas = document.getElementById('powerChartCanvas');
  const teleKpiTemp = document.getElementById('teleKpiTemp');
  const teleKpiTempSub = document.getElementById('teleKpiTempSub');
  const teleKpiHum = document.getElementById('teleKpiHum');
  const teleKpiFan = document.getElementById('teleKpiFan');
  const teleKpiThreshold = document.getElementById('teleKpiThreshold');
  const teleKpiCount = document.getElementById('teleKpiCount');
  const telemetryHistoryBody = document.getElementById('telemetryHistoryBody');
  const btnRefreshTelemetry = document.getElementById('btnRefreshTelemetry');

  // Drawers & Banner
  const btnNotifications = document.getElementById('btnNotifications');
  const logsDrawerBackdrop = document.getElementById('logsDrawerBackdrop');
  const btnCloseDrawer = document.getElementById('btnCloseDrawer');
  const btnRefreshLogs = document.getElementById('btnRefreshLogs');
  const logsListContainer = document.getElementById('logsListContainer');

  const doorbellAlertBanner = document.getElementById('doorbellAlertBanner');
  const doorbellRingTime = document.getElementById('doorbellRingTime');
  const btnDoorbellUnlock = document.getElementById('btnDoorbellUnlock');
  const btnAckDoorbell = document.getElementById('btnAckDoorbell');

  // --- Helpers ---
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getSelectedLamp() {
    const lamps = systemState.lamps || [];
    return lamps.find(l => l.id === selectedLampId) || lamps[0] || { id: selectedLampId, status: 'OFF', intensity: 0 };
  }

  function getMainDoor() {
    const doors = systemState.doors || [];
    return doors[0] || systemState.doorlock || { id: 1, name: 'Pintu lab', lock_status: 'LOCKED', last_uid: '-', access_alert: 'AMAN' };
  }

  // --- Inisialisasi 3D Prototype ---
  function init3DPrototype() {
    if (typeof window.NexHome3DVisualizer === 'undefined') return;
    house3D = new window.NexHome3DVisualizer({
      hostId: 'prototype3dHost',
      canvasMountId: 'prototype3dCanvasMount',
      overlayId: 'overlay3dPins',
      onAction: (evt) => {
        if (evt.type === 'toggleLamp' && evt.lampId) {
          selectedLampId = Number(evt.lampId);
          const target = (systemState.lamps || []).find(l => l.id === selectedLampId) || { status: 'OFF', intensity: 0 };
          const turningOn = target.status !== 'ON';
          sendLightingControl(selectedLampId, turningOn ? 'ON' : 'OFF', turningOn ? (target.intensity || 100) : 0);
        } else if (evt.type === 'toggleDoor') {
          const isLocked = getMainDoor().lock_status === 'LOCKED';
          sendDoorlockControl(isLocked ? 'UNLOCKED' : 'LOCKED');
        } else if (evt.type === 'toggleBell') {
          toggleDoorbellFromWeb();
        } else if (evt.type === 'toggleFan') {
          const isFanOn = systemState.thermostat?.fan_status === 'ON';
          sendFanControl({ fan_status: isFanOn ? 'OFF' : 'ON' });
        }
      }
    });
  }

  // --- Navigasi Workspace (Home/Devices vs Telemetry vs Visualisasi) ---
  function switchWorkspaceTab(tabName) {
    activeWorkspace = tabName;
    const isViz = tabName === 'visualizer';
    const isTele = tabName === 'energy';

    bentoWorkspace?.classList.toggle('hidden', isViz || isTele);
    telemetryViewSection?.classList.toggle('hidden', !isTele);
    visualizerViewSection?.classList.toggle('hidden', !isViz);

    if (house3D) {
      if (isViz) {
        house3D.mountInto(visualizerFullStage);
      } else if (!isTele) {
        house3D.mountInto(heroStageSlot);
      }
    }

    if (isTele) {
      loadTelemetryChart();
      setTimeout(() => powerChart?.resize(), 60);
    }

    document.querySelectorAll('.sidebar-rail .nav-item').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tabName);
    });
  }

  // --- Clock & Date (WITA) ---
  function updateClock() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('id-ID', { hour12: false, timeZone: 'Asia/Makassar' });
    const dateStr = now.toLocaleDateString('id-ID', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Makassar'
    });
    if (liveClock) liveClock.textContent = `${timeStr} WITA`;
    if (weatherDate) weatherDate.textContent = dateStr;
  }
  setInterval(updateClock, 1000);
  updateClock();

  // --- Penanda Status Koneksi Database (Ikon saja di Top Header) ---
  function setConnectionStatus(online) {
    if (!dbStatusBtn) return;
    dbStatusBtn.classList.toggle('online', online);
    dbStatusBtn.classList.toggle('offline', !online);
    dbStatusBtn.title = online
      ? 'Database Terhubung (Klik untuk refresh)'
      : 'Database Terputus (Klik untuk coba hubungkan lagi)';
  }

  dbStatusBtn?.addEventListener('click', () => fetchSystemState());

  // --- API Polling (Strict MySQL) ---
  async function fetchSystemState() {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      systemState = data;
      renderUI(data);
      setConnectionStatus(true);
      if (activeWorkspace === 'energy') {
        loadTelemetryChart();
      }
    } catch (err) {
      console.warn('Backend polling warning:', err.message);
      setConnectionStatus(false);
    }
  }

  // --- Dynamic SVG Arc Helpers ---
  function updateThermoArc(temp) {
    if (!thermoProgressArc || !thermoThumb) return;
    const totalLen = thermoProgressArc.getTotalLength();
    const minT = 16;
    const maxT = 42;
    const ratio = Math.max(0, Math.min(1, (temp - minT) / (maxT - minT)));
    thermoProgressArc.style.strokeDasharray = `${totalLen}`;
    thermoProgressArc.style.strokeDashoffset = `${totalLen * (1 - ratio)}`;
    const pt = thermoProgressArc.getPointAtLength(totalLen * ratio);
    thermoThumb.setAttribute('cx', pt.x.toFixed(1));
    thermoThumb.setAttribute('cy', pt.y.toFixed(1));
  }

  function updateHumidityGauge(hum) {
    if (!humidityGaugeArc) return;
    const totalLen = humidityGaugeArc.getTotalLength();
    const ratio = Math.max(0, Math.min(1, hum / 100));
    humidityGaugeArc.style.strokeDasharray = `${totalLen}`;
    humidityGaugeArc.style.strokeDashoffset = `${totalLen * (1 - ratio)}`;
  }

  // --- ESP32-CAM Live Streamer (Di dalam Card ESP32-CAM Home) ---
  function syncCameraStream(cam) {
    const isActive = Boolean(cam?.active);
    const hasFrame = Boolean(cam?.has_frame);

    if (!isActive) {
      if (camStreamTimer) {
        clearTimeout(camStreamTimer);
        camStreamTimer = null;
      }
      if (esp32CamFeed) {
        esp32CamFeed.classList.remove('visible');
        esp32CamFeed.removeAttribute('src');
      }
      if (camLiveDot) camLiveDot.className = 'live-dot-pulse off';
      if (camLiveLabel) camLiveLabel.textContent = 'OFF';
      if (camPlaceholderText) {
        camPlaceholderText.textContent = 'Kamera sedang OFF. Aktifkan switch untuk mulai streaming ESP32-CAM.';
      }
      return;
    }

    if (hasFrame) {
      if (camLiveDot) camLiveDot.className = 'live-dot-pulse';
      if (camLiveLabel) camLiveLabel.textContent = 'LIVE';
    } else {
      if (camLiveDot) camLiveDot.className = 'live-dot-pulse standby';
      if (camLiveLabel) camLiveLabel.textContent = 'WAIT';
      if (camPlaceholderText) {
        camPlaceholderText.textContent = 'Kamera ON • Menunggu frame JPEG dari ESP32-CAM...';
      }
    }

    if (!camStreamTimer && !camFetching) {
      pollCameraFrame();
    }
  }

  function pollCameraFrame() {
    if (!systemState.camera?.active) return;
    camFetching = true;

    const nextImg = new Image();
    nextImg.onload = () => {
      camFetching = false;
      if (systemState.camera?.active && esp32CamFeed) {
        esp32CamFeed.src = nextImg.src;
        esp32CamFeed.classList.add('visible');
        if (camLiveDot) camLiveDot.className = 'live-dot-pulse';
        if (camLiveLabel) camLiveLabel.textContent = 'LIVE';
      }
      camStreamTimer = setTimeout(pollCameraFrame, 350);
    };
    nextImg.onerror = () => {
      camFetching = false;
      camStreamTimer = setTimeout(pollCameraFrame, 800);
    };
    nextImg.src = `/api/camera/frame?t=${Date.now()}`;
  }

  // --- Main UI Render ---
  function renderUI(data) {
    if (!data) return;

    // 1. Smart Lamps (3 Channels via 1 Switch Button + Conditional Intensity)
    const lamps = Array.isArray(data.lamps) ? data.lamps : [];
    const activeLampCount = lamps.filter(l => l.status === 'ON').length;
    if (activeLampsSummary) activeLampsSummary.textContent = `${activeLampCount}/3 ON`;

    const curLamp = getSelectedLamp();
    const isLampOn = curLamp.status === 'ON';
    const intensity = Number(curLamp.intensity ?? 0);

    if (switchLighting) switchLighting.checked = isLampOn;
    if (devCardLighting) devCardLighting.classList.toggle('active', isLampOn);
    if (cycleLampLabel) cycleLampLabel.textContent = `L${curLamp.id}`;
    if (cycleLampDot) cycleLampDot.classList.toggle('on', isLampOn);
    if (lightingStatusText) {
      lightingStatusText.textContent = isLampOn
        ? `Lampu ${curLamp.id}: ON • ${intensity}% PWM`
        : `Lampu ${curLamp.id}: OFF`;
    }

    // Mekanisme intensitas: Muncul saat ON, hilang saat OFF
    if (lampIntensityWrap) {
      lampIntensityWrap.classList.toggle('hidden', !isLampOn);
    }
    if (isLampOn && !isDraggingIntensity) {
      if (lampIntensitySlider) lampIntensitySlider.value = Math.max(1, intensity || 100);
      if (lampIntensityVal) lampIntensityVal.textContent = `${intensity}%`;
    }

    // 2. Thermostat & Auto/Manual Fan
    if (data.thermostat) {
      const hasThermo = data.thermostat.updated_at && data.thermostat.updated_at !== '-';
      const rawT = data.thermostat.temperature;
      const rawH = data.thermostat.humidity;
      const validRead = hasThermo || (rawT !== null && rawT !== undefined && Number(rawT) !== 0);

      const tempVal = validRead ? Number(rawT) : null;
      const humVal = validRead ? Number(rawH) : null;
      const isFanOn = data.thermostat.fan_status === 'ON';
      const mode = data.thermostat.mode || 'AUTO';
      const autoOn = Number(data.thermostat.auto_on ?? 32);
      const autoOff = Number(data.thermostat.auto_off ?? 30);

      if (ambientTemp) ambientTemp.textContent = tempVal !== null ? tempVal.toFixed(1) : '--';
      if (weatherHumidity) weatherHumidity.textContent = humVal !== null ? `${Math.round(humVal)}%` : '--%';
      if (thermalConditionLabel) {
        thermalConditionLabel.textContent = tempVal === null
          ? 'Menunggu DHT22'
          : (tempVal > autoOn ? 'Panas (Kipas Aktif)' : (tempVal < 22 ? 'Sejuk' : 'Normal'));
      }

      if (humidityGaugeVal) humidityGaugeVal.textContent = humVal !== null ? `${Math.round(humVal)}%` : '--%';
      if (humidityStatusBadge) {
        humidityStatusBadge.textContent = humVal === null
          ? '-'
          : (humVal > 75 ? 'Lembap' : (humVal < 40 ? 'Kering' : 'Ideal'));
      }
      if (thermoLastSync) thermoLastSync.textContent = `Sync: ${data.thermostat.updated_at || '-'}`;
      updateHumidityGauge(humVal ?? 0);

      if (thermoCurrentTemp) {
        thermoCurrentTemp.innerHTML = tempVal !== null ? `${tempVal.toFixed(1)}<small>°C</small>` : `--<small>°C</small>`;
      }
      if (thermoModeLabel) thermoModeLabel.textContent = isFanOn ? 'Kipas Menyala' : 'Kipas Standby';
      if (thermoThresholdText) thermoThresholdText.textContent = `Auto ON > ${autoOn}°C • OFF < ${autoOff}°C`;
      if (tempVal !== null) updateThermoArc(tempVal);

      if (ecoModePill && thermoModeBadgeText) {
        ecoModePill.classList.toggle('manual', mode === 'MANUAL');
        thermoModeBadgeText.textContent = mode === 'AUTO' ? 'Mode AUTO' : 'MANUAL (Klik Auto)';
      }

      if (switchAC) switchAC.checked = isFanOn;
      if (devCardAC) devCardAC.classList.toggle('active', isFanOn);
      if (acModeSubtitle) acModeSubtitle.textContent = `Mode: ${mode} (> ${autoOn}°C)`;
      if (acStatusText) {
        acStatusText.textContent = `${tempVal !== null ? tempVal.toFixed(1) : '--'}°C | Fan ${isFanOn ? 'ON' : 'OFF'}`;
      }

      if (btnVizFan) {
        btnVizFan.textContent = `Kipas: ${isFanOn ? 'ON' : 'OFF'}`;
        btnVizFan.classList.toggle('active', isFanOn);
      }

      // Sync KPI di Tab Telemetry
      if (teleKpiTemp) teleKpiTemp.textContent = tempVal !== null ? `${tempVal.toFixed(1)} °C` : '-- °C';
      if (teleKpiTempSub) teleKpiTempSub.textContent = `Update terakhir: ${data.thermostat.updated_at || '-'}`;
      if (teleKpiHum) teleKpiHum.textContent = humVal !== null ? `${Math.round(humVal)} %` : '-- %';
      if (teleKpiFan) teleKpiFan.textContent = `${isFanOn ? 'ON' : 'OFF'} (${mode})`;
      if (teleKpiThreshold) teleKpiThreshold.textContent = `Auto ON > ${autoOn}°C • OFF < ${autoOff}°C`;
    }

    // 3. Smart Door Lock (Pintu Lab)
    const door = getMainDoor();
    const isLocked = door.lock_status === 'LOCKED';
    const alertStatus = door.access_alert || 'AMAN';
    const lastUid = door.last_uid || '-';

    if (doorCardTitle) doorCardTitle.textContent = door.name || 'Pintu Lab';
    if (doorlockUidBadge) doorlockUidBadge.textContent = `UID: ${lastUid}`;
    if (lastRfidUidBox) lastRfidUidBox.textContent = lastUid;
    if (switchDoorlock) switchDoorlock.checked = isLocked;
    if (devCardDoorlock) devCardDoorlock.classList.toggle('active', isLocked);
    if (doorlockStatusText) {
      doorlockStatusText.textContent = isLocked ? `LOCKED • ${alertStatus}` : `UNLOCKED • ${alertStatus}`;
    }
    if (securitySummaryVal) securitySummaryVal.textContent = isLocked ? alertStatus : 'TERBUKA';
    if (btnVizDoor) {
      btnVizDoor.textContent = isLocked ? 'Pintu: LOCKED' : 'Pintu: TERBUKA';
      btnVizDoor.classList.toggle('active', !isLocked);
    }

    // 4. Bel Pintu Interaktif (Card 2x2 + Banner + Tab Visualisasi)
    const isRinging = Boolean(data.doorbell?.bell_pressed);
    const lastRing = data.doorbell?.last_ring_time || '-';
    if (doorbellAlertBanner) doorbellAlertBanner.classList.toggle('active', isRinging);
    if (doorbellRingTime) doorbellRingTime.textContent = lastRing;
    if (lastDoorbellNote) lastDoorbellNote.textContent = `Bel terakhir: ${lastRing}`;
    if (devCardDoorbell) devCardDoorbell.classList.toggle('active', isRinging);
    if (doorbellCardLastTime) doorbellCardLastTime.textContent = `Terakhir: ${lastRing}`;
    if (doorbellCardStatus) doorbellCardStatus.textContent = isRinging ? 'BERBUNYI! (Cam Aktif)' : 'Standby';
    if (btnCardDoorbell) {
      btnCardDoorbell.textContent = isRinging ? 'Matikan' : 'Bunyikan';
      btnCardDoorbell.classList.toggle('ringing', isRinging);
    }
    if (btnVizBell) {
      btnVizBell.textContent = isRinging ? 'Bel: BERBUNYI (Matikan)' : 'Bel Pintu: Bunyikan';
      btnVizBell.classList.toggle('active', isRinging);
    }

    // 5. ESP32-CAM Live Card
    const cam = data.camera || { active: false, has_frame: false };
    const isCamActive = Boolean(cam.active);
    if (switchCamera) switchCamera.checked = isCamActive;
    if (cameraStatusText) {
      cameraStatusText.textContent = isCamActive
        ? (cam.has_frame ? 'ON • Live Streaming' : 'ON • Menunggu Frame')
        : 'OFF • Standby';
    }
    syncCameraStream(cam);

    // 6. Security Audit Logs
    if (Array.isArray(data.logs)) {
      if (notifBadge) notifBadge.textContent = data.logs.length > 9 ? '9+' : String(data.logs.length);
      renderLogsDrawer(data.logs);
    }

    // 7. Sinkronisasi 3D Prototype
    if (house3D) {
      house3D.syncState(data);
    }
  }

  // --- Safe Logs Drawer Rendering ---
  function renderLogsDrawer(logs) {
    if (!logsListContainer) return;
    if (!logs || logs.length === 0) {
      logsListContainer.innerHTML = '<div class="empty-log-state">Belum ada riwayat aktivitas tersimpan.</div>';
      return;
    }

    const allowedTypes = new Set(['danger', 'warning', 'success', 'control']);
    logsListContainer.innerHTML = logs.map(log => {
      const type = allowedTypes.has(log.type) ? log.type : 'control';
      return `
        <div class="log-item-card">
          <div class="log-info-group">
            <span class="log-time">${escapeHtml(log.time || '--:--')}</span>
            <div class="log-msg"><strong>[${escapeHtml(log.module || 'SYS')}]</strong> ${escapeHtml(log.message || '')}</div>
          </div>
          <span class="log-badge-tag ${type}">${escapeHtml(type)}</span>
        </div>
      `;
    }).join('');
  }

  // --- Chart.js di Tab Telemetry (100% Data Aktual MySQL /api/history) ---
  function initChart() {
    if (!powerChartCanvas) return;
    const ctx = powerChartCanvas.getContext('2d');
    powerChart = new Chart(ctx, {
      type: 'line',
      data: { labels: [], datasets: [] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        plugins: {
          legend: {
            display: true,
            labels: { color: '#CBD5E1', boxWidth: 12, font: { size: 12 } }
          },
          tooltip: {
            backgroundColor: '#1E293B',
            titleColor: '#CBD5E1',
            bodyColor: '#FFFFFF',
            cornerRadius: 8
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#64748B', font: { size: 11 } } },
          y: { grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#64748B', font: { size: 11 } } }
        }
      }
    });
  }

  async function loadTelemetryChart() {
    if (!powerChart) return;
    try {
      const res = await fetch('/api/history', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();

      if (teleKpiCount) teleKpiCount.textContent = String(rows.length);

      const tempRows = rows.filter(r => r.metric_name === 'temperature');
      const humRows = rows.filter(r => r.metric_name === 'humidity');
      const labels = (tempRows.length >= humRows.length ? tempRows : humRows).map(r => r.time);

      const datasets = [];
      if (chartFilter === 'both' || chartFilter === 'temperature') {
        datasets.push({
          label: 'Suhu (°C)',
          data: tempRows.map(r => Number(r.metric_value)),
          borderColor: '#F97316',
          backgroundColor: 'rgba(249, 115, 22, 0.14)',
          fill: true,
          tension: 0.35,
          pointRadius: 3
        });
      }
      if (chartFilter === 'both' || chartFilter === 'humidity') {
        datasets.push({
          label: 'Kelembapan (%)',
          data: humRows.map(r => Number(r.metric_value)),
          borderColor: '#38BDF8',
          backgroundColor: 'rgba(56, 189, 248, 0.10)',
          fill: true,
          tension: 0.35,
          pointRadius: 3
        });
      }

      powerChart.data.labels = labels.length ? labels : ['Belum ada data'];
      powerChart.data.datasets = datasets;
      powerChart.update('none');

      // Render tabel riwayat
      if (telemetryHistoryBody) {
        if (rows.length === 0) {
          telemetryHistoryBody.innerHTML = '<tr><td colspan="3" class="tele-empty">Belum ada data di tabel telemetry_logs.</td></tr>';
        } else {
          telemetryHistoryBody.innerHTML = [...rows].reverse().map(r => {
            const unit = r.metric_name === 'temperature' ? '°C' : (r.metric_name === 'humidity' ? '%' : '');
            const label = r.metric_name === 'temperature' ? 'Suhu (DHT22)' : (r.metric_name === 'humidity' ? 'Kelembapan (DHT22)' : r.metric_name);
            return `
              <tr>
                <td>${escapeHtml(r.time)}</td>
                <td>${escapeHtml(label)}</td>
                <td><strong>${escapeHtml(r.metric_value)}${unit}</strong></td>
              </tr>
            `;
          }).join('');
        }
      }
    } catch (err) {
      console.warn('Telemetry fetch error:', err.message);
    }
  }

  // --- Strict Backend Control Senders ---
  async function sendLightingControl(id, status, intensity) {
    const payload = { id };
    if (status !== undefined) payload.status = status;
    if (intensity !== undefined) payload.intensity = intensity;
    try {
      const res = await fetch('/api/lighting/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (Array.isArray(json.lamps)) {
        systemState.lamps = json.lamps;
        renderUI(systemState);
      }
      fetchSystemState();
    } catch (err) {
      console.error('Gagal kontrol lampu:', err.message);
      setConnectionStatus(false);
      renderUI(systemState);
    }
  }

  async function sendFanControl(payload) {
    try {
      const res = await fetch('/api/thermostat/fan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await fetchSystemState();
    } catch (err) {
      console.error('Gagal kontrol kipas:', err.message);
      setConnectionStatus(false);
      renderUI(systemState);
    }
  }

  async function sendDoorlockControl(lockStatus) {
    try {
      const res = await fetch('/api/doorlock/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ door: 1, lock_status: lockStatus })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (Array.isArray(json.doors)) {
        systemState.doors = json.doors;
        renderUI(systemState);
      }
      fetchSystemState();
    } catch (err) {
      console.error('Gagal kontrol pintu:', err.message);
      setConnectionStatus(false);
      renderUI(systemState);
    }
  }

  async function sendCameraControl(active) {
    try {
      const res = await fetch('/api/camera/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: Boolean(active) })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await fetchSystemState();
    } catch (err) {
      console.error('Gagal kontrol kamera:', err.message);
      setConnectionStatus(false);
      renderUI(systemState);
    }
  }

  // Interaksi Bel Pintu dari Web (Bunyikan via POST /api/doorbell, Matikan via POST /api/doorbell/ack)
  async function toggleDoorbellFromWeb() {
    const isRinging = Boolean(systemState.doorbell?.bell_pressed);
    try {
      if (isRinging) {
        const res = await fetch('/api/doorbell/ack', { method: 'POST' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } else {
        const res = await fetch('/api/doorbell', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bell_pressed: true, source: 'web' })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }
      await fetchSystemState();
    } catch (err) {
      console.error('Gagal interaksi bel pintu:', err.message);
      setConnectionStatus(false);
    }
  }

  // --- Event Listeners: Smart Lamp (1 Switch Button + Conditional Intensity) ---
  btnCycleLamp?.addEventListener('click', () => {
    selectedLampId = (selectedLampId % 3) + 1; // Switch L1 -> L2 -> L3 -> L1
    renderUI(systemState);
  });

  switchLighting?.addEventListener('change', (e) => {
    sendLightingControl(selectedLampId, e.target.checked ? 'ON' : 'OFF', undefined);
  });

  lampIntensitySlider?.addEventListener('input', (e) => {
    isDraggingIntensity = true;
    const val = Number(e.target.value);
    if (lampIntensityVal) lampIntensityVal.textContent = `${val}%`;
    house3D?.setPreviewLampIntensity(selectedLampId, val);
  });

  lampIntensitySlider?.addEventListener('change', (e) => {
    isDraggingIntensity = false;
    const val = Number(e.target.value);
    sendLightingControl(selectedLampId, val > 0 ? 'ON' : 'OFF', val);
  });

  // --- Event Listeners: Thermostat, Pintu, Bel, Kamera ---
  switchAC?.addEventListener('change', (e) => {
    sendFanControl({ fan_status: e.target.checked ? 'ON' : 'OFF' });
  });

  ecoModePill?.addEventListener('click', () => sendFanControl({ mode: 'AUTO' }));

  if (btnTempMinus && btnTempPlus) {
    const adjustAutoLimit = (delta) => {
      const curOn = Number(systemState.thermostat?.auto_on ?? 32);
      const nextOn = Math.max(20, Math.min(45, curOn + delta));
      const nextOff = Math.max(18, nextOn - 2);
      sendFanControl({ mode: 'AUTO', auto_on: nextOn, auto_off: nextOff });
    };
    btnTempMinus.addEventListener('click', () => adjustAutoLimit(-1));
    btnTempPlus.addEventListener('click', () => adjustAutoLimit(1));
  }

  switchDoorlock?.addEventListener('change', (e) => {
    sendDoorlockControl(e.target.checked ? 'LOCKED' : 'UNLOCKED');
  });

  btnCardDoorbell?.addEventListener('click', toggleDoorbellFromWeb);
  btnVizBell?.addEventListener('click', toggleDoorbellFromWeb);

  btnDoorbellUnlock?.addEventListener('click', async () => {
    await sendDoorlockControl('UNLOCKED');
    await fetch('/api/doorbell/ack', { method: 'POST' });
    fetchSystemState();
  });

  btnAckDoorbell?.addEventListener('click', async () => {
    await fetch('/api/doorbell/ack', { method: 'POST' });
    fetchSystemState();
  });

  switchCamera?.addEventListener('change', (e) => sendCameraControl(e.target.checked));

  btnCamCardFullscreen?.addEventListener('click', () => {
    if (!camCardViewport) return;
    if (!document.fullscreenElement) {
      camCardViewport.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen();
    }
  });

  // --- Event Listeners: 3D & Tab Visualisasi ---
  btnHeroReset3D?.addEventListener('click', () => house3D?.setCameraPreset('iso'));
  btnCamFullscreen?.addEventListener('click', () => switchWorkspaceTab('visualizer'));

  btnVizDoor?.addEventListener('click', () => {
    const isLocked = getMainDoor().lock_status === 'LOCKED';
    sendDoorlockControl(isLocked ? 'UNLOCKED' : 'LOCKED');
  });

  btnVizFan?.addEventListener('click', () => {
    const isFanOn = systemState.thermostat?.fan_status === 'ON';
    sendFanControl({ fan_status: isFanOn ? 'OFF' : 'ON' });
  });

  document.querySelectorAll('[data-cam-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-cam-preset]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      house3D?.setCameraPreset(btn.dataset.camPreset);
    });
  });

  btnVizToggleRoof?.addEventListener('click', () => {
    if (!house3D) return;
    const isShown = house3D.toggleRoof();
    btnVizToggleRoof.textContent = isShown ? 'Sembunyikan Atap' : 'Tampilkan Atap';
  });

  function toggle3DPins() {
    arOverlayVisible = !arOverlayVisible;
    house3D?.setLabelsVisible(arOverlayVisible);
    const labelText = arOverlayVisible ? 'Label 3D: ON' : 'Label 3D: OFF';
    if (btnToggleArOverlay?.querySelector('span')) {
      btnToggleArOverlay.querySelector('span').textContent = labelText;
    }
    if (btnVizTogglePins) btnVizTogglePins.textContent = labelText;
  }

  btnToggleArOverlay?.addEventListener('click', toggle3DPins);
  btnVizTogglePins?.addEventListener('click', toggle3DPins);

  // --- Telemetry Filter Pills ---
  document.querySelectorAll('[data-chart-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      chartFilter = btn.dataset.chartFilter;
      document.querySelectorAll('[data-chart-filter]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      loadTelemetryChart();
    });
  });
  btnRefreshTelemetry?.addEventListener('click', loadTelemetryChart);

  // --- Sidebar Navigation ---
  document.querySelectorAll('.sidebar-rail .nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      if (tab === 'security') {
        openLogsDrawer();
        return;
      }
      switchWorkspaceTab(tab);

      if (tab === 'home') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  // --- Logs Drawer ---
  const openLogsDrawer = () => logsDrawerBackdrop?.classList.add('active');
  const closeLogsDrawer = () => logsDrawerBackdrop?.classList.remove('active');

  btnNotifications?.addEventListener('click', openLogsDrawer);
  btnCloseDrawer?.addEventListener('click', closeLogsDrawer);
  logsDrawerBackdrop?.addEventListener('click', (e) => { if (e.target === logsDrawerBackdrop) closeLogsDrawer(); });
  btnRefreshLogs?.addEventListener('click', fetchSystemState);

  // --- Global Search Filter ---
  globalSearch?.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase().trim();
    document.querySelectorAll('.dev-card').forEach(card => {
      card.style.display = card.textContent.toLowerCase().includes(query) ? '' : 'none';
    });
  });

  // --- Boot ---
  init3DPrototype();
  initChart();
  fetchSystemState();
  setInterval(fetchSystemState, 2500);
});