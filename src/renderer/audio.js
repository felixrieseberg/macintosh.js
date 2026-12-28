const { createAudioQueue } = require("../basilisk/audio-queue");

const audioQueue = createAudioQueue();
const sampleRate = 22050;
const bufferingDelay = 0.05;

function openAudio() {
  const audioContext = new AudioContext();
  let nextPlayTime = 0;

  function queueNewAudioData() {
    // Keep the lookahead bounded. Leaving samples in shared memory lets
    // Basilisk II pace its audio interrupts using audioBufferSize().
    if (nextPlayTime - audioContext.currentTime >= bufferingDelay) return;

    const samples = audioQueue.dequeue();
    if (!samples) return;

    const buffer = audioContext.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);

    // Add a jitter cushion only at startup or after an underrun. Otherwise
    // the next sample belongs exactly at the end of the previous buffer.
    const now = audioContext.currentTime;
    if (nextPlayTime <= now) nextPlayTime = now + bufferingDelay;
    source.start(nextPlayTime);
    nextPlayTime += buffer.duration;
  }

  // Poll faster than one 384-frame block (~17 ms) with a single timer.
  setInterval(queueNewAudioData, 10);
}

module.exports = {
  audioDataBuffer: audioQueue.buffer,
  openAudio,
};
