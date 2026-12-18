import {
    evaluateBezierPath,
    evaluateNumberCurve,
    evaluateTimeScopes,
    getObjectTime,
    isTimeWithin,
    posterizeTime
} from '../../../scratch-vm/src/lib/object-animation';
import {
    ANIMATION_EASING_TYPES,
    calculateEasingProgress,
    normalizeEasingType
} from '../../../scratch-vm/src/lib/movie-easing';

describe('Objects animation values', () => {
    test('provides the shared animation easing language including the requested examples', () => {
        expect(ANIMATION_EASING_TYPES).toEqual(expect.arrayContaining([
            'Linear', 'ExpoOut', 'BackOut'
        ]));
        expect(normalizeEasingType('Expo Out')).toBe('ExpoOut');
        expect(calculateEasingProgress('Linear', 0.25)).toBe(0.25);
        expect(calculateEasingProgress('Back Out', 0.75)).toBeGreaterThan(1);
    });

    test('reads deterministic timeline time through the thread time scopes', () => {
        const runtime = {movieAssetManager: {timeline: {currentTime: 4.25}}};
        const util = {thread: {objectTimeScopes: [{type: 'offset', offset: 0.75}]}};
        expect(getObjectTime(runtime, util)).toBe(3.5);
    });

    test('falls back to the Scratch timer outside a Movie timeline', () => {
        const util = {
            ioQuery: jest.fn(() => 2.5),
            thread: {objectTimeScopes: [{type: 'offset', offset: 0.5}]}
        };
        expect(getObjectTime({}, util)).toBe(2);
        expect(util.ioQuery).toHaveBeenCalledWith('clock', 'projectTimer');
    });

    test('reports ranges and posterized timeline samples', () => {
        expect(isTimeWithin(2, 1, 3)).toBe(true);
        expect(isTimeWithin(4, 1, 3)).toBe(false);
        expect(isTimeWithin(2, 3, 1)).toBe(true);
        expect(posterizeTime(1.099, 10)).toBe(1);
        expect(posterizeTime(1.1, 10)).toBe(1.1);
        expect(posterizeTime(10, 0)).toBe(0);
    });

    test('handles unbounded time endpoints', () => {
        expect(isTimeWithin(99, 100, 'Infinity')).toBe(false);
        expect(isTimeWithin(100, 100, 'Infinity')).toBe(true);
        expect(isTimeWithin(120, 100, 'Infinity')).toBe(true);
        expect(isTimeWithin(120, 'Infinity', 100)).toBe(true);
        expect(isTimeWithin(-10, '-Infinity', 0)).toBe(true);
    });

    test('composes deterministic local-time scopes without evaluation history', () => {
        const scopes = [
            {type: 'offset', offset: 2},
            {type: 'scale', scale: 0.5},
            {type: 'loop', duration: 2}
        ];
        expect(evaluateTimeScopes(5, scopes)).toBe(1.5);
        expect(evaluateTimeScopes(9, scopes)).toBe(1.5);
        expect(evaluateTimeScopes(5, [{type: 'reverse', duration: 8}])).toBe(3);
        expect(evaluateTimeScopes(5, [{type: 'freeze', time: 1.25}])).toBe(1.25);
        expect(evaluateTimeScopes(1.5, [{type: 'remap', map: '0:0; 1:0.8; 2:0.2'}])).toBeCloseTo(0.5);
    });

    test('evaluates number curves (the remap time scope) directly from local time', () => {
        expect(evaluateNumberCurve('0:0; 1:100', 0.25)).toBe(25);
    });

    test('builds connected cubic Bezier segments through space-separated Scratch list points', () => {
        const path = '0 0 100 0 100 100';

        expect(evaluateBezierPath(path, 'x', 0)).toBe(0);
        expect(evaluateBezierPath(path, 'x', 0.5)).toBe(50);
        expect(evaluateBezierPath(path, 'y', 0.5)).toBe(-6.25);
        expect(evaluateBezierPath(path, 'x', 1)).toBe(100);
        expect(evaluateBezierPath(path, 'x', 1.5)).toBe(106.25);
        expect(evaluateBezierPath(path, 'y', 1.5)).toBe(50);
        expect(evaluateBezierPath(path, 'x', 2)).toBe(100);
        expect(evaluateBezierPath(path, 'y', 2)).toBe(100);
    });

    test('accepts array path values and clamps malformed or out-of-range input safely', () => {
        const path = [[0, 10], [0, 20], [30, 20]];

        expect(evaluateBezierPath(path, 'y', -1)).toBe(10);
        expect(evaluateBezierPath(path, 'x', 10)).toBe(30);
        expect(evaluateBezierPath('4 5', 'x', 0.5)).toBe(4);
        expect(evaluateBezierPath('', 'x', 0.5)).toBe(0);
    });
});
