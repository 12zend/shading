import BlockContributions from '../../../scratch-vm/src/lib/block-contributions';

const contribution = {
    id: 'plugin:1',
    blocks: [{opcode: 'pluginBlock', blockType: 'command', text: 'plugin block'}],
    methods: {pluginBlock: () => {}}
};

describe('BlockContributions', () => {
    // The editor bundles scratch-vm twice (through the node_modules/scratch-vm link and by relative path), so the
    // plugin manager registers with one copy of the module and the VM asks the other one for its blocks.
    test('a second copy of the module sees the blocks registered with the first', () => {
        const runtime = {};
        const vm = {runtime};
        const removeBlocks = new BlockContributions('objects', 'Objects').register(vm, contribution);
        const info = new BlockContributions('objects', 'Objects')
            .addToInfo({}, runtime, {id: 'objects', blocks: [], menus: {}});
        expect(info.blocks.map(block => block.opcode)).toEqual(['pluginBlock']);

        removeBlocks();
        const after = new BlockContributions('objects', 'Objects')
            .addToInfo({}, runtime, {id: 'objects', blocks: [], menus: {}});
        expect(after.blocks).toEqual([]);
    });

    test('keeps the blocks of each category apart', () => {
        const runtime = {};
        new BlockContributions('objects', 'Objects').register({runtime}, contribution);
        const info = new BlockContributions('simulation', 'Simulation')
            .addToInfo({}, runtime, {id: 'simulation', blocks: [], menus: {}});
        expect(info.blocks).toEqual([]);
    });
});
