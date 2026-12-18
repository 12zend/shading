import VM from 'scratch-vm';
import compatBlocks from '../../../scratch-vm/src/compiler/compat-blocks';
import installMovieAssetManager from '../../../scratch-vm/src/lib/movie-asset-manager';

describe('Movie asset manager VM installation', () => {
    test('registers Movie blocks with the compiler compatibility layer', () => {
        const vm = new VM();

        installMovieAssetManager(vm);

        expect(vm.runtime.ext_pen).toBeUndefined();
        expect(vm.runtime.movieDrawing).toBeDefined();
        expect(vm.runtime._primitives.motion_gotoxyz).toEqual(expect.any(Function));
        expect(compatBlocks.stacked).toContain('objects_draw');
    });

    test('runs the migrated VM feature lifecycle through the VM method', () => {
        const vm = new VM();
        vm.runtime.renderer = {_gl: {}};

        expect(() => vm.installShadingFeatures()).not.toThrow();
        expect(vm.extensionManager.isExtensionLoaded('pen')).toBe(false);
        expect(vm.runtime.ext_pen).toBeUndefined();
        expect(vm.runtime.movieDrawing).toBeDefined();
        expect(vm.runtime._primitives.motion_gotoxyz).toEqual(expect.any(Function));
        expect(compatBlocks.stacked).toContain('objects_draw');
    });
});
