import installGraphicEffectsManager from '../../../scratch-vm/src/lib/graphic-effects-manager';

const makeVm = () => ({
    runtime: {
        _primitives: {},
        on: jest.fn(),
        renderer: null,
        targets: []
    }
});

const makeTarget = () => ({
    getCostumes: () => [],
    id: 'unpatched',
    isStage: false,
    setEffect: jest.fn()
});

describe('Graphic Effects Manager', () => {
    test('setScale keeps ignoring targets that have no state yet', () => {
        const manager = installGraphicEffectsManager(makeVm());
        const target = Object.assign(makeTarget(), {
            _getRenderedDirectionAndScale: () => ({direction: 90, scale: [100, 100]})
        });

        expect(() => manager.setScale(target, 'width', 150)).not.toThrow();
        expect(manager.targetStates.has('unpatched')).toBe(false);
    });
});
