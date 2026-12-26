// Finds hands off the main thread, so a slow detection never delays a frame.
const VERSION = '1.3.0';
const LIBRARY = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
let landmarker = null;

async function load() {
  const { FilesetResolver, HandLandmarker } = await import(`${LIBRARY}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${LIBRARY}/wasm`, true);
  const create = (delegate) =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try {
    landmarker = await create('GPU');
    return true;
  } catch (error) {
    console.warn('Hand tracking is using the CPU.', error);
    landmarker = await create('CPU');
    return false;
  }
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      self.postMessage({ type: 'ready', onGraphicsCard: await load() });
    } catch (error) {
      self.postMessage({ type: 'failed', message: error.message });
    }
    return;
  }
  const { frame, time } = data;
  try {
    const { landmarks, worldLandmarks } = landmarker.detectForVideo(frame, time);
    const plain = (points) => points.map(({ x, y, z }) => ({ x, y, z }));
    self.postMessage({
      type: 'hands',
      time,
      hands: landmarks.map((points, i) => ({ points: plain(points), world: plain(worldLandmarks[i]) })),
    });
  } catch (error) {
    self.postMessage({ type: 'hands', time, hands: [], problem: error.message });
  } finally {
    frame.close();
  }
};
