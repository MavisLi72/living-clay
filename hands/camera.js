// The webcam and its worker. One frame is in flight at a time. If detection is
// slower than the camera, only the newest frame waits; older ones are dropped.
const IDLE_AFTER_MS = 4000;
const IDLE_GAP_MS = 110;

export class HandCamera {
  state = 'off';
  onGraphicsCard = true;
  #worker = null;
  #ready = null;
  #stream = null;
  #busy = false;
  #waiting = false;
  #attempt = 0;
  #lastSent = 0;
  #lastSeen = 0;
  #clock = 0;

  // `onState(state)`: off, starting, on, blocked, or missing.
  constructor(video, { onHands, onState }) {
    this.video = video;
    this.onHands = onHands;
    this.onState = onState;
    video.muted = true;
    video.playsInline = true;
  }

  // Fetch the model early so the camera feels instant once it is allowed.
  prepare() {
    this.#ready ||= new Promise((resolve, reject) => {
      this.#worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      this.#worker.onmessage = ({ data }) => {
        if (data.type === 'ready') {
          this.onGraphicsCard = data.onGraphicsCard;
          resolve();
        } else if (data.type === 'failed') reject(new Error(data.message));
        else this.#receive(data);
      };
      this.#worker.onerror = (event) => reject(new Error(event.message || 'Hand tracking could not start.'));
      this.#worker.postMessage({ type: 'load' });
    }).catch((error) => {
      this.#worker?.terminate();
      this.#worker = this.#ready = null;
      throw error;
    });
    return this.#ready;
  }

  #set(state) {
    this.state = state;
    this.onState(state);
  }

  async start() {
    if (this.state === 'on' || this.state === 'starting') return;
    const attempt = ++this.#attempt;
    this.#set('starting');
    try {
      const [stream] = await Promise.all([this.#open(attempt), this.prepare()]);
      if (attempt !== this.#attempt) return;
      stream.getVideoTracks()[0].addEventListener('ended', () => this.stop());
      this.#busy = this.#waiting = false;
      this.#lastSeen = performance.now();
      this.#set('on');
      this.#next(attempt);
    } catch (error) {
      if (attempt !== this.#attempt) return;
      console.warn('Could not start the camera.', error);
      // Outdate this attempt, so a webcam allowed later is let go at once.
      this.#attempt++;
      this.#release();
      this.#set(error.name === 'NotAllowedError' ? 'blocked' : 'missing');
    }
  }

  async #open(attempt) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access.');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' },
    });
    if (attempt !== this.#attempt) {
      stream.getTracks().forEach((track) => track.stop());
      return stream;
    }
    this.#stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
    return stream;
  }

  stop() {
    this.#attempt++;
    this.#release();
    this.onHands([], performance.now());
    this.#set('off');
  }

  #release() {
    this.#stream?.getTracks().forEach((track) => track.stop());
    this.#stream = null;
    this.video.srcObject = null;
  }

  #next(attempt) {
    if (attempt !== this.#attempt) return;
    const again = () => {
      void this.#send(attempt);
      this.#next(attempt);
    };
    if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(again);
    else setTimeout(again, 33);
  }

  async #send(attempt) {
    const now = performance.now();
    const idle = now - this.#lastSeen > IDLE_AFTER_MS;
    this.#waiting = this.#busy;
    if (this.#busy || document.hidden || (idle && now - this.#lastSent < IDLE_GAP_MS)) return;
    this.#busy = true;
    this.#lastSent = now;
    try {
      const frame = await createImageBitmap(this.video);
      if (attempt !== this.#attempt) return frame.close();
      // MediaPipe needs every timestamp to be later than the last.
      this.#clock = Math.max(this.#clock + 1, Math.round(now));
      this.#worker.postMessage({ type: 'frame', frame, time: this.#clock }, [frame]);
    } catch {
      this.#busy = false;
    }
  }

  #receive({ hands, time, problem }) {
    this.#busy = false;
    if (problem) console.warn('A camera frame was skipped.', problem);
    if (this.state !== 'on') return;
    if (hands.length) this.#lastSeen = performance.now();
    this.onHands(hands, time);
    if (this.#waiting) void this.#send(this.#attempt);
  }
}
