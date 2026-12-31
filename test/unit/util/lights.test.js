jest.mock('scratch-render-fonts', () => () => ({}), {virtual: true});
jest.mock('../../../scratch-vm/src/lib/movie-rendering-frame-store', () =>
    require('../../helpers/mock-rendering-frame-store'));

import {FRAME_GRAPH_NODE_TYPES} from '../../../scratch-vm/src/lib/movie-frame-graph';
import {MovieAssetManager} from '../../../scratch-vm/src/lib/movie-asset-manager';
import createManagerState from '../../../scratch-vm/src/lib/movie-asset-manager-state';
import {createObjectBlocksClass} from '../../../scratch-vm/src/lib/object-blocks';
import {buildProject, createHarness} from '../../helpers/movie-determinism';

const point = (x, inputs = {}) => ({
    opcode: 'objects_pointLight',
    inputs: {PX: x, PY: 0, PZ: 300, RADIUS: 0, COLOR: '#ffffff', INTENSITY: 100, SHADOW: 0, ...inputs}
});
const layer = {opcode: 'objects_draw', fields: {SOURCE: 'costume'}, inputs: {PX: 0, PY: 0, PZ: 480}};
const wrap = (opcode, substack, inputs = {}, fields = {}) => ({opcode, inputs, fields, substack});

const collect = (node, type, found = []) => {
    if (node.type === type) found.push(node);
    node.children.forEach(child => collect(child, type, found));
    return found;
};
const lightXs = lights => (lights || []).map(light => Number(light.position.x));

describe.each([true, false])('light blocks (compiler %s)', compiler => {
    let harness;
    afterEach(() => harness && harness.dispose());

    const graphOf = async (body, frame = 3) => {
        harness = await createHarness(buildProject({scripts: [{hat: 'event_renderframe', body}]}),
            {compiler, duration: 1});
        return JSON.parse(await harness.seekTo(frame));
    };
    const drawnLights = graph => collect(graph, FRAME_GRAPH_NODE_TYPES.DRAW)
        .map(({configuration}) => configuration.lights && lightXs(configuration.lights));

    test('light the layers drawn after them, until they are cleared', async () => {
        const graph = await graphOf([
            layer, point(1), layer, point(2), layer, {opcode: 'objects_clearLights'}, layer
        ]);
        expect(drawnLights(graph)).toEqual([undefined, [1], [1, 2], undefined]);
    });

    test('start every frame without lights, so a render loop does not pile them up', async () => {
        await graphOf([point(1), layer], 3);
        for (const frame of [4, 5, 12]) {
            expect(drawnLights(JSON.parse(await harness.seekTo(frame)))).toEqual([[1]]);
        }
    });

    test('erase all also removes the lights', async () => {
        const graph = await graphOf([point(1), {opcode: 'objects_clear'}, point(2), layer]);
        const draws = collect(graph, FRAME_GRAPH_NODE_TYPES.DRAW).filter(node => node.drawKind === 'object');
        expect(draws.map(node => lightXs(node.configuration.lights))).toEqual([[2]]);
    });

    test('light a whole scene from anywhere in it, and nothing after it', async () => {
        const graph = await graphOf([
            point(1),
            wrap('objects_scene', [layer, wrap('objects_scene', [point(2), layer]), point(3)]),
            layer
        ]);
        const [scene] = graph.children;
        expect(lightXs(scene.lights)).toEqual([1, 2, 3]);
        expect(lightXs(graph.children[1].configuration.lights)).toEqual([1]);
    });

    test('are placed once per time sample', async () => {
        const graph = await graphOf([
            point(1),
            wrap('objects_motionBlur', [point(2), layer], {ANGLE: 180, PHASE: -90, SAMPLES: 4}),
            layer
        ]);
        expect(drawnLights(graph)).toEqual([[1, 2], [1, 2], [1, 2], [1, 2], [1, 2]]);
    });

    test('move with the transform blocks around them and light the layers outside', async () => {
        const graph = await graphOf([
            wrap('objects_transform', [{
                opcode: 'objects_spotLight',
                inputs: {
                    PX: 10, PY: 0, PZ: 0, TX: 0, TY: 5, TZ: 0,
                    ANGLE: 40, SOFTNESS: 50, RADIUS: 200, COLOR: '#ff8000', INTENSITY: 150, SHADOW: 25
                }
            }], {
                PX: 100, PY: 0, PZ: 0, AX: 0, AY: 0, AZ: 0, RX: 0, RY: 0, RZ: 90, SX: 2, SY: 2, SZ: 2
            }),
            layer
        ]);
        const [light] = collect(graph, FRAME_GRAPH_NODE_TYPES.DRAW)[0].configuration.lights;
        expect(light).toEqual({
            angle: 40,
            color: '#ff8000',
            intensity: 1.5,
            position: {x: expect.closeTo(100), y: expect.closeTo(20), z: 0},
            radius: 200,
            shadow: 0.25,
            softness: 0.5,
            target: {x: expect.closeTo(90), y: expect.closeTo(0), z: 0},
            type: 'spot'
        });
    });
});

describe('lights of a draw', () => {
    const makeManager = () => {
        const manager = Object.create(MovieAssetManager.prototype);
        return Object.assign(manager, createManagerState(), {runtime: {}});
    };
    const target = {id: 'sprite'};

    test('reach the 3D renderer with a layer and with a scene', async () => {
        const manager = makeManager();
        const prepareMovieSource = jest.fn(() => ({}));
        manager.runtime.renderer = {prepareMovieSource};
        manager.models.set(target.id, [{assetId: 'hero', name: 'Hero', activeMotion: ''}]);
        manager.modelObjects.set('hero', {object: {}});
        ['applyObjectDrawConfiguration', 'beginObjectDraw', 'finishObjectDraw', 'publishModelZBuffer']
            .forEach(name => {
                manager[name] = jest.fn();
            });
        manager.getModelByName = () => manager.models.get(target.id)[0];
        manager.getStageSize = () => [480, 360];
        manager.camera = {position: {}, rotation: {}};
        manager.getTargetState = () => state;
        const state = {objectDrawVersion: 0, rotationOrder: 'XYZ'};
        manager.targetStates.set(target.id, state);
        const lightsOfLastRender = () => prepareMovieSource.mock.calls.pop()[0].arguments[4];

        manager.drawObject(target, {source: 'model', asset: 'Hero'});
        expect(lightsOfLastRender()).toBeUndefined();

        manager.addLight({type: 'ambient', color: '#ffffff', intensity: 100});
        manager.drawObject(target, {source: 'model', asset: 'Hero'});
        expect(lightsOfLastRender()).toBe(manager.lights);

        const capture = manager.createObjectSceneCapture(target);
        capture.lights = manager.lights;
        capture.entries.push({source: 'model', asset: 'Hero'});
        await manager.performObjectScene(target, capture);
        expect(lightsOfLastRender()).toBe(manager.lights);
    });

    test('are the lights of the scene when the scene is drawn layer by layer', () => {
        const manager = makeManager();
        manager.frameGraphRenderer = null;
        manager.reportFrameGraphSceneBarrier = jest.fn();
        manager.drawObjectImmediately = jest.fn();
        manager.penFX = {applyCapturedEffects: jest.fn()};
        const lights = [{type: 'ambient'}];
        manager.executeFrameGraphNode({
            type: FRAME_GRAPH_NODE_TYPES.SCENE,
            sceneKind: 'objects',
            lights,
            children: [
                {type: FRAME_GRAPH_NODE_TYPES.DRAW, drawKind: 'object', configuration: {}, children: []},
                {type: FRAME_GRAPH_NODE_TYPES.COMPOSITE, operation: 'effect', effect: {}, children: []}
            ]
        });
        expect(manager.drawObjectImmediately.mock.calls[0][1].lights).toBe(lights);
    });

    test('stay within the number a material can read', () => {
        const manager = makeManager();
        for (let index = 0; index < 40; index++) manager.addLight({type: 'ambient', intensity: 1});
        expect(manager.lights).toHaveLength(32);
        manager.clearLights();
        expect(manager.lights).toBeNull();
    });

    test('are placed without waiting', () => {
        const runtime = {movieAssetManager: makeManager(), movieDrawing: {clear: jest.fn()}};
        const blocks = new (createObjectBlocksClass({runtime}))();
        ['ambientLight', 'directionalLight', 'pointLight', 'spotLight'].forEach((opcode, index) => {
            expect(blocks[opcode]({}, {thread: {}})).toBeUndefined();
            expect(runtime.movieAssetManager.lights).toHaveLength(index + 1);
        });
        expect(blocks.clearLights()).toBeUndefined();
        expect(runtime.movieAssetManager.lights).toBeNull();
    });
});
