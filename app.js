const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");

const startCameraBtn = document.getElementById("startCameraBtn");
const scanOnceBtn = document.getElementById("scanOnceBtn");
const scanBtn = document.getElementById("scanBtn");
const micBtn = document.getElementById("micBtn");
const ocrBtn = document.getElementById("ocrBtn");
const captureBtn = document.getElementById("captureBtn");
const aiVisionBtn = document.getElementById("aiVisionBtn");
const gestureBtn = document.getElementById("gestureBtn");
const stopBtn = document.getElementById("stopBtn");

const statusText = document.getElementById("status");
const transcriptText = document.getElementById("transcript");
const responseText = document.getElementById("response");
const ocrResultText = document.getElementById("ocrResult");
const capturePreview = document.getElementById("capturePreview");
const detectionsList = document.getElementById("detections");
const apiKeyInput = document.getElementById("apiKeyInput");
const aiPromptInput = document.getElementById("aiPromptInput");
const saveApiKeyBtn = document.getElementById("saveApiKeyBtn");
const clearApiKeyBtn = document.getElementById("clearApiKeyBtn");

/* =========================
   GLOBAL STATE
========================= */

let stream = null;
let recognition = null;

let model = null;
let hands = null;

let lastHandResults = null;

let isScanning = false;
let isRealtimeScanOn = false;

let isMicOn = false;
let isRecognitionRunning = false;

let isSpeaking = false;
let isModelLoading = false;
let isReadingText = false;
let isAskingAI = false;
let isGestureControlOn = true;

let lastGesture = "none";
let lastGestureActionTime = 0;

let realtimeLoopId = null;

/* =========================
   UI HELPERS
========================= */

function setStatus(text) {
  statusText.textContent = `Status: ${text}`;
}

function updateCameraButton() {
  if (stream) {
    startCameraBtn.textContent = "Camera: On";
    startCameraBtn.classList.add("active");
  } else {
    startCameraBtn.textContent = "Camera: Off";
    startCameraBtn.classList.remove("active");
  }
}

function updateMicButton() {
  if (isMicOn) {
    micBtn.textContent = "Mic: On";
    micBtn.classList.add("active");
  } else {
    micBtn.textContent = "Mic: Off";
    micBtn.classList.remove("active");
  }
}

function updateScanButton() {
  if (isRealtimeScanOn) {
    scanBtn.textContent = "Realtime Scan: On";
    scanBtn.classList.add("active");
  } else {
    scanBtn.textContent = "Realtime Scan: Off";
    scanBtn.classList.remove("active");
  }
}

function updateGestureButton() {
  if (isGestureControlOn) {
    gestureBtn.textContent = "Gesture: On";
    gestureBtn.classList.add("active");
  } else {
    gestureBtn.textContent = "Gesture: Off";
    gestureBtn.classList.remove("active");
  }
}

function toggleGestureControl() {
  isGestureControlOn = !isGestureControlOn;
  updateGestureButton();

  responseText.textContent = isGestureControlOn
    ? "Gesture control enabled."
    : "Gesture control disabled.";

  setStatus(isGestureControlOn ? "gesture active" : "gesture off");
}

/* =========================
   CANVAS
========================= */

function resizeCanvas() {
  overlay.width = video.videoWidth || video.clientWidth || 640;
  overlay.height = video.videoHeight || video.clientHeight || 360;
}

function clearOverlay() {
  ctx.clearRect(0, 0, overlay.width, overlay.height);
}

function clearDetections() {
  detectionsList.innerHTML = "";
}

function getVideoSnapshot() {
  const snapshot = document.createElement("canvas");

  snapshot.width = video.videoWidth || overlay.width || 640;
  snapshot.height = video.videoHeight || overlay.height || 360;

  const snapshotCtx = snapshot.getContext("2d");
  snapshotCtx.drawImage(video, 0, 0, snapshot.width, snapshot.height);

  return snapshot;
}

function downloadDataUrl(dataUrl, filename) {
  const link = document.createElement("a");

  link.href = dataUrl;
  link.download = filename;
  link.click();
}


/* =========================
   LEVEL 2 AI VISION SYSTEM
========================= */

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const DEFAULT_AI_MODEL = "gpt-4.1-mini";

function loadSavedApiKey() {
  const savedKey = localStorage.getItem("jarvis_openai_api_key") || "";

  if (savedKey) {
    apiKeyInput.value = savedKey;
    responseText.textContent = "AI key loaded for local testing.";
  }
}

function getApiKey() {
  return apiKeyInput.value.trim() || localStorage.getItem("jarvis_openai_api_key") || "";
}

function saveApiKey() {
  const key = apiKeyInput.value.trim();

  if (!key) {
    responseText.textContent = "Paste API key first.";
    return;
  }

  localStorage.setItem("jarvis_openai_api_key", key);
  responseText.textContent = "API key saved in this browser.";
  setStatus("ai key saved");
}

function clearApiKey() {
  localStorage.removeItem("jarvis_openai_api_key");
  apiKeyInput.value = "";
  responseText.textContent = "API key cleared.";
  setStatus("ai key cleared");
}

function getDetectedObjectsText() {
  const items = Array.from(detectionsList.children).map((li) => li.textContent.trim());
  return items.length ? items.join("; ") : "Belum ada hasil object detection.";
}

function getOcrText() {
  const text = ocrResultText.textContent.trim();

  if (!text || text === "-" || text === "No readable text found." || text === "Processing...") {
    return "Belum ada teks OCR yang terbaca.";
  }

  return text;
}

function getSnapshotDataUrlForAI() {
  const snapshot = getVideoSnapshot();
  return snapshot.toDataURL("image/jpeg", 0.75);
}

function extractOpenAIText(data) {
  if (data.output_text) return data.output_text;

  const chunks = [];

  if (Array.isArray(data.output)) {
    data.output.forEach((item) => {
      if (Array.isArray(item.content)) {
        item.content.forEach((contentItem) => {
          if (contentItem.text) chunks.push(contentItem.text);
        });
      }
    });
  }

  return chunks.join("\n").trim();
}

async function askAIVision(customQuestion = "") {
  if (!stream) {
    await startCamera();
  }

  if (!stream) {
    responseText.textContent = "Turn on camera first.";
    return;
  }

  const apiKey = getApiKey();

  if (!apiKey) {
    responseText.textContent = "Isi OpenAI API key dulu, lalu klik Save Key.";
    setStatus("ai key needed");
    return;
  }

  if (isAskingAI) return;

  isAskingAI = true;
  setStatus("asking ai vision");
  responseText.textContent = "AI sedang menganalisis kamera...";

  try {
    const question = customQuestion || aiPromptInput.value.trim() ||
      "Jelaskan apa yang terlihat dari kamera secara singkat dalam bahasa Indonesia.";

    const imageDataUrl = getSnapshotDataUrlForAI();
    const detectedObjects = getDetectedObjectsText();
    const ocrText = getOcrText();

    const prompt = `Kamu adalah Jarvis Vision, asisten AI visual berbasis web. Jawab dalam bahasa Indonesia yang natural, singkat, dan jelas.\n\nPertanyaan pengguna: ${question}\n\nData tambahan dari sistem lokal:\n- Object detection: ${detectedObjects}\n- OCR text: ${ocrText}\n\nTugas: jelaskan isi kamera berdasarkan gambar dan data tambahan. Jangan mengarang detail yang tidak terlihat.`;

    const response = await fetch(OPENAI_RESPONSES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: DEFAULT_AI_MODEL,
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: prompt
              },
              {
                type: "input_image",
                image_url: imageDataUrl
              }
            ]
          }
        ]
      })
    });

    const data = await response.json();

    if (!response.ok) {
      const message = data.error?.message || "AI request failed.";
      throw new Error(message);
    }

    const answer = extractOpenAIText(data) || "AI tidak memberi jawaban.";

    responseText.textContent = answer;
    speak(answer.slice(0, 220));
    setStatus("ai vision complete");
  } catch (error) {
    console.error(error);
    responseText.textContent = `AI error: ${error.message}`;
    setStatus("ai error");
  } finally {
    isAskingAI = false;
  }
}

/* =========================
   CAMERA SYSTEM
========================= */

async function startCamera() {
  try {
    if (stream) return;

    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user"
      },
      audio: false
    });

    video.srcObject = stream;

    await new Promise((resolve) => {
      video.onloadedmetadata = () => resolve();
    });

    resizeCanvas();

    updateCameraButton();

    setStatus("camera active");
    responseText.textContent = "Camera started.";

    await loadModelIfNeeded();
    await loadHandModelIfNeeded();

  } catch (error) {
    console.error(error);

    responseText.textContent = "Failed to access camera.";
    setStatus("camera error");
  }
}

function stopCamera() {
  stopRealtimeScan();

  if (!stream) return;

  stream.getTracks().forEach((track) => {
    track.stop();
  });

  stream = null;
  video.srcObject = null;

  clearOverlay();
  clearDetections();

  updateCameraButton();

  setStatus("camera stopped");
  responseText.textContent = "Camera stopped.";
}

async function toggleCamera() {
  if (stream) {
    stopCamera();
  } else {
    await startCamera();
  }
}

/* =========================
   AI MODEL
========================= */

async function loadModelIfNeeded() {
  if (model || isModelLoading) return;

  try {
    isModelLoading = true;

    setStatus("loading ai");
    responseText.textContent = "Loading AI model...";

    model = await cocoSsd.load({
      base: "lite_mobilenet_v2"
    });

    responseText.textContent = "Object detector ready.";

  } catch (error) {
    console.error(error);

    responseText.textContent = "Failed to load AI model.";
    setStatus("model error");

  } finally {
    isModelLoading = false;
  }
}

async function loadHandModelIfNeeded() {
  if (hands) return;

  hands = new Hands({
    locateFile: (file) => {
      return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
    }
  });

  hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.6
  });

  hands.onResults((results) => {
    lastHandResults = results;
  });

  responseText.textContent = "Hand detector ready.";
}

/* =========================
   DRAWING
========================= */

function drawLabel(label, x, y) {
  ctx.font = "16px Arial";

  const paddingX = 8;

  const textWidth = ctx.measureText(label).width;
  const boxWidth = textWidth + paddingX * 2;

  const boxHeight = 26;

  ctx.fillStyle = "rgba(0, 229, 255, 0.18)";
  ctx.fillRect(x, y - boxHeight, boxWidth, boxHeight);

  ctx.strokeStyle = "#00e5ff";
  ctx.strokeRect(x, y - boxHeight, boxWidth, boxHeight);

  ctx.fillStyle = "#00e5ff";
  ctx.fillText(label, x + paddingX, y - 8);
}

function drawPredictions(predictions) {
  ctx.strokeStyle = "#00e5ff";
  ctx.lineWidth = 3;

  ctx.font = "16px Arial";
  ctx.fillStyle = "#00e5ff";

  predictions.forEach((prediction) => {
    const [x, y, width, height] = prediction.bbox;

    const score = Math.round(prediction.score * 100);

    const label = `${prediction.class} (${score}%)`;

    ctx.strokeRect(x, y, width, height);

    drawLabel(label, x, y);

    const li = document.createElement("li");

    li.textContent = `${prediction.class} - confidence ${score}%`;

    detectionsList.appendChild(li);
  });
}


function countRaisedFingers(landmarks) {
  if (!landmarks) return 0;

  const fingerTips = [8, 12, 16, 20];
  const fingerPips = [6, 10, 14, 18];

  let raised = 0;

  fingerTips.forEach((tipIndex, index) => {
    if (landmarks[tipIndex].y < landmarks[fingerPips[index]].y) {
      raised += 1;
    }
  });

  return raised;
}

function detectGesture(landmarks) {
  if (!landmarks) return "none";

  const raisedFingers = countRaisedFingers(landmarks);

  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const indexTip = landmarks[8];
  const indexPip = landmarks[6];
  const middleTip = landmarks[12];
  const middlePip = landmarks[10];
  const ringTip = landmarks[16];
  const ringPip = landmarks[14];
  const pinkyTip = landmarks[20];
  const pinkyPip = landmarks[18];

  const thumbUp =
    thumbTip.y < thumbIp.y &&
    indexTip.y > indexPip.y &&
    middleTip.y > middlePip.y &&
    ringTip.y > ringPip.y &&
    pinkyTip.y > pinkyPip.y;

  const openPalm = raisedFingers >= 4;

  const peace =
    indexTip.y < indexPip.y &&
    middleTip.y < middlePip.y &&
    ringTip.y > ringPip.y &&
    pinkyTip.y > pinkyPip.y;

  if (thumbUp) return "thumbs up";
  if (peace) return "peace";
  if (openPalm) return "open palm";

  return "hand";
}

function handleGestureAction(gesture) {
  if (!isGestureControlOn) return;

  const now = Date.now();

  if (gesture === lastGesture && now - lastGestureActionTime < 2500) return;

  lastGesture = gesture;
  lastGestureActionTime = now;

  if (gesture === "thumbs up" && !isRealtimeScanOn) {
    responseText.textContent = "Gesture detected: thumbs up. Starting scan.";
    startRealtimeScan();
  }

  if (gesture === "open palm" && isRealtimeScanOn) {
    responseText.textContent = "Gesture detected: open palm. Stopping scan.";
    stopRealtimeScan();
  }

  if (gesture === "peace") {
    responseText.textContent = "Gesture detected: peace. Capturing image.";
    captureFrame();
  }
}

function drawHands(results) {
  if (!results || !results.multiHandLandmarks) return;

  for (const landmarks of results.multiHandLandmarks) {

    drawConnectors(ctx, landmarks, HAND_CONNECTIONS, {
      color: "#00ff99",
      lineWidth: 3
    });

    drawLandmarks(ctx, landmarks, {
      color: "#00ff99",
      lineWidth: 1,
      radius: 4
    });

    const xs = landmarks.map((p) => p.x * overlay.width);
    const ys = landmarks.map((p) => p.y * overlay.height);

    const minX = Math.min(...xs);
    const minY = Math.min(...ys);

    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);

    ctx.strokeStyle = "#00ff99";
    ctx.lineWidth = 2;

    ctx.strokeRect(
      minX,
      minY,
      maxX - minX,
      maxY - minY
    );

    const gesture = detectGesture(landmarks);

    drawLabel(gesture, minX, minY);
    handleGestureAction(gesture);
  }
}

/* =========================
   OCR + CAPTURE SYSTEM
========================= */

async function readTextFromCamera() {
  if (!stream) {
    await startCamera();
  }

  if (!stream) {
    responseText.textContent = "Turn on camera first.";
    return;
  }

  if (!window.Tesseract) {
    responseText.textContent = "OCR library not loaded.";
    return;
  }

  if (isReadingText) return;

  isReadingText = true;
  setStatus("reading text");
  responseText.textContent = "Reading text from camera...";
  ocrResultText.textContent = "Processing...";

  try {
    const snapshot = getVideoSnapshot();
    const dataUrl = snapshot.toDataURL("image/png");

    const result = await Tesseract.recognize(dataUrl, "eng+ind", {
      logger: (info) => {
        if (info.status === "recognizing text") {
          const progress = Math.round(info.progress * 100);
          responseText.textContent = `Reading text... ${progress}%`;
        }
      }
    });

    const text = result.data.text.trim();

    if (text) {
      ocrResultText.textContent = text;
      responseText.textContent = "Text detected.";
      speak(`Teks terbaca. ${text.slice(0, 120)}`);
    } else {
      ocrResultText.textContent = "No readable text found.";
      responseText.textContent = "No readable text found.";
      speak("Tidak ada teks yang terbaca.");
    }

    setStatus("ocr complete");
  } catch (error) {
    console.error(error);
    ocrResultText.textContent = "OCR error.";
    responseText.textContent = "OCR error.";
    setStatus("ocr error");
  } finally {
    isReadingText = false;
  }
}

function captureFrame() {
  if (!stream) {
    responseText.textContent = "Turn on camera first.";
    return;
  }

  const snapshot = getVideoSnapshot();
  const snapshotCtx = snapshot.getContext("2d");

  if (overlay.width && overlay.height) {
    snapshotCtx.drawImage(overlay, 0, 0, snapshot.width, snapshot.height);
  }

  const dataUrl = snapshot.toDataURL("image/png");

  capturePreview.innerHTML = "";

  const img = document.createElement("img");
  img.src = dataUrl;
  img.alt = "Captured Jarvis Vision frame";

  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `jarvis-capture-${Date.now()}.png`;
  link.textContent = "Download capture";

  capturePreview.appendChild(img);
  capturePreview.appendChild(link);

  responseText.textContent = "Capture saved in preview.";
  setStatus("capture ready");
}

/* =========================
   SPEECH SYSTEM
========================= */

function stopSpeaking() {
  if ("speechSynthesis" in window) {
    speechSynthesis.cancel();
  }

  isSpeaking = false;
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;

  stopSpeaking();

  if (recognition && isRecognitionRunning) {
    recognition.stop();
  }

  const utterance = new SpeechSynthesisUtterance(text);

  utterance.lang = "id-ID";

  utterance.onstart = () => {
    isSpeaking = true;
    setStatus("ai speaking");
  };

  utterance.onend = () => {
    isSpeaking = false;

    if (isMicOn && recognition) {
      recognition.start();
    }
  };

  speechSynthesis.speak(utterance);
}

/* =========================
   SCAN SYSTEM
========================= */

async function simulateScan() {
  if (!stream) {
    responseText.textContent = "Turn on camera first.";
    return;
  }

  if (!model) {
    responseText.textContent = "AI model not ready.";
    return;
  }

  if (isScanning) return;

  isScanning = true;

  clearOverlay();
  clearDetections();

  setStatus("scanning");

  try {

    const predictions = await model.detect(video, 10, 0.4);

    if (hands) {
      await hands.send({ image: video });
    }

    drawPredictions(predictions);
    drawHands(lastHandResults);

    const objectNames = predictions.map((p) => p.class);

    if (
      lastHandResults &&
      lastHandResults.multiHandLandmarks &&
      lastHandResults.multiHandLandmarks.length > 0
    ) {
      objectNames.push("hand");
    }

    if (objectNames.length > 0) {

      responseText.textContent =
        `Detected: ${objectNames.join(", ")}`;

      speak(`Scan selesai. Terdeteksi ${objectNames.join(", ")}`);

    } else {

      responseText.textContent =
        "No known objects detected.";

      speak("Tidak ada objek yang dikenali.");
    }

    setStatus("scan complete");

  } catch (error) {
    console.error(error);

    responseText.textContent = "Scan error.";
    setStatus("scan error");

  } finally {
    isScanning = false;
  }
}

/* =========================
   REALTIME SCAN
========================= */

async function runRealtimeScan() {
  if (!isRealtimeScanOn) return;

  if (!stream || !model) return;

  if (isScanning) {
    realtimeLoopId =
      requestAnimationFrame(runRealtimeScan);

    return;
  }

  isScanning = true;

  try {

    const predictions =
      await model.detect(video, 10, 0.4);

    if (hands) {
      await hands.send({ image: video });
    }

    clearOverlay();
    clearDetections();

    drawPredictions(predictions);
    drawHands(lastHandResults);

    let handCount = 0;

    if (
      lastHandResults &&
      lastHandResults.multiHandLandmarks
    ) {

      handCount =
        lastHandResults.multiHandLandmarks.length;

      if (handCount > 0) {

        const li = document.createElement("li");

        li.textContent =
          `hand - detected ${handCount} hand(s)`;

        detectionsList.appendChild(li);
      }
    }

    const objectNames =
      predictions.map((p) => p.class);

    if (handCount > 0) {
      objectNames.push(`hand x${handCount}`);
    }

    if (objectNames.length > 0) {

      responseText.textContent =
        `Realtime detection: ${objectNames.join(", ")}`;

    } else {

      responseText.textContent =
        "Realtime detection: no known objects.";
    }

    setStatus("realtime scanning");

  } catch (error) {
    console.error(error);

    responseText.textContent =
      "Realtime scan error.";

  } finally {
    isScanning = false;
  }

  realtimeLoopId =
    requestAnimationFrame(runRealtimeScan);
}

async function startRealtimeScan() {
  if (!stream) {
    await startCamera();
  }

  if (!stream) {
    responseText.textContent =
      "Turn on camera first.";

    return;
  }

  await loadModelIfNeeded();
  await loadHandModelIfNeeded();

  if (!model) {
    responseText.textContent =
      "AI model not ready.";

    return;
  }

  if (isRealtimeScanOn) return;

  isRealtimeScanOn = true;

  updateScanButton();

  responseText.textContent =
    "Realtime scan started.";

  runRealtimeScan();
}

function stopRealtimeScan() {
  isRealtimeScanOn = false;

  if (realtimeLoopId) {
    cancelAnimationFrame(realtimeLoopId);

    realtimeLoopId = null;
  }

  updateScanButton();

  responseText.textContent =
    "Realtime scan stopped.";
}

async function toggleRealtimeScan() {
  if (isRealtimeScanOn) {
    stopRealtimeScan();
  } else {
    await startRealtimeScan();
  }
}

/* =========================
   MIC SYSTEM
========================= */

function normalizeCommand(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[.,!?]/g, "")
    .replace(/\s+/g, " ");
}

function handleCommand(rawCommand) {
  const command =
    normalizeCommand(rawCommand);

  transcriptText.textContent = command;

  executeCommand(command);
}

function executeCommand(command) {

  if (
    command.includes("scan realtime") ||
    command.includes("scan terus") ||
    command.includes("nyalakan scan") ||
    command.includes("mulai scan")
  ) {

    startRealtimeScan();

    speak("Realtime scan dimulai");

    return;
  }

  if (
    command.includes("stop realtime") ||
    command.includes("stop scan") ||
    command.includes("matikan scan") ||
    command.includes("hentikan scan")
  ) {

    stopRealtimeScan();

    speak("Realtime scan dihentikan");

    return;
  }

  if (
    command === "scan" ||
    command.includes("tolong scan") ||
    command.includes("perintah scan")
  ) {

    simulateScan();

    return;
  }

  if (
    command.includes("kamera nyala") ||
    command.includes("nyalakan kamera")
  ) {

    startCamera();

    speak("Kamera dinyalakan");

    return;
  }

  if (
    command.includes("kamera mati") ||
    command.includes("matikan kamera")
  ) {

    stopCamera();

    speak("Kamera dimatikan");

    return;
  }

  if (
    command.includes("mic mati") ||
    command.includes("matikan mic")
  ) {

    stopMic();

    return;
  }

  if (
    command.includes("stop") ||
    command.includes("berhenti")
  ) {

    stopAll();

    speak("Semua sistem dihentikan");

    return;
  }

  if (
    command.includes("baca teks") ||
    command.includes("bacakan teks") ||
    command.includes("scan teks") ||
    command.includes("baca tulisan") ||
    command.includes("bacakan tulisan")
  ) {

    readTextFromCamera();

    return;
  }

  if (
    command.includes("capture") ||
    command.includes("ambil gambar") ||
    command.includes("simpan gambar") ||
    command.includes("foto layar")
  ) {

    captureFrame();
    speak("Gambar berhasil diambil");

    return;
  }

  if (
    command.includes("apa yang kamu lihat") ||
    command.includes("jelaskan kamera") ||
    command.includes("tanya ai") ||
    command.includes("analisis gambar")
  ) {

    askAIVision(command);

    return;
  }
}

function initSpeechRecognition() {

  const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

  if (!SpeechRecognition) {

    responseText.textContent =
      "Speech recognition unsupported.";

    return null;
  }

  const recog = new SpeechRecognition();

  recog.lang = "id-ID";

  recog.interimResults = false;
  recog.continuous = false;

  recog.onstart = () => {
    isRecognitionRunning = true;

    setStatus("listening");
  };

  recog.onresult = (event) => {

    const transcript =
      event.results[0][0].transcript;

    handleCommand(transcript);
  };

  recog.onerror = (event) => {
    console.error(event);

    responseText.textContent =
      `Mic error: ${event.error}`;
  };

  recog.onend = () => {

    isRecognitionRunning = false;

    if (isMicOn && !isSpeaking) {

      try {
        recognition.start();
      } catch (error) {
        console.log(error);
      }
    }
  };

  return recog;
}

function startMic() {

  if (!recognition) {
    recognition = initSpeechRecognition();
  }

  if (!recognition) return;

  isMicOn = true;

  updateMicButton();

  if (!isRecognitionRunning) {

    try {
      recognition.start();

      responseText.textContent =
        "Microphone turned on.";

    } catch (error) {
      console.log(error);
    }
  }
}

function stopMic() {

  isMicOn = false;

  updateMicButton();

  if (recognition && isRecognitionRunning) {

    try {
      recognition.stop();
    } catch (error) {
      console.log(error);
    }
  }

  responseText.textContent =
    "Microphone turned off.";
}

function toggleMic() {
  if (isMicOn) {
    stopMic();
  } else {
    startMic();
  }
}

/* =========================
   STOP ALL
========================= */

function stopAll() {

  stopRealtimeScan();

  stopSpeaking();

  stopMic();

  isGestureControlOn = true;
  updateGestureButton();

  stopCamera();

  clearOverlay();
  clearDetections();

  transcriptText.textContent = "-";
  ocrResultText.textContent = "-";
  capturePreview.textContent = "No capture yet.";

  setStatus("idle");

  responseText.textContent =
    "System stopped.";
}

/* =========================
   EVENTS
========================= */

startCameraBtn.addEventListener(
  "click",
  toggleCamera
);

scanOnceBtn.addEventListener(
  "click",
  simulateScan
);

scanBtn.addEventListener(
  "click",
  toggleRealtimeScan
);

micBtn.addEventListener(
  "click",
  toggleMic
);

ocrBtn.addEventListener(
  "click",
  readTextFromCamera
);

captureBtn.addEventListener(
  "click",
  captureFrame
);

aiVisionBtn.addEventListener(
  "click",
  () => askAIVision()
);

saveApiKeyBtn.addEventListener(
  "click",
  saveApiKey
);

clearApiKeyBtn.addEventListener(
  "click",
  clearApiKey
);

gestureBtn.addEventListener(
  "click",
  toggleGestureControl
);

stopBtn.addEventListener(
  "click",
  stopAll
);

window.addEventListener(
  "resize",
  resizeCanvas
);

video.addEventListener(
  "loadedmetadata",
  resizeCanvas
);

/* =========================
   INIT
========================= */

updateCameraButton();
updateMicButton();
updateScanButton();
updateGestureButton();
loadSavedApiKey();

setStatus("idle");
