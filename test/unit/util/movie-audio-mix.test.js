import {
    getMasterGain,
    mergeContiguousClips,
    mixClipsInto,
    shiftClipsToRange
} from '../../../scratch-vm/src/lib/movie-audio-mix';

const makeBuffer = (seconds, sampleRate = 48000, getSample = () => 1) => {
    const samples = Float32Array.from({length: Math.round(seconds * sampleRate)}, (_, index) => getSample(index));
    return {duration: seconds, getChannelData: () => samples, numberOfChannels: 1, sampleRate};
};

// What a ranged sound block records: one clip per frame, timed by frame numbers.
const makeFrameClips = (buffer, framerate, frameCount, options = {}) => (
    Array.from({length: frameCount}, (_, frame) => ({
        buffer,
        duration: 1 / framerate,
        offset: frame / framerate,
        pan: 0,
        playbackRate: 1,
        startTime: frame / framerate,
        volume: 1,
        ...options
    }))
);

describe('getMasterGain', () => {
    test('turns down the mix only while clips overlap', () => {
        const buffer = {duration: 2};
        expect(getMasterGain([{buffer, startTime: 0}, {buffer, startTime: 1}])).toBeCloseTo(0.445625);
        expect(getMasterGain([{buffer, startTime: 0}, {buffer, startTime: 2}])).toBe(1);
        expect(getMasterGain([])).toBe(1);
    });

    test.each([24, 30, 60])('keeps full volume for consecutive frames at %i fps', framerate => {
        const clips = makeFrameClips({duration: 10}, framerate, framerate * 10);
        expect(getMasterGain(clips)).toBe(1);
    });
});

describe('mergeContiguousClips', () => {
    test.each([24, 30, 60])('joins the frames of a ranged sound at %i fps', framerate => {
        const clips = mergeContiguousClips(makeFrameClips({duration: 10}, framerate, framerate * 10));
        expect(clips).toHaveLength(1);
        expect(clips[0]).toMatchObject({offset: 0, startTime: 0});
        expect(clips[0].duration).toBeCloseTo(10);
    });

    test('keeps sounds that play together, gaps, jumps and volume changes apart', () => {
        const first = makeFrameClips({duration: 10}, 30, 30);
        const second = makeFrameClips({duration: 10}, 30, 30);
        expect(mergeContiguousClips(first.flatMap((clip, index) => [clip, second[index]]))).toHaveLength(2);
        expect(mergeContiguousClips(first.filter((clip, index) => index !== 10))).toHaveLength(2);
        expect(mergeContiguousClips(
            first.map((clip, index) => (index < 10 ? clip : {...clip, offset: clip.offset + 1}))
        )).toHaveLength(2);
        expect(mergeContiguousClips(
            first.map((clip, index) => ({...clip, volume: index / 30}))
        )).toHaveLength(30);
    });

    test('joins the same sound played twice at once into two clips', () => {
        const clips = makeFrameClips({duration: 10}, 30, 30);
        expect(mergeContiguousClips(clips.flatMap(clip => [clip, clip]))).toHaveLength(2);
    });
});

describe('shiftClipsToRange', () => {
    test('moves clips to the start of the movie and skips what was played before it', () => {
        const buffer = {duration: 10};
        expect(shiftClipsToRange([
            {buffer, offset: 0, playbackRate: 1, startTime: 3},
            {buffer, offset: 1, playbackRate: 2, startTime: 0},
            {buffer, duration: 3, offset: 0, playbackRate: 1, startTime: 0},
            {buffer, duration: 1, offset: 0, playbackRate: 1, startTime: 0},
            {buffer, offset: 9, playbackRate: 1, startTime: 0}
        ], 2)).toEqual([
            {buffer, offset: 0, playbackRate: 1, startTime: 1},
            {buffer, offset: 5, playbackRate: 2, startTime: 0},
            {buffer, duration: 1, offset: 2, playbackRate: 1, startTime: 0}
        ]);
    });
});

describe('mixClipsInto', () => {
    const mix = (clips, seconds, sampleRate) => {
        const left = new Float32Array(Math.round(seconds * sampleRate));
        const right = new Float32Array(left.length);
        mixClipsInto(left, right, clips, {sampleRate});
        return left;
    };

    test('plays per-frame clips without gaps or doubled samples', () => {
        // 44100 / 24 is not a whole number of samples.
        const clips = makeFrameClips(makeBuffer(2, 44100, () => 0.25), 24, 48);
        expect(new Set(mix(clips, 2, 44100))).toEqual(new Set([0.25]));
    });

    test('keeps the source position continuous across clips', () => {
        const buffer = makeBuffer(2, 44100, index => index / 88200);
        const whole = mix([{buffer, startTime: 0, volume: 1}], 2, 48000);
        const pieces = mix(makeFrameClips(buffer, 29.97, 58), 1.9, 48000);
        pieces.forEach((sample, index) => {
            if (Math.abs(sample - whole[index]) > 1e-5) throw new Error(`Sample ${index} is ${sample}`);
        });
    });
});
