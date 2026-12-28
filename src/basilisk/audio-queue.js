// Basilisk II's audio_js.cpp sends up to 384 mono, signed 16-bit Mac samples
// per interrupt. AudioRefresh throttles at four blocks of unread bytes.
const BLOCK_BYTES = 384 * 2;
const HEADER_BYTES = 2 * Int32Array.BYTES_PER_ELEMENT;
// Leave one sample unused so equal offsets always mean empty.
const BUFFER_SIZE = HEADER_BYTES + 5 * BLOCK_BYTES + 2;

function createAudioQueue(buffer = new SharedArrayBuffer(BUFFER_SIZE)) {
  // Only the worker advances the write offset, only the renderer advances
  // the read offset. Publish each offset after copying the entire payload.
  const offsets = new Int32Array(buffer, 0, 2);
  const bytes = new Uint8Array(buffer, HEADER_BYTES);
  const samples = new DataView(buffer, HEADER_BYTES);

  function queuedBytes() {
    const write = Atomics.load(offsets, 0);
    const read = Atomics.load(offsets, 1);
    return (write - read + bytes.length) % bytes.length;
  }

  function enqueue(data) {
    if (data.length % 2 || data.length + queuedBytes() >= bytes.length) {
      return false;
    }
    const write = Atomics.load(offsets, 0);
    const first = Math.min(data.length, bytes.length - write);
    bytes.set(data.subarray(0, first), write);
    bytes.set(data.subarray(first), 0);
    Atomics.store(offsets, 0, (write + data.length) % bytes.length);
    return true;
  }

  function dequeue() {
    const size = queuedBytes();
    if (!size) return null;

    let read = Atomics.load(offsets, 1);
    const output = new Float32Array(size / 2);
    for (let i = 0; i < output.length; i++) {
      // Mac PCM is big-endian, regardless of the host's byte order.
      output[i] = samples.getInt16(read, false) / 0x8000;
      read = (read + 2) % bytes.length;
    }
    Atomics.store(offsets, 1, read);
    return output;
  }

  return { buffer, queuedBytes, enqueue, dequeue };
}

module.exports = { createAudioQueue };
