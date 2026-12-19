import JSZip from '@turbowarp/jszip';
import VM from 'scratch-vm';

import installObjectBlocks from '../../../scratch-vm/src/lib/object-blocks';
import installPenFX from '../../../scratch-vm/src/lib/pen-fx';
import installSimulationBlocks from '../../../scratch-vm/src/lib/simulation-blocks';
import makeToolboxXML, {objectsCategoryColours} from '../../../src/lib/make-toolbox-xml';
import {ShadingPluginManager} from '../../../src/lib/plugins/manager';
import {MemoryPluginStorage} from '../../../src/lib/plugins/storage';

// A plugin that adds blocks to Objects, Looks (a toolbox section and a shader package) and Simulation.
const PLUGIN_MAIN = `
exports.activate = shading => {
    const {BlockType, ArgumentType} = shading.scratch;
    shading.objects.addBlocks({
        blocks: [{opcode: 'sparkle', blockType: BlockType.COMMAND, text: 'sparkle'}],
        methods: {sparkle: () => Promise.resolve('ignored')},
        toolboxXML: '<block type="objects_sparkle"/>'
    });
    shading.penfx.extendPenFX({
        tintFlash () {}
    });
    shading.penfx.addToolbox({
        id: 'flash',
        order: 10,
        blocks: [{
            opcode: 'tintFlash',
            func: 'tintFlash',
            blockType: BlockType.COMMAND,
            text: 'tint flash [AMOUNT]',
            arguments: {AMOUNT: {type: ArgumentType.NUMBER, defaultValue: 1}}
        }, '---', {
            opcode: 'tintFlashSoft',
            func: 'tintFlash',
            blockType: BlockType.COMMAND,
            text: 'soft tint flash'
        }]
    });
    shading.penfx.registerBlocks({
        id: 'sparkle-shaders',
        blocks: [{id: 'shimmer', text: 'shimmer', source: 'void main () { gl_FragColor = vec4(1.0); }'}]
    }, {order: 20, label: 'Shaders'});
    shading.simulation.addBlocks({
        blocks: [{opcode: 'sparkleWorld', blockType: BlockType.COMMAND, text: 'sparkle world'}],
        methods: {sparkleWorld: () => Promise.resolve('ignored')}
    });
    shading.blocks.filterToolboxXML('penfx', xml => xml.replace(
        '<block type="penfx_tintFlash">', '<block type="penfx_tintFlash" data-filtered="yes">'));
};
`;

const pluginZip = async () => {
    const zip = new JSZip();
    zip.file('sparkle/shading-plugin.json', JSON.stringify({
        format: 'shading.app/plugin',
        formatVersion: 1,
        id: 'sparkle',
        name: 'Sparkle',
        version: '1.0.0',
        main: 'main.js',
        locales: {ja: {name: 'きらきら'}}
    }));
    zip.file('sparkle/main.js', PLUGIN_MAIN);
    return zip.generateAsync({type: 'uint8array'});
};

const load = async () => {
    const vm = new VM();
    vm.runtime.renderer = {};
    installPenFX(vm);
    vm.runtime.renderer = null;
    installObjectBlocks(vm);
    installSimulationBlocks(vm);
    const manager = new ShadingPluginManager(vm, {storage: new MemoryPluginStorage()});
    await manager.init();
    await manager.install(await manager.inspect(await pluginZip(), 'sparkle.zip'));
    await vm.runtime.penFX.customShaders._scheduleRefresh();
    await vm.extensionManager.refreshBlocks('objects');
    await vm.extensionManager.refreshBlocks('simulation');
    return {vm, manager};
};

const categoryXML = (categories, id) => categories.find(category => category.id === id).xml;

describe('plugin block categories', () => {
    test('the core categories leave out the blocks plugins add to them', async () => {
        const {vm} = await load();
        const categories = vm.runtime.getBlocksXML();
        const penFXXML = categoryXML(categories, 'penfx');
        expect(penFXXML).not.toContain('penfx_tintFlash');
        expect(penFXXML).not.toContain('shimmer');
        // The plugin's section has no label of its own in Looks.
        expect(penFXXML).not.toContain('<label text="Sparkle">');
        expect(penFXXML).toContain('<label text="Custom Shaders">');
        expect(categoryXML(categories, 'simulation')).not.toContain('simulation_sparkleWorld');

        const penFX = categories.find(category => category.id === 'penfx');
        expect(penFX.pluginBlocks).toHaveLength(1);
        expect(penFX.pluginBlocks[0].pluginId).toBe('sparkle');
        // Both sections, the separator inside the first, and a label for each section because there are two.
        const flash = penFX.pluginBlocks[0].xml;
        expect(flash).toMatch(/<label text="Sparkle"><\/label><block type="penfx_tintFlash"/);
        expect(flash).toMatch(/penfx_tintFlash"[\s\S]*<sep gap="36"\/>[\s\S]*penfx_tintFlashSoft/);
        expect(flash).toMatch(/penfx_tintFlashSoft[\s\S]*<label text="Shaders"><\/label>[\s\S]*shimmer/);
    });

    test('the blocks keep their opcodes and run in the same tick', async () => {
        const {vm} = await load();
        const util = {target: {}, thread: null};
        expect(vm.runtime._primitives.penfx_tintFlash({AMOUNT: 2}, util)).toBeUndefined();
        expect(vm.runtime._primitives.objects_sparkle({}, util)).toBeUndefined();
        expect(vm.runtime._primitives.simulation_sparkleWorld({}, util)).toBeUndefined();
    });

    test('each plugin gets one category, named after it, with all its blocks', async () => {
        const {vm, manager} = await load();
        const [category, ...others] = manager.getToolboxCategories(vm.runtime.getBlocksXML(), {
            locale: 'en', objectsColours: objectsCategoryColours
        });
        expect(others).toEqual([]);
        expect(category).toMatchObject({id: 'plugin-sparkle', pluginId: 'sparkle'});
        // Objects blocks come first, so the category has the Objects colours.
        expect(category.xml).toMatch(
            /^<category name="Sparkle" id="plugin-sparkle" colour="#4968D4" secondaryColour="#334A99">/);
        const order = ['objects_sparkle', 'penfx_tintFlash', 'penfx_tintFlashSoft', 'shimmer',
            'simulation_sparkleWorld'].map(type => category.xml.indexOf(type));
        expect(order.every(index => index >= 0)).toBe(true);
        expect(order).toEqual(order.slice().sort((a, b) => a - b));
        // Filters of the category the blocks were added to still apply to them.
        expect(category.xml).toContain('<block type="penfx_tintFlash" data-filtered="yes">');

        const [japanese] = manager.getToolboxCategories(vm.runtime.getBlocksXML(), {locale: 'ja'});
        expect(japanese.xml).toMatch(/^<category name="きらきら" id="plugin-sparkle"/);
    });

    test('a plugin without Objects blocks takes the colours of the category it adds to', async () => {
        const {vm, manager} = await load();
        manager.objectToolboxXML.clear();
        const [category] = manager.getToolboxCategories(vm.runtime.getBlocksXML(), {locale: 'en'});
        expect(category.xml).toMatch(/^<category name="Sparkle" id="plugin-sparkle" colour="#6b56d9" /);
        expect(category.xml).not.toContain('objects_sparkle');
    });

    test('the toolbox shows plugin categories after the built-in ones', async () => {
        const {vm, manager} = await load();
        const categories = vm.runtime.getBlocksXML();
        const toolbox = makeToolboxXML({
            categories,
            pluginCategories: manager.getToolboxCategories(categories, {locale: 'en'})
        });
        const objects = toolbox.slice(toolbox.indexOf('id="objects"'), toolbox.indexOf('</category>',
            toolbox.indexOf('id="objects"')));
        expect(objects).not.toContain('objects_sparkle');
        expect(toolbox.match(/type="objects_sparkle"/g)).toHaveLength(1);
        expect(toolbox.indexOf('id="myBlocks"')).toBeLessThan(toolbox.indexOf('id="plugin-sparkle"'));
    });

    test('disabling the plugin removes its category', async () => {
        const {vm, manager} = await load();
        await manager.uninstall('sparkle');
        await vm.runtime.penFX.customShaders._scheduleRefresh();
        await vm.extensionManager.refreshBlocks('simulation');
        expect(manager.getToolboxCategories(vm.runtime.getBlocksXML())).toEqual([]);
    });
});
