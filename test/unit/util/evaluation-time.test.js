jest.mock('scratch-render-fonts', () => () => ({}), {virtual: true});
jest.mock('../../../scratch-vm/src/lib/movie-rendering-frame-store', () =>
    require('../../helpers/mock-rendering-frame-store'));

import VM from 'scratch-vm';

import installMovieEasing from '../../../scratch-vm/src/lib/movie-easing';
import {getEvaluationTime} from '../../../scratch-vm/src/lib/object-animation';
import PenFXCustomShaderManager, {opcodeFor} from '../../../scratch-vm/src/lib/pen-fx/custom-shaders';
import {CUSTOM_SHADER_FORMAT, CUSTOM_SHADER_VERSION} from '../../../scratch-vm/src/lib/pen-fx/shader-package';

const offsetScope = offset => ({type: 'offset', offset});

const easingArgs = {TYPE: 'PowerIn', V0: 0, V1: 100, T0: 0, T1: 4, POWER: 1, SPEED: 0};

const makeEasingVM = () => {
    const vm = new VM();
    installMovieEasing(vm);
    return vm;
};

const timerUtil = (thread, timer = 2) => ({ioQuery: jest.fn(() => timer), thread});

describe('evaluation time', () => {
    test('easing reads the project timer outside time scopes', () => {
        const vm = makeEasingVM();
        const easing = vm.runtime._primitives.operator_easing;
        expect(easing(easingArgs, timerUtil(null))).toBe(50);
        expect(easing(easingArgs, timerUtil({}))).toBe(50);
    });

    test('easing follows the time scopes of its thread', () => {
        const vm = makeEasingVM();
        const easing = vm.runtime._primitives.operator_easing;
        expect(easing(easingArgs, timerUtil({objectTimeScopes: [offsetScope(1)]}))).toBe(25);
        expect(easing(easingArgs, timerUtil({objectTimeScopes: [offsetScope(-1)]}))).toBe(75);
        // Posterize to 1 fps: 2.75 s reads as 2 s.
        expect(easing(easingArgs, timerUtil({
            objectTimeScopes: [{type: 'posterize', framerate: 1}]
        }, 2.75))).toBe(50);
    });

    test('Objects and timeline readers apply the scopes of the thread', () => {
        const runtime = {movieAssetManager: {timeline: {currentTime: 4}}};
        expect(getEvaluationTime(runtime, {thread: {}})).toBe(4);
        expect(getEvaluationTime(runtime, {thread: {objectTimeScopes: [offsetScope(1)]}})).toBe(3);
        expect(getEvaluationTime(runtime, {thread: {objectTimeScopes: [offsetScope(1)]}}, {reader: 'timeline'}))
            .toBe(3);
    });

    test('the timeline reader without a util uses the running thread', () => {
        const runtime = {
            movieAssetManager: {timeline: {currentTime: 4}},
            sequencer: {activeThread: {objectTimeScopes: [offsetScope(0.5)]}}
        };
        expect(getEvaluationTime(runtime, null, {reader: 'timeline'})).toBe(3.5);
    });
});

describe('PenFX shader time', () => {
    const fragmentSource = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_image;
uniform float u_time;
uniform int u_frame;
uniform float u_amount;
void main() {
    gl_FragColor = texture2D(u_image, v_uv) * u_amount * u_time * float(u_frame);
}
`;
    const manifest = {
        format: CUSTOM_SHADER_FORMAT,
        version: CUSTOM_SHADER_VERSION,
        id: 'time-pack',
        name: 'Time Pack',
        blocks: [{
            id: 'timed',
            name: 'timed',
            text: 'timed [AMOUNT]',
            file: 'timed.glsl',
            inputs: [{id: 'AMOUNT', label: 'amount', type: 'number', defaultValue: 1, uniform: 'u_amount'}]
        }]
    };

    const makeShaderBlock = async () => {
        const customShader = jest.fn();
        const vm = {runtime: {movieAssetManager: {timeline: {currentTime: 1.5, framerate: 24}}}};
        const penFX = {blendMode: 'normal', engine: null, _safe: callback => callback({customShader})};
        const manager = new PenFXCustomShaderManager(vm, penFX);
        const descriptor = JSON.parse(JSON.stringify(manifest));
        descriptor.blocks[0].source = fragmentSource;
        await manager.restorePackages([descriptor]);
        const block = penFX[opcodeFor('time-pack', 'timed')];
        const run = util => {
            customShader.mockClear();
            expect(block({AMOUNT: 1}, util)).toBeUndefined();
            const uniforms = customShader.mock.calls[0][1];
            return [uniforms.u_time, uniforms.u_frame];
        };
        return run;
    };

    test('u_time and u_frame keep the timeline time outside scopes', async () => {
        const run = await makeShaderBlock();
        expect(run({})).toEqual([1.5, 36]);
    });

    test('u_time and u_frame follow the scopes of the block thread', async () => {
        const run = await makeShaderBlock();
        expect(run({thread: {objectTimeScopes: [offsetScope(0.5)]}})).toEqual([1, 24]);
        expect(run({thread: {objectTimeScopes: [offsetScope(-0.5), offsetScope(1.5)]}})).toEqual([0.5, 12]);
        expect(run({thread: {objectTimeScopes: [{type: 'posterize', framerate: 2}]}}))
            .toEqual([1.5, 36]);
        expect(run({thread: {objectTimeScopes: [{type: 'posterize', framerate: 1}]}}))
            .toEqual([1, 24]);
    });
});
