const assert = require("node:assert/strict");
const test = require("node:test");
const { createAudioQueue } = require("../src/basilisk/audio-queue");
const { audioDataBuffer, openAudio } = require("../src/renderer/audio");

test("reports unread bytes and decodes only the supplied big-endian samples", () => {
  const player = createAudioQueue();
  const worker = createAudioQueue(player.buffer);
  const block = new Uint8Array(384 * 2);
  for (let i = 0; i < 4; i++) worker.enqueue(block);
  assert.equal(worker.queuedBytes(), 4 * block.length);
  assert.equal(player.dequeue().length, 4 * 384);
  assert.equal(worker.queuedBytes(), 0);

  // Cross the end of the ring with a short final packet.
  worker.enqueue(block);
  worker.enqueue(Uint8Array.of(0x80, 0, 0x40, 0, 0x7f, 0xff));
  const samples = player.dequeue();
  assert.equal(samples.length, 384 + 3);
  assert.deepEqual([...samples.slice(-3)], [-1, 0.5, 32767 / 32768]);
  assert.equal(player.dequeue(), null);
});

test("a full ring never overwrites unread samples", () => {
  const queue = createAudioQueue();
  const block = new Uint8Array(384 * 2);
  for (let i = 0; i < 5; i++) assert.ok(queue.enqueue(block));
  assert.equal(queue.enqueue(block.fill(255)), false);
  assert.deepEqual(queue.dequeue(), new Float32Array(5 * 384));
});

test("playback follows sample duration through timer jitter and underruns", (t) => {
  let tick;
  const starts = [];
  const context = {
    currentTime: 0,
    createBuffer(channels, length, rate) {
      assert.equal(channels, 1);
      assert.equal(rate, 22050);
      return {
        duration: length / rate,
        copyToChannel(samples, channel) {
          assert.equal(samples.length, length);
          assert.equal(channel, 0);
        },
      };
    },
    createBufferSource() {
      return {
        connect() {},
        start(time) {
          starts.push({ time, duration: this.buffer.duration });
        },
      };
    },
  };
  global.AudioContext = function () {
    return context;
  };
  t.after(() => delete global.AudioContext);
  t.mock.method(global, "setInterval", (callback) => {
    tick = callback;
  });
  const worker = createAudioQueue(audioDataBuffer);
  openAudio();
  worker.enqueue(new Uint8Array(384 * 2));
  tick();
  worker.enqueue(new Uint8Array(48 * 2));
  tick();
  assert.equal(worker.queuedBytes(), 48 * 2);
  context.currentTime = 0.03;
  tick();
  context.currentTime = 1;
  worker.enqueue(new Uint8Array(384 * 2));
  tick();
  assert.deepEqual(starts, [
    { time: 0.05, duration: 384 / 22050 },
    { time: 0.05 + 384 / 22050, duration: 48 / 22050 },
    { time: 1.05, duration: 384 / 22050 },
  ]);
});
