import type { CommsLine, Speaker } from './types';

interface AudioManifest {
  elena: string[];
  zero: string[];
}

export class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private lastLine: CommsLine | null = null;
  private onSubtitle?: (line: CommsLine | null) => void;
  private subtitleTimer: number | null = null;
  private speechQueue: CommsLine[] = [];
  private speaking = false;
  private lastSniperBeepTime = 0;
  private lastSuspicionPulseTime = 0;
  private manifest: AudioManifest = { elena: [], zero: [] };
  private activeHtmlAudio: HTMLAudioElement | null = null;

  constructor(onSubtitle?: (line: CommsLine | null) => void) {
    this.onSubtitle = onSubtitle;
    if (typeof window !== 'undefined') {
      if ('speechSynthesis' in window) {
        const refresh = () => {
          this.voices = window.speechSynthesis.getVoices();
        };
        refresh();
        window.speechSynthesis.addEventListener('voiceschanged', refresh);
      }
      // Discover optional pre-recorded/AI voice MP3s under /audio/elena/*.mp3 and /audio/zero/*.mp3
      fetch('/api/audio-manifest')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: AudioManifest | null) => {
          if (data && Array.isArray(data.elena) && Array.isArray(data.zero)) {
            this.manifest = data;
          }
        })
        .catch(() => {});
    }
  }

  public unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (m) {
      if (this.activeHtmlAudio) {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      this.speechQueue = [];
      this.speaking = false;
      this.updateEngine(false, 0);
    }
  }

  public isMuted() {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    this.unlock();
    return this.ctx;
  }

  public playRadioClick(opening: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(opening ? 1420 : 1080, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 1860 : 810, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.048, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playFootstep(crouched: boolean, sprinting: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.07;

    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = crouched ? 320 : sprinting ? 720 : 480;
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    const vol = crouched ? 0.025 : sprinting ? 0.095 : 0.055;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  public playSuspicionPulse(suspicion: number) {
    const nowMs = performance.now();
    const interval = suspicion > 60 ? 480 : 900;
    if (nowMs - this.lastSuspicionPulseTime < interval) return;
    this.lastSuspicionPulseTime = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = 64 + (suspicion / 100) * 44;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.22);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playSniperWarning(exposure: number) {
    const nowMs = performance.now();
    const interval = exposure > 65 ? 240 : 460;
    if (nowMs - this.lastSniperBeepTime < interval) return;
    this.lastSniperBeepTime = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const freq = 940 + (exposure / 100) * 620;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045 + (exposure / 100) * 0.04, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playAlarmCue() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    [0, 0.22].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, now + offset);
      osc.frequency.linearRampToValueAtTime(760, now + offset + 0.16);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.075, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.19);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    });
  }

  public playPickupChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.001, now + idx * 0.07);
      gain.gain.linearRampToValueAtTime(0.08, now + idx * 0.07 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.3);
    });
  }

  public playCarDoor() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public updateEngine(active: boolean, speedNorm: number) {
    if (this.muted || !active) {
      if (this.engineGain && this.ctx) {
        this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.engineOsc || !this.engineGain || !this.engineFilter || !this.engineSubOsc) {
      this.engineOsc = ctx.createOscillator();
      this.engineSubOsc = ctx.createOscillator();
      this.engineFilter = ctx.createBiquadFilter();
      this.engineGain = ctx.createGain();

      this.engineOsc.type = 'sawtooth';
      this.engineSubOsc.type = 'triangle';
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 180;
      this.engineGain.gain.value = 0.0001;

      this.engineOsc.connect(this.engineFilter);
      this.engineSubOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(ctx.destination);

      this.engineOsc.start();
      this.engineSubOsc.start();
    }

    const rpmFreq = 46 + speedNorm * 88;
    this.engineOsc.frequency.setTargetAtTime(rpmFreq, ctx.currentTime, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(rpmFreq * 0.5, ctx.currentTime, 0.06);
    this.engineFilter.frequency.setTargetAtTime(160 + speedNorm * 420, ctx.currentTime, 0.08);
    this.engineGain.gain.setTargetAtTime(0.045 + speedNorm * 0.045, ctx.currentTime, 0.08);
  }

  private pickVoice(speaker: Speaker): SpeechSynthesisVoice | null {
    if (!this.voices.length && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.voices = window.speechSynthesis.getVoices();
    }
    const enVoices = this.voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    const pool = enVoices.length ? enVoices : this.voices;
    if (!pool.length) return null;

    if (speaker === 'ELENA') {
      const femaleRegex = /samantha|victoria|karen|serena|aria|zira|jenny|libby|female|woman|google uk english female/i;
      return pool.find((v) => femaleRegex.test(v.name)) || pool[0];
    }
    const maleRegex = /daniel|alex|arthur|david|guy|ryan|mark|male|man|google uk english male/i;
    return pool.find((v) => maleRegex.test(v.name)) || pool[pool.length - 1];
  }

  public speak(speaker: Speaker, text: string, priority = false, cueKey?: string) {
    const line: CommsLine = {
      id: `${speaker}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      cueKey,
      speaker,
      text,
      timestamp: Date.now(),
    };
    this.lastLine = line;

    if (priority) {
      this.speechQueue = [line];
      if (this.activeHtmlAudio) {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      this.speaking = false;
    } else {
      if (this.speechQueue.length >= 2) {
        this.speechQueue.shift();
      }
      this.speechQueue.push(line);
    }

    this.processSpeechQueue();
  }

  public replayLast() {
    if (!this.lastLine) return;
    this.speak(this.lastLine.speaker, this.lastLine.text, true, this.lastLine.cueKey);
  }

  public clearComms() {
    this.speechQueue = [];
    this.speaking = false;
    if (this.subtitleTimer) {
      window.clearTimeout(this.subtitleTimer);
      this.subtitleTimer = null;
    }
    if (this.activeHtmlAudio) {
      this.activeHtmlAudio.pause();
      this.activeHtmlAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.onSubtitle?.(null);
  }

  private resolveRecordedTrack(speaker: Speaker, cueKey?: string): string | null {
    if (!cueKey) return null;
    const folder = speaker === 'ELENA' ? 'elena' : 'zero';
    const available = speaker === 'ELENA' ? this.manifest.elena : this.manifest.zero;
    const file = `${cueKey}.mp3`;
    if (available.includes(file)) {
      return `/audio/${folder}/${file}`;
    }
    return null;
  }

  private processSpeechQueue() {
    if (this.speaking || this.speechQueue.length === 0) return;
    const line = this.speechQueue.shift()!;
    this.speaking = true;

    this.onSubtitle?.(line);
    if (this.subtitleTimer) {
      window.clearTimeout(this.subtitleTimer);
    }

    const fallbackDuration = Math.max(3200, line.text.length * 62);
    const finishLine = () => {
      this.speaking = false;
      this.activeHtmlAudio = null;
      if (!this.muted) {
        this.playRadioClick(false);
      }
      this.subtitleTimer = window.setTimeout(() => {
        if (!this.speaking) {
          this.onSubtitle?.(null);
        }
      }, 1800);
      this.processSpeechQueue();
    };

    if (this.muted) {
      this.subtitleTimer = window.setTimeout(finishLine, fallbackDuration);
      return;
    }

    this.playRadioClick(true);

    // 1. Prefer pre-recorded / AI voice audio file in /audio/elena/*.mp3 or /audio/zero/*.mp3 if available
    const mp3Url = this.resolveRecordedTrack(line.speaker, line.cueKey);
    if (mp3Url) {
      try {
        const audio = new Audio(mp3Url);
        audio.volume = line.speaker === 'ELENA' ? 0.92 : 0.96;
        this.activeHtmlAudio = audio;
        let settled = false;
        const safety = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            finishLine();
          }
        }, 12000);
        audio.onended = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safety);
          finishLine();
        };
        audio.onerror = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safety);
          this.speakViaSpeechSynthesis(line, fallbackDuration, finishLine);
        };
        audio.play().catch(() => {
          if (!settled) {
            settled = true;
            window.clearTimeout(safety);
            this.speakViaSpeechSynthesis(line, fallbackDuration, finishLine);
          }
        });
        return;
      } catch {
        // Fall through to Web Speech synthesis
      }
    }

    // 2. Fallback to Web Speech synthesis
    this.speakViaSpeechSynthesis(line, fallbackDuration, finishLine);
  }

  private speakViaSpeechSynthesis(line: CommsLine, fallbackDuration: number, finishLine: () => void) {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth) {
      if (typeof window !== 'undefined') {
        this.subtitleTimer = window.setTimeout(finishLine, fallbackDuration);
      }
      return;
    }

    try {
      const utter = new SpeechSynthesisUtterance(line.text);
      const voice = this.pickVoice(line.speaker);
      if (voice) utter.voice = voice;

      if (line.speaker === 'ELENA') {
        // Calm, close, measured, subtly captivating handler delivery
        utter.rate = 0.91;
        utter.pitch = 1.01;
        utter.volume = 0.92;
      } else {
        // Deep, resonant, confident male voice for Zero
        utter.rate = 0.85;
        utter.pitch = 0.68;
        utter.volume = 0.98;
      }

      let settled = false;
      const safetyTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          finishLine();
        }
      }, fallbackDuration + 2500);

      utter.onend = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        finishLine();
      };
      utter.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        finishLine();
      };

      window.speechSynthesis.speak(utter);
    } catch {
      this.subtitleTimer = window.setTimeout(finishLine, fallbackDuration);
    }
  }

  public dispose() {
    this.clearComms();
    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
        this.engineSubOsc?.stop();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
