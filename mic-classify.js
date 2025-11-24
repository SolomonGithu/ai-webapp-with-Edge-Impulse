// mic-classify.js
// Handles microphone capture, feature extraction, sound classification and alerting

let audioContext;
let mediaStream;
let captureInterval;
let classifier;
let lastDogBarkTime = null;
// Set dog bark confidence threshold here
const DOG_BARK_CONFIDENCE_THRESHOLD = 0.9;
const default_volume = 0.2;

async function initClassifier() {
    classifier = new EdgeImpulseClassifier();
    await classifier.init();
}

function updateDogBarkTimer() {
    const timerSpan = document.getElementById('dog-bark-timer');
    if (!lastDogBarkTime) {
        timerSpan.textContent = '';
        return;
    }
    const seconds = Math.floor((Date.now() - lastDogBarkTime) / 1000);
    timerSpan.textContent = ` (${seconds}s ago)`;
}

function updateLastDogBark() {
    const lastSpan = document.getElementById('last-dog-bark');
    if (lastDogBarkTime) {
        lastSpan.textContent = new Date(lastDogBarkTime).toLocaleTimeString();
    } else {
        lastSpan.textContent = 'Never';
    }
}

function updateClassificationResult(label) {
    document.getElementById('classification-result').textContent = label;
}

function updateClassificationConfidence(confidence) {
    const confidenceElem = document.getElementById('classification-confidence');
    if (confidenceElem) {
        confidenceElem.textContent = ` (Model's confidence: ${confidence.toFixed(2)})`;
    }
}

async function startMicrophoneCapture() {
    // Ensure AudioContext is set to 44100Hz (Impulse sample rate)
    audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 });
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const source = audioContext.createMediaStreamSource(mediaStream);
    const processor = audioContext.createScriptProcessor(4096, 1, 1);
    let audioBuffer = [];

    processor.onaudioprocess = function(e) {
        const input = e.inputBuffer.getChannelData(0);
        audioBuffer.push(...input);
        // 1 second buffer (44100 samples)
        while (audioBuffer.length >= 44100) {
            processAudioChunk(audioBuffer.slice(0, 44100));
            audioBuffer = audioBuffer.slice(44100);
        }
    };
    source.connect(processor);
    processor.connect(audioContext.destination);

    captureInterval = setInterval(updateDogBarkTimer, 1000);

    document.getElementById('start-capture').disabled = true;
    document.getElementById('stop-capture').disabled = false;
    document.getElementById('sampling-status').textContent = 'Sampling environment sounds';
}

function stopMicrophoneCapture() {
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
    }
    if (audioContext) {
        audioContext.close();
        audioContext = null;
    }
    clearInterval(captureInterval);
    document.getElementById('start-capture').disabled = false;
    document.getElementById('stop-capture').disabled = true;
    document.getElementById('sampling-status').textContent = 'Not sampling environment sounds';
}

function processAudioChunk(chunk) {
    try {
        let res = classifier.classify(chunk);

        let topResult = res.results.reduce((a, b) => a.value > b.value ? a : b);
        updateClassificationResult(topResult.label);
        updateClassificationConfidence(topResult.value);

        if (topResult.label === 'dog_bark' && topResult.value >= DOG_BARK_CONFIDENCE_THRESHOLD && topResult.value < 0.999) {
            lastDogBarkTime = Date.now();
            playAlertForDetection();
            updateLastDogBark();
            console.log('Dog bark notification triggered!');
            
            // Show notification
            try {
                if (window.Notification && Notification.permission === 'granted') {
                    new Notification('Dog bark detected!', { body: `Confidence: ${topResult.value.toFixed(2)}` });
                } else if (window.Notification && Notification.permission !== 'denied') {
                    Notification.requestPermission().then(permission => {
                        if (permission === 'granted') {
                            new Notification('Dog bark detected!', { body: `Confidence: ${topResult.value.toFixed(2)}` });
                        } else {
                            alert(`Dog bark detected! Confidence: ${topResult.value.toFixed(2)}`);
                        }
                    });
                } else {
                    alert(`Dog bark detected! Confidence: ${topResult.value.toFixed(2)}`);
                }
            } catch (ex) {
                console.warn('Notification error:', ex);
                alert(`Dog bark detected! Confidence: ${topResult.value.toFixed(2)}`);
            }
        }
    } catch (ex) {
        updateClassificationResult('Error');
        updateClassificationConfidence(0);
        console.error('Classification error:', ex);
    }
    console.log('------------------');
}


// AlertController: plays simple tones and triggers vibration
const AlertController = (function() {
    let audioCtx = null;
    function ensureAudio() { if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
    function playTone(freq, duration, gain) {
        ensureAudio();
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.value = gain;
        o.connect(g); g.connect(audioCtx.destination);
        o.start();
        setTimeout(() => { o.stop(); o.disconnect(); g.disconnect(); }, duration);
    }
    function playBeep(volume) {
        playTone(880, 150, volume);
    }
    function playDouble(volume) {
        playTone(880, 120, volume);
        setTimeout(() => playTone(660, 120, volume), 160);
    }
    function playMelody(volume) {
        playTone(880, 120, volume);
        setTimeout(() => playTone(988, 120, volume), 150);
        setTimeout(() => playTone(1047, 220, volume), 300);
    }
    return { playBeep, playDouble, playMelody };
})();

function playAlertForDetection() {
    console.log('Playing alert for detection..');
    try {
        const controls = window._alertControls || {};
        const vibrate = controls.vibrateEl && controls.vibrateEl.checked;
        const chime = controls.chimeEl && controls.chimeEl.checked;

        const chimeType = controls.chimeTypeEl ? controls.chimeTypeEl.value : 'beep';

        // Set volume to 0.0 - 0.5 (50% of maximum output)
        let rawVolume = controls.volumeEl ? Number(controls.volumeEl.value) : default_volume;
        const volume = Math.min(Math.max(rawVolume, 0.0), 0.5);

        if (vibrate && navigator.vibrate) {
            navigator.vibrate([200, 100, 100]);
        }
        if (chime) {
            if (chimeType === 'beep') AlertController.playBeep(volume);
            else if (chimeType === 'double') AlertController.playDouble(volume);
            else AlertController.playMelody(volume);
        }
    } catch (ex) {
        console.warn('playAlertForDetection error', ex);
    }
}

window.addEventListener('DOMContentLoaded', async () => {
    await initClassifier();
    document.getElementById('start-capture').onclick = startMicrophoneCapture;
    document.getElementById('stop-capture').onclick = stopMicrophoneCapture;
    updateLastDogBark();
    document.getElementById('sampling-status').textContent = 'Not sampling environment sounds';

    // Added for beep/chime alerts
    const alertTestBtn = document.getElementById('alert-test');
    if (alertTestBtn) alertTestBtn.onclick = () => { playAlertForDetection(1.0); };

    // Expose controls
    window._alertControls = {
        vibrateEl: document.getElementById('alert-vibrate'),
        chimeEl: document.getElementById('alert-chime'),
        chimeTypeEl: document.getElementById('alert-chime-type'),
        volumeEl: document.getElementById('alert-volume')
    };

    // Set default volume = 20% (but capped to 50%)
    if (window._alertControls.volumeEl) {
        window._alertControls.volumeEl.value = default_volume;
    }
});
