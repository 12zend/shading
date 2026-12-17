/**
 * Mixing of the audio clips of an export. Pure functions: no scene, no Web Audio nodes.
 *
 * A clip is one piece of a decoded sound placed on the exported movie:
 *   buffer        decoded AudioBuffer
 *   startTime     seconds from the first exported frame
 *   offset        seconds into the buffer where the clip starts
 *   duration      seconds of output; left out to play to the end of the buffer
 *   playbackRate  source seconds per output second
 *   pan, volume   -1..1 and 0..1
 */
import {RENDERING_MASTER_GAIN} from './movie-asset-manager-constants';

// Clip times are sums and products of frame times. Times closer than this are the same moment.
const TIME_EPSILON = 1e-6;
const VOLUME_EPSILON = 1e-6;

const getPlaybackRate = clip => {
    const playbackRate = Number(clip.playbackRate);
    return Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
};

const getFiniteNumber = (value, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
};

// Seconds of output the clip produces: its duration, cut where the buffer ends.
const getClipDuration = clip => {
    const bufferDuration = Number(clip.buffer && clip.buffer.duration);
    const available = Number.isFinite(bufferDuration) ?
        Math.max(0, (bufferDuration - clip.offset) / getPlaybackRate(clip)) : Infinity;
    return Math.min(available, Math.max(0, getFiniteNumber(clip.duration, Infinity)));
};

// The sample that plays at `seconds`. Frames often start halfway between two samples (24 fps at 44.1 kHz): the epsilon
// rounds those up whether the end of one clip or the start of the next was computed.
const getSampleAtTime = (seconds, sampleRate) => Math.floor((seconds * sampleRate) + 0.5 + TIME_EPSILON);

/**
 * Place clips timed from the start of the timeline in a movie that starts at `rangeStart`.
 * @param {Array<object>} clips clips whose startTime counts from timeline 0.
 * @param {number} rangeStart timeline seconds of the first exported frame.
 * @returns {Array<object>} clips timed from the first exported frame, without those that ended before it.
 */
const shiftClipsToRange = (clips, rangeStart) => {
    const shifted = [];
    for (const clip of clips) {
        const startTime = clip.startTime - rangeStart;
        if (startTime >= -TIME_EPSILON) {
            shifted.push({...clip, startTime: Math.max(0, startTime)});
            continue;
        }
        // The clip is already playing when the movie starts: skip the part before it.
        const remaining = getClipDuration(clip) + startTime;
        if (remaining <= TIME_EPSILON) continue;
        const cut = {...clip, offset: clip.offset - (startTime * getPlaybackRate(clip)), startTime: 0};
        if (Number.isFinite(clip.duration)) cut.duration = clip.duration + startTime;
        shifted.push(cut);
    }
    return shifted;
};

const isContinuation = (previous, clip) => (
    Math.abs(previous.startTime + previous.duration - clip.startTime) < TIME_EPSILON &&
    Math.abs(previous.offset + (previous.duration * previous.playbackRate) - clip.offset) < TIME_EPSILON
);

/**
 * Join clips that continue each other. Sounds that play over a range are recorded as one clip per frame.
 * @param {Array<object>} clips clips in the order they were recorded (by frame).
 * @returns {Array<object>} equivalent clips, as few as possible.
 */
const mergeContiguousClips = clips => {
    const merged = [];
    // The joined clips that may still be continued, by everything but their times.
    const openClips = new Map();
    for (const clip of clips) {
        if (!Number.isFinite(clip.duration)) {
            merged.push(clip);
            continue;
        }
        if (!openClips.has(clip.buffer)) openClips.set(clip.buffer, new Map());
        const bySettings = openClips.get(clip.buffer);
        const settings = `${clip.pan}:${clip.playbackRate}:${clip.volume}`;
        const candidates = (bySettings.get(settings) || []).filter(
            candidate => candidate.startTime + candidate.duration > clip.startTime - TIME_EPSILON
        );
        const previous = candidates.find(candidate => isContinuation(candidate, clip));
        if (previous) {
            previous.duration = clip.startTime + clip.duration - previous.startTime;
        } else {
            const joined = {...clip};
            merged.push(joined);
            candidates.push(joined);
        }
        bySettings.set(settings, candidates);
    }
    return merged;
};

/**
 * Gain for the whole mix, from the loudest moment of overlapping clips. Unlike compression or limiting, a constant
 * gain preserves the original tone and dynamics.
 * @param {Array<object>} clips clips of the mix.
 * @returns {number} 1 unless clips overlap to more than full volume.
 */
const getMasterGain = clips => {
    const events = [];
    for (const clip of clips || []) {
        const normalized = {...clip, offset: Math.max(0, getFiniteNumber(clip.offset, 0))};
        const start = Math.max(0, getFiniteNumber(clip.startTime, 0));
        const duration = getClipDuration(normalized);
        const volume = Math.max(0, Math.min(1, getFiniteNumber(clip.volume, 1)));
        if (duration <= 0 || volume <= 0) continue;
        // Whole ticks: a clip that starts where another ends must not overlap it by a rounding error.
        events.push({change: volume, tick: Math.round(start / TIME_EPSILON)});
        events.push({change: -volume, tick: Math.round((start + duration) / TIME_EPSILON)});
    }
    events.sort((a, b) => (a.tick - b.tick) || (a.change - b.change));

    let currentVolume = 0;
    let maximumVolume = 0;
    for (const event of events) {
        currentVolume += event.change;
        maximumVolume = Math.max(maximumVolume, currentVolume);
    }
    return maximumVolume > 1 + VOLUME_EPSILON ? RENDERING_MASTER_GAIN / maximumVolume : 1;
};

/**
 * Add clips to a stereo pair of channels, resampling them linearly.
 * @param {Float32Array} left output samples of the left channel.
 * @param {Float32Array} right output samples of the right channel.
 * @param {Array<object>} clips clips to add.
 * @param {object} options where and how loud.
 * @param {number} options.sampleRate sample rate of the channels.
 * @param {number} [options.masterGain] gain of the whole mix.
 * @param {number} [options.startTime] seconds of the movie at the first sample of the channels.
 */
const mixClipsInto = (left, right, clips, {sampleRate, masterGain = 1, startTime = 0}) => {
    const mixStart = Math.round(startTime * sampleRate);
    const mixEnd = mixStart + left.length;
    for (const clip of clips || []) {
        const buffer = clip && clip.buffer;
        if (!buffer || typeof buffer.getChannelData !== 'function') continue;
        const sourceRate = getFiniteNumber(buffer.sampleRate, 0) || sampleRate;
        const sourceLeft = buffer.getChannelData(0);
        const sourceRight = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : sourceLeft;
        const clipStart = Math.max(0, getFiniteNumber(clip.startTime, 0));
        const clipEnd = clipStart + Math.max(0, getFiniteNumber(clip.duration, Infinity));
        const sourceOffset = Math.max(0, getFiniteNumber(clip.offset, 0)) * sourceRate;
        const sourceStep = sourceRate * getPlaybackRate(clip) / sampleRate;

        const pan = Math.max(-1, Math.min(1, getFiniteNumber(clip.pan, 0)));
        const volume = Math.max(0, Math.min(1, getFiniteNumber(clip.volume, 1))) * masterGain;
        const leftGain = volume * (pan > 0 ? 1 - pan : 1);
        const rightGain = volume * (pan < 0 ? 1 + pan : 1);

        const firstSample = Math.max(mixStart, getSampleAtTime(clipStart, sampleRate));
        const endSample = Math.min(mixEnd, getSampleAtTime(clipEnd, sampleRate));
        for (let sample = firstSample; sample < endSample; sample++) {
            const sourcePosition = Math.max(0, sourceOffset + ((sample - (clipStart * sampleRate)) * sourceStep));
            const index = Math.floor(sourcePosition);
            if (index >= sourceLeft.length) break;
            const nextIndex = Math.min(sourceLeft.length - 1, index + 1);
            const progress = sourcePosition - index;
            const destination = sample - mixStart;
            left[destination] += leftGain *
                (sourceLeft[index] + ((sourceLeft[nextIndex] - sourceLeft[index]) * progress));
            right[destination] += rightGain *
                (sourceRight[index] + ((sourceRight[nextIndex] - sourceRight[index]) * progress));
        }
    }

    // Keep the mix inside the range accepted by encoders.
    for (let index = 0; index < left.length; index++) {
        left[index] = Math.max(-1, Math.min(1, left[index]));
        right[index] = Math.max(-1, Math.min(1, right[index]));
    }
};

export {
    getMasterGain,
    mergeContiguousClips,
    mixClipsInto,
    shiftClipsToRange
};
