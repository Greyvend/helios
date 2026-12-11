let context: AudioContext | undefined;

/** A short rising chime for a finished to-do. Web Audio makes it, so no file loads. */
export function playCheer() {
  try {
    context ??= new AudioContext();
    const audio = context;
    void audio.resume().catch(() => undefined);
    const start = audio.currentTime + 0.01;
    // E5, B5, E6: a bright arpeggio, each note a soft bell that fades out.
    for (const [index, frequency] of [659.25, 987.77, 1318.51].entries()) {
      const at = start + index * 0.07;
      const tone = audio.createOscillator();
      const level = audio.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(0.09, at + 0.008);
      level.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      tone.connect(level).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.5);
    }
  } catch {
    // No audio device or a blocked context: the to-do still completes, without the chime.
  }
}
