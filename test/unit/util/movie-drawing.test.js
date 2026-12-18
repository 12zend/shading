import VM from 'scratch-vm';
import Sprite from 'scratch-vm/src/sprites/sprite';
import RenderedTarget from 'scratch-vm/src/sprites/rendered-target';
import installObjectBlocks from '../../../scratch-vm/src/lib/object-blocks';

const make = enabled => {
    const vm = new VM();
    const runtime = vm.runtime;
    runtime.compilerOptions.enabled = enabled;
    installObjectBlocks(vm);
    const sprite = new Sprite(null, runtime);
    sprite.name = 'Sprite';
    const target = new RenderedTarget(sprite, runtime);
    runtime.targets = [target];
    runtime.renderer = {
        clearMovieBuffer: jest.fn(), drawMovieDrawable: jest.fn()
    };
    return {vm, runtime, target};
};

test.each([true, false])('erase all → draw sprite → next block completes in one VM step (compiler=%s)', enabled => {
    const {runtime, target} = make(enabled);
    // Outside a render frame, erase all opens the Movie frame transaction itself.
    runtime.movieAssetManager = {
        beginFrameTransaction: jest.fn(),
        drawDefaultBackground: jest.fn(),
        enqueueFrameGraphDrawingOperation: jest.fn(() => false),
        invalidateDepthResources: jest.fn()
    };
    ['objects_clear', 'objects_drawSprite', 'control_incr_counter'].forEach((opcode, index) => target.blocks.createBlock({
        id: String(index), opcode, inputs: {}, fields: {}, parent: index ? String(index - 1) : null,
        next: index < 2 ? String(index + 1) : null, topLevel: index === 0, shadow: false
    }));
    const thread = runtime._pushThread('0', target);
    expect(thread.isCompiled).toBe(enabled);
    runtime.sequencer.stepThread(thread);
    expect(runtime.movieAssetManager.beginFrameTransaction).toHaveBeenCalledTimes(1);
    expect(runtime.renderer.clearMovieBuffer).toHaveBeenCalledTimes(1);
    expect(runtime.renderer.drawMovieDrawable).toHaveBeenCalledTimes(1);
    expect(runtime.ext_scratch3_control.getCounter()).toBe(1);
});

test('the old Pen blocks are not registered', () => {
    const {runtime} = make(false);
    expect(Object.keys(runtime._primitives).filter(opcode => opcode.startsWith('pen_'))).toEqual([]);
    expect(runtime.ext_pen).toBeUndefined();
});
