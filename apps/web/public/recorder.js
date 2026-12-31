// Runs beside the page and hands it the sound of the microphone, as one channel, in small pieces. It keeps and sends nothing.
class Recorder extends AudioWorkletProcessor {
  constructor() { super(); this.piece = new Float32Array(2048); this.at = 0; }
  process(inputs) {
    const channels = inputs[0] ?? [], n = channels[0]?.length ?? 0;
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (const c of channels) v += c[i];
      this.piece[this.at++] = v / channels.length;
      if (this.at === this.piece.length) { this.port.postMessage(this.piece, [this.piece.buffer]); this.piece = new Float32Array(2048); this.at = 0; }
    }
    return true;
  }
}
registerProcessor("agnti-recorder", Recorder);
