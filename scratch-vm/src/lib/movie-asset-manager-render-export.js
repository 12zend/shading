import {
    drawRenderingFrame,
    getRenderingFrameBlob,
    MovieRenderingFrameStore,
    withRenderingFrames
} from './movie-rendering-frame-store';
import JSZip from '@turbowarp/jszip';
import WavEncoder from 'wav-encoder';

import {
    RENDERING_FILE_NAME,
    RENDERING_DEFAULT_FRAME_RATE,
    RENDERING_FORMATS,
    RENDERING_MAX_FRAME_RATE
} from './movie-asset-manager-constants';
import {
    clamp,
    copyArrayBuffer,
    toNumber
} from './movie-asset-manager-utils';
import {getMasterGain, mergeContiguousClips, mixClipsInto, shiftClipsToRange} from './movie-audio-mix';
import downloadBlob from './download-blob';

const DEFAULT_AUDIO_SAMPLE_RATE = 48000;

const normalizeAudioSampleRate = value => {
    const sampleRate = Math.round(Number(value));
    return Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 192000 ?
        sampleRate : null;
};

const getRenderingAudioSampleRate = (audio, vm) => {
    const contextRate = normalizeAudioSampleRate(audio && audio.context && audio.context.sampleRate);
    if (contextRate) return contextRate;
    if (Array.isArray(audio && audio.clips)) {
        for (const clip of audio.clips) {
            const rate = normalizeAudioSampleRate(clip.buffer && clip.buffer.sampleRate);
            if (rate) return rate;
        }
    }
    // Fallback to any sound buffer in the VM
    const runtime = vm && vm.runtime;
    const targets = runtime && Array.isArray(runtime.targets) ? runtime.targets : [];
    for (const target of targets) {
        const soundBank = target && target.sprite && target.sprite.soundBank;
        const sounds = target && target.sprite && Array.isArray(target.sprite.sounds) ? target.sprite.sounds : [];
        for (const sound of sounds) {
            const player = soundBank && typeof soundBank.getSoundPlayer === 'function' && sound.soundId ?
                soundBank.getSoundPlayer(sound.soundId) : null;
            const rate = normalizeAudioSampleRate(player && player.buffer && player.buffer.sampleRate);
            if (rate) return rate;
        }
    }
    return DEFAULT_AUDIO_SAMPLE_RATE;
};

const createMixedAudioBuffer = (audioContext, clips, duration, sampleRate, masterGain = 1, startTime = 0) => {
    const sampleCount = Math.max(1, Math.round(Math.max(0, duration) * sampleRate));
    const mixed = audioContext.createBuffer(2, sampleCount, sampleRate);
    mixClipsInto(mixed.getChannelData(0), mixed.getChannelData(1), clips, {masterGain, sampleRate, startTime});
    return mixed;
};

const createCanvas = (width, height) => {
    if (typeof OffscreenCanvas === 'function') {
        try {
            return new OffscreenCanvas(width, height);
        } catch (error) {
            // Fall back to DOM canvas if OffscreenCanvas construction fails.
        }
    }
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
        throw new Error('A browser canvas is required for rendering');
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
};

const MovieAssetManagerRenderExportMethods = {
    renderAndExportTimeline (options = {}) {
        let cancelled = false;
        let renderErrorEmitted = false;
        const rendering = new Promise((resolve, reject) => {
            const cleanup = () => {
                // eslint-disable-next-line no-use-before-define
                this.removeListener('timelineRenderComplete', handleComplete);
                // eslint-disable-next-line no-use-before-define
                this.removeListener('timelineRenderCancelled', handleCancelled);
                // eslint-disable-next-line no-use-before-define
                this.removeListener('renderError', handleRenderError);
            };
            const handleComplete = () => {
                cleanup();
                resolve();
            };
            const handleCancelled = () => {
                cancelled = true;
                cleanup();
                reject(new Error('Rendering was stopped before the MP4 export completed.'));
            };
            const handleRenderError = error => {
                renderErrorEmitted = true;
                cleanup();
                // A failed draw or decode does not stop the timeline by itself.
                if (this.timeline.recording) this.stopTimeline();
                reject(error);
            };

            this.once('timelineRenderComplete', handleComplete);
            this.once('timelineRenderCancelled', handleCancelled);
            this.once('renderError', handleRenderError);
            try {
                this.renderTimeline(options);
            } catch (error) {
                this.restorePreviewRendererSize();
                cleanup();
                reject(error);
            }
        });

        return rendering
            .then(() => this.exportTimeline(options))
            .catch(error => {
                if (!cancelled && !renderErrorEmitted) this.emit('renderError', error);
                throw error;
            });
    },

    exportTimeline (options = {}) {
        const target = this.runtime.targets.find(item => item.isOriginal && !item.isStage);
        const format = this.normalizeRenderingFormat(options.format || this.timeline.exportFormat);
        if (format === 'png-sequence') return this.exportRenderingPngSequence();
        if (format === 'png-frame') return this.exportRenderingFramePng(options.frameIndex);
        if (format === 'audio-wav') {
            return this.exportRenderingAudioWav(target, this.timeline.sound, this.timeline.framerate);
        }
        return this.exportRenderingVideo(
            target,
            this.timeline.sound,
            this.timeline.framerate,
            format
        );
    },

    captureRenderingFrame () {
        if (typeof document === 'undefined') {
            throw new Error('Rendering frames are only available in a browser.');
        }
        const renderer = this.runtime.renderer;
        if (!renderer || !renderer.canvas) {
            throw new Error('The stage renderer is not ready.');
        }
        if (this.timeline.recording) this.resizeRendererForTimeline();
        if (typeof renderer.draw === 'function') renderer.draw();

        const [stageWidth, stageHeight] = this.getStageSize();
        const width = Math.max(1, Number(renderer.canvas.width) || stageWidth);
        const height = Math.max(1, Number(renderer.canvas.height) || stageHeight);
        const frame = document.createElement('canvas');
        frame.width = width;
        frame.height = height;
        const context = frame.getContext('2d');
        if (!context) throw new Error('Could not create a rendering frame.');
        context.drawImage(renderer.canvas, 0, 0, width, height);
        frame.reusable = false;
        return frame;
    },

    addRenderingFrame () {
        if (!this.renderingFrameStore) this.renderingFrameStore = new MovieRenderingFrameStore();
        const frame = this.renderingFrameStore.capture(this.captureRenderingFrame());
        this.renderingFrameWrite = frame.ready;
        this.renderingFrames.push(frame);
        // Frames added by the legacy block are numbered in order; renderFrameIndex is left over from the last export.
        const frameIndex = this.timeline.recording ?
            Number(this.timeline.renderFrameIndex) : this.renderingFrames.length - 1;
        this.renderingFrameNumbers.push(frameIndex);
        this.renderingFrameCache.set(this.getRenderingFrameCacheKey(frameIndex), frame);
        this.renderingSoundEventCache.set(
            this.getRenderingFrameCacheKey(frameIndex),
            this.renderingSoundEvents.filter(event => Number(event.frame) === frameIndex).map(event => ({...event}))
        );
        this.emit('renderingFramesChanged', this.renderingFrames.length);
        return frame;
    },

    clearRenderingFrames (options = {}) {
        this.renderingFrames.length = 0;
        this.renderingFrameNumbers.length = 0;
        this.renderingFrameErrors.length = 0;
        if (!options.preserveCache) {
            if (this.renderingFrameStore) this.renderingFrameStore.release();
            this.renderingFrameStore = null;
            this.renderingFrameWrite = null;
            this.renderingFrameCache.clear();
            this.renderingSoundEventCache.clear();
        }
        this.renderingSoundEvents.length = 0;
        this.emit('renderingFramesChanged', 0);
    },

    // Decode with the project's audio engine, or with Web Audio when it does not accept the data.
    async decodeAudioAsset (data, preferredAudio) {
        const audioEngine = this.runtime.audioEngine;
        if (audioEngine && typeof audioEngine.decodeSoundPlayer === 'function') {
            try {
                const player = await audioEngine.decodeSoundPlayer({data});
                if (player && player.buffer) {
                    return {buffer: player.buffer, context: audioEngine.audioContext, ownsContext: false};
                }
            } catch (error) {
                // Scratch audio does not accept every container, such as videos; Web Audio may still decode it.
            }
        }

        let context = (preferredAudio && preferredAudio.context) || (audioEngine && audioEngine.audioContext);
        let ownsContext = false;
        const AudioContextConstructor = typeof window === 'undefined' ? null :
            window.AudioContext || window.webkitAudioContext;
        if (!context && AudioContextConstructor) {
            context = new AudioContextConstructor();
            ownsContext = true;
        }
        if (!context || typeof context.decodeAudioData !== 'function') {
            throw new Error('Audio export is not supported in this browser.');
        }
        try {
            const buffer = await context.decodeAudioData(copyArrayBuffer(data));
            return {buffer, context, ownsContext};
        } catch (error) {
            this.closeOwnedAudioContext({context, ownsContext});
            throw error;
        }
    },

    // Close the context of decoded audio if the export created it; the audio engine's context is left running.
    closeOwnedAudioContext (audio) {
        if (!audio || !audio.ownsContext || !audio.context || typeof audio.context.close !== 'function') return;
        Promise.resolve(audio.context.close()).catch(() => {});
    },

    decodeRenderingSound (sound, preferredAudio) {
        const data = sound && sound.asset && sound.asset.data;
        return data ? this.decodeAudioAsset(data, preferredAudio) : null;
    },

    async decodeRenderingVideoAudio (video, preferredAudio) {
        const data = video && video.asset && video.asset.data;
        if (!data) return null;
        try {
            return await this.decodeAudioAsset(data, preferredAudio);
        } catch (error) {
            // A video without an audio track cannot be decoded. It is exported silent.
            return null;
        }
    },

    /**
     * Decode every sound event recorded while the frames were rendered.
     * @param {object} target sprite that holds the legacy timeline sound.
     * @param {string} requestedSound name of the legacy timeline sound, if the project has one.
     * @param {number} framerate frame rate of the export.
     * @returns {Promise<?object>} `{clips, context, ownsContext}` with clips as described in movie-audio-mix.js, timed
     *     from the first exported frame, or null when the export is silent.
     */
    async decodeRenderingAudio (target, requestedSound, framerate) {
        const clips = [];
        const legacySound = this.getRenderingSound(target, requestedSound);
        if (requestedSound && !legacySound) {
            throw new Error('The selected rendering sound could not be found.');
        }
        if (legacySound) {
            clips.push({
                frame: 0,
                pan: 0,
                pitch: 0,
                sound: legacySound,
                volume: 100
            });
        }
        for (const event of this.renderingSoundEvents || []) clips.push(event);
        if (!clips.length) return null;

        let sharedAudio = null;
        const decodedClips = [];
        // Ranged sound blocks record one clip per frame. Decode each asset only once:
        // retaining a full AudioBuffer per clip can exhaust memory before encoding starts.
        // Keep this cache local so subsequent exports pick up changed assets and contexts.
        const decodedSounds = new Map();
        const decodedVideos = new Map();
        for (const clip of clips) {
            const source = clip.video || clip.sound;
            const cache = clip.video ? decodedVideos : decodedSounds;
            const key = (source && source.asset) || source;
            if (!cache.has(key)) {
                const decoded = clip.video ?
                    await this.decodeRenderingVideoAudio(clip.video, sharedAudio) :
                    await this.decodeRenderingSound(clip.sound, sharedAudio);
                cache.set(key, decoded);
            }
            const decoded = cache.get(key);
            if (!decoded || !decoded.buffer) continue;
            if (!sharedAudio) sharedAudio = decoded;
            const numericPlaybackRate = Number(clip.playbackRate);
            const decodedClip = {
                buffer: decoded.buffer,
                offset: Math.max(0, toNumber(clip.offset)),
                pan: clamp(toNumber(clip.pan), -100, 100) / 100,
                playbackRate: Number.isFinite(numericPlaybackRate) && numericPlaybackRate > 0 ?
                    numericPlaybackRate : Math.pow(2, toNumber(clip.pitch) / 120),
                startTime: Math.max(0, Number.isFinite(Number(clip.startTime)) ?
                    Number(clip.startTime) : toNumber(clip.frame) / framerate),
                volume: clamp(toNumber(clip.volume, 100), 0, 100) / 100
            };
            if (Number.isFinite(Number(clip.duration))) {
                decodedClip.duration = Math.max(0, Number(clip.duration));
            }
            decodedClips.push(decodedClip);
        }
        // Frame numbers count from the start of the timeline, but the movie starts at the first exported frame.
        const firstFrame = this.renderingFrameNumbers && this.renderingFrameNumbers.length ?
            this.renderingFrameNumbers[0] : 0;
        const movieClips = mergeContiguousClips(shiftClipsToRange(decodedClips, firstFrame / framerate));
        if (!movieClips.length) {
            this.closeOwnedAudioContext(sharedAudio);
            return null;
        }
        return {
            clips: movieClips,
            context: sharedAudio.context,
            ownsContext: sharedAudio.ownsContext
        };
    },

    normalizeRenderingFramerate (value) {
        const framerate = Number(value);
        if (!Number.isFinite(framerate) || framerate <= 0) return RENDERING_DEFAULT_FRAME_RATE;
        return Math.min(RENDERING_MAX_FRAME_RATE, Math.max(1, framerate));
    },

    normalizeRenderingFormat (value) {
        const format = String(value || '').toLowerCase();
        return RENDERING_FORMATS.includes(format) ? format : 'mp4';
    },

    async encodeRenderingFrames (frames, framerate, audio, format = 'mp4', options = {}) {
        if (!Array.isArray(frames) || frames.length === 0) {
            throw new Error('Add at least one rendering frame before exporting.');
        }
        const result = await withRenderingFrames(frames, async () => {
            if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
                throw new Error('Rendering export is only available in a browser.');
            }
            if (typeof VideoEncoder === 'undefined') {
                throw new Error('This browser cannot encode video (WebCodecs is unavailable)');
            }

            const firstFrame = frames[0];
            const [stageWidth, stageHeight] = this.getStageSize();
            const width = Math.max(1, Number(firstFrame.width) || stageWidth);
            const height = Math.max(1, Number(firstFrame.height) || stageHeight);
            const captureCanvas = createCanvas(width, height);
            const captureContext = captureCanvas.getContext('2d');
            if (!captureContext) throw new Error('The browser cannot create a 2D capture canvas');

            // Use Mediabunny's compiled browser entry explicitly. Webpack 4 can
            // otherwise follow the package metadata into mediabunny/src/*.ts,
            // which it cannot parse as JavaScript.
            const mediabunny = await import('mediabunny/dist/modules/src/index.js');
            const {
                BufferTarget,
                CanvasSource,
                Mp4OutputFormat,
                WebMOutputFormat,
                Output,
                Quality,
                AudioBufferSource,
                getFirstEncodableAudioCodec,
                getFirstEncodableVideoCodec
            } = mediabunny;

            const duration = frames.length / framerate;
            const {signal, onProgress} = options;
            const throwIfAborted = () => {
                if (signal && signal.aborted) {
                    const error = typeof DOMException === 'function' ?
                        new DOMException('Aborted', 'AbortError') : new Error('Aborted');
                    error.name = 'AbortError';
                    throw error;
                }
            };
            throwIfAborted();

            const outputFormat = format === 'webm' ? new WebMOutputFormat() : new Mp4OutputFormat();
            const output = new Output({
                format: outputFormat,
                target: new BufferTarget()
            });

            const videoCodec = await getFirstEncodableVideoCodec(
                output.format.getSupportedVideoCodecs(),
                {width, height}
            );
            if (!videoCodec) {
                throw new Error('This browser cannot encode video (no supported MP4 video codec)');
            }

            const videoSource = new CanvasSource(captureCanvas, {
                codec: videoCodec,
                quality: new Quality('high')
            });
            output.addVideoTrack(videoSource, {frameRate: framerate});

            let audioSource = null;
            let audioSampleRate = DEFAULT_AUDIO_SAMPLE_RATE;
            let audioContextForMix = audio && audio.context;
            if (audio && Array.isArray(audio.clips) && audio.clips.length) {
                if (!audioContextForMix || typeof audioContextForMix.createBuffer !== 'function') {
                    // Find any usable AudioContext
                    const vmAudio = this.runtime && this.runtime.audioEngine && this.runtime.audioEngine.audioContext;
                    audioContextForMix = vmAudio || audioContextForMix;
                }
                if (!audioContextForMix || typeof audioContextForMix.createBuffer !== 'function') {
                    throw new Error('This browser cannot render timeline audio');
                }
                audioSampleRate = getRenderingAudioSampleRate(audio, this.vm || {runtime: this.runtime});
                const audioCodec = await getFirstEncodableAudioCodec(
                    output.format.getSupportedAudioCodecs(),
                    {numberOfChannels: 2, sampleRate: audioSampleRate}
                );
                if (!audioCodec) {
                    throw new Error('This browser cannot encode MP4 audio');
                }
                audioSource = new AudioBufferSource({
                    codec: audioCodec,
                    quality: new Quality('high')
                });
                output.addAudioTrack(audioSource);
            }

            let audioFramesWritten = 0;
            const totalAudioFrames = Math.max(1, Math.ceil(duration * audioSampleRate));
            const masterGain = audioSource ? getMasterGain(audio.clips) : 1;
            const addAudioUntil = async time => {
                if (!audioSource) return;
                const end = Math.min(totalAudioFrames, Math.round(time * audioSampleRate));
                while (audioFramesWritten < end) {
                    throwIfAborted();
                    const count = Math.min(audioSampleRate, end - audioFramesWritten);
                    const buffer = createMixedAudioBuffer(
                        audioContextForMix, audio.clips, count / audioSampleRate,
                        audioSampleRate, masterGain, audioFramesWritten / audioSampleRate
                    );
                    await audioSource.add(buffer);
                    audioFramesWritten += count;
                }
            };

            let outputFinalized = false;
            let videoSourceClosed = false;
            try {
                await output.start();
                throwIfAborted();

                // Deterministic frame writing: each frame gets an explicit timestamp and duration.
                // This guarantees every captured frame is stored exactly once with uniform spacing,
                // unlike MediaRecorder's wall-clock sampling which can skip or duplicate frames.
                for (let index = 0; index < frames.length; index++) {
                    throwIfAborted();
                    const frame = frames[index];
                    captureContext.clearRect(0, 0, width, height);
                    // Draw the already-captured frame onto the capture surface.
                    // Using drawImage keeps color-space and alpha handling identical to the original export.
                    await drawRenderingFrame(captureContext, frame, width, height);
                    // eslint-disable-next-line no-await-in-loop
                    await videoSource.add(index / framerate, 1 / framerate);
                    // Interleave tracks so the muxer never queues a whole movie while waiting for audio.
                    if ((index + 1) / framerate >= (audioFramesWritten / audioSampleRate) + 1) {
                        await addAudioUntil(Math.floor((index + 1) / framerate));
                    }
                    if (typeof onProgress === 'function') {
                        try {
                            onProgress({
                                currentTime: Math.min(index / framerate, duration),
                                duration,
                                frame: index + 1,
                                progress: (index + 1) / frames.length,
                                totalFrames: frames.length
                            });
                        } catch (error) {
                            // Progress callbacks must not break an export.
                        }
                    }
                    // Periodically yield so the export settings dialog can repaint during long exports.
                    if (index % 30 === 29) {
                        // eslint-disable-next-line no-await-in-loop
                        await new Promise(resolve => setTimeout(resolve, 0));
                        throwIfAborted();
                    }
                }

                videoSource.close();
                videoSourceClosed = true;
                await addAudioUntil(totalAudioFrames / audioSampleRate);
                if (audioSource) audioSource.close();
                await output.finalize();
                outputFinalized = true;
                throwIfAborted();

                const buffer = output.target.buffer;
                if (!buffer || !buffer.byteLength) throw new Error('Rendering produced no video data');
                const mimeType = format === 'webm' ? 'video/webm' : 'video/mp4';
                return new Blob([buffer], {type: mimeType});
            } catch (error) {
                if (videoSource && !videoSourceClosed) {
                    try {
                        videoSource.close();
                    } catch (closeError) {
                        // Ignore cleanup errors while reporting the original failure.
                    }
                }
                if (output && !outputFinalized) {
                    try {
                        await output.cancel();
                    } catch (cancelError) {
                        // Ignore cleanup errors while reporting the original failure.
                    }
                }
                throw error;
            } finally {
                captureCanvas.width = 0;
                captureCanvas.height = 0;
            }
        });
        return result;
    },

    async exportRenderingVideo (target, requestedSound, requestedFramerate, requestedFormat = 'mp4', options = {}) {
        const frames = this.renderingFrames.slice();
        if (frames.length === 0) {
            throw new Error('Add at least one rendering frame before exporting.');
        }

        const result = await withRenderingFrames(frames, async () => {
            const framerate = this.normalizeRenderingFramerate(requestedFramerate);
            const format = this.normalizeRenderingFormat(requestedFormat) === 'webm' ? 'webm' : 'mp4';
            const audio = await this.decodeRenderingAudio(target, requestedSound, framerate);
            let blob;
            try {
                blob = await this.encodeRenderingFrames(frames, framerate, audio, format, options);
            } finally {
                this.closeOwnedAudioContext(audio);
            }
            const filename = format === 'webm' ? 'rendering.webm' : RENDERING_FILE_NAME;
            downloadBlob(filename, blob);
            this.emit('renderingExported', {
                blob,
                errors: (this.renderingFrameErrors || []).slice(),
                format,
                framerate,
                frameCount: frames.length,
                sound: requestedSound || '',
                soundCount: audio ? audio.clips.length : 0
            });
            return blob;
        });
        return result;
    },

    exportRenderingMp4 (target, requestedSound, requestedFramerate) {
        return this.exportRenderingVideo(target, requestedSound, requestedFramerate, 'mp4');
    },

    async exportRenderingPngSequence () {
        const frames = this.renderingFrames.slice();
        if (!frames.length) throw new Error('Add at least one rendering frame before exporting.');
        const result = await withRenderingFrames(frames, async () => {
            const frameNumbers = this.renderingFrameNumbers;
            const zip = new JSZip();
            const digits = Math.max(4, String(Math.max(...frameNumbers, frames.length - 1)).length);
            for (let index = 0; index < frames.length; index++) {
                const frameNumber = Number.isFinite(Number(frameNumbers[index])) ? Number(frameNumbers[index]) : index;
                const blob = await getRenderingFrameBlob(frames[index]);
                zip.file(`frame-${String(frameNumber).padStart(digits, '0')}.png`, blob);
            }
            if (this.renderingFrameErrors && this.renderingFrameErrors.length) {
                zip.file('render-errors.json', JSON.stringify(this.renderingFrameErrors, null, 2));
            }
            const blob = await zip.generateAsync({compression: 'STORE', type: 'blob'});
            downloadBlob('rendering-png.zip', blob);
            this.emit('renderingExported', {
                blob,
                errors: (this.renderingFrameErrors || []).slice(),
                format: 'png-sequence',
                frameCount: frames.length
            });
            return blob;
        });
        return result;
    },

    async exportRenderingFramePng (requestedIndex) {
        const frames = this.renderingFrames;
        if (!frames.length) throw new Error('Add at least one rendering frame before exporting.');
        const result = await withRenderingFrames(frames, async () => {
            const numericIndex = Number(requestedIndex);
            const index = Number.isFinite(numericIndex) ?
                clamp(Math.round(numericIndex), 0, frames.length - 1) : frames.length - 1;
            const blob = await getRenderingFrameBlob(frames[index]);
            const frameNumbers = this.renderingFrameNumbers;
            const frameNumber = Number.isFinite(Number(frameNumbers[index])) ? frameNumbers[index] : index;
            downloadBlob(`rendering-frame-${String(frameNumber).padStart(4, '0')}.png`, blob);
            this.emit('renderingExported', {blob, format: 'png-frame', frameCount: 1, frameNumber});
            return blob;
        });
        return result;
    },

    async encodeRenderingAudioWav (audio, duration) {
        if (!audio || !Array.isArray(audio.clips) || !audio.clips.length) {
            throw new Error('Add a timeline audio event or select a rendering sound before exporting audio.');
        }
        const sampleRate = audio.clips.reduce((highest, clip) => (
            Math.max(highest, toNumber(clip.buffer && clip.buffer.sampleRate, DEFAULT_AUDIO_SAMPLE_RATE))
        ), 8000);
        const sampleCount = Math.max(1, Math.ceil(Math.max(0, duration) * sampleRate));
        const left = new Float32Array(sampleCount);
        const right = new Float32Array(sampleCount);
        mixClipsInto(left, right, audio.clips, {masterGain: getMasterGain(audio.clips), sampleRate});
        const buffer = await WavEncoder.encode({channelData: [left, right], sampleRate});
        return new Blob([buffer], {type: 'audio/wav'});
    },

    async exportRenderingAudioWav (target, requestedSound, requestedFramerate) {
        const framerate = this.normalizeRenderingFramerate(requestedFramerate);
        const audio = await this.decodeRenderingAudio(target, requestedSound, framerate);
        const duration = this.renderingFrames.length / framerate;
        let blob;
        try {
            blob = await this.encodeRenderingAudioWav(audio, duration);
        } finally {
            this.closeOwnedAudioContext(audio);
        }
        downloadBlob('rendering-audio.wav', blob);
        this.emit('renderingExported', {blob, format: 'audio-wav'});
        return blob;
    }
};

export {createMixedAudioBuffer};
export default MovieAssetManagerRenderExportMethods;
